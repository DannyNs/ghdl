# GHDL — Graph Harness Development Lifecycle

GHDL is a lightweight, model-agnostic workflow for delivering repository changes as small, verifiable work items: a persistent Kanban backlog plus one execution plan per active item. This file is the **only process instruction**; follow it for every non-trivial change and do not skip lifecycle stages.

## Conventions

- All commands run from the repo root as `ghdl <command>` (the globally installed Node CLI; no per-repo framework copy exists). Lifecycle steps below name only the subcommand.
- Item statuses: `BACKLOG`, `READY`, `IN_PROGRESS`, `VERIFY`, `DONE`, plus side states `BLOCKED`, `CANCELLED`.
- Node statuses: `PENDING`, `READY`, `RUNNING`, `PASS`, `FAIL`, `BLOCKED`, `SKIPPED`.

## Invariants (always in force)

1. **Preserve user work.** Never reset, clean, stash, overwrite, or revert unrelated changes; never perform destructive cleanup to make validation pass — preserve evidence and report the blocker instead.
2. **Dependencies are hard gates.** An item becomes `READY`/`IN_PROGRESS` only when all its dependencies are `DONE`; a node becomes `READY`/`RUNNING`/`PASS` only when all its dependencies are `PASS`. `SKIPPED` never satisfies a dependency.
3. **Evidence, not claims.** A node, check, or acceptance criterion is complete only with recorded evidence; never claim an unrun tool, worker, test, or command ran, and never report a check as passed unless it actually ran and passed.
4. **Bound repairs.** One initial attempt plus at most two repair attempts per node (3 total). Then stop and report `BLOCKED`/`PARTIAL` with evidence; never weaken a test or completion predicate to force success.
5. **Approval required** for destructive data operations, production deployment, permission/security changes, purchases, external communications, or other irreversible/external actions. Never infer approval from silence, previous approval, or tool availability.
6. **No secrets in state files.** Never write secrets, credentials, or private user data into task/run files. When higher-priority safety instructions conflict with this process, follow them.
7. **Confirm and clarify with the user.** Before starting implementation of any item, you MUST present its task contract (outcome, scope, acceptance criteria) to the user and ask whether the task is properly defined; wait for an explicit affirmative answer before claiming it (`transition <ITEM-ID> IN_PROGRESS`). Never infer confirmation from silence or prior approval. At any stage, if anything in the request, scope, constraints, or acceptance criteria is unclear, ambiguous, or has multiple plausible interpretations, you MUST stop and ask a clarifying question — never guess or silently pick an interpretation.

## Token accounting (required)

- Every work item MUST include completed token usage in `run-state.md` before transitioning to DONE.
- Record actual input and output token counts reported by the model provider or inference runtime; aggregate usage across all model calls made for the work item, including retries and subagent calls.
- Never ask the LLM to estimate or self-report token consumption.
- Total tokens MUST equal input tokens + output tokens.
- Record the provider/model and measurement source (where the counts came from).
- If actual usage metadata is unavailable, explicitly record `UNAVAILABLE` with the reason in the Measurement source field. Never invent or estimate counts.

## Code quality (KISS · DRY · YAGNI)

- **Keep solutions simple (KISS).** Prefer the simplest implementation that fully satisfies the requirements; avoid unnecessary abstractions, indirection, configuration options, frameworks, and architectural complexity, and do not solve hypothetical problems. When you have enough information, make a decision and execute — avoid overthinking, unnecessary analysis, and repetitive reasoning loops.
- **Avoid duplication (DRY).** Reuse existing implementations, utilities, types, and established patterns where appropriate; keep each piece of knowledge in one authoritative place. Do not introduce duplicate functionality or parallel sources of truth.
- **Implement only what is needed (YAGNI).** Implement only explicitly required functionality and what is necessary to satisfy acceptance criteria. No speculative features, future-proofing, unused extension points, unnecessary generalization, or work outside the agreed scope.
- **Refactor proportionally.** Do not refactor unrelated code merely because it could be improved; make focused improvements only when they directly support the requested change, reduce complexity, or eliminate duplication without expanding scope.

## Read boundaries

- The GHDL framework ships in the installed `ghdl` npm package (single script + templates); repositories carry no framework copy. Never edit installed package files to make validation pass — report the blocker instead.
- Do not browse `ghdl/archive/`. `ghdl/archive/INDEX.md` is the sole file permitted for routine archive discovery; follow entries into archived directories only when the user explicitly requests historical context or the task genuinely requires knowledge of a previous change.

