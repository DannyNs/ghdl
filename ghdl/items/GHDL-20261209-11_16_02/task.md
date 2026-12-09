<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261209-11_16_02",
  "title": "Require token accounting in run-state before DONE",
  "type": "feature",
  "priority": "P1",
  "status": "DONE",
  "parent": null,
  "depends_on": [],
  "owner": "agent",
  "worktree": "main",
  "blocked_reason": null,
  "resume_status": null,
  "cancel_reason": null,
  "created": "2026-12-09",
  "updated": "2026-12-09"
}
GHDL_ITEM_END -->

# Require token accounting in run-state before DONE

## Outcome

Every work item must carry actual LLM token usage (provider/model, input, output, total, measurement source) in its `run-state.md` before it can transition to `DONE`; the `ghdl` helper enforces this at the DONE gate and during `validate`.

## Context

- The run-state template previously had a `Token usage` section that was removed; no token rule exists in AGENTS.md and `ghdl.js` does not validate tokens.
- Two pre-existing DONE items (`GHDL-20261126-11_35_38`, `GHDL-20261126-12_57_27`) have run-states without a token section; they must be backfilled with an honest UNAVAILABLE record so repo-wide validation keeps passing.
- The global `ghdl` CLI is a symlink to this repository, so edits are exercised directly by the installed command.

## Scope

### In scope

- `templates/run-state.md`: add `## Token usage` section (5 fields: Provider/model, Input tokens (prompt), Output tokens (completion), Total tokens, Measurement source) initialized to PENDING.
- `AGENTS.md`: add a "Token accounting (required)" rule set and one DONE-gate bullet in stage E referencing it.
- `ghdl.js`: parse the token section and enforce at DONE only (`requireDone`): section present with all 5 fields; no empty/PENDING values; counts are integers or exactly UNAVAILABLE; when numeric, total = input + output; UNAVAILABLE requires a reason recorded in Measurement source.
- `tests/test_ghdl.test.mjs`: extend `prepareDoneEvidence()` to fill valid token bullets; add focused tests for missing section, PENDING values, sum mismatch, and UNAVAILABLE-with-reason acceptance.
- Backfill the two pre-existing DONE run-states with UNAVAILABLE + reason (no invented counts).
- `README.md`: mention token usage in the run-state contents list.

### Out of scope

- Cost/dollar computation or pricing tables.
- Per-call or per-node token logging; aggregation is one task-level record.
- Board display, archive index changes, other templates, version bump (user may request separately).

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: `templates/run-state.md` contains a `## Token usage` section with all five fields initialized to PENDING.
- AC-2: AGENTS.md mandates actual provider-reported counts aggregated across calls, forbids LLM self-estimation, requires total = input + output, and allows UNAVAILABLE only with an explicit reason; the stage-E DONE conditions reference token accounting.
- AC-3: `ghdl transition <ID> DONE` (and `validate`) fails with a clear error for a missing section, PENDING/empty values, non-integer counts, or total != input + output, and passes when the section is complete and consistent — proven by new tests in the suite.
- AC-4: Both pre-existing DONE items carry an UNAVAILABLE token record with reason; repo-wide `ghdl validate` exits 0.
- AC-5: `node --check ghdl.js`, `npm test`, and `ghdl validate` all pass after the change.

## Constraints and assumptions

- Constraints: changes must be small and incremental; existing flow (in-flight items on old templates, mid-work PENDING sections) must not break — enforcement is DONE-only via `requireDone`.
- Assumptions: UNAVAILABLE reason lives in the Measurement source field (no sixth bullet); no version bump unless requested.

## Dependencies and decisions

- Dependency rationale: none; no other item gates this work.
- Decisions: user confirmed the task contract on 2026-12-09, including the two veto points (reason in Measurement source; no version bump).
- Open questions: none.

## Risks and approvals

- Risk: low — additive validation at a single gate plus template/docs updates; backward compatibility handled by backfilling existing DONE items.
- Rationale: enforcement is scoped to `requireDone`, so BACKLOG/READY/IN_PROGRESS/VERIFY flows are untouched.
- Approval required before: none (no destructive, external, or security-relevant action).

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->
