# Product context — GHDL

## Product outcome

Provide a lightweight, tool-agnostic development process that lets humans and AI agents continuously turn software goals into small, independently verifiable deliveries while preserving project context and execution history in Git.

## Users and primary workflows

- Developers collaborating with one or more AI coding agents.
- Teams that need persistent project progress across models, tools, sessions, and contributors.
- Agents that need a deterministic next action, explicit dependencies, and objective completion evidence.

## Product boundaries

### In scope

- Repository-local Kanban backlog and persistent work-item history.
- Just-in-time refinement of the next deliverable slice.
- One compact execution plan per active item, with explicit dependencies.
- Evidence-based verification and review.
- Tool- and model-independent instructions and state files.

### Out of scope

- Sprint ceremonies, story points, velocity, or time-based planning.
- Full upfront decomposition of an entire product.
- Hosted task tracking or a mandatory external service.
- A model-specific runtime, orchestration engine, or claim of automatic parallelism.

## Constraints

- Technical: Node >= 18 built-ins only (zero runtime dependencies); Markdown and JSON metadata remain inspectable in Git.
- Operational: one active item per worktree by default; state survives model/session changes.
- Security/privacy: no secrets or private user data in project artifacts; consequential actions require explicit approval.
- Interoperability: usable by different LLM providers, IDE assistants, terminal agents, and humans.

## Quality bar

- One authoritative process instruction file: `AGENTS.md`.
- Task records own scope and status; the board is generated.
- Each execution fact is stored once in a single run-state table.
- Transitions, dependencies, WIP limits, and evidence are validated by the helper.
- A task is DONE only when all acceptance criteria, checks, and execution nodes have evidence.
