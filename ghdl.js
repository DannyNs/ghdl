#!/usr/bin/env node
/** GHDL project-state helper. Node >= 18 built-ins only; no runtime dependencies. */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const STATUSES = [
  "BACKLOG",
  "READY",
  "IN_PROGRESS",
  "VERIFY",
  "BLOCKED",
  "DONE",
  "CANCELLED",
];
const TERMINAL_STATUSES = ["DONE", "CANCELLED"];
const ACTIVE_STATUSES = ["IN_PROGRESS", "VERIFY"];
const PRIORITIES = ["P0", "P1", "P2", "P3"];
const ITEM_TYPES = ["feature", "bug", "refactor", "chore", "spike"];
const NODE_TYPES = [
  "inspect",
  "design",
  "implement",
  "verify",
  "review",
  "human_gate",
];
const NODE_STATUSES = [
  "PENDING",
  "READY",
  "RUNNING",
  "PASS",
  "FAIL",
  "BLOCKED",
  "SKIPPED",
];
const WIP_LIMIT = 1;

const META_RE = /<!-- GHDL_ITEM_BEGIN\s*([\s\S]*?)\s*GHDL_ITEM_END -->/;
const ID_PATTERN = "GHDL-\\d{8}-\\d{2}_\\d{2}_\\d{2}(?:-\\d+)?";
const ID_RE = new RegExp("^" + ID_PATTERN + "$");
const INDEX_LINE_RE = new RegExp("^(" + ID_PATTERN + ")\\s+(.+?)\\s*$");
const ALLOWED_TRANSITIONS = {
  BACKLOG: ["READY", "BLOCKED", "CANCELLED"],
  READY: ["BACKLOG", "IN_PROGRESS", "BLOCKED", "CANCELLED"],
  IN_PROGRESS: ["VERIFY", "BLOCKED"],
  VERIFY: ["IN_PROGRESS", "DONE", "BLOCKED"],
  BLOCKED: ["BACKLOG", "READY", "IN_PROGRESS", "VERIFY", "CANCELLED"],
  DONE: [],
  CANCELLED: [],
};

// Compact state table: execution state only. Descriptive fields (Goal, Inputs,
// Outputs, Done when, Evidence, Blocker) live in per-node '### <Node ID>' sections.
const NODE_COLUMNS = ["Node", "Type", "Depends on", "Status", "Attempts"];
const NODE_SECTION_FIELDS = [
  "Goal",
  "Inputs",
  "Outputs",
  "Done when",
  "Evidence",
  "Blocker",
];

