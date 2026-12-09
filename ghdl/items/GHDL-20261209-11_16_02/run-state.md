# Run state — GHDL-20261209-11_16_02

- Revision: 1
- Started: 2026-12-09
- Last updated: 2026-12-09

## Discovery

- Git status: `main...origin/main`, clean worktree at start (no staged/unstaged/untracked changes).
- Existing user changes to preserve: none; two pre-existing DONE items (`GHDL-20261126-11_35_38`, `GHDL-20261126-12_57_27`) must keep validating after the new gate.
- Relevant files and conventions: `ghdl.js` (single CLI, ~1666 lines; validation in `validateRunState` with `requireDone` option at L679+; table parsing via `parseTable(text, requiredHeader)`); `templates/run-state.md` has no token section currently; tests spawn the real CLI per test in a temp root (`tests/test_ghdl.test.mjs`, 18 tests).
- Available verification commands: `node --check ghdl.js`, `npm test` (node --test), `ghdl validate`; CI runs syntax check + test suite.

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
- Evidence: Discovery section above; DONE gate located in `validateRunState` (`requireDone`, ghdl.js L679+); `parseTable`/`parseAcceptanceEvidence` patterns identified for the new parser; global `ghdl` CLI is a symlink to this repo so edits are exercised directly.
- Blocker: —

### IMPLEMENT

- Goal: Deliver the scoped outcome
- Inputs: Work item, discovery findings
- Outputs: Scoped changes and tests
- Done when: Planned change is complete with no unrelated edits
- Evidence: `templates/run-state.md` gained the 5-field `## Token usage` section; `AGENTS.md` gained the "Token accounting (required)" rules plus a stage-E DONE bullet; `ghdl.js` gained `parseTokenUsage` + DONE-only enforcement in `validateRunState`; tests extended (`prepareDoneEvidence` fills valid tokens, helpers `claimAndVerify`/`rewriteTokenFields`, 3 new gate tests); both pre-existing DONE run-states backfilled with UNAVAILABLE + reason; README mentions token usage. Diff reviewed: only scoped files changed plus regenerated `ghdl/BOARD.md`. One self-inflicted regression (accidentally dropped the "every required check passed" bullet in stage E) was caught in review and restored.
- Blocker: —

### VERIFY

- Goal: Prove acceptance criteria
- Inputs: Changes, criteria, check commands
- Outputs: Test results and acceptance evidence
- Done when: Required checks pass and every criterion has evidence
- Evidence: See Verification checks table below; all required/assessed checks PASS.
- Blocker: —

### REVIEW

- Goal: Review final changes
- Inputs: Diff, task, run state
- Outputs: Review findings
- Done when: No unresolved critical issue; claims match evidence
- Evidence: Full `git diff` reviewed (8 files, +239/-4): all changes in scope; no unrelated edits; BOARD.md change is generated output of `ghdl board`; the one regression found (dropped stage-E bullet) was fixed before this review closed; every claim above maps to a recorded command result.
- Blocker: —

## Verification checks

| Check                       | Required? | Exact command / procedure                                                    | Result | Evidence / reason                                                                |
| --------------------------- | --------- | ---------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| Focused tests               | Yes       | `npm test`                                                                   | PASS   | 23/23 pass, 0 fail (20 pre-existing + 3 new token-gate tests), duration ~11s     |
| Broader tests               | Assess    | —                                                                            | N/A    | Single suite; `npm test` is the entire regression suite and already passed above |
| Build / type-check / lint   | Assess    | `node --check ghdl.js`                                                       | PASS   | Syntax OK (no build/lint config in repo)                                         |
| Manual / integration checks | Assess    | `ghdl validate && ghdl board` on real repo state incl. backfilled DONE items | PASS   | "GHDL validation PASS, Work items: 3"; board regenerated cleanly                 |

## Acceptance evidence

| Criterion ID | Result | Evidence                                                                                                                                                                                                                                                                           |
| ------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1         | PASS   | `templates/run-state.md` diff shows the `## Token usage` section with all five fields initialized to PENDING; run states created after the change (this item's) contain it                                                                                                         |
| AC-2         | PASS   | AGENTS.md contains "Token accounting (required)" with all six rules (actual counts, aggregation incl. retries/subagents, no LLM self-estimation, total = input + output, provider/source recorded, UNAVAILABLE only with reason); stage-E DONE conditions include the token bullet |
| AC-3         | PASS   | New tests "DONE blocks while token usage is incomplete", "DONE rejects token totals that do not add up", "DONE accepts UNAVAILABLE token usage only with a reason" all pass in `npm test` (23/23)                                                                                  |
| AC-4         | PASS   | Both backfilled run-states carry the UNAVAILABLE record; `ghdl validate` exits 0 on repo state (Work items: 3)                                                                                                                                                                     |
| AC-5         | PASS   | `node --check ghdl.js` OK, `npm test` 23 pass / 0 fail, `ghdl validate` PASS — all run after the final edit                                                                                                                                                                        |

## Token usage

- Provider/model: UNAVAILABLE
- Input tokens (prompt): UNAVAILABLE
- Output tokens (completion): UNAVAILABLE
- Total tokens: UNAVAILABLE
- Measurement source: UNAVAILABLE — this item's run state was created from the pre-change template and the agent runtime exposes no per-task provider usage metadata; counts were not estimated or self-reported

## Decisions and replanning

- Revision changes and reasons: Token usage section added manually — this run state was created from the pre-change template before `templates/run-state.md` gained the section.
- Decisions:
- Assumptions confirmed or rejected:

## Blockers and follow-up

- Blockers:
- Follow-up backlog IDs:
