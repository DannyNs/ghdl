<!-- GHDL_ITEM_BEGIN
{
  "id": "GHDL-20261113-18_43_40",
  "title": "Instruct agents to fill unfilled PRODUCT.md",
  "type": "chore",
  "priority": "P2",
  "status": "DONE",
  "parent": null,
  "depends_on": [],
  "owner": "agent",
  "worktree": "main",
  "blocked_reason": null,
  "resume_status": null,
  "cancel_reason": null,
  "created": "2026-11-13",
  "updated": "2026-11-13"
}
GHDL_ITEM_END -->

# Instruct agents to fill unfilled PRODUCT.md

## Outcome

An agent following only `AGENTS.md` knows what to do when it encounters a placeholder-filled (unfilled) `ghdl/PRODUCT.md`: fill it from repository evidence, or ask the user for the missing product context before starting implementation.

## Context

`init` copies `.ghdl/templates/product.md` into `ghdl/PRODUCT.md`, leaving HTML-comment placeholders and empty bullets. README Install step 3 tells humans to "Complete `ghdl/PRODUCT.md`", but AGENTS.md — which agents actually follow — never instructs an agent on what to do when the file is still unfilled, so an agent would read the placeholders and proceed without product context.

## Scope

### In scope

- Add one instruction in `AGENTS.md` → Lifecycle A (Discover) step 4: if `PRODUCT.md` still contains template placeholders, fill it from repository evidence or ask the user for outcome/users/boundaries/constraints/quality bar before implementation.
- Clarify README Install step 3 to name the sections to complete and note that agents will do this themselves if they find it unfilled.

### Out of scope

- Changing the `product.md` template itself.
- Adding a helper check (e.g., in `validate`) for placeholder detection — follow-up candidate only.

## Acceptance criteria

<!-- Use unique IDs. Define observable, objectively verifiable outcomes. -->

- AC-1: `AGENTS.md` Discover step 4 contains an explicit instruction that an unfilled/placeholder-filled `ghdl/PRODUCT.md` must be completed (from repository evidence or by asking the user) before implementation begins.
- AC-2: README Install step 3 names the sections to complete and states that agents will fill it themselves if they find it unfilled.

## Constraints and assumptions

- Constraints: keep edits minimal; preserve existing DRY structure of both files; no changes under `.ghdl/`.
- Assumptions: "unfilled" is detectable as template placeholders (HTML comments / empty bullets) in the generated `PRODUCT.md`.

## Dependencies and decisions

- Dependency rationale: none.
- Decisions: instruction lives in Discover step 4 (where PRODUCT.md is first read), not in a new section — keeps one source of truth per fact.
- Open questions: none.

## Risks and approvals

- Risk: low / medium / high → low
- Rationale: prose-only edits to two documentation files; no helper or state changes.
- Approval required before: nothing (user requested the change).

## Delivery notes

<!-- Concise discoveries and follow-up references; execution evidence belongs in run-state.md. -->
