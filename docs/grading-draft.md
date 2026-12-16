# Pentice grading notes — DRAFT

Use this working note to prepare the final README and walkthrough answers. As decisions are approved or behavior is verified during this project, record the decision, the relevant file or command, and the observed result. The tooling phase is open and the application evidence below is pending. [Pentice brief, p. 4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=4)

## Confirmed context

The approved stack is Node.js and TypeScript, GroqCloud with `openai/gpt-oss-20b`, and SQLite. The challenge uses synthetic data, including both supplied buildings. Langfuse is a planned extra. [Approved stack and project status](../README.md), [Brief requirements and fixtures](agent-workflow.md#project-inputs)

## Build timebox and live session

- The brief budgets about four hours for the build and explicitly allows a partial delivery with a written plan for the remaining work. The roughly 90-minute live session covers a walkthrough and defense, collaborative implementation or a live change, an AI PR review, and unaided questions. [Pentice brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)
- **Proposed demo scope.** Show a synthetic guest completing the quiz through documented HTTP calls, then show the saved attempt, weighted score, and missed questions. Change the configured raw Markdown URL to demonstrate the other building. Keep the walkthrough focused on the data flow, attempt immutability, reload behavior, and the tested generation fallback. Bring a written plan for the work that remains after the timebox. [Pentice brief, pp. 2–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)

## Checkpoint after tooling review

Percentages estimate completion of each deliverable. The time caps are a planning budget for the four-hour window. Actual elapsed time is unknown.

| Task | Done | Status and next outcome | Time cap |
| --- | ---: | --- | ---: |
| Agent setup and architecture review | 100% | Instructions, workflow, baseline commits, and Opus review are complete. | Done |
| Tooling scaffold | 100% | Build, type-check, smoke test, and stale-output cleanup verified. The scaffold is the baseline for the scoring slice. | Done |
| Product decisions | 50% | Five README decisions are drafted. Resolve mixed selections and rounding first, then settle decisions as each recipe needs them. | 15 min |
| Deterministic scoring | 0% | Implement and test per-question scores and weighted averaging. | 30 min |
| Attempts and SQLite | 0% | Use a vetted synthetic quiz, persist the attempt and its result, and verify reload behavior. | 45 min |
| First HTTP demo | 0% | Document calls to start and submit a quiz and show the saved score and per-attempt misses. | 30 min |
| Publish and fetch house rules | 20% | Both local fixtures are verified. Publish the raw files and fetch each through configuration. | 15 min |
| Groq generation and fallback | 0% | Validate quizzes against the rules, bound retries and timeouts, and test fallback. Add provider secret names to `.env.example`. | 45 min |
| Front desk results | 0% | Show guest outcomes and aggregate the most-missed questions. | 15 min |
| Installation and deployment instructions | 0% | Write copy-ready README instructions and verify them from a fresh checkout using only the documented prerequisites and credentials. | 20 min |
| Grading evidence and walkthrough | 20% | Evidence outline exists. Verify the demo and list unfinished work for the live session. | 15 min |
| Buffer | — | Use for the core flow and grading checks. | 10 min |

The caps total 240 minutes. Target a runnable fixture-backed HTTP demo by the two-hour mark and add rules fetching and Groq generation next. Langfuse is a planned extra at 0% and can use spare time after the core demo, installation handoff, and grading checks. Multiple generation strategies and non-repeating retakes are outside this time budget.

The README handoff should cover the required Node.js and npm versions, `npm ci`, environment setup from `.env.example` and which paths require a Groq key, both raw rules URLs and how to switch between them, the SQLite file location and persistence, build and startup commands, and a copy-ready HTTP smoke test with the expected result. Include the port and persistent storage settings needed to run on another host. Verify that a person or coding agent can follow the steps without files or shell settings from the original workspace.

## Criteria and evidence to collect

| Criterion | Draft notes for the final answer | Evidence to collect |
| --- | --- | --- |
| Validate prompts and structured output | Describe the input checks before generation and the checks on model output before it reaches a guest. The brief calls for 5–8 questions with four options apiece. Explain how the approved policy handles unsupported questions and malformed output without crashing the quiz. | Show a valid result and a test with invalid model output that reaches the expected recovery path. |
| Deterministic, tested scoring | The brief sets single-answer scoring at 4 or 0 and weights questions by `1.1^i` starting at `i = 0`. Record the approved multiple-answer and rounding rules when decided. | Give the scoring test command and hand-calculated cases for single answers, partial credit, and the weighted final score. |
| LLM timeout and fallback | Record the configured generation deadline, the failures that trigger fallback, and what the guest receives. The deadline and fallback behavior are pending. | Force the model call to time out and record the response. |
| Secret names in `.env.example` | Record the environment variable names used for Groq and any enabled trace exporter. Keep credential values outside tracked files. | Show `.env.example` and verify the tracked files contain no credential values. |
| Honest about PoC scope | State which flows were demonstrated, how they were verified, and which parts still use mocks, synthetic fixtures, or prototype shortcuts. Record any remaining work explicitly. | Use the final README, test results, and walkthrough to substantiate each claim. |

## Decision notes to verify

- **Grounding.** Require a supporting excerpt from the active rules for each keyed answer and check factual support separately from the JSON schema. A useful failure case is a well-formed Pine Court question that claims a deposit is held when that building’s rules say otherwise. The approach for checking factual support is still open. [Groq structured outputs](https://console.groq.com/docs/structured-outputs), [Anthropic grounding guidance](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations)
- **Retry and fallback.** The proposed limit is two model calls total under one overall deadline, owned by the application generation use case with SDK retries disabled. Use the second call only if rejected questions leave the quiz incomplete, and send the rejection reasons with the same source rules. Timeouts and provider failures go to fallback. Test a successful repair, exhausted repair, and a timeout. Use a vetted quiz for the same building and rules version when available, with a clear temporary-unavailable response otherwise. The timeout value and fallback asset selection are pending. [P1 architecture proposal](engineering-proposal.md#p1-one-deployable-backend-with-clean-architecture-boundaries), [AWS retry guidance](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/), [Groq SDK retries](https://github.com/groq/groq-typescript#retries)
- **Scoring and passing.** Keep the weighted score as a separate result from the proposed pass rule of full credit on every question plus explicit agreement to follow the published rules. To demonstrate reproducibility, check that an old attempt keeps its original score after the current answer key or weights change.
