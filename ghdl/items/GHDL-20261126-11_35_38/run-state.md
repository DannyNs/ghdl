# Run state — GHDL-20261126-11_35_38

- Revision: 1
- Started: 2026-11-26
- Last updated: 2026-11-26

## Discovery

- Git status: `main...origin/main`; pre-existing modified path: `AGENTS.md` (user's invariant-7 addition — preserved, doc updates build on it). Untracked: this item's `ghdl/items/`.
- Existing user changes to preserve: uncommitted `AGENTS.md` edit; all of `.ghdl/`, `tests/test_ghdl.py`, `ghdl/archive/*` are existing work (the Python helper and its tests remain until the Node rewrite is verified, then removed per scope).
- Relevant files and conventions: `.ghdl/scripts/ghdl.py` (1367 lines, stdlib-only; ROOT = script's grandparent dir); templates in `.ghdl/templates/{product,task,run-state}.md`; 20-test unittest suite in `tests/test_ghdl.py` that copies `.ghdl/` + `AGENTS.md` into a temp root and drives the module API plus one subprocess entrypoint test; reference package shape from `bp-bridge`: flat ESM package, single main script as `bin`, zero deps, `engines.node >= 18`.
- Available verification commands: `node --test tests/` (ported suite), `npm pack` (tarball inspection for AC-1), global install smoke test of the converted CLI (`ghdl validate` in this repo; `init` in a temp dir) — per Maintaining GHDL, adapted to Node.

## Execution plan and status

<!-- Compact state table — the only machine-parsed part. One row per node; keep cells short. -->

| Node      | Type      | Depends on | Status | Attempts |
| --------- | --------- | ---------- | ------ | -------: |
| DISCOVER  | inspect   | —          | PASS   |        1 |
| IMPLEMENT | implement | DISCOVER   | PASS   |        2 |
| VERIFY    | verify    | IMPLEMENT  | PASS   |        1 |
| REVIEW    | review    | VERIFY     | PASS   |        1 |

<!-- One section per node. Descriptive fields live here, not in the table; keep one authoritative place per fact. -->

### DISCOVER

- Goal: Inspect repository and current state
- Inputs: Request, instructions, source, Git state
- Outputs: Findings and checks recorded
- Done when: Relevant context, existing changes, and verification commands are recorded
- Evidence: Discovery section above; full read of ghdl.py (all 1367 lines), all three templates, tests/test_ghdl.py (20 tests), AGENTS.md/README.md command references, bp-bridge package.json shape; git status captured; Python 3.13 + Node v22.22.1 available
- Blocker: —

### IMPLEMENT

- Goal: Deliver the scoped outcome
- Inputs: Work item, discovery findings
- Outputs: Scoped changes and tests
- Done when: Planned change is complete with no unrelated edits
- Evidence: `ghdl.js` (1654 lines) at package root implements all nine subcommands; `package.json` v4.0.0 (`bin.ghdl`, ESM, zero deps, engines >= 18); templates in root `templates/`; ported suite `tests/test_ghdl.test.mjs` (20 tests). Attempt 2: fixed CLI entrypoint guard — `path.resolve(argv[1]) === import.meta.url` silently no-oped under symlinked npm global installs; replaced with `fs.realpathSync.native` comparison on both sides. Also completed doc conversion: README rewritten for the Node model, last `.ghdl/` reference removed from AGENTS.md (Discover step 3), Python artifacts deleted (`.ghdl/`, `tests/test_ghdl.py`, `tests/_regex_probe.py`, `__pycache__/`), stale board regenerated via CLI, `git mv ghdl/board.md ghdl/BOARD.md` to align the index with the file both implementations write.
- Blocker: —

### VERIFY

- Goal: Prove acceptance criteria
- Inputs: Changes, criteria, check commands
- Outputs: Test results and acceptance evidence
- Done when: Required checks pass and every criterion has evidence
- Evidence: `npm test` → 20/20 pass (twice). Global install smoke via installed `ghdl`: fresh temp dir init created full structure; re-init preserved user edits to PRODUCT.md and AGENTS.md; new→READY rejected without AC (exit 2), accepted with AC in the Acceptance-criteria section (exit 0); next listed the READY item; IN_PROGRESS claim created run-state.md; board/validate exit 0; archive moved the item + updated INDEX.md (`GHDL-20261126-12_45_51 Smoke item`), restore returned it. `ghdl validate` in this repo → PASS, exit 0. All five acceptance criteria have PASS evidence in the table above.
- Blocker: —

### REVIEW

- Goal: Review final changes
- Inputs: Diff, task, run state
- Outputs: Review findings
- Done when: No unresolved critical issue; claims match evidence
- Evidence: Full diff reviewed (git status + per-file diffs). Changes map 1:1 to scope: ghdl.js/package.json/templates/tests/test_ghdl.test.mjs added; .ghdl/, tests/test_ghdl.py, tests/_regex_probe.py deleted; AGENTS.md converted (user's invariant-7 edit preserved verbatim); README rewritten for Node model; board regenerated + case-renamed in index. No unrelated changes; no unsupported claims — every acceptance row cites a command actually run this session.
- Blocker: —

## Verification checks

| Check                       | Required? | Exact command / procedure                                                                                                                             | Result | Evidence / reason                                                                                                                                                                 |
| --------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused tests               | Yes       | npm test (node --test "tests/*.test.mjs")                                                                                                             | PASS   | `# pass 20 # fail 0` — run twice: before and after the entrypoint fix; both green                                                                                                 |
| Broader tests               | Assess    | (same suite; no separate broader test set exists)                                                                                                     | N/A    | single suite covers all 20 original cases per AC-3                                                                                                                                |
| Build / type-check / lint   | Yes       | node --check ghdl.js; npm pack + tarball content inspection (AC-1)                                                                                    | PASS   | SYNTAX_OK both runs; tarball `ghdl-4.0.0.tgz` = 8 files: package/{LICENSE,README.md,package.json,AGENTS.md,ghdl.js,templates/product.md,templates/run-state.md,templates/task.md} |
| Manual / integration checks | Yes       | global install smoke: npm i -g . then init/new/transition/next/board/validate/archive/restore in temp dir; validate in this repo via installed `ghdl` | PASS   | see VERIFY node evidence below                                                                                                                                                    |
| Final diff review           | Yes       | git status/diff of all changed paths against task scope                                                                                               | PASS   | REVIEW node evidence above                                                                                                                                                        |

## Acceptance evidence

| Criterion ID | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1         | PASS   | package.json: name `ghdl`, bin.ghdl → ./ghdl.js, type module, engines.node >= 18, no dependencies; npm pack succeeded; tarball contains ghdl.js, templates/ (3 files), AGENTS.md (+ LICENSE, README)                                                                                                                                                                                                                                     |
| AC-2         | PASS   | fresh empty temp dir via installed `ghdl init`: created AGENTS.md, ghdl/PRODUCT.md, ghdl/BOARD.md, ghdl/items/, ghdl/archive/INDEX.md; after appending to PRODUCT.md and replacing AGENTS.md content, re-init reported "Product context: preserved" / "AGENTS.md: preserved" and both user edits survived                                                                                                                                |
| AC-3         | PASS   | tests/test_ghdl.test.mjs ports all 20 original cases (init/preservation, adoption side-effects, subprocess entrypoint, new-item contract + ID rules, READY gating, claim run-state creation, WIP limit, node dependency/evidence gates, duplicate node rejection, VERIFY/DONE evidence gates, checkbox rejection, archive eligibility/incoming-outgoing/CANCELLED-terminal/index/restore/malformed-index); `npm test` → 20 pass / 0 fail |
| AC-4         | PASS   | all nine subcommands exercised via installed global `ghdl`: init/new/transition(READY,IN_PROGRESS,CANCELLED-rejected)/next/board/validate/archive/restore; exit codes 0 on success and 2 on GHDL errors (e.g. READY without AC → 2, illegal transition → 2); `--help` lists all nine commands                                                                                                                                            |
| AC-5         | PASS   | `.ghdl/` deleted from repo; grep for `python`/`.ghdl/` across AGENTS.md, README.md, package.json, ghdl.js, templates/, tests/ → no matches; both docs use `ghdl <command>`; installed `ghdl validate` in this repo → "GHDL validation PASS", exit 0                                                                                                                                                                                      |

## Token usage

- Provider/model: UNAVAILABLE
- Input tokens (prompt): UNAVAILABLE
- Output tokens (completion): UNAVAILABLE
- Total tokens: UNAVAILABLE
- Measurement source: UNAVAILABLE — completed before token accounting existed; no provider usage metadata was recorded

## Decisions and replanning

- Revision changes and reasons:
- Decisions: single main script `ghdl.js` at package root (bin target); templates in root `templates/`; consuming repos carry no `.ghdl/`; project root = `process.cwd()`; ESM + node:test; version 4.0.0 held only by `package.json`, `VERSION` deleted — all confirmed by user on 2026-11-26 along with approval for a global install during verification
- Assumptions confirmed or rejected:

## Blockers and follow-up

- Blockers:
- Follow-up backlog IDs:
