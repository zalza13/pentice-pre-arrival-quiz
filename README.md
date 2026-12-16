# The pre-arrival quiz

Pentice sends guests a short quiz generated from their building's house rules before arrival. The results help the front desk identify which rules guests misunderstand.

## HOW TO RUN

The project runs on Node.js 24.16.0 and npm 11.13.0. From the repository root, run these commands to build and test it.

```sh
npm ci
npm run build
npm run typecheck
npm test
```

`npm test` cleans generated output, rebuilds, and runs the compiled tests. In PowerShell, use `npm.cmd` if the execution policy blocks `npm`. Application startup, environment setup, and the HTTP walkthrough are pending.

## ASSUMPTIONS

The challenge uses synthetic guest data and the supplied synthetic house rules. Each building's house rules are the source of truth for its quiz.

### Approved stack

| Part | Selection |
| --- | --- |
| Application | Node.js and TypeScript |
| Quiz generation | GroqCloud free tier with OpenAI GPT-OSS 20B (`openai/gpt-oss-20b`) |
| Database | SQLite via Node.js `node:sqlite` |

### Challenge decisions

Draft for review. Each line records a working answer to one decision in the Pentice brief.

- **Unsupported questions.** Use the building’s house rules as the source of truth, reject unsupported questions, allow one targeted repair within the overall generation deadline, and use a vetted fallback for the same rules version when needed.
- **Passing and visibility.** A guest passes by answering every quiz question correctly and confirming they agree to follow the full house rules, and front desk staff handling that stay see “House rules confirmed” or the topics to review.
- **Retakes.** Guests can retake the quiz before check-in, and each retake creates a new attempt while preserving previous attempts and scores for analysis.
- **Immutability.** Once a guest answers, preserve the questions, answer options, their order, the correct answers, and the weights used to score that attempt.
- **Most-missed questions.** The front desk uses the list as a quick-reference guide, for team training, and to improve unclear house-rule documents or guest instructions.

**Approved scoring assumption.** Multiple-answer questions award proportional credit for correct picks and deduct proportional credit for incorrect picks, with a floor of zero. Each question has at least one incorrect option. Partial credit counts as a miss, and scores are rounded only for display. [Approved scoring contract](docs/grading-draft.md#approved-scoring-contract)

The [engineering proposal](docs/engineering-proposal.md) is the project design reference. It contains the proposed architecture and task order and the approved tooling and scoring slices. The active phase is fixture-backed attempts and SQLite. The [agent workflow](docs/agent-workflow.md#project-inputs) records the brief's requirements, and the [grading draft](docs/grading-draft.md) tracks decisions and evidence for the walkthrough.

## NOT BUILT

The tooling scaffold, deterministic scorer, and fixture-backed attempt persistence in SQLite are implemented. The attempt code is internal, with no API in front of it yet. The following application work is pending.

- Publishing both house-rule files and fetching them through a configurable raw URL.
- Groq-backed quiz generation, validation, timeout, and fallback.
- The guest HTTP flow and retake eligibility.
- The REST demo and front desk results, including most-missed questions.

### Planned challenge extra

Include lightweight LLM observability once the core generation flow works. The proposed scope is an opt-in Langfuse Cloud integration with one trace per generation request, covering the model, elapsed time, token counts when available, and validation or fallback outcome. Keep the quiz flow usable with trace export disabled. [Langfuse JavaScript SDK](https://github.com/langfuse/langfuse-js), [Langfuse pricing](https://langfuse.com/pricing)

## AI LOG

| Agent | Contribution |
| --- | --- |
| Codex | Read the brief, set up the agent instructions and shared skill, and prepared the architecture review and implementation prompts with the project owner. |
| Claude Opus 5.5 high | Reviewed the proposed structure at `b5ab6b9` in read-only mode. The review informed the fixture-backed HTTP milestone and the generation boundaries. Proposed the scoring contract at `f5d5f5e`. |
| Sonnet 5.5 high | Implemented the tooling scaffold, stale-test cleanup, the approved scorer with submission validation and tests, and attempt persistence with integration tests. |
| Gemini Neon high | Drafted the five-question [Harbor Lofts](docs/fixtures/harbor-lofts-quiz.json) and [Pine Court](docs/fixtures/pine-court-quiz.json) quizzes from the supplied house rules. |
| Codex | Independently reviewed the scaffold, scorer, and SQLite attempt persistence. Checked both quiz fixtures against their source rules and verified database setup cleanup and first-submission behavior. |

## TIME SPENT

Actual work time is pending the project owner's time log. The [four-hour checkpoint](docs/grading-draft.md#checkpoint-after-tooling-review) records planned time allocations.
