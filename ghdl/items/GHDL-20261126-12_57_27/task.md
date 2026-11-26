<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261126-12_57_27",
  "title": "Prepare repository as a proper GitHub repo — cleanup and push-ready",
  "type": "chore",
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

# Prepare repository as a proper GitHub repo — cleanup and push-ready

## Outcome

The `ghdl` npm package repository is clean, consistent with the Node install model, has minimal CI on GitHub Actions, and its history is committed locally — ready for the user to push to `origin/main` (https://github.com/DannyNs/ghdl.git). **No push is performed** (user decision 2026-11-26).

## Context

- The Node conversion item (`GHDL-20261126-11_35_38`) is DONE but **uncommitted**: working tree has the new package files, doc rewrites, Python deletions, and the `board.md → BOARD.md` rename.
- Leftovers from the old Python model: tracked `VERSION` file (3.0.0 — version now lives only in `package.json`; deletion was already scoped in the conversion item but not executed); `.gitignore` contains only Python entries (`__pycache__/`, `*.py[cod]`).
- `ghdl/PRODUCT.md` constraints still say "Python standard library only" — stale after the rewrite.
- Remote `origin` = https://github.com/DannyNs/ghdl.git, branch `main`; local main is at origin/main (6152a98) plus uncommitted work → push will be a fast-forward, no force needed.
- Local git identity: Daniel Kutyła <daniel.kutyla@example.com> (left as-is; not part of this item).

## Scope

### In scope

- Delete tracked `VERSION` file (version is held only by `package.json`).
- Rewrite `.gitignore`: drop Python-only entries, add Node/npm entries (`node_modules/`, `ghdl-*.tgz` pack artifacts).
- Update `ghdl/PRODUCT.md` constraints: "Python standard library only" → "Node >= 18 built-ins only (zero runtime dependencies)".
- Add `"repository"` field to `package.json` pointing at https://github.com/DannyNs/ghdl.git.
- Add minimal GitHub Actions workflow `.github/workflows/ci.yml`: on push to `main` and PRs, run `node --check ghdl.js` + `npm test` (Node 22).
- Commit the work in two logical commits: (1) the Node package conversion (all changes from the DONE item), (2) this repo-prep cleanup.

### Out of scope

- Publishing to npm.
- Pushing to the remote — user will push themselves after this item completes.
- Creating a new GitHub repository or changing remotes/branches.
- Changing git identity configuration.
- Editing archived items under `ghdl/archive/`.
- Any change to CLI behavior, tests, or templates.

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: No tracked `VERSION` file; `.gitignore` has no Python-only entries and includes `node_modules/` and `ghdl-*.tgz`; `package.json` contains a `repository` field with the GitHub URL.
- AC-2: `ghdl/PRODUCT.md` constraints state Node >= 18 built-ins only (no "Python standard library" wording remains in the file).
- AC-3: `.github/workflows/ci.yml` exists, is valid YAML, and runs `node --check ghdl.js` and `npm test` on push to `main` and pull requests.
- AC-4: After committing, `git status --short` is empty (clean tree) and local main is a fast-forward of origin/main with exactly two new commits (conversion + repo prep).
- AC-5: No push performed — remote `main` SHA is unchanged from before the work; local main is ahead by exactly 2 commits.

## Constraints and assumptions

- Constraints: no CLI/test/template changes; preserve all existing user work; keep CI minimal (single job, Node 22); commits use the existing local git identity.
- Assumptions: pushing directly to `main` matches the established workflow of this repo; the GitHub remote is reachable with current credentials at push time.

## Dependencies and decisions

- Dependency rationale: none — the conversion item is DONE; no other prerequisites.
- Decisions (confirmed by user 2026-11-26): two commits; include a minimal CI workflow; **no push** — repo is left committed and clean for the user to push.
- Open questions: none.

## Risks and approvals

- Risk: low — file deletions/renames of already-scoped leftovers plus additive config; no behavior changes; no external actions.
- Rationale: every change is verifiable via git status/diff and the acceptance checks above.
- Approval required before: none remaining (push removed from scope by user decision).

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->