class GHDLError extends Error {}
class CliError extends Error {}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}_${pad(d.getMinutes())}_${pad(d.getSeconds())}`;
}

// Python repr-style rendering for error messages.
function pyRepr(value) {
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return `'${value}'`;
  return JSON.stringify(value);
}

/**
 * Build a GHDL context bound to one project root. The CLI uses process.cwd();
 * tests can target temporary roots. Templates and AGENTS.md ship next to this script.
 */
export function createContext(root = process.cwd()) {
  const ROOT = path.resolve(root);
  const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url));
  const GH_D = path.join(ROOT, "ghdl");
  const ITEMS_D = path.join(GH_D, "items");
  const ARCHIVE_D = path.join(GH_D, "archive");
  const ARCHIVE_INDEX = path.join(ARCHIVE_D, "INDEX.md");
  const TEMPLATES_D = path.join(PACKAGE_DIR, "templates");
  const BOARD_FILE = path.join(GH_D, "BOARD.md");

  function currentWorktreeKey(override) {
    if (override && override.trim()) return override.trim();
    try {
      const out = execFileSync("git", ["branch", "--show-current"], {
        cwd: ROOT,
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      const branch = out.toString().trim();
      if (branch) return branch;
    } catch {
      // Git unavailable or not a repository — fall through.
    }
    return path.basename(ROOT);
  }

  function relative(p) {
    const rel = path.relative(ROOT, p);
    return rel.startsWith("..") || path.isAbsolute(rel) ? p : rel;
  }

  function atomicWriteText(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const dir = path.dirname(filePath);
    const tempName = path.join(
      dir,
      `${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
    );
    try {
      const fd = fs.openSync(tempName, "w");
      try {
        fs.writeSync(fd, content, 0, "utf8");
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tempName, filePath);
    } catch (err) {
      try {
        fs.unlinkSync(tempName);
      } catch {}
      throw err;
    }
  }

  function requireFile(filePath, label) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new GHDLError(`Missing ${label}: ${relative(filePath)}`);
    }
    return fs.readFileSync(filePath, "utf8");
  }

  function readMetadata(filePath) {
    const content = requireFile(filePath, "work item");
    const match = META_RE.exec(content);
    if (!match)
      throw new GHDLError(`${relative(filePath)} has no GHDL metadata block`);
    let data;
    try {
      data = JSON.parse(match[1].trim());
    } catch (err) {
      throw new GHDLError(
        `Invalid JSON metadata in ${relative(filePath)}: ${err.message}`,
      );
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new GHDLError(
        `Metadata in ${relative(filePath)} must be a JSON object`,
      );
    }
    return [data, content];
  }

  function writeMetadata(filePath, metadata, content = null) {
    if (content === null) [, content] = readMetadata(filePath);
    const block = `<!-- GHDL_ITEM_BEGIN\n${JSON.stringify(metadata, null, 2)}\nGHDL_ITEM_END -->`;
    const match = META_RE.exec(content);
    if (!match)
      throw new GHDLError(
        `Could not safely update metadata in ${relative(filePath)}`,
      );
    atomicWriteText(
      filePath,
      content.slice(0, match.index) +
        block +
        content.slice(match.index + match[0].length),
    );
  }

  function taskFile(itemId, base = ITEMS_D) {
    return path.join(base, itemId, "task.md");
  }

  function runFile(itemId, base = ITEMS_D) {
    return path.join(base, itemId, "run-state.md");
  }

  // Read only the explicitly referenced archived record; never enumerate archive.
  function loadArchivedMetadata(itemId) {
    const filePath = taskFile(itemId, ARCHIVE_D);
    if (!fs.existsSync(filePath)) return null;
    return readMetadata(filePath)[0];
  }

  function dependencyStatus(itemId, items) {
    if (items.has(itemId))
      return String(items.get(itemId).metadata.status ?? "");
    const archived = loadArchivedMetadata(itemId);
    return archived ? String(archived.status ?? "") : null;
  }

  function loadItems() {
    fs.mkdirSync(ITEMS_D, { recursive: true });
    const found = new Map();
    for (const name of fs.readdirSync(ITEMS_D).sort()) {
      const itemDir = path.join(ITEMS_D, name);
      if (!fs.statSync(itemDir).isDirectory()) continue;
      const filePath = taskFile(name);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        throw new GHDLError(`${relative(itemDir)} is missing task.md`);
      }
      const [metadata, content] = readMetadata(filePath);
      const itemId = metadata.id;
      if (typeof itemId !== "string" || !itemId) {
        throw new GHDLError(`${relative(filePath)} has no valid 'id' metadata`);
      }
      if (name !== itemId) {
        throw new GHDLError(
          `Item directory ${name} must match metadata ID ${itemId}`,
        );
      }
      if (found.has(itemId))
        throw new GHDLError(`Duplicate work-item ID: ${itemId}`);
      found.set(itemId, { metadata, path: filePath, content });
    }
    return found;
  }

  function tableCells(line) {
    let value = line.trim();
    if (value.startsWith("|")) value = value.slice(1);
    if (value.endsWith("|")) value = value.slice(0, -1);
    // A backslash-escaped pipe is a cell character, not a delimiter.
    return value
      .split(/(?<!\\)\|/)
      .map((cell) => cell.replace(/\\\|/g, "|").trim());
  }

  function isTableSeparator(line) {
    const cells = tableCells(line);
    return (
      cells.length > 0 &&
      cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/ /g, "")))
    );
  }

  function parseTable(text, requiredHeader) {
    const lines = text.split("\n");
    let start = null;
    for (let index = 0; index < lines.length; index++) {
      if (!lines[index].trim().startsWith("|")) continue;
      const cells = tableCells(lines[index]).map((cell) => cell.toLowerCase());
      if (
        requiredHeader.every((required) =>
          cells.some((cell) => cell.includes(required.toLowerCase())),
        )
      ) {
        start = index + 1;
        break;
      }
    }
    if (start === null) return [];
    const rows = [];
    for (let index = start; index < lines.length; index++) {
      if (!lines[index].trim().startsWith("|")) break;
      if (isTableSeparator(lines[index])) continue;
      rows.push(tableCells(lines[index]));
    }
    return rows;
  }

  // Read AC definitions; completion is recorded only in run-state evidence.
  function parseAcceptance(content) {
    const rows = [];
    let inSection = false;
    for (const line of content.split("\n")) {
      if (line.trim().toLowerCase() === "## acceptance criteria") {
        inSection = true;
        continue;
      }
      if (inSection && line.startsWith("## ")) break;
      if (!inSection) continue;
      const match = /^\s*-\s*(AC-\d+)\s*:\s*(.*?)\s*$/.exec(line);
      if (match) {
        const description = match[2].trim();
        if (description && !["<...>", "..."].includes(description))
          rows.push([match[1], description]);
      }
    }
    return rows;
  }

  function itemDependencies(metadata) {
    const deps = metadata.depends_on ?? [];
    if (
      !Array.isArray(deps) ||
      deps.some((value) => typeof value !== "string")
    ) {
      throw new GHDLError(
        `${metadata.id ?? "?"}: depends_on must be an array of item IDs`,
      );
    }
    return deps;
  }

  function validateDependencyGraph(items) {
    const graph = {};
    const parentGraph = {};
    for (const [itemId, record] of items) {
      const metadata = record.metadata;
      const deps = itemDependencies(metadata);
      if (deps.includes(itemId))
        throw new GHDLError(`${itemId} cannot depend on itself`);
      if (new Set(deps).size !== deps.length) {
        throw new GHDLError(`${itemId} contains duplicate dependencies`);
      }
      for (const dep of deps) {
        if (!items.has(dep) && !fs.existsSync(taskFile(dep, ARCHIVE_D))) {
          throw new GHDLError(`${itemId} depends on unknown item ${dep}`);
        }
      }
      const parent = metadata.parent;
      if (parent !== null && parent !== undefined) {
        if (
          typeof parent !== "string" ||
          (!items.has(parent) && !fs.existsSync(taskFile(parent, ARCHIVE_D)))
        ) {
          throw new GHDLError(`${itemId} has unknown parent ${pyRepr(parent)}`);
        }
        if (parent === itemId)
          throw new GHDLError(`${itemId} cannot be its own parent`);
        parentGraph[itemId] = items.has(parent) ? [parent] : [];
      } else {
        parentGraph[itemId] = [];
      }
      graph[itemId] = deps.filter((dep) => items.has(dep));
    }

    function validateAcyclic(source, label) {
      const visiting = new Set();
      const visited = new Set();
      function visit(node) {
        if (visiting.has(node))
          throw new GHDLError(`${label} contains a cycle at ${node}`);
        if (visited.has(node)) return;
        visiting.add(node);
        for (const neighbour of source[node] ?? []) visit(neighbour);
        visiting.delete(node);
        visited.add(node);
      }
      for (const node of Object.keys(source)) visit(node);
    }

    validateAcyclic(graph, "Dependency graph");
    validateAcyclic(parentGraph, "Parent hierarchy");
  }

  function boardText(items) {
    const activeByWorktree = new Map();
    for (const record of items.values()) {
      if (ACTIVE_STATUSES.includes(record.metadata.status)) {
        const key = String(record.metadata.worktree ?? "(missing)");
        activeByWorktree.set(key, (activeByWorktree.get(key) ?? 0) + 1);
      }
    }
    const lines = [
      "# GHDL Kanban board",
      "",
      "> Generated from `ghdl/items/<ID>/task.md` metadata by `ghdl`. Do not edit manually.",
      "> Work-item directories are the source of truth.",
      "",
      "## Work in progress by worktree",
      "",
      "| Worktree / branch | Active items | WIP limit |",
      "|---|---:|---:|",
    ];
    if (activeByWorktree.size) {
      for (const [key, count] of [...activeByWorktree.entries()].sort((a, b) =>
        a[0] < b[0] ? -1 : 1,
      )) {
        lines.push(`| ${key} | ${count} | ${WIP_LIMIT} |`);
      }
    } else {
      lines.push(`| — | 0 | ${WIP_LIMIT} |`);
    }
    lines.push("");
    const priorityIndex = (metadata) =>
      metadata.priority !== null && PRIORITIES.includes(metadata.priority)
        ? PRIORITIES.indexOf(metadata.priority)
        : 99;
    for (const status of STATUSES) {
      lines.push(`## ${status}`, "");
      const selected = [...items.values()].filter(
        (record) => record.metadata.status === status,
      );
      selected.sort((a, b) => {
        const diff = priorityIndex(a.metadata) - priorityIndex(b.metadata);
        if (diff !== 0) return diff;
        const aId = String(a.metadata.id ?? "");
        const bId = String(b.metadata.id ?? "");
        return aId < bId ? -1 : aId > bId ? 1 : 0;
      });
      if (!selected.length) {
        lines.push("_No items._", "");
        continue;
      }
      lines.push(
        "| ID | Item | Priority | Type | Parent | Depends on | Owner | Worktree |",
        "|---|---|---:|---|---|---|---|---|",
      );
      for (const record of selected) {
        const metadata = record.metadata;
        const itemId = String(metadata.id ?? "");
        const escape = (value) => String(value).replace(/\|/g, "\\|");
        lines.push(
          `| [${itemId}](items/${itemId}/task.md) | ${escape(metadata.title ?? "(untitled)")} | ${metadata.priority ?? "—"} | ${metadata.type ?? "—"} | ${escape(metadata.parent || "—")} | ${itemDependencies(metadata).join(", ") || "—"} | ${escape(metadata.owner || "—")} | ${escape(metadata.worktree || "—")} |`,
        );
      }
      lines.push("");
    }
    return lines.join("\n").replace(/\s+$/, "") + "\n";
  }

  function refreshBoard(items = null) {
    fs.mkdirSync(GH_D, { recursive: true });
    atomicWriteText(BOARD_FILE, boardText(items ?? loadItems()));
  }

  // Read descriptive fields from per-node '### <Node ID>' sections.
  function parseNodeSections(runState) {
    const lines = runState.split("\n");
    let start = null;
    for (let index = 0; index < lines.length; index++) {
      if (
        lines[index].trim().toLowerCase() === "## execution plan and status"
      ) {
        start = index + 1;
        break;
      }
    }
    if (start === null) return {};
    const sections = {};
    let current = null;
    for (const line of lines.slice(start)) {
      const stripped = line.trim();
      if (stripped.startsWith("## ")) break; // left the execution plan section
      const heading = /^###\s+(\S+)\s*$/.exec(stripped);
      if (heading) {
        current = heading[1];
        sections[current] ??= {};
        continue;
      }
      if (current === null) continue;
      const field = /^-\s+([A-Za-z ]+):\s*(.*)$/.exec(stripped);
      if (field && NODE_SECTION_FIELDS.includes(field[1])) {
        sections[current][field[1]] = field[2].trim();
      }
    }
    return sections;
  }

  function parseNodeRows(runState) {
    const rows = parseTable(runState, NODE_COLUMNS);
    const sections = parseNodeSections(runState);
    const parsed = [];
    for (const row of rows) {
      if (row.length < NODE_COLUMNS.length) {
        throw new GHDLError(
          `Each execution row must contain all ${NODE_COLUMNS.length} columns`,
        );
      }
      const nodeId = row[0];
      const section = sections[nodeId] ?? {};
      parsed.push({
        "Node ID": nodeId,
        Type: row[1],
        "Depends on": row[2],
        Status: row[3],
        Attempts: row[4],
        Goal: section.Goal ?? "",
        Inputs: section.Inputs ?? "",
        Outputs: section.Outputs ?? "",
        "Done when": section["Done when"] ?? "",
        Evidence: section.Evidence ?? "",
        Blocker: section.Blocker ?? "",
      });
    }
    return parsed;
  }

  function parseDependencyCell(value) {
    if (value.trim() === "" || ["—", "-", "None"].includes(value.trim()))
      return [];
    return value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function parseVerificationRows(runState) {
    const rows = parseTable(runState, [
      "Check",
      "Required?",
      "Exact command",
      "Result",
      "Evidence",
    ]);
    const parsed = [];
    for (const row of rows) {
      if (row.length < 5) continue;
      parsed.push({
        name: row[0],
        required: row[1].toLowerCase(),
        command: row[2],
        result: row[3].toUpperCase(),
        evidence: row[4],
      });
    }
    return parsed;
  }

  function parseAcceptanceEvidence(runState) {
    const rows = parseTable(runState, ["Criterion ID", "Result", "Evidence"]);
    const result = {};
    for (const row of rows) {
      if (row.length >= 3) result[row[0]] = [row[1].toUpperCase(), row[2]];
    }
    return result;
  }

  // Token usage is a bullet list under '## Token usage', not a table.
  const TOKEN_FIELDS = [
    "Provider/model",
    "Input tokens (prompt)",
    "Output tokens (completion)",
    "Total tokens",
    "Measurement source",
  ];

  function parseTokenUsage(runState) {
    const fields = {};
    let inSection = false;
    for (const line of runState.split("\n")) {
      if (/^##\s+token usage\s*$/i.test(line.trim())) {
        inSection = true;
        continue;
      }
      if (inSection && /^##\s/.test(line.trim())) break;
      if (!inSection) continue;
      const match = /^\s*-\s*(.+?):\s*(.*?)\s*$/.exec(line);
      if (match) fields[match[1].trim()] = match[2];
    }
    return fields;
  }

  function validateRunState(itemId, itemContent, options = {}) {
    const requireImplementation = options.requireImplementation ?? false;
    const requireDone = options.requireDone ?? false;
    const statePath = runFile(itemId);
    const state = requireFile(statePath, "run state");
    const rows = parseNodeRows(state);
    if (!rows.length) {
      throw new GHDLError(
        `${itemId}: run-state.md must contain one populated execution table`,
      );
    }

    const ids = rows.map((row) => row["Node ID"]);
    if (ids.some((nodeId) => !nodeId)) {
      throw new GHDLError(`${itemId}: execution node IDs must not be blank`);
    }
    if (new Set(ids).size !== ids.length) {
      throw new GHDLError(`${itemId}: execution node IDs are not unique`);
    }

    const byId = {};
    const dependencies = {};
    for (const row of rows) {
      const nodeId = row["Node ID"];
      if (!NODE_TYPES.includes(row.Type)) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} has unknown type ${pyRepr(row.Type)}`,
        );
      }
      for (const field of ["Goal", "Inputs", "Outputs", "Done when"]) {
        if (!row[field].trim())
          throw new GHDLError(`${itemId}: node ${nodeId} is missing ${field}`);
      }
      const deps = parseDependencyCell(row["Depends on"]);
      const unknown = deps.filter((dep) => !(dep in byId));
      if (unknown.length) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} has unknown dependencies ${unknown.join(", ")}`,
        );
      }
      if (deps.includes(nodeId) || new Set(deps).size !== deps.length) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} has a self or duplicate dependency`,
        );
      }
      byId[nodeId] = row;
      dependencies[nodeId] = deps;
    }

    const visiting = new Set();
    const visited = new Set();
    function visitNode(nodeId) {
      if (visiting.has(nodeId))
        throw new GHDLError(
          `${itemId}: execution plan contains a cycle at ${nodeId}`,
        );
      if (visited.has(nodeId)) return;
      visiting.add(nodeId);
      for (const dependency of dependencies[nodeId]) visitNode(dependency);
      visiting.delete(nodeId);
      visited.add(nodeId);
    }
    for (const nodeId of ids) visitNode(nodeId);

    const requiredTypes = new Set(["inspect", "implement", "verify", "review"]);
    const missingTypes = [...requiredTypes].filter(
      (type) => !rows.some((row) => row.Type === type),
    );
    if (missingTypes.length) {
      throw new GHDLError(
        `${itemId}: execution plan is missing node types: ${missingTypes.sort().join(", ")}`,
      );
    }

    for (const row of rows) {
      const nodeId = row["Node ID"];
      const status = row.Status.toUpperCase();
      if (!NODE_STATUSES.includes(status)) {
        throw new GHDLError(
          `${itemId}: invalid status ${pyRepr(row.Status)} for node ${nodeId}`,
        );
      }
      let attempts;
      try {
        attempts = Number.parseInt(row.Attempts, 10);
        if (!/^-?\d+$/.test(String(row.Attempts).trim()))
          throw new Error("not an integer");
      } catch {
        throw new GHDLError(
          `${itemId}: attempts for node ${nodeId} must be an integer`,
        );
      }
      if (attempts < 0 || attempts > 3) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} has invalid attempts ${attempts}; maximum is 3`,
        );
      }
      if ((status === "RUNNING" || status === "PASS") && attempts < 1) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} must record an attempt before RUNNING/PASS`,
        );
      }
      if (status === "PASS" && !row.Evidence.trim()) {
        throw new GHDLError(
          `${itemId}: node ${nodeId} cannot be PASS without evidence`,
        );
      }
      if (["READY", "RUNNING", "PASS"].includes(status)) {
        const unmet = dependencies[nodeId].filter(
          (dep) => byId[dep].Status.toUpperCase() !== "PASS",
        );
        if (unmet.length) {
          throw new GHDLError(
            `${itemId}: node ${nodeId} is ${status} before dependencies PASS: ${unmet.join(", ")}`,
          );
        }
      }
    }

    if (requireImplementation) {
      const unfinished = rows
        .filter(
          (row) =>
            ["inspect", "design", "implement", "human_gate"].includes(
              row.Type,
            ) &&
            (row.Status.toUpperCase() !== "PASS" || !row.Evidence.trim()),
        )
        .map((row) => row["Node ID"]);
      if (unfinished.length) {
        throw new GHDLError(
          `${itemId}: implementation nodes must be PASS with evidence before VERIFY: ${unfinished.join(", ")}`,
        );
      }
    }

    if (requireDone) {
      const unfinished = rows
        .filter(
          (row) => row.Status.toUpperCase() !== "PASS" || !row.Evidence.trim(),
        )
        .map((row) => row["Node ID"]);
      if (unfinished.length) {
        throw new GHDLError(
          `${itemId}: all execution nodes must be PASS with evidence before DONE: ${unfinished.join(", ")}`,
        );
      }

      const criteria = parseAcceptance(itemContent);
      if (!criteria.length) {
        throw new GHDLError(
          `${itemId}: work item has no non-empty acceptance criteria`,
        );
      }
      if (
        new Set(criteria.map(([criterionId]) => criterionId)).size !==
        criteria.length
      ) {
        throw new GHDLError(
          `${itemId}: acceptance criterion IDs must be unique`,
        );
      }
      const evidenceById = parseAcceptanceEvidence(state);
      for (const [criterionId] of criteria) {
        const entry = evidenceById[criterionId] ?? ["MISSING", ""];
        if (entry[0] !== "PASS" || !entry[1].trim()) {
          throw new GHDLError(
            `${itemId}: ${criterionId} needs PASS acceptance evidence in run-state.md`,
          );
        }
      }

      const checks = parseVerificationRows(state);
      if (!checks.length)
        throw new GHDLError(`${itemId}: run-state has no verification checks`);
      for (const check of checks) {
        const name = check.name || "(unnamed)";
        const required = check.required;
        const result = check.result;
        if (!["yes", "no", "assess"].includes(required)) {
          throw new GHDLError(
            `${itemId}: check '${name}' Required? must be Yes, No, or Assess`,
          );
        }
        if (!["PASS", "N/A"].includes(result)) {
          throw new GHDLError(
            `${itemId}: check '${name}' must be PASS or N/A before DONE`,
          );
        }
        if (required === "yes" && result !== "PASS") {
          throw new GHDLError(
            `${itemId}: required check '${name}' must be PASS`,
          );
        }
        if (!check.command.trim() || !check.evidence.trim()) {
          throw new GHDLError(
            `${itemId}: check '${name}' needs an exact command/procedure and evidence or N/A reason`,
          );
        }
      }

      const tokens = parseTokenUsage(state);
      for (const field of TOKEN_FIELDS) {
        if (!(field in tokens)) {
          throw new GHDLError(
            `${itemId}: run-state.md is missing the '## Token usage' section or its '${field}' field`,
          );
        }
        const value = tokens[field].trim();
        if (!value || value.toUpperCase() === "PENDING") {
          throw new GHDLError(
            `${itemId}: token usage field '${field}' must be completed before DONE (record actual counts or UNAVAILABLE with a reason)`,
          );
        }
      }
      const countFields = TOKEN_FIELDS.slice(1, 4);
      let unavailable = false;
      for (const field of countFields) {
        const value = tokens[field].trim();
        if (value.toUpperCase() === "UNAVAILABLE") {
          unavailable = true;
          continue;
        }
        if (!/^\d+$/.test(value)) {
          throw new GHDLError(
            `${itemId}: token usage field '${field}' must be a non-negative integer or UNAVAILABLE`,
          );
        }
      }
      if (unavailable) {
        const source = tokens["Measurement source"].trim();
        if (!/unavailable/i.test(source)) {
          throw new GHDLError(
            `${itemId}: token usage is UNAVAILABLE, so Measurement source must say UNAVAILABLE with the reason`,
          );
        }
      } else {
        const [inputTokens, outputTokens, totalTokens] = countFields.map(
          (field) => Number.parseInt(tokens[field].trim(), 10),
        );
        if (totalTokens !== inputTokens + outputTokens) {
          throw new GHDLError(
            `${itemId}: token usage total ${totalTokens} must equal input ${inputTokens} + output ${outputTokens}`,
          );
        }
      }
    }
  }

  function validateItems(items, checkBoard = true) {
    const errors = [];
    try {
      validateDependencyGraph(items);
    } catch (err) {
      if (err instanceof GHDLError) errors.push(err.message);
      else throw err;
    }

    const activeByWorktree = new Map();
    for (const [itemId, record] of items) {
      const metadata = record.metadata;
      if (path.basename(path.dirname(record.path)) !== itemId) {
        errors.push(
          `${relative(record.path)}: directory must match metadata ID ${itemId}`,
        );
      }
      if (!ID_RE.test(itemId)) errors.push(`${itemId}: invalid GHDL item ID`);
      for (const field of [
        "title",
        "type",
        "priority",
        "status",
        "created",
        "updated",
        "depends_on",
      ]) {
        if (!(field in metadata))
          errors.push(`${itemId}: missing metadata field '${field}'`);
      }
      const title = metadata.title;
      if (typeof title !== "string" || !title.trim()) {
        errors.push(`${itemId}: title must be a non-empty string`);
      } else {
        const headingLine = record.content
          .split("\n")
          .find((line) => line.startsWith("# "));
        const heading =
          headingLine === undefined ? null : headingLine.slice(2).trim();
        if (heading !== title)
          errors.push(
            `${itemId}: first Markdown heading must match metadata title`,
          );
      }
      if (!ITEM_TYPES.includes(metadata.type)) {
        errors.push(`${itemId}: invalid type ${pyRepr(metadata.type)}`);
      }
      if (!PRIORITIES.includes(metadata.priority)) {
        errors.push(`${itemId}: invalid priority ${pyRepr(metadata.priority)}`);
      }

      const status = metadata.status;
      if (!STATUSES.includes(status))
        errors.push(`${itemId}: invalid status ${pyRepr(status)}`);
      if (ACTIVE_STATUSES.includes(status)) {
        const worktree = metadata.worktree;
        if (typeof worktree !== "string" || !worktree.trim()) {
          errors.push(
            `${itemId}: active items must record their worktree/branch`,
          );
        } else {
          activeByWorktree.set(
            worktree,
            (activeByWorktree.get(worktree) ?? 0) + 1,
          );
        }
      }

      if (["READY", "IN_PROGRESS", "VERIFY", "DONE"].includes(status)) {
        const criteria = parseAcceptance(record.content);
        if (!criteria.length) {
          errors.push(
            `${itemId}: READY-or-later items need at least one non-empty AC-N criterion`,
          );
        } else if (
          new Set(criteria.map(([criterionId]) => criterionId)).size !==
          criteria.length
        ) {
          errors.push(`${itemId}: acceptance criterion IDs must be unique`);
        }
        try {
          for (const dependency of itemDependencies(metadata)) {
            const depStatus = dependencyStatus(dependency, items);
            if (depStatus !== "DONE") {
              errors.push(
                `${itemId}: dependency ${dependency} is not DONE (status: ${depStatus ?? "UNKNOWN"})`,
              );
            }
          }
        } catch (err) {
          if (err instanceof GHDLError) errors.push(err.message);
          else throw err;
        }
      }

      if (["IN_PROGRESS", "VERIFY", "DONE"].includes(status)) {
        try {
          validateRunState(itemId, record.content, {
            requireImplementation: ["VERIFY", "DONE"].includes(status),
            requireDone: status === "DONE",
          });
        } catch (err) {
          if (err instanceof GHDLError) errors.push(err.message);
          else throw err;
        }
      }
    }

    for (const [worktree, activeCount] of activeByWorktree) {
      if (activeCount > WIP_LIMIT) {
        errors.push(
          `WIP limit exceeded in worktree '${worktree}': ${activeCount} active items; limit is ${WIP_LIMIT}`,
        );
      }
    }

    if (checkBoard) {
      const expected = boardText(items);
      if (!fs.existsSync(BOARD_FILE)) {
        errors.push("ghdl/BOARD.md is missing; run 'ghdl board'");
      } else if (fs.readFileSync(BOARD_FILE, "utf8") !== expected) {
        errors.push("ghdl/BOARD.md is stale; run 'ghdl board'");
      }
    }
    if (!fs.existsSync(ARCHIVE_INDEX)) {
      errors.push("ghdl/archive/INDEX.md is missing; run 'ghdl init'");
    }
    return errors;
  }

  function copyTemplate(templateName, destination, replacements = {}) {
    const source = path.join(TEMPLATES_D, templateName);
    if (!fs.existsSync(source))
      throw new GHDLError(`Missing template: ${relative(source)}`);
    if (fs.existsSync(destination)) return false;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    // Normalize line endings so generated files are LF regardless of platform.
    let content = fs.readFileSync(source, "utf8").replace(/\r\n/g, "\n");
    for (const [key, value] of Object.entries(replacements)) {
      content = content.split(`{{${key}}}`).join(value);
    }
    atomicWriteText(destination, content);
    return true;
  }

  function parseArchiveIndex(content) {
    const entries = {};
    for (const [lineNumber, rawLine] of content.split("\n").entries()) {
      const line = rawLine.trim();
      if (!line) continue;
      const match = INDEX_LINE_RE.exec(line);
      if (!match)
        throw new GHDLError(
          `Invalid archive INDEX.md entry on line ${lineNumber + 1}: '${line}'`,
        );
      const itemId = match[1];
      const title = match[2].trim();
      if (itemId in entries && entries[itemId] !== title) {
        throw new GHDLError(`Duplicate archive INDEX.md entry for ${itemId}`);
      }
      entries[itemId] = title;
    }
    return entries;
  }

  function archiveIndexText(entries) {
    return Object.keys(entries)
      .sort()
      .map((itemId) => `${itemId} ${entries[itemId]}\n`)
      .join("");
  }

  // ---------------------------------------------------------------- commands

  function init() {
    fs.mkdirSync(GH_D, { recursive: true });
    fs.mkdirSync(ITEMS_D, { recursive: true });
    fs.mkdirSync(ARCHIVE_D, { recursive: true });
    const created = copyTemplate("product.md", path.join(GH_D, "PRODUCT.md"));
    if (!fs.existsSync(ARCHIVE_INDEX)) atomicWriteText(ARCHIVE_INDEX, "");
    // Copy the process instruction from the package distribution only when missing.
    let agentsState;
    const agentsDestination = path.join(ROOT, "AGENTS.md");
    if (fs.existsSync(agentsDestination)) {
      agentsState = "preserved";
    } else {
      const agentsSource = path.join(PACKAGE_DIR, "AGENTS.md");
      if (!fs.existsSync(agentsSource))
        throw new GHDLError("GHDL package is missing AGENTS.md");
      fs.copyFileSync(agentsSource, agentsDestination);
      agentsState = "copied";
    }
    const items = loadItems();
    refreshBoard(items);
    console.log("GHDL project structure ready at ghdl/.");
    console.log(
      `Product context: ${created ? "created from template" : "preserved"}`,
    );
    console.log(`AGENTS.md: ${agentsState}`);
    console.log(`Work items found: ${items.size}`);
  }

  function newItem(args) {
    const title = args.title.trim();
    if (!title || title.includes("\n") || title.includes("\r")) {
      throw new GHDLError("--title must be a non-empty single line");
    }
    if (!fs.existsSync(GH_D))
      throw new GHDLError("ghdl/ does not exist; run 'ghdl init' first");
    const items = loadItems();
    const parent = args.parent ?? null;
    const deps = args.dependsOn
      ? args.dependsOn
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean)
      : [];
    for (const ref of [...(parent ? [parent] : []), ...deps]) {
      if (!items.has(ref))
        throw new GHDLError(`Unknown active parent/dependency item: ${ref}`);
    }
    if (new Set(deps).size !== deps.length)
      throw new GHDLError("--depends-on contains duplicate item IDs");

    const isTaken = (candidate) =>
      items.has(candidate) ||
      fs.existsSync(path.join(ITEMS_D, candidate)) ||
      fs.existsSync(path.join(ARCHIVE_D, candidate));

    const base = `GHDL-${today().replaceAll("-", "")}-${timeStamp()}`;
    let itemId;
    if (args.idSuffix === undefined || args.idSuffix === null) {
      itemId = base;
      let counter = 0;
      while (isTaken(itemId)) {
        counter += 1;
        itemId = `${base}-${counter}`;
      }
    } else {
      if (!(args.idSuffix >= 1 && args.idSuffix <= 99)) {
        throw new GHDLError("--id-suffix must be an integer from 1 to 99");
      }
      itemId = `${base}-${args.idSuffix}`;
      if (isTaken(itemId))
        throw new GHDLError(
          `ID ${itemId} already exists; choose a different --id-suffix`,
        );
    }

    const metadata = {
      id: itemId,
      title,
      type: args.type,
      priority: args.priority,
      status: "BACKLOG",
      parent,
      depends_on: deps,
      owner: null,
      worktree: null,
      blocked_reason: null,
      resume_status: null,
      cancel_reason: null,
      created: today(),
      updated: today(),
    };
    const template = requireFile(
      path.join(TEMPLATES_D, "task.md"),
      "task template",
    );
    if (!template.includes("{{METADATA}}") || !template.includes("{{TITLE}}")) {
      throw new GHDLError(
        "task.md template must contain {{METADATA}} and {{TITLE}}",
      );
    }
    const content = template
      .split("{{METADATA}}")
      .join(JSON.stringify(metadata, null, 2))
      .split("{{TITLE}}")
      .join(title);
    const destinationDir = path.join(ITEMS_D, itemId);
    fs.mkdirSync(destinationDir, { recursive: false });
    atomicWriteText(path.join(destinationDir, "task.md"), content);
    refreshBoard();
    console.log(`Created ${itemId}: ${title}`);
    console.log(
      `Edit ${relative(path.join(destinationDir, "task.md"))} and define measurable acceptance criteria before moving it to READY.`,
    );
  }

  function ensureDependenciesDone(metadata, items) {
    const pending = itemDependencies(metadata).filter(
      (dep) => dependencyStatus(dep, items) !== "DONE",
    );
    if (pending.length)
      throw new GHDLError(
        `Dependencies must be DONE first: ${pending.join(", ")}`,
      );
  }

  function ensureReadyContent(content) {
    if (!parseAcceptance(content).length) {
      throw new GHDLError(
        "Add at least one non-empty acceptance criterion (for example '- AC-1: ...') before READY",
      );
    }
  }

  function createRunArtifacts(itemId) {
    const statePath = runFile(itemId);
    if (fs.existsSync(statePath)) {
      console.log(`Preserved existing run state for ${itemId}`);
      return;
    }
    fs.mkdirSync(path.join(ITEMS_D, itemId), { recursive: true });
    copyTemplate("run-state.md", statePath, { ITEM_ID: itemId, DATE: today() });
    console.log(`Created execution state in ${relative(statePath)}`);
  }

  function transition(args) {
    const items = loadItems();
    if (!items.has(args.itemId))
      throw new GHDLError(`Unknown item ID: ${args.itemId}`);
    const record = items.get(args.itemId);
    const metadata = record.metadata;
    const content = record.content;
    const current = metadata.status;
    const target = args.status;
    if (!(current in ALLOWED_TRANSITIONS)) {
      throw new GHDLError(
        `${args.itemId} has invalid current status ${pyRepr(current)}`,
      );
    }
    if (!ALLOWED_TRANSITIONS[current].includes(target)) {
      throw new GHDLError(
        `Illegal transition ${current} -> ${target} for ${args.itemId}`,
      );
    }
    const originalMetadata = { ...metadata };
    const reason = (args.reason ?? "").trim();

    if ((target === "BLOCKED" || target === "CANCELLED") && !reason) {
      throw new GHDLError(
        `A non-empty --reason is required when moving an item to ${target}`,
      );
    }
    if (current === "BLOCKED" && target !== "CANCELLED" && !reason) {
      throw new GHDLError(
        "A non-empty --reason explaining blocker resolution is required",
      );
    }
    if (target === "READY") {
      ensureReadyContent(content);
      ensureDependenciesDone(metadata, items);
    }
    if (target === "IN_PROGRESS") {
      ensureReadyContent(content);
      ensureDependenciesDone(metadata, items);
      const worktreeKey = currentWorktreeKey(args.worktree);
      const activeOthers = [];
      for (const [otherId, other] of items) {
        if (
          otherId !== args.itemId &&
          ACTIVE_STATUSES.includes(other.metadata.status) &&
          other.metadata.worktree === worktreeKey
        ) {
          activeOthers.push(otherId);
        }
      }
      if (activeOthers.length) {
        throw new GHDLError(
          `WIP limit is ${WIP_LIMIT} in worktree '${worktreeKey}'. Active item(s): ${activeOthers.join(", ")}`,
        );
      }
      if (current === "BLOCKED" && metadata.resume_status !== "IN_PROGRESS") {
        throw new GHDLError(
          `Blocked item must resume to its recorded state: ${pyRepr(metadata.resume_status)}`,
        );
      }
      createRunArtifacts(args.itemId);
    }
    if (current === "BLOCKED" && target !== "CANCELLED") {
      const expected = metadata.resume_status;
      if (target !== expected) {
        throw new GHDLError(
          `Blocked item must return to its recorded previous state: ${pyRepr(expected)}`,
        );
      }
      metadata.blocked_reason = null;
      metadata.resume_status = null;
    } else if (target === "BLOCKED") {
      metadata.resume_status = current;
      metadata.blocked_reason = reason;
    } else if (target === "CANCELLED") {
      metadata.cancel_reason = reason;
    }

    if (target === "VERIFY")
      validateRunState(args.itemId, content, { requireImplementation: true });
    if (target === "DONE")
      validateRunState(args.itemId, content, {
        requireImplementation: true,
        requireDone: true,
      });

    metadata.status = target;
    metadata.updated = today();
    if (ACTIVE_STATUSES.includes(target))
      metadata.worktree = currentWorktreeKey(args.worktree);
    if (target === "IN_PROGRESS" && !metadata.owner) metadata.owner = "agent";
    writeMetadata(record.path, metadata, content);
    refreshBoard();
    const updatedItems = loadItems();
    const errors = validateItems(updatedItems, true);
    if (errors.length) {
      writeMetadata(record.path, originalMetadata, content);
      refreshBoard();
      throw new GHDLError(
        "Transition validation failed; item status was restored.\n- " +
          errors.join("\n- "),
      );
    }
    console.log(`${args.itemId}: ${current} -> ${target}`);
    if (reason) console.log(`Reason: ${reason}`);
  }

  // Eligible iff every incoming/outgoing depends_on relationship connects only
  // to DONE/CANCELLED items; the candidate's own status is not a condition.
  function archiveBlockers(itemId, metadata, items) {
    const blockers = [];
    for (const dependencyId of itemDependencies(metadata)) {
      const depStatus = dependencyStatus(dependencyId, items);
      if (!TERMINAL_STATUSES.includes(depStatus)) {
        blockers.push(
          `depends on ${dependencyId} (status: ${depStatus ?? "UNKNOWN"})`,
        );
      }
    }
    for (const [otherId, other] of items) {
      if (
        otherId !== itemId &&
        itemDependencies(other.metadata).includes(itemId) &&
        !TERMINAL_STATUSES.includes(other.metadata.status)
      ) {
        blockers.push(
          `required by ${otherId} (status: ${other.metadata.status ?? "UNKNOWN"})`,
        );
      }
    }
    return blockers;
  }

  function archive() {
    const items = loadItems();
    const eligible = new Map();
    const skipped = new Map();
    for (const [itemId, record] of [...items.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      const blockers = archiveBlockers(itemId, record.metadata, items);
      if (blockers.length) skipped.set(itemId, blockers);
      else eligible.set(itemId, record);
    }
    if (!eligible.size) console.log("No tasks eligible for archiving.");

    const originalIndex = fs.existsSync(ARCHIVE_INDEX)
      ? fs.readFileSync(ARCHIVE_INDEX, "utf8")
      : "";
    const indexEntries = parseArchiveIndex(originalIndex);

    // Validate every move and index update before changing project files.
    const moves = [];
    for (const [itemId, record] of eligible) {
      const source = path.join(ITEMS_D, itemId);
      const destination = path.join(ARCHIVE_D, itemId);
      if (fs.existsSync(destination))
        throw new GHDLError(
          `Archive destination already exists: ${relative(destination)}`,
        );
      const title = record.metadata.title;
      if (typeof title !== "string" || !title.trim()) {
        throw new GHDLError(
          `${itemId} has no valid title; cannot update archive INDEX.md`,
        );
      }
      moves.push([source, destination]);
      indexEntries[itemId] = title.split(/\s+/).join(" ");
    }

    const moved = [];
    try {
      fs.mkdirSync(ARCHIVE_D, { recursive: true });
      for (const [source, destination] of moves) {
        fs.renameSync(source, destination);
        moved.push([source, destination]);
      }
      atomicWriteText(ARCHIVE_INDEX, archiveIndexText(indexEntries));
      refreshBoard(loadItems());
    } catch (err) {
      for (const [source, destination] of [...moved].reverse()) {
        if (fs.existsSync(destination) && !fs.existsSync(source)) {
          fs.mkdirSync(path.dirname(source), { recursive: true });
          fs.renameSync(destination, source);
        }
      }
      atomicWriteText(ARCHIVE_INDEX, originalIndex);
      try {
        refreshBoard(loadItems());
      } catch {}
      throw err;
    }

    for (const [itemId, record] of [...eligible.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      console.log(
        `ARCHIVED ${itemId} — ${record.metadata.title ?? "(untitled)"}`,
      );
    }
    for (const [itemId, reasons] of [...skipped.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      console.log(`SKIPPED ${itemId} — ${reasons.join("; ")}`);
    }
    console.log(`Archived: ${eligible.size} | Skipped: ${skipped.size}`);
  }

  function restore(args) {
    const itemId = args.itemId;
    const source = path.join(ARCHIVE_D, itemId);
    const destination = path.join(ITEMS_D, itemId);
    if (!fs.existsSync(path.join(source, "task.md")))
      throw new GHDLError(`Archived task not found: ${itemId}`);
    if (fs.existsSync(destination))
      throw new GHDLError(`Active task already exists: ${itemId}`);
    const metadata = readMetadata(path.join(source, "task.md"))[0];
    if (metadata.id !== itemId) {
      throw new GHDLError(
        `Archived task directory and metadata ID do not match for ${itemId}`,
      );
    }
    const originalIndex = fs.existsSync(ARCHIVE_INDEX)
      ? fs.readFileSync(ARCHIVE_INDEX, "utf8")
      : "";
    const entries = parseArchiveIndex(originalIndex);
    delete entries[itemId];
    let moved = false;
    try {
      fs.mkdirSync(ITEMS_D, { recursive: true });
      fs.renameSync(source, destination);
      moved = true;
      atomicWriteText(ARCHIVE_INDEX, archiveIndexText(entries));
      refreshBoard();
    } catch (err) {
      if (moved && fs.existsSync(destination) && !fs.existsSync(source)) {
        fs.renameSync(destination, source);
      }
      atomicWriteText(ARCHIVE_INDEX, originalIndex);
      throw err;
    }
    console.log(`RESTORED ${itemId} — ${metadata.title ?? "(untitled)"}`);
  }

  function board() {
    const items = loadItems();
    refreshBoard(items);
    console.log(`Regenerated ghdl/BOARD.md (${items.size} work items).`);
  }

  function validate() {
    const items = loadItems();
    const errors = validateItems(items, true);
    if (errors.length) {
      console.error("GHDL validation FAILED:");
      for (const error of errors) console.error("- " + error);
      throw new GHDLError(`${errors.length} validation error(s)`);
    }
    console.log("GHDL validation PASS");
    const active = new Map();
    for (const record of items.values()) {
      if (ACTIVE_STATUSES.includes(record.metadata.status)) {
        const key = record.metadata.worktree ?? "(missing)";
        active.set(key, (active.get(key) ?? 0) + 1);
      }
    }
    console.log(`Work items: ${items.size} | Active worktrees: ${active.size}`);
    for (const [key, count] of [...active.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      console.log(`- ${key}: ${count} / ${WIP_LIMIT}`);
    }
  }

  function next() {
    const items = loadItems();
    const errors = validateItems(items, true);
    if (errors.length) {
      throw new GHDLError(
        "Project state is invalid; run validate and fix errors before pulling work:\n- " +
          errors.join("\n- "),
      );
    }
    const candidates = [];
    for (const record of items.values()) {
      if (
        record.metadata.status === "READY" &&
        itemDependencies(record.metadata).every(
          (dep) => dependencyStatus(dep, items) === "DONE",
        )
      ) {
        candidates.push(record);
      }
    }
    candidates.sort((a, b) => {
      const diff =
        PRIORITIES.indexOf(a.metadata.priority) -
        PRIORITIES.indexOf(b.metadata.priority);
      if (diff !== 0) return diff;
      return a.metadata.id < b.metadata.id
        ? -1
        : a.metadata.id > b.metadata.id
          ? 1
          : 0;
    });
    const currentKey = currentWorktreeKey();
    const activeHere = [];
    for (const [itemId, record] of items) {
      if (
        ACTIVE_STATUSES.includes(record.metadata.status) &&
        record.metadata.worktree === currentKey
      ) {
        activeHere.push(itemId);
      }
    }
    if (activeHere.length) {
      console.log(
        `WIP slot in worktree '${currentKey}' is occupied by ${activeHere.join(", ")}.`,
      );
      return;
    }
    if (!candidates.length) {
      console.log(
        "No READY items available. Refine the next useful BACKLOG item or resolve blockers.",
      );
      return;
    }
    console.log("READY items (priority order):");
    for (const record of candidates) {
      console.log(
        `- ${record.metadata.id} [${record.metadata.priority}] ${record.metadata.title} (${relative(record.path)})`,
      );
    }
  }

  // ---------------------------------------------------------------- CLI

  const COMMAND_SPECS = {
    init: {
      summary: "initialize project files from templates",
      positionals: [],
      flags: {},
    },
    new: {
      summary: "create a BACKLOG work item",
      positionals: [],
      flags: {
        "--title": { required: true },
        "--type": { choices: ITEM_TYPES, default: "feature" },
        "--priority": { choices: PRIORITIES, default: "P2" },
        "--parent": {},
        "--depends-on": {},
        "--id-suffix": { int: true },
      },
    },
    transition: {
      summary: "perform a guarded work-item transition",
      positionals: [{ name: "item_id" }, { name: "status", choices: STATUSES }],
      flags: { "--reason": {}, "--worktree": {} },
    },
    archive: {
      summary: "archive items with terminal dependency relationships",
      positionals: [],
      flags: {},
    },
    restore: {
      summary: "restore one archived item by ID",
      positionals: [{ name: "item_id" }],
      flags: {},
    },
    board: {
      summary: "regenerate the Kanban board",
      positionals: [],
      flags: {},
    },
    validate: {
      summary:
        "validate metadata, dependencies, execution, evidence, and board",
      positionals: [],
      flags: {},
    },
    next: {
      summary: "list READY items whose dependencies are DONE",
      positionals: [],
      flags: {},
    },
  };

  function usage() {
    const lines = [
      "usage: ghdl <command> [options]",
      "",
      "GHDL project-state helper",
      "",
      "commands:",
    ];
    for (const [name, spec] of Object.entries(COMMAND_SPECS)) {
      lines.push(`  ${name.padEnd(12)}${spec.summary}`);
    }
    lines.push("", "Run 'ghdl <command> --help' for command options.");
    return lines.join("\n");
  }

  function parseCli(spec, argv) {
    const flags = {};
    const positionals = [];
    for (let i = 0; i < argv.length; i++) {
      const token = argv[i];
      if (token === "--help" || token === "-h") return { help: true };
      if (token.startsWith("--")) {
        let name = token;
        let inline;
        const eq = token.indexOf("=");
        if (eq !== -1) {
          name = token.slice(0, eq);
          inline = token.slice(eq + 1);
        }
        const flagSpec = spec.flags[name];
        if (!flagSpec) throw new CliError(`unrecognized arguments: ${token}`);
        let value = inline;
        if (value === undefined) {
          i += 1;
          if (i >= argv.length)
            throw new CliError(`argument ${name}: expected one argument`);
          value = argv[i];
        }
        if (flagSpec.choices && !flagSpec.choices.includes(value)) {
          throw new CliError(
            `argument ${name}: invalid choice: '${value}' (choose from ${flagSpec.choices.join(", ")})`,
          );
        }
        if (flagSpec.int) {
          if (!/^-?\d+$/.test(value.trim()))
            throw new CliError(
              `argument ${name}: invalid int value: '${value}'`,
            );
          flags[name] = Number.parseInt(value, 10);
        } else {
          flags[name] = value;
        }
      } else {
        positionals.push(token);
      }
    }
    if (positionals.length > spec.positionals.length) {
      throw new CliError(
        `unrecognized arguments: ${positionals.slice(spec.positionals.length).join(" ")}`,
      );
    }
    for (let i = 0; i < spec.positionals.length; i++) {
      const positional = spec.positionals[i];
      if (i >= positionals.length)
        throw new CliError(
          `the following arguments are required: ${positional.name}`,
        );
      if (positional.choices && !positional.choices.includes(positionals[i])) {
        throw new CliError(
          `argument ${positional.name}: invalid choice: '${positionals[i]}' (choose from ${positional.choices.join(", ")})`,
        );
      }
    }
    for (const [name, flagSpec] of Object.entries(spec.flags)) {
      if (!(name in flags) && flagSpec.default !== undefined)
        flags[name] = flagSpec.default;
      if (flagSpec.required && !(name in flags))
        throw new CliError(`the following arguments are required: ${name}`);
    }
    return { help: false, positionals, flags };
  }

  function commandHelp(name, spec) {
    const lines = [
      `usage: ghdl ${name}${spec.positionals.map((p) => ` <${p.name}>`).join("")}`,
      "",
      spec.summary,
    ];
    if (spec.positionals.length) {
      lines.push("", "arguments:");
      for (const positional of spec.positionals) {
        lines.push(
          `  ${positional.name.padEnd(12)}${positional.choices ? `(choose from ${positional.choices.join(", ")})` : ""}`,
        );
      }
    }
    if (Object.keys(spec.flags).length) {
      lines.push("", "options:");
      for (const [flag, flagSpec] of Object.entries(spec.flags)) {
        const detail = [];
        if (flagSpec.required) detail.push("required");
        if (flagSpec.choices)
          detail.push(`choices: ${flagSpec.choices.join(", ")}`);
        lines.push(`  ${flag.padEnd(14)}${detail.join("; ")}`.trimEnd());
      }
    }
    return lines.join("\n");
  }

  function run(argv = []) {
    const command = argv[0];
    if (command === undefined || command === "--help" || command === "-h") {
      if (command === undefined) {
        console.error(usage());
        console.error("GHDL ERROR: a command is required");
        return 2;
      }
      console.log(usage());
      return 0;
    }
    let parsed;
    try {
      const spec = COMMAND_SPECS[command];
      if (!spec) {
        throw new CliError(
          `invalid choice: '${command}' (choose from ${Object.keys(COMMAND_SPECS).join(", ")})`,
        );
      }
      parsed = parseCli(spec, argv.slice(1));
    } catch (err) {
      if (!(err instanceof CliError)) throw err;
      console.error(`GHDL ERROR: ${err.message}`);
      return 2;
    }
    const spec = COMMAND_SPECS[command];
    if (parsed.help) {
      console.log(commandHelp(command, spec));
      return 0;
    }
    const dispatch = {
      init: () => init(),
      new: () =>
        newItem({
          title: parsed.flags["--title"],
          type: parsed.flags["--type"],
          priority: parsed.flags["--priority"],
          parent: parsed.flags["--parent"] ?? null,
          dependsOn: parsed.flags["--depends-on"],
          idSuffix: parsed.flags["--id-suffix"],
        }),
      transition: () =>
        transition({
          itemId: parsed.positionals[0],
          status: parsed.positionals[1],
          reason: parsed.flags["--reason"],
          worktree: parsed.flags["--worktree"],
        }),
      archive: () => archive(),
      restore: () => restore({ itemId: parsed.positionals[0] }),
      board: () => board(),
      validate: () => validate(),
      next: () => next(),
    };
    try {
      dispatch[command]();
      return 0;
    } catch (err) {
      if (err instanceof GHDLError || err instanceof CliError) {
        console.error(`GHDL ERROR: ${err.message}`);
      } else {
        console.error(`GHDL I/O ERROR: ${err.message}`);
      }
      return 2;
    }
  }

  return {
    ROOT,
    GH_D,
    ITEMS_D,
    ARCHIVE_D,
    ARCHIVE_INDEX,
    TEMPLATES_D,
    BOARD_FILE,
    init,
    newItem,
    transition,
    archive,
    restore,
    board,
    validate,
    next,
    run,
  };
}

// CLI entrypoint: runs only when this file is executed directly (not imported).
// Compare resolved real paths so symlinked installs (npm global/local bin
// links, pnpm store links) still match the module's own location.
function isDirectEntrypoint() {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  try {
    return (
      fs.realpathSync.native(argvPath) ===
      fs.realpathSync.native(fileURLToPath(import.meta.url))
    );
  } catch {
    return path.resolve(argvPath) === fileURLToPath(import.meta.url);
  }
}

if (isDirectEntrypoint()) {
  process.exitCode = createContext().run(process.argv.slice(2));
}
