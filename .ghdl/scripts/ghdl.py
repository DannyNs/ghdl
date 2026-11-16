#!/usr/bin/env python3
"""GHDL project-state helper. Python standard library only."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

# Keep the installed framework read-only during normal project operation.
sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
GH_D = ROOT / "ghdl"
ITEMS_D = GH_D / "items"
ARCHIVE_D = GH_D / "archive"
ARCHIVE_INDEX = ARCHIVE_D / "INDEX.md"
TEMPLATES_D = ROOT / ".ghdl" / "templates"
BOARD_FILE = GH_D / "BOARD.md"

STATUSES = ("BACKLOG", "READY", "IN_PROGRESS", "VERIFY", "BLOCKED", "DONE", "CANCELLED")
TERMINAL_STATUSES = ("DONE", "CANCELLED")
ACTIVE_STATUSES = ("IN_PROGRESS", "VERIFY")
PRIORITIES = ("P0", "P1", "P2", "P3")
ITEM_TYPES = ("feature", "bug", "refactor", "chore", "spike")
NODE_TYPES = ("inspect", "design", "implement", "verify", "review", "human_gate")
NODE_STATUSES = ("PENDING", "READY", "RUNNING", "PASS", "FAIL", "BLOCKED", "SKIPPED")
WIP_LIMIT = 1

META_RE = re.compile(r"<!-- GHDL_ITEM_BEGIN\s*(.*?)\s*GHDL_ITEM_END -->", re.DOTALL)
ID_PATTERN = r"GHDL-\d{8}-\d{2}_\d{2}_\d{2}(?:-\d+)?"
ID_RE = re.compile(r"^" + ID_PATTERN + r"$")
INDEX_LINE_RE = re.compile(r"^(" + ID_PATTERN + r")\s+(.+?)\s*$")
ALLOWED_TRANSITIONS = {
    "BACKLOG": {"READY", "BLOCKED", "CANCELLED"},
    "READY": {"BACKLOG", "IN_PROGRESS", "BLOCKED", "CANCELLED"},
    "IN_PROGRESS": {"VERIFY", "BLOCKED"},
    "VERIFY": {"IN_PROGRESS", "DONE", "BLOCKED"},
    "BLOCKED": {"BACKLOG", "READY", "IN_PROGRESS", "VERIFY", "CANCELLED"},
    "DONE": set(),
    "CANCELLED": set(),
}

# Compact state table: execution state only. Descriptive fields (Goal, Inputs,
# Outputs, Done when, Evidence, Blocker) live in per-node '### <Node ID>' sections.
NODE_COLUMNS = ("Node", "Type", "Depends on", "Status", "Attempts")
NODE_SECTION_FIELDS = ("Goal", "Inputs", "Outputs", "Done when", "Evidence", "Blocker")


class GHDLError(Exception):
    """Expected, user-correctable GHDL error."""


def today() -> str:
    return date.today().isoformat()


def current_worktree_key(override: Optional[str] = None) -> str:
    if override and override.strip():
        return override.strip()
    try:
        result = subprocess.run(
            ["git", "branch", "--show-current"],
            cwd=str(ROOT),
            check=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
        branch = (result.stdout or "").strip()
        if result.returncode == 0 and branch:
            return branch
    except (OSError, subprocess.SubprocessError):
        pass
    return ROOT.name


def relative(path: Path) -> str:
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


def atomic_write_text(path: Path, content: str) -> None:
    """Write UTF-8 text atomically, using a temporary file beside the target."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(
        prefix=path.name + ".", suffix=".tmp", dir=str(path.parent)
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    except Exception:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def require_file(path: Path, label: str) -> str:
    if not path.is_file():
        raise GHDLError("Missing {}: {}".format(label, relative(path)))
    return path.read_text(encoding="utf-8")


def read_metadata(path: Path) -> Tuple[Dict[str, Any], str]:
    content = require_file(path, "work item")
    match = META_RE.search(content)
    if not match:
        raise GHDLError("{} has no GHDL metadata block".format(relative(path)))
    try:
        data = json.loads(match.group(1).strip())
    except json.JSONDecodeError as exc:
        raise GHDLError("Invalid JSON metadata in {}: {}".format(relative(path), exc))
    if not isinstance(data, dict):
        raise GHDLError("Metadata in {} must be a JSON object".format(relative(path)))
    return data, content


def write_metadata(
    path: Path, metadata: Dict[str, Any], content: Optional[str] = None
) -> None:
    if content is None:
        _, content = read_metadata(path)
    block = "<!-- GHDL_ITEM_BEGIN\n{}\nGHDL_ITEM_END -->".format(
        json.dumps(metadata, ensure_ascii=False, indent=2)
    )
    updated, count = META_RE.subn(lambda _match: block, content, count=1)
    if count != 1:
        raise GHDLError("Could not safely update metadata in {}".format(relative(path)))
    atomic_write_text(path, updated)


def task_file(item_id: str, base: Path = ITEMS_D) -> Path:
    return base / item_id / "task.md"


def run_file(item_id: str, base: Path = ITEMS_D) -> Path:
    return base / item_id / "run-state.md"


def load_archived_metadata(item_id: str) -> Optional[Dict[str, Any]]:
    """Read only the explicitly referenced archived record; never enumerate archive."""
    path = task_file(item_id, ARCHIVE_D)
    if not path.is_file():
        return None
    metadata, _content = read_metadata(path)
    return metadata


def dependency_status(
    item_id: str, items: Dict[str, Tuple[Dict[str, Any], Path, str]]
) -> Optional[str]:
    if item_id in items:
        return str(items[item_id][0].get("status") or "")
    archived = load_archived_metadata(item_id)
    return str(archived.get("status") or "") if archived else None


def load_items() -> Dict[str, Tuple[Dict[str, Any], Path, str]]:
    ITEMS_D.mkdir(parents=True, exist_ok=True)
    found: Dict[str, Tuple[Dict[str, Any], Path, str]] = {}
    for item_dir in sorted(path for path in ITEMS_D.iterdir() if path.is_dir()):
        path = item_dir / "task.md"
        if not path.is_file():
            raise GHDLError("{} is missing task.md".format(relative(item_dir)))
        metadata, content = read_metadata(path)
        item_id = metadata.get("id")
        if not isinstance(item_id, str) or not item_id:
            raise GHDLError("{} has no valid 'id' metadata".format(relative(path)))
        if item_dir.name != item_id:
            raise GHDLError(
                "Item directory {} must match metadata ID {}".format(
                    item_dir.name, item_id
                )
            )
        if item_id in found:
            raise GHDLError("Duplicate work-item ID: {}".format(item_id))
        found[item_id] = (metadata, path, content)
    return found


def _table_cells(line: str) -> List[str]:
    value = line.strip()
    if value.startswith("|"):
        value = value[1:]
    if value.endswith("|"):
        value = value[:-1]
    # A backslash-escaped pipe is a cell character, not a delimiter.
    cells = re.split(r"(?<!\\)\|", value)
    return [cell.replace("\\|", "|").strip() for cell in cells]


def _is_table_separator(line: str) -> bool:
    cells = _table_cells(line)
    return bool(cells) and all(
        re.fullmatch(r":?-{3,}:?", cell.replace(" ", "")) for cell in cells
    )


def parse_table(text: str, required_header: Sequence[str]) -> List[List[str]]:
    lines = text.splitlines()
    start: Optional[int] = None
    for index, line in enumerate(lines):
        if not line.strip().startswith("|"):
            continue
        cells = [cell.lower() for cell in _table_cells(line)]
        if all(
            any(required.lower() in cell for cell in cells)
            for required in required_header
        ):
            start = index + 1
            break
    if start is None:
        return []
    rows: List[List[str]] = []
    for line in lines[start:]:
        if not line.strip().startswith("|"):
            break
        if _is_table_separator(line):
            continue
        rows.append(_table_cells(line))
    return rows


def parse_acceptance(content: str) -> List[Tuple[str, str]]:
    """Read AC definitions; completion is recorded only in run-state evidence."""
    rows: List[Tuple[str, str]] = []
    in_section = False
    for line in content.splitlines():
        if line.strip().lower() == "## acceptance criteria":
            in_section = True
            continue
        if in_section and line.startswith("## "):
            break
        if not in_section:
            continue
        match = re.match(r"^\s*-\s*(AC-\d+)\s*:\s*(.*?)\s*$", line)
        if match:
            description = match.group(2).strip()
            if description and description not in ("<...>", "..."):
                rows.append((match.group(1), description))
    return rows


def item_dependencies(metadata: Dict[str, Any]) -> List[str]:
    deps = metadata.get("depends_on", [])
    if not isinstance(deps, list) or any(not isinstance(value, str) for value in deps):
        raise GHDLError(
            "{}: depends_on must be an array of item IDs".format(
                metadata.get("id", "?")
            )
        )
    return deps


def validate_dependency_graph(
    items: Dict[str, Tuple[Dict[str, Any], Path, str]],
) -> None:
    graph: Dict[str, List[str]] = {}
    parent_graph: Dict[str, List[str]] = {}
    for item_id, (meta, _path, _content) in items.items():
        deps = item_dependencies(meta)
        if item_id in deps:
            raise GHDLError("{} cannot depend on itself".format(item_id))
        if len(deps) != len(set(deps)):
            raise GHDLError("{} contains duplicate dependencies".format(item_id))
        for dep in deps:
            if dep not in items and not task_file(dep, ARCHIVE_D).is_file():
                raise GHDLError("{} depends on unknown item {}".format(item_id, dep))
        parent = meta.get("parent")
        if parent is not None:
            if not isinstance(parent, str) or (
                parent not in items and not task_file(parent, ARCHIVE_D).is_file()
            ):
                raise GHDLError("{} has unknown parent {!r}".format(item_id, parent))
            if parent == item_id:
                raise GHDLError("{} cannot be its own parent".format(item_id))
            parent_graph[item_id] = [parent] if parent in items else []
        else:
            parent_graph[item_id] = []
        graph[item_id] = [dep for dep in deps if dep in items]

    def validate_acyclic(source: Dict[str, List[str]], label: str) -> None:
        visiting: set[str] = set()
        visited: set[str] = set()

        def visit(node: str) -> None:
            if node in visiting:
                raise GHDLError("{} contains a cycle at {}".format(label, node))
            if node in visited:
                return
            visiting.add(node)
            for neighbour in source.get(node, []):
                visit(neighbour)
            visiting.remove(node)
            visited.add(node)

        for node in source:
            visit(node)

    validate_acyclic(graph, "Dependency graph")
    validate_acyclic(parent_graph, "Parent hierarchy")


def board_text(items: Dict[str, Tuple[Dict[str, Any], Path, str]]) -> str:
    active_by_worktree: Dict[str, int] = {}
    for metadata, _path, _content in items.values():
        if metadata.get("status") in ACTIVE_STATUSES:
            key = str(metadata.get("worktree") or "(missing)")
            active_by_worktree[key] = active_by_worktree.get(key, 0) + 1
    lines = [
        "# GHDL Kanban board",
        "",
        "> Generated from `ghdl/items/<ID>/task.md` metadata by `.ghdl/scripts/ghdl.py`. Do not edit manually.",
        "> Work-item directories are the source of truth.",
        "",
        "## Work in progress by worktree",
        "",
        "| Worktree / branch | Active items | WIP limit |",
        "|---|---:|---:|",
    ]
    if active_by_worktree:
        for key, count in sorted(active_by_worktree.items()):
            lines.append("| {} | {} | {} |".format(key, count, WIP_LIMIT))
    else:
        lines.append("| — | 0 | {} |".format(WIP_LIMIT))
    lines.append("")
    for status in STATUSES:
        lines.extend(["## {}".format(status), ""])
        selected = [
            (meta, path)
            for meta, path, _content in items.values()
            if meta.get("status") == status
        ]
        selected.sort(
            key=lambda pair: (
                PRIORITIES.index(pair[0].get("priority", "P2"))
                if pair[0].get("priority") in PRIORITIES
                else 99,
                pair[0].get("id", ""),
            )
        )
        if not selected:
            lines.extend(["_No items._", ""])
            continue
        lines.extend(
            [
                "| ID | Item | Priority | Type | Parent | Depends on | Owner | Worktree |",
                "|---|---|---:|---|---|---|---|---|",
            ]
        )
        for metadata, _path in selected:
            item_id = str(metadata.get("id", ""))
            title = str(metadata.get("title", "(untitled)")).replace("|", "\\|")
            parent = str(metadata.get("parent") or "—").replace("|", "\\|")
            deps = ", ".join(item_dependencies(metadata)) or "—"
            owner = str(metadata.get("owner") or "—").replace("|", "\\|")
            worktree = str(metadata.get("worktree") or "—").replace("|", "\\|")
            lines.append(
                "| [{}](items/{}/task.md) | {} | {} | {} | {} | {} | {} | {} |".format(
                    item_id,
                    item_id,
                    title,
                    metadata.get("priority", "—"),
                    metadata.get("type", "—"),
                    parent,
                    deps,
                    owner,
                    worktree,
                )
            )
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def refresh_board(
    items: Optional[Dict[str, Tuple[Dict[str, Any], Path, str]]] = None,
) -> None:
    GH_D.mkdir(parents=True, exist_ok=True)
    atomic_write_text(
        BOARD_FILE, board_text(items if items is not None else load_items())
    )


def parse_node_sections(run_state: str) -> Dict[str, Dict[str, str]]:
    """Read descriptive fields from per-node '### <Node ID>' sections."""
    lines = run_state.splitlines()
    start: Optional[int] = None
    for index, line in enumerate(lines):
        if line.strip().lower() == "## execution plan and status":
            start = index + 1
            break
    if start is None:
        return {}
    sections: Dict[str, Dict[str, str]] = {}
    current: Optional[str] = None
    for line in lines[start:]:
        stripped = line.strip()
        if stripped.startswith("## "):
            break  # left the execution plan section
        heading = re.match(r"^###\s+(\S+)\s*$", stripped)
        if heading:
            node_id = heading.group(1)
            current = node_id
            sections.setdefault(node_id, {})
            continue
        if current is None:
            continue
        field = re.match(r"^-\s+([A-Za-z ]+):\s*(.*)$", stripped)
        if field and field.group(1) in NODE_SECTION_FIELDS:
            sections[current][field.group(1)] = field.group(2).strip()
    return sections


def parse_node_rows(run_state: str) -> List[Dict[str, str]]:
    rows = parse_table(run_state, NODE_COLUMNS)
    sections = parse_node_sections(run_state)
    parsed: List[Dict[str, str]] = []
    for row in rows:
        if len(row) < len(NODE_COLUMNS):
            raise GHDLError(
                "Each execution row must contain all {} columns".format(
                    len(NODE_COLUMNS)
                )
            )
        node_id = row[0]
        section = sections.get(node_id, {})
        parsed.append(
            {
                "Node ID": node_id,
                "Type": row[1],
                "Depends on": row[2],
                "Status": row[3],
                "Attempts": row[4],
                "Goal": section.get("Goal", ""),
                "Inputs": section.get("Inputs", ""),
                "Outputs": section.get("Outputs", ""),
                "Done when": section.get("Done when", ""),
                "Evidence": section.get("Evidence", ""),
                "Blocker": section.get("Blocker", ""),
            }
        )
    return parsed


def parse_dependency_cell(value: str) -> List[str]:
    if value.strip() in ("—", "-", "", "None"):
        return []
    return [part.strip() for part in value.split(",") if part.strip()]


def _parse_verification_rows(run_state: str) -> List[Dict[str, str]]:
    headers = ("Check", "Required?", "Exact command", "Result", "Evidence")
    rows = parse_table(run_state, headers)
    parsed = []
    for row in rows:
        if len(row) < 5:
            continue
        parsed.append(
            {
                "name": row[0],
                "required": row[1].lower(),
                "command": row[2],
                "result": row[3].upper(),
                "evidence": row[4],
            }
        )
    return parsed


def _parse_acceptance_evidence(run_state: str) -> Dict[str, Tuple[str, str]]:
    rows = parse_table(run_state, ("Criterion ID", "Result", "Evidence"))
    result: Dict[str, Tuple[str, str]] = {}
    for row in rows:
        if len(row) >= 3:
            result[row[0]] = (row[1].upper(), row[2])
    return result


def validate_run_state(
    item_id: str,
    item_content: str,
    require_implementation: bool = False,
    require_done: bool = False,
    base: Path = ITEMS_D,
) -> None:
    state_path = run_file(item_id, base)
    state = require_file(state_path, "run state")
    rows = parse_node_rows(state)
    if not rows:
        raise GHDLError(
            "{}: run-state.md must contain one populated execution table".format(
                item_id
            )
        )

    ids = [row["Node ID"] for row in rows]
    if any(not node_id for node_id in ids):
        raise GHDLError("{}: execution node IDs must not be blank".format(item_id))
    if len(ids) != len(set(ids)):
        raise GHDLError("{}: execution node IDs are not unique".format(item_id))

    by_id = {row["Node ID"]: row for row in rows}
    dependencies: Dict[str, List[str]] = {}
    for row in rows:
        node_id = row["Node ID"]
        node_type = row["Type"]
        if node_type not in NODE_TYPES:
            raise GHDLError(
                "{}: node {} has unknown type {!r}".format(item_id, node_id, node_type)
            )
        for field in ("Goal", "Inputs", "Outputs", "Done when"):
            if not row[field].strip():
                raise GHDLError(
                    "{}: node {} is missing {}".format(item_id, node_id, field)
                )
        deps = parse_dependency_cell(row["Depends on"])
        unknown = [dep for dep in deps if dep not in by_id]
        if unknown:
            raise GHDLError(
                "{}: node {} has unknown dependencies {}".format(
                    item_id, node_id, ", ".join(unknown)
                )
            )
        if node_id in deps or len(deps) != len(set(deps)):
            raise GHDLError(
                "{}: node {} has a self or duplicate dependency".format(
                    item_id, node_id
                )
            )
        dependencies[node_id] = deps

    visiting: set[str] = set()
    visited: set[str] = set()

    def visit_node(node_id: str) -> None:
        if node_id in visiting:
            raise GHDLError(
                "{}: execution plan contains a cycle at {}".format(item_id, node_id)
            )
        if node_id in visited:
            return
        visiting.add(node_id)
        for dependency in dependencies[node_id]:
            visit_node(dependency)
        visiting.remove(node_id)
        visited.add(node_id)

    for node_id in ids:
        visit_node(node_id)

    required_types = {"inspect", "implement", "verify", "review"}
    missing_types = required_types - {row["Type"] for row in rows}
    if missing_types:
        raise GHDLError(
            "{}: execution plan is missing node types: {}".format(
                item_id, ", ".join(sorted(missing_types))
            )
        )

    for row in rows:
        node_id = row["Node ID"]
        status = row["Status"].upper()
        if status not in NODE_STATUSES:
            raise GHDLError(
                "{}: invalid status {!r} for node {}".format(item_id, status, node_id)
            )
        try:
            attempts = int(row["Attempts"])
        except ValueError:
            raise GHDLError(
                "{}: attempts for node {} must be an integer".format(item_id, node_id)
            )
        if attempts < 0 or attempts > 3:
            raise GHDLError(
                "{}: node {} has invalid attempts {}; maximum is 3".format(
                    item_id, node_id, attempts
                )
            )
        if status in ("RUNNING", "PASS") and attempts < 1:
            raise GHDLError(
                "{}: node {} must record an attempt before RUNNING/PASS".format(
                    item_id, node_id
                )
            )
        if status == "PASS" and not row["Evidence"].strip():
            raise GHDLError(
                "{}: node {} cannot be PASS without evidence".format(item_id, node_id)
            )
        if status in ("READY", "RUNNING", "PASS"):
            unmet = [
                dep
                for dep in dependencies[node_id]
                if by_id[dep]["Status"].upper() != "PASS"
            ]
            if unmet:
                raise GHDLError(
                    "{}: node {} is {} before dependencies PASS: {}".format(
                        item_id,
                        node_id,
                        status,
                        ", ".join(unmet),
                    )
                )

    if require_implementation:
        unfinished = [
            row["Node ID"]
            for row in rows
            if row["Type"] in ("inspect", "design", "implement", "human_gate")
            and (row["Status"].upper() != "PASS" or not row["Evidence"].strip())
        ]
        if unfinished:
            raise GHDLError(
                "{}: implementation nodes must be PASS with evidence before VERIFY: {}".format(
                    item_id, ", ".join(unfinished)
                )
            )

    if require_done:
        unfinished = [
            row["Node ID"]
            for row in rows
            if row["Status"].upper() != "PASS" or not row["Evidence"].strip()
        ]
        if unfinished:
            raise GHDLError(
                "{}: all execution nodes must be PASS with evidence before DONE: {}".format(
                    item_id, ", ".join(unfinished)
                )
            )

        criteria = parse_acceptance(item_content)
        if not criteria:
            raise GHDLError(
                "{}: work item has no non-empty acceptance criteria".format(item_id)
            )
        if len({criterion_id for criterion_id, _description in criteria}) != len(
            criteria
        ):
            raise GHDLError(
                "{}: acceptance criterion IDs must be unique".format(item_id)
            )
        evidence_by_id = _parse_acceptance_evidence(state)
        for criterion_id, _description in criteria:
            result, evidence = evidence_by_id.get(criterion_id, ("MISSING", ""))
            if result != "PASS" or not evidence.strip():
                raise GHDLError(
                    "{}: {} needs PASS acceptance evidence in run-state.md".format(
                        item_id, criterion_id
                    )
                )

        checks = _parse_verification_rows(state)
        if not checks:
            raise GHDLError("{}: run-state has no verification checks".format(item_id))
        for check in checks:
            name = check["name"] or "(unnamed)"
            required = check["required"]
            result = check["result"]
            if required not in ("yes", "no", "assess"):
                raise GHDLError(
                    "{}: check '{}' Required? must be Yes, No, or Assess".format(
                        item_id, name
                    )
                )
            if result not in ("PASS", "N/A"):
                raise GHDLError(
                    "{}: check '{}' must be PASS or N/A before DONE".format(
                        item_id, name
                    )
                )
            if required == "yes" and result != "PASS":
                raise GHDLError(
                    "{}: required check '{}' must be PASS".format(item_id, name)
                )
            if not check["command"].strip() or not check["evidence"].strip():
                raise GHDLError(
                    "{}: check '{}' needs an exact command/procedure and evidence or N/A reason".format(
                        item_id, name
                    )
                )


def validate_items(
    items: Dict[str, Tuple[Dict[str, Any], Path, str]], check_board: bool = True
) -> List[str]:
    errors: List[str] = []
    try:
        validate_dependency_graph(items)
    except GHDLError as exc:
        errors.append(str(exc))

    active_by_worktree: Dict[str, int] = {}
    for item_id, (metadata, path, content) in items.items():
        if path.parent.name != item_id:
            errors.append(
                "{}: directory must match metadata ID {}".format(
                    relative(path), item_id
                )
            )
        if not ID_RE.fullmatch(item_id):
            errors.append("{}: invalid GHDL item ID".format(item_id))
        for field in (
            "title",
            "type",
            "priority",
            "status",
            "created",
            "updated",
            "depends_on",
        ):
            if field not in metadata:
                errors.append("{}: missing metadata field '{}'".format(item_id, field))
        title = metadata.get("title")
        if not isinstance(title, str) or not title.strip():
            errors.append("{}: title must be a non-empty string".format(item_id))
        else:
            heading = next(
                (
                    line[2:].strip()
                    for line in content.splitlines()
                    if line.startswith("# ")
                ),
                None,
            )
            if heading != title:
                errors.append(
                    "{}: first Markdown heading must match metadata title".format(
                        item_id
                    )
                )
        if metadata.get("type") not in ITEM_TYPES:
            errors.append("{}: invalid type {!r}".format(item_id, metadata.get("type")))
        if metadata.get("priority") not in PRIORITIES:
            errors.append(
                "{}: invalid priority {!r}".format(item_id, metadata.get("priority"))
            )

        status = metadata.get("status")
        if status not in STATUSES:
            errors.append("{}: invalid status {!r}".format(item_id, status))
        if status in ACTIVE_STATUSES:
            worktree = metadata.get("worktree")
            if not isinstance(worktree, str) or not worktree.strip():
                errors.append(
                    "{}: active items must record their worktree/branch".format(item_id)
                )
            else:
                active_by_worktree[worktree] = active_by_worktree.get(worktree, 0) + 1

        if status in ("READY", "IN_PROGRESS", "VERIFY", "DONE"):
            criteria = parse_acceptance(content)
            if not criteria:
                errors.append(
                    "{}: READY-or-later items need at least one non-empty AC-N criterion".format(
                        item_id
                    )
                )
            elif len({criterion_id for criterion_id, _description in criteria}) != len(
                criteria
            ):
                errors.append(
                    "{}: acceptance criterion IDs must be unique".format(item_id)
                )
            try:
                for dependency in item_dependencies(metadata):
                    dep_status = dependency_status(dependency, items)
                    if dep_status != "DONE":
                        errors.append(
                            "{}: dependency {} is not DONE (status: {})".format(
                                item_id, dependency, dep_status or "UNKNOWN"
                            )
                        )
            except GHDLError as exc:
                errors.append(str(exc))

        if status in ("IN_PROGRESS", "VERIFY", "DONE"):
            try:
                validate_run_state(
                    item_id,
                    content,
                    require_implementation=status in ("VERIFY", "DONE"),
                    require_done=status == "DONE",
                )
            except GHDLError as exc:
                errors.append(str(exc))

    for worktree, active_count in active_by_worktree.items():
        if active_count > WIP_LIMIT:
            errors.append(
                "WIP limit exceeded in worktree '{}': {} active items; limit is {}".format(
                    worktree, active_count, WIP_LIMIT
                )
            )

    if check_board:
        expected = board_text(items)
        if not BOARD_FILE.is_file():
            errors.append(
                "ghdl/BOARD.md is missing; run 'python .ghdl/scripts/ghdl.py board'"
            )
        elif BOARD_FILE.read_text(encoding="utf-8") != expected:
            errors.append(
                "ghdl/BOARD.md is stale; run 'python .ghdl/scripts/ghdl.py board'"
            )
    if not ARCHIVE_INDEX.is_file():
        errors.append(
            "ghdl/archive/INDEX.md is missing; run 'python .ghdl/scripts/ghdl.py init'"
        )
    return errors


def copy_template(
    template_name: str, destination: Path, replacements: Optional[Dict[str, str]] = None
) -> bool:
    source = TEMPLATES_D / template_name
    if not source.is_file():
        raise GHDLError("Missing template: {}".format(relative(source)))
    if destination.exists():
        return False
    destination.parent.mkdir(parents=True, exist_ok=True)
    content = source.read_text(encoding="utf-8")
    for key, value in (replacements or {}).items():
        content = content.replace("{{" + key + "}}", value)
    atomic_write_text(destination, content)
    return True


def parse_archive_index(content: str) -> Dict[str, str]:
    entries: Dict[str, str] = {}
    for line_number, line in enumerate(content.splitlines(), start=1):
        if not line.strip():
            continue
        match = INDEX_LINE_RE.fullmatch(line.strip())
        if not match:
            raise GHDLError(
                "Invalid archive INDEX.md entry on line {}: {!r}".format(
                    line_number, line
                )
            )
        item_id, title = match.group(1), match.group(2).strip()
        if item_id in entries and entries[item_id] != title:
            raise GHDLError("Duplicate archive INDEX.md entry for {}".format(item_id))
        entries[item_id] = title
    return entries


def archive_index_text(entries: Dict[str, str]) -> str:
    return "".join(
        "{} {}\n".format(item_id, entries[item_id]) for item_id in sorted(entries)
    )


