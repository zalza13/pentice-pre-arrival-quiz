# The pre-arrival quiz

Pentice sends guests a short quiz before arrival, generated from their building's house rules. The results help front desk staff see which rules guests misunderstand, especially parking, noise, check-in, and deposits. The application uses Node.js and TypeScript.

## STOP before acting on an unclear task

If the request is ambiguous, lacks the specifics needed for its stated deliverable, or conflicts with an earlier prompt or an approved decision, stop the task before making changes. Report `STOP`, name the exact gap or conflict, and ask the human for the smallest clarification needed. Resume after the human resolves it. Do not guess the intended behavior or silently treat a later prompt as overriding an earlier one.

This applies to the orchestrator writing technical prompts, the consultant reviewing decisions, and the developers executing prompts. Read-only inspection to identify what is missing is permitted. An explicitly requested comparison can present options while leaving the decision with the human.

## Work in one bounded task

- Use the [agent workflow and prompt template](docs/agent-workflow.md). The human describes the goal in natural language. The orchestrator turns it into one technical recipe with a clear finish line. The human directs the work and approves changes to project rules and practices.
- Work within the [four-hour challenge plan](docs/grading-draft.md#checkpoint-after-tooling-review). Use the simplest implementation that meets the slice's acceptance checks, and record refinements and unfinished work for the submission and async defense.
- Follow the approved task scope and consult the [Pentice challenge brief](../Pentice_Forward-Engineer_Challenge_Type-A.pdf) for product and grading requirements. The workflow has the brief's main requirements and links to the two sample house-rule files.
- For Node.js or TypeScript work, load or read the [Pentice Node.js and TypeScript skill](.agents/skills/pentice-node-typescript/SKILL.md).
- The current phase is the Part 2 rules-update slice. The approved scope adds `POST /buildings/:buildingId/rules-revisions` and `GET /stays/:stayId/inbox` on the local server, keeps synthetic stays, revisions, and inbox messages in `data/rule-updates.sqlite`, and sends one update per affected stay and revision to upcoming stays that have a pre-arrival message. Weekly publication is manual and delivery is the local inbox. The quiz attempt flow, scorer, and front-desk routes stay unchanged. Retake eligibility, rule agreement, authentication, deployment, and the remaining engineering proposals take effect after explicit human approval.
