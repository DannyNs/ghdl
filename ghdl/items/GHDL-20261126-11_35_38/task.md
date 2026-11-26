<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261126-11_35_38",
  "title": "Convert GHDL into an installable Node package with a global ghdl command",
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
  "created": "2026-11-26",
  "updated": "2026-11-26"
}
GHDL_ITEM_END -->

# Convert GHDL into an installable Node package with a global ghdl command

## Outcome

GHDL is distributed as an npm package (modeled on `bp-bridge`: flat layout, ESM, zero runtime dependencies). After `npm i -g`, the `ghdl` command works from any repository root; `ghdl init` copies `AGENTS.md` and initializes the `ghdl/` state folder from templates. The Python helper is fully replaced by a Node rewrite with identical workflow semantics.

## Context

- This repo **is** the GHDL framework: `.ghdl/scripts/ghdl.py` (1367 lines, stdlib-only) plus `.ghdl/templates/{product,task,run-state}.md`, `AGENTS.md`, `README.md`, `VERSION` (3.0.0), and a 20-test unittest suite in `tests/test_ghdl.py`.
- Reference package shape (`bp-bridge`): root-level `package.json` with `"type": "module"`, a single main script referenced by `bin`, `files` allowlist, `engines.node >= 18`, no dependencies.
- Current install model: copy `AGENTS.md` + `.ghdl/` into each target repo and run `python .ghdl/scripts/ghdl.py ...`. The new model removes the per-repo framework copy entirely; consuming repos carry only `AGENTS.md` (copied by init) and writable state under `ghdl/`.
- Pre-existing uncommitted change: `AGENTS.md` working copy adds invariant 7 (confirm-and-clarify). It is user work — preserve it; this item's edits build on top of the working copy.

## Scope

### In scope

- New npm package at repo root: `package.json` (name `ghdl`, `bin.ghdl` → single main script, `"type": "module"`, `engines.node >= 18`, zero runtime deps, `files` allowlist).
- Node rewrite of the helper as one main script at the package root (`ghdl.js`), exposing all nine subcommands with identical semantics: `init`, `new`, `transition`, `next`, `board`, `validate`, `archive`, `restore`.
- Project root resolution changes from "script file location" to `process.cwd()` (global CLI runs from the repo root); module exports a context factory so tests can target temp roots.
- Templates move from `.ghdl/templates/` to package-root `templates/`; `ghdl init` copies `AGENTS.md` (only if missing) and creates `ghdl/{PRODUCT.md,BOARD.md,items/,archive/INDEX.md}` preserving existing user files.
- Port of the full 20-test suite to Node's built-in test runner (`tests/test_ghdl.test.mjs`, run via `node --test tests/`).
- Update this repo's `AGENTS.md` and `README.md` so all commands are documented as `ghdl <command>` (no more `python .ghdl/scripts/ghdl.py`), including the Files-and-ownership, Commands, and Maintaining-GHDL sections.
- Remove `.ghdl/` from this repo; version lives only in `package.json`, bumped to 4.0.0 (breaking install model); delete the now-redundant `VERSION` file.

### Out of scope

- Publishing to npm (user action, requires separate approval).
- Any change to workflow semantics: statuses, allowed transitions, WIP limit, dependency/evidence gates, ID format, board format content, archive rules stay identical.
- New CLI flags or features beyond Python parity.
- Editing archived item contents under `ghdl/archive/`.

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: Repo root is a valid npm package — `package.json` has name `ghdl`, a `bin` entry pointing to the single main script at package root, `"type": "module"`, `engines.node >= 18`, zero runtime dependencies; `npm pack` succeeds and its tarball contains the main script, `templates/`, and `AGENTS.md`.
- AC-2: In a fresh empty temp directory (no Git), running the CLI's `init` creates `AGENTS.md`, `ghdl/PRODUCT.md`, `ghdl/BOARD.md`, `ghdl/items/`, and `ghdl/archive/INDEX.md`; re-running `init` after editing `ghdl/PRODUCT.md` preserves the user content; an existing `AGENTS.md` is never overwritten.
- AC-3: The ported suite covers all 20 original test cases (init/preservation, adoption side-effects, CLI entrypoint as subprocess, new-item contract + timestamp/collision/explicit-suffix IDs, READY gating on acceptance criteria and DONE dependencies, claim creating run-state, per-worktree WIP limit, node dependency/evidence gates, duplicate node rejection, VERIFY/DONE evidence gates, checkbox-syntax rejection, archive eligibility/incoming-outgoing rules/CANCELLED-terminal/index/restore/malformed-index) and passes via `node --test tests/`.
- AC-4: All nine subcommands (`init`, `new`, `transition`, `next`, `board`, `validate`, `archive`, `restore`) are available with the same flags, exit codes (0 success / 2 GHDL error), and stdout/stderr contract as `ghdl.py`; `--help` lists them.
- AC-5: After conversion this repo contains no `.ghdl/` directory and no references to `python .ghdl/scripts/ghdl.py` in `AGENTS.md` or `README.md`; commands are documented as `ghdl <command>`; running the converted CLI's `validate` in this repo reports PASS.

## Constraints and assumptions

- Constraints: Node >= 18 built-ins only (no runtime dependencies); keep the single-main-script, flat package shape of bp-bridge; workflow semantics unchanged; preserve all user work including the uncommitted `AGENTS.md` invariant-7 edit; write artifacts with `\n` line endings.
- Assumptions: users install globally (`npm i -g`) or per-project and run from the repo root; this repo dogfoods its own package (its AGENTS.md instructs `ghdl <command>`); a global `npm i -g` of the local package during verification is acceptable with user approval.

## Dependencies and decisions

- Dependency rationale: none — no other items are prerequisites.
- Decisions: single main script `ghdl.js` at package root (bin target), templates in root `templates/`, consuming repos carry no `.ghdl/`, project root = `process.cwd()`, ESM + node:test, version 4.0.0 held only by `package.json` (`VERSION` deleted).
- Open questions: none — see confirmation request for the two flagged decisions (version bump to 4.0.0 / deleting `VERSION`; global install during verification).

## Risks and approvals

- Risk: medium — a full rewrite of a 1367-line helper; mitigated by porting the entire existing test suite first-class and keeping semantics identical.
- Rationale: behavior parity is proven by the ported suite plus `validate` in this repo; no network or model calls are introduced.
- Approval required before: global `npm i -g` of the local package (modifies user's npm environment); deleting `VERSION`.

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->
