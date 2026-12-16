# The pre-arrival quiz

Pentice sends guests a short quiz generated from their building's house rules before arrival. The results help the front desk identify which rules guests misunderstand.

## Approved stack

| Part | Selection |
| --- | --- |
| Application | Node.js and TypeScript |
| Quiz generation | GroqCloud free tier with OpenAI GPT-OSS 20B (`openai/gpt-oss-20b`) |
| Database | SQLite |

## Planned challenge extra

Include lightweight LLM observability once the core generation flow works. The proposed scope is an opt-in Langfuse Cloud integration with one trace per generation request, covering the model, elapsed time, token counts when available, and validation or fallback outcome. Keep the quiz flow usable with trace export disabled. [Langfuse JavaScript SDK](https://github.com/langfuse/langfuse-js), [Langfuse pricing](https://langfuse.com/pricing)

## Challenge decisions

Draft for review. Each line records a working answer to one decision in the Pentice brief.

- **Unsupported questions.** Use the building’s house rules as the source of truth, reject unsupported questions, allow one targeted repair within the overall generation deadline, and use a vetted fallback for the same rules version when needed.
- **Passing and visibility.** A guest passes by answering every quiz question correctly and confirming they agree to follow the full house rules, and front desk staff handling that stay see “House rules confirmed” or the topics to review.
- **Retakes.** Guests can retake the quiz before check-in, and each retake creates a new attempt while preserving previous attempts and scores for analysis.
- **Immutability.** Once a guest answers, preserve the questions, answer options, their order, the correct answers, and the weights used to score that attempt.
- **Most-missed questions.** The front desk uses the list as a quick-reference guide, for team training, and to improve unclear house-rule documents or guest instructions.

## Project status

The tooling phase is approved. It covers the Node.js and TypeScript scaffold, build and type-check commands, and one compiled smoke test. Application features will follow in separate recipes.

The [engineering proposal](docs/engineering-proposal.md) is the project design reference. It contains the proposed architecture and task order as well as the approved tooling slice. The [agent workflow](docs/agent-workflow.md#project-inputs) records the brief's requirements, and the [grading draft](docs/grading-draft.md) tracks decisions and evidence for the walkthrough.
