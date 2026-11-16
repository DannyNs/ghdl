# Run state — GHDL-20261115-21_58_07

- Revision: 1
- Started: 2026-11-15
- Last updated: 2026-11-15

## Discovery

- Git status: `main...origin/main`; pre-existing modified/untracked paths include `.ghdl/` (helper, templates), `AGENTS.md`, `README.md`, `VERSION`, `tests/test_ghdl.py`, untracked `ghdl/items/`. All are user work — preserved untouched.
- Existing user changes to preserve: all of the above; this item edits only `.ghdl/templates/run-state.md`, `.ghdl/scripts/ghdl.py`, `tests/test_ghdl.py`, `AGENTS.md` (§D), and migrates `ghdl/items/GHDL-20261113-18_43_40/run-state.md`.
- Relevant files and conventions: execution table parsed positionally by `parse_node_rows` (NODE_COLUMNS order); `tests/test_ghdl.py::set_node` hardcoded cell indices 7–10; platform normalizes/pads markdown tables on save, so test string-matching must be padding-tolerant.
- Available verification commands: `python -c "...compile(...)"` syntax check, `python -m unittest discover -s tests`, `python .ghdl/scripts/ghdl.py validate` (per Maintaining GHDL).

## Execution plan and status

<!-- Compact state table — the only machine-parsed part. One row per node; keep cells short. -->

| Node      | Type      | Depends on | Status | Attempts |
| --------- | --------- | ---------- | ------ | -------: |
| DISCOVER  | inspect   | —          | PASS   |        1 |
| IMPLEMENT | implement | DISCOVER   | PASS   |        1 |
| VERIFY    | verify    | IMPLEMENT  | PASS   |        1 |
| REVIEW    | review    | VERIFY     | PASS   |        1 |

<!-- One section per node. Descriptive fields live here, not in the table; keep one authoritative place per fact. -->

### DISCOVER

- Goal: Inspect repository and current state
- Inputs: Request, instructions, source, Git state
- Outputs: Findings and checks recorded
- Done when: Relevant context, existing changes, and verification commands are recorded
- Evidence: Discovery section above; git status captured; parser contract (NODE_COLUMNS positional mapping) and test coupling (set_node indices 7–10) identified in ghdl.py/tests before editing
- Blocker: —

### IMPLEMENT

- Goal: Deliver the scoped outcome
- Inputs: Work item, discovery findings
- Outputs: Scoped changes and tests
- Done when: Planned change is complete with no unrelated edits
- Evidence: template rewritten to compact 5-column state table + per-node sections; ghdl.py NODE_COLUMNS shrunk to 5 cols and parse_node_rows merges rows with `### <NODE>` section fields (Goal/Inputs/Outputs/Done when/Evidence/Blocker); tests set_node + prepare_done_evidence made padding-tolerant; AGENTS.md §D reworded; existing DONE item's run-state migrated with all evidence preserved verbatim
- Blocker: —

### VERIFY

- Goal: Prove acceptance criteria
- Inputs: Changes, criteria, check commands
- Outputs: Test results and acceptance evidence
- Done when: Required checks pass and every criterion has evidence
- Evidence: unittest: Ran 20 tests — OK; compile syntax check: no error; validate: GHDL validation PASS (Work items: 2). AC-1..AC-4 evidence recorded in Acceptance evidence table
- Blocker: —

### REVIEW

- Goal: Review final changes
- Inputs: Diff, task, run state
- Outputs: Review findings
- Done when: No unresolved critical issue; claims match evidence
- Evidence: Final diff limited to the five in-scope files (template, helper, tests, AGENTS.md §D, migrated DONE item); no unrelated edits; all pre-existing user changes preserved untouched; validation rules unchanged — same dict shape returned by parse_node_rows so downstream gates are intact
- Blocker: —

## Verification checks

| Check                       | Required? | Exact command / procedure                                                                                                   | Result | Evidence / reason                                                                                   |
| --------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------- |
| Focused tests               | Yes       | python -m unittest discover -s tests                                                                                        | PASS   | Ran 20 tests — OK (all pass)                                                                        |
| Broader tests               | Assess    | (same suite; no separate broader test set exists)                                                                           | N/A    | No additional test layer in this repo                                                               |
| Build / type-check / lint   | Yes       | python -c "from pathlib import Path; compile(Path('.ghdl/scripts/ghdl.py').read_text(encoding='utf-8'), 'ghdl.py', 'exec')" | PASS   | Syntax check compiled ghdl.py without error (applies per Maintaining GHDL: helper changed)          |
| Manual / integration checks | Yes       | python .ghdl/scripts/ghdl.py validate                                                                                       | PASS   | "GHDL validation PASS; Work items: 2" — metadata, DAG, WIP, board consistency all valid after edits |

## Acceptance evidence

| Criterion ID | Result | Evidence                                                                                                                                                                                                                   |
| ------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1         | PASS   | python -m unittest discover -s tests → "Ran 20 tests ... OK" (all pass) with the new format                                                                                                                                |
| AC-2         | PASS   | ghdl.py validate → "GHDL validation PASS; Work items: 2"; migrated item GHDL-20261113-18_43_40 run-state uses compact table + per-node sections, all original evidence preserved verbatim                                  |
| AC-3         | PASS   | Fresh claim in test harness generates new-format run-state (5-column state table + node sections); guard tests pass: duplicate node IDs rejected, dependency-PASS gate enforced, DONE requires full node/check/AC evidence |
| AC-4         | PASS   | AGENTS.md §D now specifies `Node                                                                                                                                                                                           | Type | Depends on | Status | Attempts` state table plus per-node Goal/Inputs/Outputs/Done when/Evidence/Blocker sections; 11-column row no longer mandated (grep for old column list in AGENTS.md returns nothing) |

## Decisions and replanning

- Revision changes and reasons: none — plan unchanged since claim.
- Decisions: state table is the only machine-parsed part (Node/Type/Depends on/Status/Attempts); descriptive fields live solely in `### <NODE>` sections; test helpers match rows by leading key cell to stay robust against platform table padding.
- Assumptions confirmed or rejected: per-node `- Field: value` bullets parse correctly under the validator (confirmed — validate PASS).

## Blockers and follow-up

- Blockers:
- Follow-up backlog IDs:
