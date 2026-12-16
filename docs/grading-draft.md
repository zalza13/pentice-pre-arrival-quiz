# Pentice grading notes — DRAFT

Use this working note to prepare the final README and walkthrough answers. As decisions are approved or behavior is verified during this project, record the decision, the relevant file or command, and the observed result. The tooling phase is open and the application evidence below is pending. [Pentice brief, p. 4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=4)

## Confirmed context

The approved stack is Node.js and TypeScript, GroqCloud with `openai/gpt-oss-20b`, and SQLite. The challenge uses synthetic data, including both supplied buildings. Langfuse is a planned extra. [Approved stack and project status](../README.md), [Brief requirements and fixtures](agent-workflow.md#project-inputs)

## Build timebox and live session

- The brief budgets about four hours for the build and explicitly allows a partial delivery with a written plan for the remaining work. The roughly 90-minute live session covers a walkthrough and defense, collaborative implementation or a live change, an AI PR review, and unaided questions. [Pentice brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)
- **Proposed demo scope.** Show a synthetic guest completing the quiz through documented HTTP calls, then show the saved attempt, weighted score, and missed questions. Change the configured raw Markdown URL to demonstrate the other building. Keep the walkthrough focused on the data flow, attempt immutability, reload behavior, and the tested generation fallback. Bring a written plan for the work that remains after the timebox. [Pentice brief, pp. 2–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)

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
