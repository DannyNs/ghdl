# GHDL 3.0.0 — Graph Harness Development Lifecycle

GHDL is a small, tool-agnostic workflow for planning, implementing, and verifying repository changes: a persistent backlog with explicit dependencies and evidence-based completion. The helper uses only the Python standard library; it does not call a model or access the network. GHDL defines and validates workflow state — it does not execute tasks, spawn agents, or guarantee parallel execution.

## Install

1. Copy `AGENTS.md` and the complete `.ghdl/` directory into the target repository root.
2. Run `python .ghdl/scripts/ghdl.py init`.
3. Complete `ghdl/PRODUCT.md` (outcome, users/workflows, boundaries, constraints, quality bar). If you find it unfilled, the agent will complete it itself per AGENTS.md.
4. Give the requested change to the coding agent. `AGENTS.md` is the single source of truth for workflow, commands, transitions, and read boundaries — follow it when this file and it differ.

## Execution model

Each work item has a `task.md` contract (scope, acceptance criteria, dependencies). When work starts, the helper creates one `run-state.md` containing the execution DAG, node statuses, attempts, checks, acceptance evidence, and blockers; that table is the single source of truth for progress. `BOARD.md` is generated from metadata — never edit it manually.

## Project layout

```text
AGENTS.md                         # process instruction (workflow, commands, boundaries)
.ghdl/                            # read-only framework distribution; inspect only when maintaining GHDL itself
  scripts/ghdl.py                 # standard-library state and board helper
  templates/                      # PRODUCT.md, task.md, run-state.md
ghdl/                             # all writable project state
  PRODUCT.md                      # durable product direction
  BOARD.md                        # generated Kanban view (never edit manually)
  items/<ITEM-ID>/                # task.md + run-state.md per item
  archive/INDEX.md                # routine archive discovery entry point
```

## Commands

All commands run from the repository root; use `python3` or `py -3` if `python` does not invoke Python 3.

```bash
python .ghdl/scripts/ghdl.py init
python .ghdl/scripts/ghdl.py new --title "Add user sign-in" --type feature --priority P1
python .ghdl/scripts/ghdl.py transition <ITEM-ID> READY
python .ghdl/scripts/ghdl.py transition <ITEM-ID> IN_PROGRESS
python .ghdl/scripts/ghdl.py transition <ITEM-ID> VERIFY
python .ghdl/scripts/ghdl.py transition <ITEM-ID> DONE
python .ghdl/scripts/ghdl.py transition <ITEM-ID> BLOCKED --reason "Waiting for API contract"
python .ghdl/scripts/ghdl.py next
python .ghdl/scripts/ghdl.py board
python .ghdl/scripts/ghdl.py validate
python .ghdl/scripts/ghdl.py archive
python .ghdl/scripts/ghdl.py restore <ITEM-ID>
```

Command semantics, allowed transitions, and worktree rules are defined in AGENTS.md → Commands. `next` lists unblocked `READY` items in priority order; fix all `validate` errors before continuing.

## Verify GHDL

After changing the helper, templates, or instructions:

```bash
python -c "from pathlib import Path; compile(Path('.ghdl/scripts/ghdl.py').read_text(encoding='utf-8'), 'ghdl.py', 'exec')"
python -m unittest discover -s tests -v
python .ghdl/scripts/ghdl.py validate
```