def command_init(_args: argparse.Namespace) -> None:
    GH_D.mkdir(parents=True, exist_ok=True)
    ITEMS_D.mkdir(parents=True, exist_ok=True)
    ARCHIVE_D.mkdir(parents=True, exist_ok=True)
    created = copy_template("PRODUCT.md", GH_D / "PRODUCT.md")
    if not ARCHIVE_INDEX.exists():
        atomic_write_text(ARCHIVE_INDEX, "")
    items = load_items()
    refresh_board(items)
    print("GHDL project structure ready at ghdl/.")
    print(
        "Product context: {}".format(
            "created from template" if created else "preserved"
        )
    )
    print("Work items found: {}".format(len(items)))


def command_new(args: argparse.Namespace) -> None:
    title = args.title.strip()
    if not title or "\n" in title or "\r" in title:
        raise GHDLError("--title must be a non-empty single line")
    if not GH_D.exists():
        raise GHDLError(
            "ghdl/ does not exist; run 'python .ghdl/scripts/ghdl.py init' first"
        )
    items = load_items()
    parent = args.parent
    deps = (
        [value.strip() for value in args.depends_on.split(",") if value.strip()]
        if args.depends_on
        else []
    )
    for ref in ([parent] if parent else []) + deps:
        if ref not in items:
            raise GHDLError("Unknown active parent/dependency item: {}".format(ref))
    if len(deps) != len(set(deps)):
        raise GHDLError("--depends-on contains duplicate item IDs")

    def is_taken(candidate: str) -> bool:
        return (
            candidate in items
            or (ITEMS_D / candidate).exists()
            or (ARCHIVE_D / candidate).exists()
        )

    base = "GHDL-{}-{}".format(
        today().replace("-", ""), datetime.now().strftime("%H_%M_%S")
    )
    if args.id_suffix is None:
        item_id = base
        counter = 0
        while is_taken(item_id):
            counter += 1
            item_id = "{}-{}".format(base, counter)
    else:
        if not (1 <= args.id_suffix <= 99):
            raise GHDLError("--id-suffix must be an integer from 1 to 99")
        item_id = "{}-{}".format(base, args.id_suffix)
        if is_taken(item_id):
            raise GHDLError(
                "ID {} already exists; choose a different --id-suffix".format(item_id)
            )

    metadata = {
        "id": item_id,
        "title": title,
        "type": args.type,
        "priority": args.priority,
        "status": "BACKLOG",
        "parent": parent,
        "depends_on": deps,
        "owner": None,
        "worktree": None,
        "blocked_reason": None,
        "resume_status": None,
        "cancel_reason": None,
        "created": today(),
        "updated": today(),
    }
    template = require_file(TEMPLATES_D / "task.md", "task template")
    if "{{METADATA}}" not in template or "{{TITLE}}" not in template:
        raise GHDLError("task.md template must contain {{METADATA}} and {{TITLE}}")
    content = template.replace(
        "{{METADATA}}", json.dumps(metadata, ensure_ascii=False, indent=2)
    ).replace("{{TITLE}}", title)
    destination_dir = ITEMS_D / item_id
    destination_dir.mkdir(parents=True, exist_ok=False)
    atomic_write_text(destination_dir / "task.md", content)
    refresh_board()
    print("Created {}: {}".format(item_id, title))
    print(
        "Edit {} and define measurable acceptance criteria before moving it to READY.".format(
            relative(destination_dir / "task.md")
        )
    )


def ensure_dependencies_done(
    metadata: Dict[str, Any], items: Dict[str, Tuple[Dict[str, Any], Path, str]]
) -> None:
    pending = [
        dep
        for dep in item_dependencies(metadata)
        if dependency_status(dep, items) != "DONE"
    ]
    if pending:
        raise GHDLError(
            "Dependencies must be DONE first: {}".format(", ".join(pending))
        )


def ensure_ready_content(content: str) -> None:
    if not parse_acceptance(content):
        raise GHDLError(
            "Add at least one non-empty acceptance criterion (for example '- AC-1: ...') before READY"
        )


def create_run_artifacts(item_id: str) -> None:
    item_dir = ITEMS_D / item_id
    state_path = run_file(item_id)
    if state_path.exists():
        print("Preserved existing run state for {}".format(item_id))
        return
    item_dir.mkdir(parents=True, exist_ok=True)
    copy_template("run-state.md", state_path, {"ITEM_ID": item_id, "DATE": today()})
    print("Created execution state in {}".format(relative(state_path)))


def command_transition(args: argparse.Namespace) -> None:
    items = load_items()
    if args.item_id not in items:
        raise GHDLError("Unknown item ID: {}".format(args.item_id))
    metadata, path, content = items[args.item_id]
    current, target = metadata.get("status"), args.status
    if current not in ALLOWED_TRANSITIONS:
        raise GHDLError(
            "{} has invalid current status {!r}".format(args.item_id, current)
        )
    if target not in ALLOWED_TRANSITIONS[current]:
        raise GHDLError(
            "Illegal transition {} -> {} for {}".format(current, target, args.item_id)
        )
    original_metadata = dict(metadata)
    reason = (args.reason or "").strip()

    if target in ("BLOCKED", "CANCELLED") and not reason:
        raise GHDLError(
            "A non-empty --reason is required when moving an item to {}".format(target)
        )
    if current == "BLOCKED" and target != "CANCELLED" and not reason:
        raise GHDLError(
            "A non-empty --reason explaining blocker resolution is required"
        )
    if target == "READY":
        ensure_ready_content(content)
        ensure_dependencies_done(metadata, items)
    if target == "IN_PROGRESS":
        ensure_ready_content(content)
        ensure_dependencies_done(metadata, items)
        worktree_key = current_worktree_key(args.worktree)
        active_others = [
            other_id
            for other_id, (other_meta, _other_path, _other_content) in items.items()
            if other_id != args.item_id
            and other_meta.get("status") in ACTIVE_STATUSES
            and other_meta.get("worktree") == worktree_key
        ]
        if active_others:
            raise GHDLError(
                "WIP limit is {} in worktree '{}'. Active item(s): {}".format(
                    WIP_LIMIT, worktree_key, ", ".join(active_others)
                )
            )
        if current == "BLOCKED" and metadata.get("resume_status") != "IN_PROGRESS":
            raise GHDLError(
                "Blocked item must resume to its recorded state: {}".format(
                    metadata.get("resume_status")
                )
            )
        create_run_artifacts(args.item_id)
    if current == "BLOCKED" and target != "CANCELLED":
        expected = metadata.get("resume_status")
        if target != expected:
            raise GHDLError(
                "Blocked item must return to its recorded previous state: {}".format(
                    expected
                )
            )
        metadata["blocked_reason"] = None
        metadata["resume_status"] = None
    elif target == "BLOCKED":
        metadata["resume_status"] = current
        metadata["blocked_reason"] = reason
    elif target == "CANCELLED":
        metadata["cancel_reason"] = reason

    if target == "VERIFY":
        validate_run_state(args.item_id, content, require_implementation=True)
    if target == "DONE":
        validate_run_state(
            args.item_id, content, require_implementation=True, require_done=True
        )

    metadata["status"] = target
    metadata["updated"] = today()
    if target in ACTIVE_STATUSES:
        metadata["worktree"] = current_worktree_key(args.worktree)
    if target == "IN_PROGRESS" and not metadata.get("owner"):
        metadata["owner"] = "agent"
    write_metadata(path, metadata, content)
    refresh_board()
    updated_items = load_items()
    errors = validate_items(updated_items, check_board=True)
    if errors:
        metadata.clear()
        metadata.update(original_metadata)
        write_metadata(path, metadata, content)
        refresh_board()
        raise GHDLError(
            "Transition validation failed; item status was restored.\n- "
            + "\n- ".join(errors)
        )
    print("{}: {} -> {}".format(args.item_id, current, target))
    if reason:
        print("Reason: {}".format(reason))


def archive_blockers(
    item_id: str,
    metadata: Dict[str, Any],
    items: Dict[str, Tuple[Dict[str, Any], Path, str]],
) -> List[str]:
    """Eligible iff the item itself is terminal and every incoming/outgoing
    dependency relationship connects only to terminal items."""
    blockers: List[str] = []
    status = metadata.get("status")
    if status not in TERMINAL_STATUSES:
        blockers.append("item status {} is not terminal".format(status or "UNKNOWN"))
    for dependency_id in item_dependencies(metadata):
        status = dependency_status(dependency_id, items)
        if status not in TERMINAL_STATUSES:
            blockers.append(
                "depends on {} (status: {})".format(dependency_id, status or "UNKNOWN")
            )
    for other_id, (other_meta, _other_path, _other_content) in items.items():
        if (
            other_id != item_id
            and item_id in item_dependencies(other_meta)
            and other_meta.get("status") not in TERMINAL_STATUSES
        ):
            blockers.append(
                "required by {} (status: {})".format(
                    other_id, other_meta.get("status", "UNKNOWN")
                )
            )
    return blockers


def command_archive(_args: argparse.Namespace) -> None:
    items = load_items()
    eligible: Dict[str, Tuple[Dict[str, Any], Path, str]] = {}
    skipped: Dict[str, List[str]] = {}
    for item_id, record in sorted(items.items()):
        blockers = archive_blockers(item_id, record[0], items)
        if blockers:
            skipped[item_id] = blockers
        else:
            eligible[item_id] = record
    if not eligible:
        print("No tasks eligible for archiving.")

    original_index = (
        ARCHIVE_INDEX.read_text(encoding="utf-8") if ARCHIVE_INDEX.is_file() else ""
    )
    index_entries = parse_archive_index(original_index)

    # Validate every move and index update before changing project files.
    moves: List[Tuple[Path, Path]] = []
    for item_id, record in eligible.items():
        source = ITEMS_D / item_id
        destination = ARCHIVE_D / item_id
        if destination.exists():
            raise GHDLError(
                "Archive destination already exists: {}".format(relative(destination))
            )
        title = record[0].get("title")
        if not isinstance(title, str) or not title.strip():
            raise GHDLError(
                "{} has no valid title; cannot update archive INDEX.md".format(item_id)
            )
        moves.append((source, destination))
        index_entries[item_id] = " ".join(title.split())

    moved: List[Tuple[Path, Path]] = []
    try:
        ARCHIVE_D.mkdir(parents=True, exist_ok=True)
        for source, destination in moves:
            shutil.move(str(source), str(destination))
            moved.append((source, destination))
        atomic_write_text(ARCHIVE_INDEX, archive_index_text(index_entries))
        refresh_board(load_items())
    except Exception:
        for source, destination in reversed(moved):
            if destination.exists() and not source.exists():
                source.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(destination), str(source))
        atomic_write_text(ARCHIVE_INDEX, original_index)
        try:
            refresh_board(load_items())
        except Exception:
            pass
        raise

    for item_id, record in sorted(eligible.items()):
        print("ARCHIVED {} — {}".format(item_id, record[0].get("title", "(untitled)")))
    for item_id, reasons in sorted(skipped.items()):
        print("SKIPPED {} — {}".format(item_id, "; ".join(reasons)))
    print("Archived: {} | Skipped: {}".format(len(eligible), len(skipped)))


def command_restore(args: argparse.Namespace) -> None:
    item_id = args.item_id
    source = ARCHIVE_D / item_id
    destination = ITEMS_D / item_id
    if not (source / "task.md").is_file():
        raise GHDLError("Archived task not found: {}".format(item_id))
    if destination.exists():
        raise GHDLError("Active task already exists: {}".format(item_id))
    metadata, _content = read_metadata(source / "task.md")
    if metadata.get("id") != item_id:
        raise GHDLError(
            "Archived task directory and metadata ID do not match for {}".format(
                item_id
            )
        )
    original_index = (
        ARCHIVE_INDEX.read_text(encoding="utf-8") if ARCHIVE_INDEX.is_file() else ""
    )
    entries = parse_archive_index(original_index)
    entries.pop(item_id, None)
    moved = False
    try:
        ITEMS_D.mkdir(parents=True, exist_ok=True)
        shutil.move(str(source), str(destination))
        moved = True
        atomic_write_text(ARCHIVE_INDEX, archive_index_text(entries))
        refresh_board()
    except Exception:
        if moved and destination.exists() and not source.exists():
            shutil.move(str(destination), str(source))
        atomic_write_text(ARCHIVE_INDEX, original_index)
        raise
    print("RESTORED {} — {}".format(item_id, metadata.get("title", "(untitled)")))


def command_board(_args: argparse.Namespace) -> None:
    items = load_items()
    refresh_board(items)
    print("Regenerated ghdl/BOARD.md ({} work items).".format(len(items)))


def command_validate(_args: argparse.Namespace) -> None:
    items = load_items()
    errors = validate_items(items, check_board=True)
    if errors:
        print("GHDL validation FAILED:", file=sys.stderr)
        for error in errors:
            print("- " + error, file=sys.stderr)
        raise GHDLError("{} validation error(s)".format(len(errors)))
    print("GHDL validation PASS")
    active: Dict[str, int] = {}
    for metadata, _path, _content in items.values():
        if metadata.get("status") in ACTIVE_STATUSES:
            key = metadata.get("worktree") or "(missing)"
            active[key] = active.get(key, 0) + 1
    print("Work items: {} | Active worktrees: {}".format(len(items), len(active)))
    for key, count in sorted(active.items()):
        print("- {}: {} / {}".format(key, count, WIP_LIMIT))


def command_next(_args: argparse.Namespace) -> None:
    items = load_items()
    errors = validate_items(items, check_board=True)
    if errors:
        raise GHDLError(
            "Project state is invalid; run validate and fix errors before pulling work:\n- "
            + "\n- ".join(errors)
        )
    candidates = []
    for metadata, path, _content in items.values():
        if metadata.get("status") == "READY" and all(
            dependency_status(dep, items) == "DONE"
            for dep in item_dependencies(metadata)
        ):
            candidates.append((metadata, path))
    candidates.sort(
        key=lambda pair: (PRIORITIES.index(pair[0]["priority"]), pair[0]["id"])
    )
    current_key = current_worktree_key()
    active_here = [
        item_id
        for item_id, (metadata, _path, _content) in items.items()
        if metadata.get("status") in ACTIVE_STATUSES
        and metadata.get("worktree") == current_key
    ]
    if active_here:
        print(
            "WIP slot in worktree '{}' is occupied by {}.".format(
                current_key, ", ".join(active_here)
            )
        )
        return
    if not candidates:
        print(
            "No READY items available. Refine the next useful BACKLOG item or resolve blockers."
        )
        return
    print("READY items (priority order):")
    for metadata, path in candidates:
        print(
            "- {} [{}] {} ({})".format(
                metadata["id"], metadata["priority"], metadata["title"], relative(path)
            )
        )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="GHDL project-state helper")
    sub = parser.add_subparsers(dest="command", required=True)

    init_parser = sub.add_parser("init", help="initialize project files from templates")
    init_parser.set_defaults(func=command_init)

    new_parser = sub.add_parser("new", help="create a BACKLOG work item")
    new_parser.add_argument("--title", required=True)
    new_parser.add_argument("--type", choices=ITEM_TYPES, default="feature")
    new_parser.add_argument("--priority", choices=PRIORITIES, default="P2")
    new_parser.add_argument("--parent")
    new_parser.add_argument(
        "--depends-on", help="comma-separated prerequisite item IDs"
    )
    new_parser.add_argument(
        "--id-suffix", type=int, help="explicit timestamp collision suffix (1-99)"
    )
    new_parser.set_defaults(func=command_new)

    transition_parser = sub.add_parser(
        "transition", help="perform a guarded work-item transition"
    )
    transition_parser.add_argument("item_id")
    transition_parser.add_argument("status", choices=STATUSES)
    transition_parser.add_argument("--reason")
    transition_parser.add_argument(
        "--worktree", help="override detected Git branch/worktree key"
    )
    transition_parser.set_defaults(func=command_transition)

    archive_parser = sub.add_parser(
        "archive", help="archive items with terminal dependency relationships"
    )
    archive_parser.set_defaults(func=command_archive)

    restore_parser = sub.add_parser("restore", help="restore one archived item by ID")
    restore_parser.add_argument("item_id")
    restore_parser.set_defaults(func=command_restore)

    board_parser = sub.add_parser("board", help="regenerate the Kanban board")
    board_parser.set_defaults(func=command_board)

    validate_parser = sub.add_parser(
        "validate",
        help="validate metadata, dependencies, execution, evidence, and board",
    )
    validate_parser.set_defaults(func=command_validate)

    next_parser = sub.add_parser(
        "next", help="list READY items whose dependencies are DONE"
    )
    next_parser.set_defaults(func=command_next)
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.func(args)
        return 0
    except GHDLError as exc:
        print("GHDL ERROR: {}".format(exc), file=sys.stderr)
        return 2
    except OSError as exc:
        print("GHDL I/O ERROR: {}".format(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
