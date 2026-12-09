# GHDL 4.0.0 — Graph Harness Development Lifecycle

GHDL is a lightweight, model-agnostic workflow for delivering repository changes as small, verifiable work items: a persistent Kanban backlog plus one execution plan per active item. The helper is a single Node script (Node >= 18 built-ins only; zero runtime dependencies); it does not call a model or access the network. GHDL defines and validates workflow state — it does not execute tasks, spawn agents, or guarantee parallel execution.

## Install

1. `npm i -g ghdl` (or install this repository globally: `npm i -g <path-to-this-repo>`).
2. In the target repository root, run `ghdl init`. This copies `AGENTS.md` (only if missing) and creates `ghdl/PRODUCT.md`, `ghdl/BOARD.md`, `ghdl/items/`, and `ghdl/archive/INDEX.md`; existing files are never overwritten.
3. Complete `ghdl/PRODUCT.md` (outcome, users/workflows, boundaries, constraints, quality bar). If you find it unfilled, the agent will complete it itself per AGENTS.md.
4. Give the requested change to the coding agent. `AGENTS.md` is the single source of truth for workflow, commands, transitions, and read boundaries — follow it when this file and it differ.

## Execution model

Each work item has a `task.md` contract (scope, acceptance criteria, dependencies). When work starts, the helper creates one `run-state.md` containing the execution DAG, node statuses, attempts, checks, acceptance evidence, token usage, and blockers; that table is the single source of truth for progress. `BOARD.md` is generated from metadata — never edit it manually.

## Project layout

```text
AGENTS.md                         # process instruction (copied by `ghdl init`)
ghdl/                             # all writable project state
  PRODUCT.md                      # durable product direction
  BOARD.md                        # generated Kanban view — never edit manually
  items/<ITEM-ID>/                # task.md + run-state.md per item
  archive/INDEX.md                # routine archive discovery entry point
```

The framework itself ships in the installed `ghdl` npm package (single script + templates); repositories carry no framework copy.

## Commands

All commands run from the repository root as `ghdl <command>`:

```bash
ghdl init
ghdl new --title "Add user sign-in" --type feature --priority P1
ghdl transition <ITEM-ID> READY
ghdl transition <ITEM-ID> IN_PROGRESS
ghdl transition <ITEM-ID> VERIFY
ghdl transition <ITEM-ID> DONE
ghdl transition <ITEM-ID> BLOCKED --reason "Waiting for API contract"
ghdl next
ghdl board
ghdl validate
ghdl archive
ghdl restore <ITEM-ID>
```

Command semantics, allowed transitions, and worktree rules are defined in AGENTS.md → Commands. `next` lists unblocked `READY` items in priority order; fix all `validate` errors before continuing.

## Verify GHDL

After changing the helper, templates, or instructions:

```bash
node --check ghdl.js
npm test
ghdl validate
```
