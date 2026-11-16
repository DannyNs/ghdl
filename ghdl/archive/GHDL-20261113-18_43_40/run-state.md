# Run state — GHDL-20261113-18_43_40

- Revision: 1
- Started: 2026-11-13
- Last updated: 2026-11-13

## Discovery

- Git status: `main...origin/main`; pre-existing modified/untracked paths include `.ghdl/` (helper, templates), `AGENTS.md`, `README.md`, `VERSION`, `ghdl/PRODUCT.md`, `ghdl/archive/*`, `tests/test_ghdl.py`, untracked `ghdl/items/`. All are user work — preserved untouched.
- Existing user changes to preserve: all of the above; this item edits only `AGENTS.md` (Discover step 4) and `README.md` (Install step 3).
- Relevant files and conventions: `init` copies `.ghdl/templates/product.md` into `ghdl/PRODUCT.md` leaving HTML-comment placeholders (verified in `command_init`, ghdl.py L614-624); README Install step 3 told humans to complete it but AGENTS.md gave agents no instruction.
- Available verification commands: `python -c "...compile(...)"` syntax check, `python -m unittest discover -s tests -v`, `python .ghdl/scripts/ghdl.py validate` (per Maintaining GHDL — applies because instructions changed).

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
- Evidence: Discovery section above; git status captured; init placeholder behavior verified in ghdl.py command_init
- Blocker: —

### IMPLEMENT

- Goal: Deliver the scoped outcome
- Inputs: Work item, discovery findings
- Outputs: Scoped changes and tests
- Done when: Planned change is complete with no unrelated edits
- Evidence: AGENTS.md Discover step 4 now instructs completing an unfilled PRODUCT.md (evidence or ask user) before implementation; README Install step 3 names sections + agent behavior. Diff limited to those two lines
- Blocker: —

### VERIFY

- Goal: Prove acceptance criteria
- Inputs: Changes, criteria, check commands
- Outputs: Test results and acceptance evidence
- Done when: Required checks pass and every criterion has evidence
- Evidence: unittest: Ran 20 tests — OK; compile syntax check: no error; validate: GHDL validation PASS. AC-1/AC-2 evidence recorded in Acceptance evidence table
- Blocker: —

### REVIEW

- Goal: Review final changes
- Inputs: Diff, task, run state
- Outputs: Review findings
- Done when: No unresolved critical issue; claims match evidence
- Evidence: Final diff = exactly two prose lines (AGENTS.md Discover step 4; README Install step 3); no unrelated edits; all pre-existing user changes preserved untouched; claims in this file match recorded command outputs
- Blocker: —

## Verification checks

| Check                       | Required? | Exact command / procedure                                                                                                   | Result | Evidence / reason                                                                                                          |
| --------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| Focused tests               | Yes       | python -m unittest discover -s tests -v                                                                                     | PASS   | Ran 20 tests in 2.010s — OK (all pass)                                                                                     |
| Broader tests               | Assess    | (same suite; no separate broader test set exists)                                                                           | N/A    | No additional test layer in this repo                                                                                      |
| Build / type-check / lint   | Yes       | python -c "from pathlib import Path; compile(Path('.ghdl/scripts/ghdl.py').read_text(encoding='utf-8'), 'ghdl.py', 'exec')" | PASS   | Syntax check compiled ghdl.py without error (applies per Maintaining GHDL: instructions changed)                           |
| Manual / integration checks | Yes       | python .ghdl/scripts/ghdl.py validate                                                                                       | PASS   | "GHDL validation PASS; Work items: 1 \| Active worktrees: 1" — metadata, DAG, WIP, board consistency all valid after edits |

## Acceptance evidence

| Criterion ID | Result | Evidence                                                                                                                                                                                                                                                                |
| ------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1         | PASS   | AGENTS.md line: "If `PRODUCT.md` still contains template placeholders (unfilled sections), complete it from repository evidence — or ask the user for the product outcome, users/workflows, boundaries, constraints, and quality bar — before starting implementation." |
| AC-2         | PASS   | README Install step 3: "Complete `ghdl/PRODUCT.md` (outcome, users/workflows, boundaries, constraints, quality bar). If you find it unfilled, the agent will complete it itself per AGENTS.md."                                                                         |

## Decisions and replanning

- Revision changes and reasons:
- Decisions:
- Assumptions confirmed or rejected:

## Blockers and follow-up

- Blockers:
- Follow-up backlog IDs:
