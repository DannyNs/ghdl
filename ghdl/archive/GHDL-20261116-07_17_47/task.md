<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261116-07_17_47",
  "title": "Fix type error in parse_node_sections setdefault call",
  "type": "bug",
  "priority": "P2",
  "status": "DONE",
  "parent": null,
  "depends_on": [],
  "owner": "agent",
  "worktree": "main",
  "blocked_reason": null,
  "resume_status": null,
  "cancel_reason": null,
  "created": "2026-11-16",
  "updated": "2026-11-16"
}
GHDL_ITEM_END -->

# Fix type error in parse_node_sections setdefault call

## Outcome

The static-analysis type error in `parse_node_sections` (`.ghdl/scripts/ghdl.py`, line 418: `Argument of type "str | None" cannot be assigned to parameter "key" of type "str"` on the `sections.setdefault(current, {})` call) is resolved without changing runtime behavior.

## Context

The run-state redesign item `GHDL-20261115-21_58_07` (DONE) introduced `parse_node_sections`, which tracks the current node heading in a variable typed `Optional[str]`. The type checker flags `sections.setdefault(current, {})` because at that point it cannot prove `current` is non-None. Runtime behavior is correct and all 20 tests pass; this is a lint/type-consistency cleanup flagged as an action item in the completed thread.

## Scope

### In scope

- `.ghdl/scripts/ghdl.py`: fix the type error at line 418 in `parse_node_sections` so the key passed to `setdefault` is known non-None (e.g. bind the heading group to a local `str` variable before calling `setdefault`). No behavior change.

### Out of scope

- The many pre-existing style warnings in `ghdl.py` (f-string vs `.format`, `typing.List/Dict/Tuple` deprecations, `X | None` annotations) — explicitly left untouched per the completed thread's notes.
- Any change to templates, tests, instructions, or item state files.

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: Diagnostics for `.ghdl/scripts/ghdl.py` show no error in `parse_node_sections` (the line 418 type error is gone), and the function's runtime behavior is unchanged.
- AC-2: `python -m unittest discover -s tests` passes with all tests green.
- AC-3: `python .ghdl/scripts/ghdl.py validate` reports PASS for both work items, and the compile check `python -c "from pathlib import Path; compile(Path('.ghdl/scripts/ghdl.py').read_text(encoding='utf-8'), 'ghdl.py', 'exec')"` succeeds.

## Constraints and assumptions

- Constraints: Python standard library only; minimal edit (KISS) — fix the type error without restructuring surrounding code or touching unrelated warnings; preserve pre-existing user modifications in the working tree.
- Assumptions: `re.Match.group(1)` is typed as returning `str`, so binding it to a local variable gives the type checker a provably non-None key.

## Dependencies and decisions

- Dependency rationale: none — follow-up cleanup of completed item GHDL-20261115-21_58_07, which is DONE.
- Decisions: use a local `str` variable for the heading group instead of changing the function's typing style (the codebase uses `typing.Optional`, so PEP 604 syntax would be inconsistent).
- Open questions: none.

## Risks and approvals

- Risk: low — single-line-level edit in one helper function; behavior preserved by the existing test suite.
- Rationale: type-checker-only complaint; mitigated by re-running the full unit-test suite, compile check, and `validate` (per Maintaining GHDL).
- Approval required before: nothing — user explicitly requested this fix as an action item in the completed thread.

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->

- Pre-existing working-tree changes (`.ghdl/`, `AGENTS.md`, `README.md`, `VERSION`, `tests/test_ghdl.py`, etc.) are user work — preserved untouched; this item edits only `.ghdl/scripts/ghdl.py`.
