<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261115-21_58_07",
  "title": "Redesign run-state execution plan into compact state table plus per-node sections",
  "type": "refactor",
  "priority": "P2",
  "status": "DONE",
  "parent": null,
  "depends_on": [],
  "owner": "agent",
  "worktree": "main",
  "blocked_reason": null,
  "resume_status": null,
  "cancel_reason": null,
  "created": "2026-11-15",
  "updated": "2026-11-15"
}
GHDL_ITEM_END -->

# Redesign run-state execution plan into compact state table plus per-node sections

## Outcome

The execution plan in `run-state.md` is stored as a compact 5-column state table (Node | Type | Depends on | Status | Attempts) plus one section per node holding Goal/Inputs/Outputs/Done when/Evidence/Blocker, so the status overview is scannable at a glance while long evidence text has room to breathe. The helper validates the new format with exactly the same rules as before.

## Context

The current 11-column execution table (`.ghdl/templates/run-state.md`, parsed by `parse_node_rows` in `.ghdl/scripts/ghdl.py`) is hard to read: wide cells, 200+ character Evidence entries, and positional column coupling (`NODE_COLUMNS` order + hardcoded cell indices 7–10 in `tests/test_ghdl.py::set_node`). The user approved the "compact state table + per-node sections" redesign (Option 2 from the proposal).

## Scope

### In scope

- `.ghdl/templates/run-state.md`: replace the 11-column execution table with a compact state table (`Node | Type | Depends on | Status | Attempts`) plus one `### <NODE>` section per node containing Goal, Inputs, Outputs, Done when, Evidence, Blocker.
- `.ghdl/scripts/ghdl.py`: shrink `NODE_COLUMNS` to the 5 state columns; extend `parse_node_rows` to merge table rows with descriptive fields parsed from per-node sections (Goal/Inputs/Outputs/Done when/Evidence/Blocker); keep every existing validation rule intact.
- `tests/test_ghdl.py`: update `set_node` to write Status/Attempts into the state-table row and Evidence/Blocker into the node section; fix any other coupling to the old column layout (e.g. docstring, duplicate-node test line matching).
- `AGENTS.md` §D: reword the execution-plan contract to describe the compact table + per-node sections.
- Migrate the existing item `ghdl/items/GHDL-20261113-18_43_40/run-state.md` (status DONE) to the new format, preserving all recorded evidence verbatim.

### Out of scope

- Changing verification-checks or acceptance-evidence table formats.
- Backward compatibility with old 11-column run-states beyond migrating the one existing item.
- Any change to task.md metadata, board generation, or transition rules.

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: `python -m unittest discover -s tests` passes (all tests green) with the new format.
- AC-2: `python .ghdl/scripts/ghdl.py validate` reports PASS for the migrated item `GHDL-20261113-18_43_40`, whose run-state.md uses the compact state table + per-node sections and retains all previously recorded evidence.
- AC-3: A freshly claimed item (via `transition ... IN_PROGRESS`) gets a `run-state.md` from the updated template containing the 5-column state table and one section per node, and its validation rules still reject invalid states (duplicate node IDs, PASS without attempts/evidence, dependency not PASS) as covered by the test suite.
- AC-4: `AGENTS.md` §D describes the new contract (compact state table for Node/Type/Depends on/Status/Attempts; per-node sections for Goal/Inputs/Outputs/Done when/Evidence/Blocker) and no longer mandates the 11-column row.

## Constraints and assumptions

- Constraints: Python standard library only; preserve every existing validation rule (unique IDs, DAG acyclicity, required node types, status/attempts bounds, PASS-requires-evidence, dependency-PASS gates); do not revert or disturb pre-existing user modifications in the working tree.
- Assumptions: per-node sections use `### <NODE ID>` headings with `- Field: value` bullets; a missing descriptive field is treated as empty (validator still requires Goal/Inputs/Outputs/Done when non-empty and evidence for PASS).

## Dependencies and decisions

- Dependency rationale: none.
- Decisions: the state table is the single machine-parsed source for Node/Type/Depends on/Status/Attempts; descriptive fields live only in per-node sections (one authoritative place per fact, no duplication). Evidence and Blocker move into node sections; PASS still requires non-empty evidence there. `parse_node_rows` keeps returning the same dict shape so downstream validation code is unchanged.
- Open questions: none.

## Risks and approvals

- Risk: medium — touches helper, template, tests, instructions, and one existing DONE item's run-state.
- Rationale: format change with positional coupling in the test suite; mitigated by running the full unit-test suite plus `validate` after each stage (per Maintaining GHDL).
- Approval required before: nothing — user explicitly requested this change ("ok go with option 2, do all the changes").

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->

- Pre-existing working-tree changes (`.ghdl/`, `AGENTS.md`, `README.md`, `VERSION`, `tests/test_ghdl.py`, etc.) are user work — preserved untouched; this item edits only the files listed in scope.