## Files and ownership

```text
AGENTS.md                         # only process instruction (copied by `ghdl init`)
ghdl/                             # all writable project state
  PRODUCT.md                      # durable product direction
  BOARD.md                        # generated Kanban view — never edit manually
  items/<ITEM-ID>/
    task.md                       # canonical task contract and item metadata
    run-state.md                  # one execution plan + statuses + evidence
  archive/
    INDEX.md                      # only archive file for routine discovery
    <ITEM-ID>/                    # archived item directory
```

## Lifecycle

### A. Discover

Before changing files:

1. Read this file and any more-specific `AGENTS.md` governing target paths.
2. Inspect repository structure, relevant source/tests/configuration, and project conventions; review existing diffs before editing.
3. Run `git status --short --branch`; inspect staged, unstaged, and untracked changes (record when Git is unavailable). Exclude `ghdl/archive/` from searches/inventories by default per Read boundaries.
4. Read `ghdl/PRODUCT.md` and `ghdl/BOARD.md` when present; for resumed work, read the relevant task and run state. If `PRODUCT.md` still contains template placeholders (unfilled sections), complete it from repository evidence — or ask the user for the product outcome, users/workflows, boundaries, constraints, and quality bar — before starting implementation.
5. Identify verification commands from manifests and existing automation — do not guess.
6. Record findings and pre-existing changes in the task or run state; create or update a work item in `ghdl/items/` (stage B) before implementation.

If `ghdl/` is missing, run `init`; initialization preserves existing project files.

### B. Intake and refine

- Search `ghdl/items/` for an existing item representing the outcome; update it rather than creating a duplicate.
- Otherwise: `new --title "..." --type <feature|bug|refactor|chore|spike> --priority P0..P3`.
- Define an observable outcome, bounded scope, exclusions, constraints, assumptions, and unique, objectively verifiable acceptance criteria (`AC-1`, ...). Use only `- AC-1: description` in new tasks — checkbox syntax is invalid; completion evidence belongs only in `run-state.md`.
- Move `BACKLOG → READY` only when scope and acceptance criteria are clear, dependencies are explicit and `DONE` (invariant 2), and the item fits one focused implementation/verification cycle. Split oversized items into independently valuable slices.

### C. Select and claim

1. Run `validate`.
2. Run `next`; choose the highest-priority unblocked `READY` item (`P0` → `P3`). Record why when choosing another.
3. Confirm dependencies are `DONE` (invariant 2) and the worktree WIP slot is free — one active item per worktree; parallel work requires separate Git worktrees/branches with non-overlapping file ownership.
4. Claim exactly one item — but only after the user has explicitly confirmed that the task is properly defined (invariant 7); if anything is unclear, ask first and wait for an answer. `transition <ITEM-ID> IN_PROGRESS` creates `run-state.md` from the template; existing files are never overwritten.

Do not start an unrefined `BACKLOG` item. If no safe `READY` item exists, refine the next useful slice or report the blocker.

### D. Plan and implement

Before implementation, populate the execution plan in `run-state.md` as a compact state table plus one section per node. The state table (the only machine-parsed part) MUST define:

`Node | Type | Depends on | Status | Attempts`

Descriptive fields — `Goal`, `Inputs`, `Outputs`, `Done when`, `Evidence`, `Blocker` — live in a `### <NODE ID>` section under `## Execution plan and status`, one `- Field: value` bullet each. Keep the state table cells short; put long evidence text in the node sections, not the table.

- IDs are unique and stable. Required types: `inspect`, `implement`, `verify`, `review`; add `design` or `human_gate` only when useful.
- The plan is a DAG: every dependency exists, no cycles, each node has a concrete completion predicate; dependencies follow invariant 2 (`SKIPPED` never satisfies a dependency). Keep one row per meaningful outcome, dependency, risk boundary, or verification predicate — not per command.
- Begin statuses at `PENDING`, attempts at `0`. Set `RUNNING` and increment attempts before executing; bound repairs per invariant 4.
- Plan just in time: refine only the next useful deliverable; do not decompose an entire product upfront unless requested.
- After meaningful changes, inspect the diff and record outputs/evidence (invariant 3). When new evidence changes the plan, update the task, increment the run-state revision, and explain why; obtain approval (invariant 5) before materially expanding scope.
- If new facts invalidate downstream work, stop affected nodes, revise the plan, and resume from the earliest invalidated node.

