# Pentice grading notes — DRAFT

Use this working note to prepare the final README and walkthrough answers. As decisions are approved or behavior is verified during this project, record the decision, the relevant file or command, and the observed result. Scoring, SQLite persistence, and the local HTTP demo have been independently verified. [Pentice brief, p. 4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=4)

## Confirmed context

The approved stack is Node.js and TypeScript, GroqCloud with `openai/gpt-oss-20b`, and SQLite. The challenge uses synthetic data, including both supplied buildings. Opt-in generation outcome logs are available in the local demo. [Approved stack and project status](../README.md), [Brief requirements and fixtures](agent-workflow.md#project-inputs)

### Verified house rules and fallback versions

Luciano published the two synthetic Markdown files in one public Gist. Terra 6.1 high verified both pinned raw URLs anonymously with redirects disabled. Each returned HTTP 200, was valid UTF-8, and matched its supplied source byte for byte. The standalone validator accepted all five questions in each vetted quiz against its source rules. [Public Gist](https://gist.github.com/zalza13/5840e52965f33e3723aab04496e19fe8)

| Building | Verified raw file | SHA-256 `rulesVersion` for the vetted fallback |
| --- | --- | --- |
| Harbor Lofts | [house-rules-harbor-lofts.md](https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/66767148f65fc87e34e938a905faf220e024f7fc/house-rules-harbor-lofts.md) | `49c87a6a823a24889302860f74faf810a9816dab1a64a63aabe6588e46cb9a71` |
| Pine Court | [house-rules-pine-court.md](https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/ac33ed9daf615aff9b5e970e2fd499f0b3890c77/house-rules-pine-court.md) | `2f5800b315c20cc18442f9b35ad776578b348ef5ad716ddccc1096d84655fd93` |

## Submission and async defense

- The brief budgets about four hours for the build and allows a partial delivery with a written plan. The hiring email gives 48 hours from its timestamp to submit and replaces the live session in the PDF with a short async defense for candidates who pass. [Pentice brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)
- Reply to the hiring email with a public GitHub link or a ZIP archive. The README must contain `HOW TO RUN`, `ASSUMPTIONS`, `NOT BUILT`, `AI LOG`, and `TIME SPENT`, with the five product decisions recorded under `ASSUMPTIONS`. [Submission README](../README.md)
- The documented HTTP walkthroughs cover a synthetic guest attempt, the weighted result, and the most-missed report. Switching the configured Markdown URL exercises the other building. For the async defense, be ready to explain the data flow, attempt immutability, reload behavior, scoring tradeoffs, and the generation fallback. [Pentice brief, pp. 2–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)

## Checkpoint after tooling review

Percentages estimate completion at the 13:26 checkpoint. The project clock starts at the first assistant activity in this session, 10:53:12 local time on December 16. At that checkpoint, about 2 hours 33 minutes of wall-clock time had elapsed (64% of the window), with about 1 hour 27 minutes remaining. The owner approved reporting measured session wall-clock time for the handoff. [Submission time](../README.md#time-spent)

| Task | Done | Status and next outcome | Time cap |
| --- | ---: | --- | ---: |
| Agent setup and architecture review | 100% | Instructions, workflow, baseline commits, and Opus review are complete. | Done |
| Tooling scaffold | 100% | Build, type-check, smoke test, and stale-output cleanup verified. The scaffold is the baseline for the scoring slice. | Done |
| Product decisions | 60% | Scoring and the first attempt lifecycle are settled. Finalize the remaining README decisions as their slices need them. | 15 min |
| Deterministic scoring | 100% | Scorer, typed submission validation, and tests independently verified. | 30 min |
| Attempts and SQLite | 100% | The [Harbor Lofts fixture](fixtures/harbor-lofts-quiz.json) works with SQLite. All 38 tests passed on independent review, with reload, first-submission behavior, and setup-failure cleanup verified. | 45 min |
| First HTTP demo | 100% | Sonnet reported about 3 minutes of implementation. Independent checks passed 41 tests and verified 3.64 with only q2 missed across a server restart. The README includes the walkthrough. | 30 min |
| Publish and fetch house rules | 90% | Both pinned Gist files and the fetch adapter are verified. Exercise both URLs through the configured app. | 15 min |
| Groq generation and fallback | 75% | The standalone provider adapter, shared deadline, targeted repair, and version-matched fallback passed stubbed tests. Connect the service to attempt creation and verify the live path. | 45 min |
| Front desk results | 100% | Per-attempt results and the most-missed report passed independent review. The README walkthrough produced a score of 3.64 and one Parking miss. | 15 min |
| Installation and deployment instructions | 40% | README covers installation, local startup, the SQLite path, and HTTP examples. Final environment setup and fresh-checkout verification are pending. | 20 min |
| Grading evidence, submission, and walkthrough | 40% | Scoring and persistence evidence and the submission headings are in place. Verify the HTTP demo, list unfinished work, and complete the time log. | 15 min |
| Buffer | — | Use for the core flow and grading checks. | 10 min |

The caps total 240 minutes. Weighted completion is about 79%. Next, connect the verified raw rules sources and Groq service to attempt creation. Protect the 20-minute installation handoff. Langfuse can use spare time after the core demo and grading checks. Multiple generation strategies and non-repeating retakes are outside this time budget.

The README handoff should cover the required Node.js and npm versions, `npm ci`, environment setup from `.env.example` and which paths require a Groq key, both raw rules URLs and how to switch between them, the SQLite file location and persistence, build and startup commands, and a copy-ready HTTP smoke test with the expected result. Include the port and persistent storage settings needed to run on another host. Verify that a person or coding agent can follow the steps without files or shell settings from the original workspace.

## Criteria and evidence to collect

### Configured HTTP smoke test

An independent keyless check used both published raw URLs against the HTTP server. Harbor Lofts and Pine Court each returned HTTP 201 with five vetted questions, and SQLite stored the verified rules hash. After switching from Harbor Lofts to Pine Court with the same database, the original attempt reloaded unchanged and scored 3.64 with only `q2` missed. The test suite includes the legacy database migration and the stubbed Groq integration.

With `QUIZ_LLM_LOGS=1`, the configured flow reports one local JSON event per request. The event distinguishes `generated`, `fallback`, and `unavailable`, even when a repair is needed. The logging review passed type-check and all 82 tests. [Generation logging tests](../test/generation-logging.test.ts)

The live Pine Court smoke test used the official Groq endpoint and the published synthetic rules. The initial attempt served the vetted fallback after Node rejected the TLS certificate chain. With `--use-system-ca`, both generation and repair returned HTTP 200, the app accepted five questions, and it saved the rules version and returned HTTP 201. The event recorded `outcome: "generated"` and 4,750 ms. [Node.js CLI documentation](https://nodejs.org/api/cli.html#--use-system-ca)

The Harbor Lofts smoke test at `873ed6f` used the published rules, `--use-system-ca`, and an in-memory SQLite database. One request served the vetted fallback after Groq returned HTTP 400. On the next attempt, Groq returned HTTP 200 and the app returned HTTP 201 with five validated questions. The event recorded `outcome: "generated"` and 2,191 ms. An all-correct submission scored 4 out of 4, and the front desk report returned `All quiz questions correct`.

| Criterion | Draft notes for the final answer | Evidence to collect |
| --- | --- | --- |
| Validate prompts and structured output | Groq uses strict JSON Schema and the application validates shape, source excerpts, keyed dollar amounts, and the order of supported clock ranges. Each repair prompt includes the question and evidence requirements. Semantic checks for conditions and paraphrases remain limited. | Independent checks accepted both fixtures against the full rules and rejected a false deposit key and reversed quiet hours. The shared suite passed all 72 tests. [Validator tests](../test/validate-generated-quiz.test.ts), [Generation tests](../test/generate-quiz.test.ts) |
| Deterministic, tested scoring | The scorer applies the approved multiple-answer penalty and returns unrounded scores weighted by `1.1^i`. It rejects invalid typed submissions before producing scores. | Independent review passed `npm run typecheck` and `npm test` (34 tests). An additional check covered all 166 valid key and selection combinations for a four-option question. [Scoring tests](../test/scoring.test.ts) |
| LLM timeout and fallback | One 12-second deadline covers the first call and any targeted repair. Failure uses the vetted quiz for the same building and rules version when available. | Stubs verified timeout during repair parsing and fallback rejection on mismatch. The configured HTTP checks verified fallback and live generation for both buildings, including targeted repair for Pine Court and fallback on a Groq HTTP 400 for Harbor Lofts. [Generation tests](../test/generate-quiz.test.ts) |
| Secret names in `.env.example` | The example lists `GROQ_API_KEY=`. Add any trace exporter variable names only if the integration is shipped. | Verify the submission contains no credential values. [Environment example](../.env.example) |
| Honest about PoC scope | State which flows were demonstrated, how they were verified, and which parts still use mocks, synthetic fixtures, or prototype shortcuts. Record any remaining work explicitly. | Use the final README, test results, and walkthrough to substantiate each claim. |

## Decision notes to verify

- **Grounding.** The implementation requires verbatim supporting excerpts and checks keyed dollar amounts and ordered clock ranges against the cited excerpts. A matching quote alone provides limited support for conditions, negation, and paraphrases. The Pine Court false-deposit case illustrates a rejection that JSON Schema alone would miss. [Validator tests](../test/validate-generated-quiz.test.ts)
- **Retry and fallback.** The application owns the 12-second deadline across at most two model calls. It attempts a targeted repair only when rejected questions leave the quiz incomplete and their IDs are available. Use the verified hash for each vetted fixture when connecting fallback to the HTTP path. [Verified fallback versions](#verified-house-rules-and-fallback-versions), [Generation tests](../test/generate-quiz.test.ts)
- **Scoring and passing.** Keep the weighted score as a separate result from the proposed pass rule of full credit on every question plus explicit agreement to follow the published rules. To demonstrate reproducibility, check that an old attempt keeps its original score after the current answer key or weights change.
- **Guest HTTP boundary.** The local demo uses an explicit guest response and keeps answer keys and supporting excerpts server-side. Independent checks verified the public fields, invalid JSON and answer shapes, and the saved result after a restart. [HTTP tests](../test/http.test.ts)

## Approved scoring contract

The project owner approved the contract below after Opus proposed it and Codex verified the examples. The wrong-pick deduction and the requirement for at least one distractor are additional scoring assumptions beyond the brief's proportional credit for correctly selected answers. [Pentice brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)

- Each question has four distinct options and one to three correct options. With one correct option the question is single-answer and earns 4 or 0. With two or three correct options, the score is `max(0, 4 × (correct_picks / correct_options − wrong_picks / wrong_options))`. Selecting every option earns zero. For a question with two correct options, a uniformly random single pick averages 1 point after applying the floor.
- Validate the whole submission before scoring. Require exactly one answer entry per question, with at least one selection from that question. Reject missing or unknown questions, duplicate question entries, empty selections, duplicate or unknown option IDs, and multiple selections on a single-answer question. The HTTP flow would return 400 with validation details and leave the attempt open without persisting answers or a score.
- Use `1.1^i` as the weight for zero-based position `i` in snapshot order. Preserve unrounded results for scoring and storage, and round the displayed result to two decimal places. Count any question with a score below 4 as missed. Keep the pass decision separate from the weighted score.

| Correct options | Selection | Expected result |
| --- | --- | ---: |
| A and B | A | 2 |
| A and B | A, C | 0 |
| A and B | A, B | 4 |
| A and B | A, B, C, D | 0 |
| A and B | A, B, C | 2 |
| A and B | C | 0 |
| A, B, and C | A | 4/3 |
| A, B, and C | A, B | 8/3 |
| A, B, and C | A, B, D | 0 |
| A, B, and C | A, B, C, D | 0 |
| B only | B | 4 |
| B only | A | 0 |
| B only | A, B | Invalid |
| Any | Empty, duplicate option, or an option outside the question | Invalid |

For five scores `[4, 2, 0, 8/3, 4]`, the weights are `[1, 1.1, 1.21, 1.331, 1.4641]`. The exact weighted mean is `468172 / 183153`, approximately `2.556179805954585`. Use the exact ratio with a tolerance of `1e-9` in tests, and display `2.56`. Questions 2, 3, and 4 are missed.
