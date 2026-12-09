/** Integration tests for the GHDL helper and single-table execution format.
 * Node port of the original 20-test suite; every command runs through the real CLI entrypoint. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, beforeEach, afterEach } from "node:test";

const SOURCE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const GHDL_JS = path.join(SOURCE_ROOT, "ghdl.js");

let temp;
let root;

function runGhdl(args, expected = 0) {
  const result = spawnSync(process.execPath, [GHDL_JS, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(
    result.status,
    expected,
    `command=${JSON.stringify(args)}\nstdout=${result.stdout}\nstderr=${result.stderr}`,
  );
  return {
    returncode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function init() {
  runGhdl(["init"]);
}

function itemDir(itemId, area = "items") {
  return path.join(root, "ghdl", area, itemId);
}

// Python's str.split(sep, 1) is a maxsplit; JS split() takes a limit — slice instead.
function createdId(stdout) {
  return stdout
    .slice(stdout.indexOf("Created ") + "Created ".length)
    .split(":")[0];
}

function newItem(title, ...extra) {
  const result = runGhdl(["new", "--title", title, ...extra]);
  const itemId = createdId(result.stdout);
  const taskPath = path.join(itemDir(itemId), "task.md");
  fs.writeFileSync(
    taskPath,
    fs
      .readFileSync(taskPath, "utf8")
      .replace(
        "- AC-1:",
        "- AC-1: The requested outcome is observable and testable.",
      ),
    "utf8",
  );
  runGhdl(["board"]);
  return [itemId, taskPath];
}

function readMetadata(taskPath) {
  const content = fs.readFileSync(taskPath, "utf8");
  const start =
    content.indexOf("<!-- GHDL_ITEM_BEGIN") + "<!-- GHDL_ITEM_BEGIN".length;
  const end = content.indexOf("GHDL_ITEM_END -->", start);
  return [JSON.parse(content.slice(start, end).trim()), content];
}

function writeMetadata(taskPath, metadata, content) {
  const start =
    content.indexOf("<!-- GHDL_ITEM_BEGIN") + "<!-- GHDL_ITEM_BEGIN".length;
  const end = content.indexOf("GHDL_ITEM_END -->", start);
  fs.writeFileSync(
    taskPath,
    content.slice(0, start) +
      "\n" +
      JSON.stringify(metadata, null, 2) +
      "\n" +
      content.slice(end),
    "utf8",
  );
}

function setItemStatus(itemId, status) {
  const taskPath = path.join(itemDir(itemId), "task.md");
  const [metadata, content] = readMetadata(taskPath);
  metadata.status = status;
  writeMetadata(taskPath, metadata, content);
}

// Mirrors the original suite's set_node: rewrites the state-table row and applies
// Evidence/Blocker substitutions through the same section regex (whose body ends at
// the first blank line after the '### <node>' heading).
function setNode(
  itemId,
  nodeId,
  status,
  attempts,
  evidence = "",
  blocker = "",
) {
  const filePath = path.join(itemDir(itemId), "run-state.md");
  const lines = fs.readFileSync(filePath, "utf8").split("\n");
  for (let index = 0; index < lines.length; index++) {
    const stripped = lines[index].trim();
    if (!stripped.startsWith("|")) continue;
    const cells = stripped
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((part) => part.trim());
    if (cells[0] === nodeId) {
      cells[3] = status;
      cells[4] = String(attempts);
      lines[index] = "| " + cells.join(" | ") + " |";
      break;
    }
  }
  let text = lines.join("\n");
  const blockRe = new RegExp(
    `(^###\\s+${nodeId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$\n)(.*?)(?=^(?:##|###)\\s|$)`,
    "m",
  );
  text = text.replace(blockRe, (match, header, body) => {
    if (evidence)
      body = body.replace(/^- Evidence:.*$/m, "- Evidence: " + evidence);
    if (blocker)
      body = body.replace(/^- Blocker:.*$/m, "- Blocker: " + blocker);
    return header + body;
  });
  fs.writeFileSync(filePath, text + "\n", "utf8");
}

function passImplementationNodes(itemId) {
  setNode(
    itemId,
    "DISCOVER",
    "PASS",
    1,
    "Inspected repository, git status, source, and tests",
  );
  setNode(
    itemId,
    "IMPLEMENT",
    "PASS",
    1,
    "Implemented scoped change and added regression test",
  );
}

function passAllNodes(itemId) {
  for (const [nodeId, evidence] of [
    ["DISCOVER", "Repository inspected"],
    ["IMPLEMENT", "Scoped implementation complete"],
    ["VERIFY", "Focused tests passed"],
    ["REVIEW", "Final diff reviewed"],
  ]) {
    setNode(itemId, nodeId, "PASS", 1, evidence);
  }
}

function claimAndVerify(itemId) {
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS"]);
  passImplementationNodes(itemId);
  runGhdl(["transition", itemId, "VERIFY"]);
}

// Rewrites '- <field>: ...' bullets in the '## Token usage' section.
function rewriteTokenFields(itemId, values) {
  const filePath = path.join(itemDir(itemId), "run-state.md");
  let lines = fs.readFileSync(filePath, "utf8").split("\n");
  for (const [field, value] of Object.entries(values)) {
    for (let index = 0; index < lines.length; index++) {
      if (lines[index].trim().startsWith(`- ${field}:`)) {
        lines[index] = `- ${field}: ${value}`;
        break;
      }
    }
  }
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}

function prepareDoneEvidence(itemId) {
  passAllNodes(itemId);
  const filePath = path.join(itemDir(itemId), "run-state.md");
  let lines = fs.readFileSync(filePath, "utf8").split("\n");

  function rewriteRow(key, newCells) {
    for (let index = 0; index < lines.length; index++) {
      const stripped = lines[index].trim();
      if (!stripped.startsWith("|")) continue;
      const cells = stripped
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((part) => part.trim());
      if (cells[0] === key) {
        lines[index] = "| " + newCells.join(" | ") + " |";
        return;
      }
    }
    assert.fail(`Row ${key} not found`);
  }

  rewriteRow("Focused tests", [
    "Focused tests",
    "Yes",
    "python -m unittest",
    "PASS",
    "focused tests passed, exit code 0",
  ]);
  rewriteRow("Broader tests", [
    "Broader tests",
    "Assess",
    "\u2014",
    "N/A",
    "No broader suite applies",
  ]);
  rewriteRow("Build / type-check / lint", [
    "Build / type-check / lint",
    "Assess",
    "\u2014",
    "N/A",
    "No build step in this project",
  ]);
  rewriteRow("Manual / integration checks", [
    "Manual / integration checks",
    "Assess",
    "\u2014",
    "N/A",
    "Automated coverage proves the criterion",
  ]);
  rewriteRow("AC-1", ["AC-1", "PASS", "Verified by focused integration test"]);

  function setTokenField(field, value) {
    for (let index = 0; index < lines.length; index++) {
      if (lines[index].trim() === `- ${field}: PENDING`) {
        lines[index] = `- ${field}: ${value}`;
        return;
      }
    }
    assert.fail(`Token field ${field} not found`);
  }

  setTokenField("Provider/model", "test-provider");
  setTokenField("Input tokens (prompt)", "1200");
  setTokenField("Output tokens (completion)", "300");
  setTokenField("Total tokens", "1500");
  setTokenField("Measurement source", "provider API usage metadata");

  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}

// Each test gets a fresh project root, mirroring the original suite's setUp/tearDown.
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "ghdl-test-"));
  root = temp;
});

afterEach(() => {
  if (temp) {
    fs.rmSync(temp, { recursive: true, force: true });
    temp = null;
  }
});

test("init creates structure and preserves existing product", () => {
  const product = path.join(root, "ghdl", "PRODUCT.md");
  fs.mkdirSync(path.dirname(product), { recursive: true });
  fs.writeFileSync(product, "user-owned product context\n", "utf8");
  init();
  assert.equal(
    fs.readFileSync(product, "utf8"),
    "user-owned product context\n",
  );
  assert.ok(fs.existsSync(path.join(root, "ghdl", "BOARD.md")));
  assert.ok(fs.existsSync(path.join(root, "ghdl", "archive", "INDEX.md")));
});

test("adoption changes no framework file", () => {
  // The package distribution (templates + AGENTS.md) must stay read-only during init.
  const templatesDir = path.join(SOURCE_ROOT, "templates");
  const before = {};
  for (const name of fs.readdirSync(templatesDir)) {
    before[name] = fs.readFileSync(path.join(templatesDir, name));
  }
  const agentsBefore = fs.readFileSync(path.join(SOURCE_ROOT, "AGENTS.md"));
  init();
  for (const [name, bytes] of Object.entries(before)) {
    assert.ok(
      fs.readFileSync(path.join(templatesDir, name)).equals(bytes),
      `template ${name} changed`,
    );
  }
  assert.ok(
    fs.readFileSync(path.join(SOURCE_ROOT, "AGENTS.md")).equals(agentsBefore),
  );
  // A fresh adoption leaves exactly the process instruction and writable state.
  assert.deepEqual(
    new Set(fs.readdirSync(root)),
    new Set(["AGENTS.md", "ghdl"]),
  );
});

test("CLI entrypoint runs as a script", () => {
  const result = spawnSync(process.execPath, [GHDL_JS, "init"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(path.join(root, "ghdl", "BOARD.md")));
});

test("new item has only its task contract", () => {
  init();
  const [itemId] = newItem("An item");
  const dir = itemDir(itemId);
  assert.ok(fs.existsSync(path.join(dir, "task.md")));
  assert.deepEqual(new Set(fs.readdirSync(dir)), new Set(["task.md"]));
  const boardText = fs.readFileSync(
    path.join(root, "ghdl", "BOARD.md"),
    "utf8",
  );
  assert.ok(boardText.includes(`[${itemId}](items/${itemId}/task.md)`));
});

test("timestamp ID and collision suffix", () => {
  init();
  const [itemA] = newItem("First");
  const [itemB] = newItem("Second");
  const timestampRe = /^GHDL-\d{8}-\d{2}_\d{2}_\d{2}(?:-\d+)?$/;
  assert.match(itemA, timestampRe);
  assert.match(itemB, timestampRe);
  assert.notEqual(itemA, itemB);
});

test("explicit ID suffix", () => {
  init();
  const result = runGhdl(["new", "--title", "Suffixed", "--id-suffix", "7"]);
  assert.ok(createdId(result.stdout).endsWith("-7"));
});

test("READY requires acceptance criteria", () => {
  init();
  const result = runGhdl(["new", "--title", "No criteria"]);
  runGhdl(["transition", createdId(result.stdout), "READY"], 2);
});

test("item dependencies must be DONE before READY", () => {
  init();
  const [first] = newItem("Prerequisite");
  const [second] = newItem("Dependent", "--depends-on", first);
  runGhdl(["transition", first, "READY"]);
  runGhdl(["transition", second, "READY"], 2);
});

test("claim adds single execution state", () => {
  init();
  const [itemId] = newItem("Run state");
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS", "--worktree", "agent-a"]);
  assert.deepEqual(
    new Set(fs.readdirSync(itemDir(itemId))),
    new Set(["task.md", "run-state.md"]),
  );
});

test("WIP limit is per worktree", () => {
  init();
  const [first] = newItem("First");
  const [second] = newItem("Second");
  runGhdl(["transition", first, "READY"]);
  runGhdl(["transition", second, "READY"]);
  runGhdl(["transition", first, "IN_PROGRESS", "--worktree", "agent-a"]);
  runGhdl(["transition", second, "IN_PROGRESS", "--worktree", "agent-a"], 2);
  runGhdl(["transition", second, "IN_PROGRESS", "--worktree", "agent-b"]);
  runGhdl(["validate"]);
});

test("node cannot pass before dependency", () => {
  init();
  const [itemId] = newItem("DAG dependency guard");
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS"]);
  setNode(itemId, "IMPLEMENT", "PASS", 1, "premature evidence");
  runGhdl(["validate"], 2);
});

test("duplicate node IDs are rejected", () => {
  init();
  const [itemId] = newItem("Duplicate nodes");
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS"]);
  const filePath = path.join(itemDir(itemId), "run-state.md");
  let text = fs.readFileSync(filePath, "utf8");
  const line = text
    .split("\n")
    .find(
      (l) =>
        l.trim().startsWith("|") &&
        l.trim().replace(/^\|/, "").split("|")[0].trim() === "DISCOVER",
    );
  fs.writeFileSync(filePath, text.replace(line, line + "\n" + line), "utf8");
  runGhdl(["validate"], 2);
});

test("implementation transition requires inspect and implement evidence", () => {
  init();
  const [itemId] = newItem("Implementation gate");
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS"]);
  runGhdl(["transition", itemId, "VERIFY"], 2);
  passImplementationNodes(itemId);
  runGhdl(["transition", itemId, "VERIFY"]);
});

test("DONE requires all nodes, checks, and acceptance evidence", () => {
  init();
  const [itemId] = newItem("Completion gate");
  runGhdl(["transition", itemId, "READY"]);
  runGhdl(["transition", itemId, "IN_PROGRESS"]);
  passImplementationNodes(itemId);
  runGhdl(["transition", itemId, "VERIFY"]);
  runGhdl(["transition", itemId, "DONE"], 2);
  prepareDoneEvidence(itemId);
  runGhdl(["transition", itemId, "DONE"]);
  runGhdl(["validate"]);
});

test("DONE blocks while token usage is incomplete", () => {
  init();
  const [itemId] = newItem("Token gate");
  claimAndVerify(itemId);
  prepareDoneEvidence(itemId);

  // PENDING values block DONE...
  rewriteTokenFields(itemId, {
    "Provider/model": "PENDING",
    "Input tokens (prompt)": "PENDING",
    "Output tokens (completion)": "PENDING",
    "Total tokens": "PENDING",
    "Measurement source": "PENDING",
  });
  const pending = runGhdl(["transition", itemId, "DONE"], 2);
  assert.ok(pending.stderr.includes("token usage"));

  // ...and completing the section unblocks it.
  rewriteTokenFields(itemId, {
    "Provider/model": "test-provider",
    "Input tokens (prompt)": "1200",
    "Output tokens (completion)": "300",
    "Total tokens": "1500",
    "Measurement source": "provider API usage metadata",
  });
  runGhdl(["transition", itemId, "DONE"]);

  // A missing section is rejected the same way.
  const [secondId] = newItem("Missing token section");
  claimAndVerify(secondId);
  prepareDoneEvidence(secondId);
  const filePath = path.join(itemDir(secondId), "run-state.md");
  fs.writeFileSync(
    filePath,
    fs
      .readFileSync(filePath, "utf8")
      .replace(/## Token usage\n[\s\S]*?(?=\n## )/, ""),
    "utf8",
  );
  const missing = runGhdl(["transition", secondId, "DONE"], 2);
  assert.ok(missing.stderr.includes("Token usage"));
  runGhdl(["validate"]);
});

test("DONE rejects token totals that do not add up", () => {
  init();
  const [itemId] = newItem("Token arithmetic");
  claimAndVerify(itemId);
  prepareDoneEvidence(itemId);

  rewriteTokenFields(itemId, { "Total tokens": "1600" });
  const mismatch = runGhdl(["transition", itemId, "DONE"], 2);
  assert.ok(mismatch.stderr.includes("must equal input"));

  rewriteTokenFields(itemId, {
    "Input tokens (prompt)": "not-a-number",
  });
  const badCount = runGhdl(["transition", itemId, "DONE"], 2);
  assert.ok(badCount.stderr.includes("non-negative integer or UNAVAILABLE"));

  rewriteTokenFields(itemId, {
    "Input tokens (prompt)": "1200",
    "Total tokens": "1500",
  });
  runGhdl(["transition", itemId, "DONE"]);
  runGhdl(["validate"]);
});

test("DONE accepts UNAVAILABLE token usage only with a reason", () => {
  init();
  const [itemId] = newItem("Token unavailable");
  claimAndVerify(itemId);
  prepareDoneEvidence(itemId);

  rewriteTokenFields(itemId, {
    "Input tokens (prompt)": "UNAVAILABLE",
    "Output tokens (completion)": "UNAVAILABLE",
    "Total tokens": "UNAVAILABLE",
  });
  const noReason = runGhdl(["transition", itemId, "DONE"], 2);
  assert.ok(noReason.stderr.includes("Measurement source"));

  rewriteTokenFields(itemId, {
    "Measurement source":
      "UNAVAILABLE \u2014 provider did not report usage metadata",
  });
  runGhdl(["transition", itemId, "DONE"]);
  runGhdl(["validate"]);
});

test("checkbox acceptance syntax is not supported", () => {
  init();
  const [itemId, taskPath] = newItem("Strict acceptance syntax");
  fs.writeFileSync(
    taskPath,
    fs
      .readFileSync(taskPath, "utf8")
      .replace(
        "- AC-1: The requested outcome is observable and testable.",
        "- [ ] AC-1: The requested outcome is observable and testable.",
      ),
    "utf8",
  );
  const result = runGhdl(["transition", itemId, "READY"], 2);
  assert.ok(result.stderr.toLowerCase().includes("acceptance criterion"));
});

test("archive moves eligible items and writes plain index", () => {
  init();
  const [first] = newItem("No dependencies");
  const [second] = newItem("Another independent item");
  runGhdl(["archive"]);
  for (const itemId of [first, second]) {
    assert.ok(!fs.existsSync(itemDir(itemId)));
    assert.ok(fs.statSync(itemDir(itemId, "archive")).isDirectory());
    assert.ok(fs.existsSync(path.join(itemDir(itemId, "archive"), "task.md")));
  }
  const index = fs.readFileSync(
    path.join(root, "ghdl", "archive", "INDEX.md"),
    "utf8",
  );
  assert.deepEqual(
    index.split("\n").filter(Boolean),
    [`${first} No dependencies`, `${second} Another independent item`].sort(),
  );
  assert.ok(!index.includes("["));
});

test("archive respects incoming and outgoing relationships", () => {
  init();
  const [prerequisite] = newItem("Prerequisite");
  const [dependent] = newItem("Dependent", "--depends-on", prerequisite);
  const [blockedPrerequisite] = newItem("Still required");
  const [activeDependent] = newItem(
    "Active dependent",
    "--depends-on",
    blockedPrerequisite,
  );
  setItemStatus(prerequisite, "DONE");
  setItemStatus(dependent, "CANCELLED");
  setItemStatus(activeDependent, "BACKLOG");
  runGhdl(["board"]);
  const result = runGhdl(["archive"]);
  assert.ok(fs.statSync(itemDir(prerequisite, "archive")).isDirectory());
  assert.ok(fs.statSync(itemDir(dependent, "archive")).isDirectory());
  assert.ok(fs.existsSync(itemDir(blockedPrerequisite)));
  assert.ok(fs.existsSync(itemDir(activeDependent)));
  assert.ok(result.stdout.includes(`SKIPPED ${blockedPrerequisite}`));
  assert.ok(result.stdout.includes(`SKIPPED ${activeDependent}`));
});

test("cancelled dependency is terminal for archive", () => {
  init();
  const [cancelled] = newItem("Cancelled prerequisite");
  const [dependent] = newItem(
    "Depends on cancelled",
    "--depends-on",
    cancelled,
  );
  setItemStatus(cancelled, "CANCELLED");
  runGhdl(["board"]);
  runGhdl(["archive"]);
  assert.ok(fs.existsSync(itemDir(cancelled)));
  assert.ok(fs.statSync(itemDir(dependent, "archive")).isDirectory());
});

test("archive index and restore", () => {
  init();
  const [itemId] = newItem("Restorable");
  runGhdl(["archive"]);
  const indexPath = path.join(root, "ghdl", "archive", "INDEX.md");
  assert.ok(
    fs.readFileSync(indexPath, "utf8").includes(`${itemId} Restorable`),
  );
  runGhdl(["restore", itemId]);
  assert.ok(fs.statSync(itemDir(itemId)).isDirectory());
  assert.ok(!fs.existsSync(itemDir(itemId, "archive")));
  assert.ok(!fs.readFileSync(indexPath, "utf8").includes(itemId));
});

test("malformed archive index prevents archive", () => {
  init();
  const [itemId] = newItem("Index check");
  const indexPath = path.join(root, "ghdl", "archive", "INDEX.md");
  fs.writeFileSync(indexPath, "not a valid index\n", "utf8");
  runGhdl(["archive"], 2);
  assert.ok(fs.existsSync(itemDir(itemId)));
  assert.equal(fs.readFileSync(indexPath, "utf8"), "not a valid index\n");
});