### E. Verify and review

Move `IN_PROGRESS → VERIFY` only when every `inspect`, `design`, `implement`, and `human_gate` node is `PASS` with evidence (invariant 3).

Run applicable checks in this order: 1) focused tests; 2) relevant regression/broader tests; 3) build, type-check, lint, static analysis; 4) manual/integration checks required by acceptance criteria; 5) final diff review. For each check record the exact command/procedure, result (`PASS`, `FAIL`, `BLOCKED`, or `N/A`), and evidence (invariant 3) — explain every `BLOCKED`/`N/A`. Mark an acceptance criterion `PASS` in the run-state evidence table only when proven.

The `verify` and `review` nodes are the verification/review gates; do not add a second gate ledger. `VERIFY → DONE` only when:

- every node is `PASS` with evidence (invariant 3);
- every acceptance criterion has `PASS` evidence;
- every required check passed, and every assessed optional check is `PASS` or justified `N/A`;
- the run-state token usage section is complete: actual counts with total = input + output, or explicit `UNAVAILABLE` with a reason (see Token accounting);
- the `review` node confirms the complete diff has no unresolved critical issue, unrelated changes, or unsupported claims.

If verification fails, return to `IN_PROGRESS`, repair within the retry limit (invariant 4), then repeat verification. If safe completion is impossible, use `BLOCKED` and preserve evidence.

### F. Complete and reassess

- Run `transition <ITEM-ID> DONE`; the helper enforces completion and regenerates `BOARD.md`.
- Do not edit item status metadata directly; update task, run state, and the generated board before finishing, and run `validate` before reporting. A `DONE` item is terminal; create a new item for follow-up work.
- After completion or blocking, record discoveries and create follow-up items when needed — do not silently expand a completed task.
- Stop after delivering the requested outcome; do not pull unrelated backlog work unless requested.

## Commands

```bash
ghdl init
ghdl new --title "..." --type feature --priority P2
ghdl transition <ITEM-ID> READY
ghdl transition <ITEM-ID> IN_PROGRESS
ghdl transition <ITEM-ID> VERIFY
ghdl transition <ITEM-ID> DONE
ghdl transition <ITEM-ID> BLOCKED --reason "..."
ghdl next
ghdl board
ghdl validate
ghdl archive
ghdl restore <ITEM-ID>
```

- `next` — lists `READY` items whose dependencies are `DONE`.
- `board` — regenerates `BOARD.md` from metadata.
- `validate` — checks metadata, dependencies, cycles, WIP, the execution DAG, evidence, and board consistency; fix all errors before continuing.
- `archive` — takes no ID; archives every item whose incoming/outgoing `depends_on` relationships connect only to `DONE`/`CANCELLED` items (the candidate's own status is not a separate condition). Updates `archive/INDEX.md` automatically using `ITEM-ID Title` lines, without brackets.
- `restore <ID>` — moves one archived item back to `items/` and removes its index entry.

Allowed item transitions:

| Current             | Allowed next                                     |
| ------------------- | ------------------------------------------------ |
| `BACKLOG`           | `READY`, `BLOCKED`, `CANCELLED`                  |
| `READY`             | `BACKLOG`, `IN_PROGRESS`, `BLOCKED`, `CANCELLED` |
| `IN_PROGRESS`       | `VERIFY`, `BLOCKED`                              |
| `VERIFY`            | `IN_PROGRESS`, `DONE`, `BLOCKED`                 |
| `BLOCKED`           | recorded previous state, or `CANCELLED`          |
| `DONE`, `CANCELLED` | terminal                                         |

A blocked item needs `--reason` when blocked and when resumed. The helper detects the Git branch as the worktree key; use `--worktree <KEY>` only when branch detection is unavailable or a distinct worktree label is required.

## Maintaining GHDL

After changing the helper, templates, or instructions (in this repository), run all of:

```bash
node --check ghdl.js
npm test
ghdl validate
```

## Final report

End each GHDL task with: **Status** (`DONE`/`PARTIAL`/`BLOCKED`, never stronger than the evidence; never turn skipped or unverified work into success) · **Delivered** (outcome and key paths) · **Acceptance** (criteria met/unmet + evidence) · **Verification** (exact commands, actual results; list checks not run) · **Backlog** (follow-ups or blockers) · **Risks** (remaining risks, assumptions, required human decisions).
