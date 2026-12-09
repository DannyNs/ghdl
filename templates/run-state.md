# Run state — {{ITEM_ID}}

- Revision: 1
- Started: {{DATE}}
- Last updated: {{DATE}}

## Discovery

- Git status:
- Existing user changes to preserve:
- Relevant files and conventions:
- Available verification commands:

## Execution plan and status

<!-- Compact state table — the only machine-parsed part. One row per node; keep cells short. -->

| Node      | Type      | Depends on | Status  | Attempts |
| --------- | --------- | ---------- | ------- | -------: |
| DISCOVER  | inspect   | —          | PENDING |        0 |
| IMPLEMENT | implement | DISCOVER   | PENDING |        0 |
| VERIFY    | verify    | IMPLEMENT  | PENDING |        0 |
| REVIEW    | review    | VERIFY     | PENDING |        0 |

<!-- One section per node. Descriptive fields live here, not in the table; keep one authoritative place per fact. -->

### DISCOVER

- Goal: Inspect repository and current state
- Inputs: Request, instructions, source, Git state
- Outputs: Findings and checks recorded
- Done when: Relevant context, existing changes, and verification commands are recorded
- Evidence: —
- Blocker: —

### IMPLEMENT

- Goal: Deliver the scoped outcome
- Inputs: Work item, discovery findings
- Outputs: Scoped changes and tests
- Done when: Planned change is complete with no unrelated edits
- Evidence: —
- Blocker: —

### VERIFY

- Goal: Prove acceptance criteria
- Inputs: Changes, criteria, check commands
- Outputs: Test results and acceptance evidence
- Done when: Required checks pass and every criterion has evidence
- Evidence: —
- Blocker: —

### REVIEW

- Goal: Review final changes
- Inputs: Diff, task, run state
- Outputs: Review findings
- Done when: No unresolved critical issue; claims match evidence
- Evidence: —
- Blocker: —

## Verification checks

| Check                       | Required? | Exact command / procedure | Result  | Evidence / reason |
| --------------------------- | --------- | ------------------------- | ------- | ----------------- |
| Focused tests               | Yes       |                           | PENDING |                   |
| Broader tests               | Assess    |                           | PENDING |                   |
| Build / type-check / lint   | Assess    |                           | PENDING |                   |
| Manual / integration checks | Assess    |                           | PENDING |                   |

## Acceptance evidence

| Criterion ID | Result  | Evidence |
| ------------ | ------- | -------- |
| AC-1         | PENDING |          |

## Token usage

- Provider/model: PENDING
- Input tokens (prompt): PENDING
- Output tokens (completion): PENDING
- Total tokens: PENDING
- Measurement source: PENDING

## Decisions and replanning

- Revision changes and reasons:
- Decisions:
- Assumptions confirmed or rejected:

## Blockers and follow-up

- Blockers:
- Follow-up backlog IDs:
