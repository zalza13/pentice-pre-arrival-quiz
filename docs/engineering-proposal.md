# Engineering proposal

**Pending human approval.** P1, P2, and P3 are proposed project practices. Treat them as recommendations until the human explicitly approves the items to adopt. The challenge requirements are in the [agent workflow](agent-workflow.md#project-inputs).

## P1. One deployable backend with Clean Architecture boundaries

Use a single Node.js application with a small core and adapters. Keep deterministic business rules independent of HTTP, storage, Markdown fetching, and the LLM, so the same scoring logic can be exercised with synthetic inputs and used by the live API. Organize code around quiz behavior and introduce interfaces at the boundaries the core needs. Start with concrete adapters selected for the first approved slice. [Microsoft Clean Architecture reference](https://github.com/dotnet/docs/blob/main/docs/architecture/modern-web-apps-azure/common-web-application-architectures.md#clean-architecture), [original Ports and Adapters pattern](https://alistair.cockburn.us/hexagonal-architecture)

| Part | Responsibility |
| --- | --- |
| Domain | Question and answer invariants, deterministic scoring and weights, and agreed attempt rules. |
| Application | Coordinate generation, starting or loading an attempt, submission, and operations reporting. Define the contracts it needs for I/O. |
| Adapters and startup | Translate HTTP requests, fetch Markdown, call the LLM, persist attempts, and wire the application together. |

Keep the runtime agent focused on question generation from the selected building's rules. Validate its result before presenting or storing questions. Use deterministic application logic for grading and reporting. A timeout or rejected result should take the approved fallback path. A fallback quiz should be grounded in the same building's rules. [Pentice brief, pp. 2–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2), [OWASP LLM prompt and output guidance](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.md)

## P2. A small TypeScript toolchain with repeatable checks

- Select and record a supported Node.js LTS major that works on the intended host. Agree on the package manager, module system, TypeScript version, and build command in the tooling slice. Keep development and verification on the agreed runtime and commit the package manager's lockfile. [Node.js Release Working Group](https://github.com/nodejs/Release#release-schedule), [Node.js dependency guidance](https://github.com/nodejs/learn/blob/main/pages/getting-started/security-best-practices.md)
- Enable TypeScript `strict` and run an explicit compiler check such as `tsc --noEmit` when the build supports that check. Keep runtime module resolution and TypeScript settings aligned. [TypeScript strict option source](https://github.com/microsoft/TypeScript-Website/blob/v2/packages/tsconfig-reference/copy/en/options/strict.md), [TypeScript module reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html), [Node.js TypeScript source documentation](https://raw.githubusercontent.com/nodejs/node/main/doc/api/typescript.md)
- Start with a small test runner such as `node:test` if it suits the approved setup. Exercise scoring with table-driven examples and test the integration paths affected by each slice, including malformed generation and timeout fallback. Use controllable provider responses for repeatable tests. [Node.js test runner source documentation](https://raw.githubusercontent.com/nodejs/node/main/doc/api/test.md)

## P3. Controls for the three external boundaries

- **Rules URL.** Read it from server configuration. Restrict fetches to approved HTTPS hosts, apply the same policy to redirect destinations or disable redirects, and bound the response time and size. [OWASP server-side request guidance](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.md)
- **LLM.** Treat the Markdown and model responses as untrusted data. Check the result's structure and domain invariants, such as four distinct options and valid correct-option references. Require source evidence for each question and reject unsupported questions under the approved policy. A matching quote alone cannot establish that a question and its answer are supported. Keep credentials out of prompts and logs and use the timeout and fallback from the generation recipe. [OWASP input validation](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Input_Validation_Cheat_Sheet.md), [OWASP LLM prompt and output guidance](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.md)
- **HTTP.** Validate request bodies and return an explicit guest-facing response that keeps answer keys server-side while the quiz is open. Before exposing any guest or front desk endpoints beyond local synthetic testing, agree on how access is scoped and enforced. Keep provider keys in environment configuration with names only in `.env.example`. [OWASP input validation](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Input_Validation_Cheat_Sheet.md), [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [Pentice brief, p. 4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=4)

## Candidate task order

Use this as a planning outline. Turn only the selected slice into a recipe, after settling the decisions that affect it.

| Slice | Decide before implementation | Completion evidence |
| --- | --- | --- |
| Tooling | Node major, package manager, module format, compiler and test commands. | The agreed runtime and checks run locally. |
| Scoring | Mixed selections and excess selections, empty and duplicate answers, precision and rounding, and when a partially correct answer counts as missed. | Hand-calculated examples agree with unit tests for per-question scores and geometric weighting. |
| Rules and generation | URL configuration, prompt and model contracts, unsupported questions, and fallback behavior. Split fetching and generation into separate recipes if their contracts can be tested independently. | Both supplied buildings work through configuration, and invalid or timed-out model results take the expected fallback path. |
| Attempts and storage | Attempt lifecycle, reload and retry behavior, retakes, snapshot immutability, and SQLite driver choice. | Database integration checks show how an attempt persists and what a reload or duplicate submission does. |
| Guest API | Exact operations, request and response shapes, access rules, and when answers are revealed. Decide whether delivery is in scope for the challenge build and, if so, the trigger and channel. | Documented HTTP calls show a guest completing a persisted attempt. |
| Front desk results | Passing, who can see which results, what counts as a miss, and how to group and use the most-missed list. | A synthetic dataset produces the agreed per-attempt result and front desk report. |
