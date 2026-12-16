# Agent workflow

## Who does what

| Participant | Role |
| --- | --- |
| Human project owner | Describes the desired behavior, answers STOP questions, approves new rules and decisions, and runs the development process. |
| Gpt Sol 6.2 xhigh | Orchestrator and architect. Translates the human's intent into a technical recipe for one task and identifies decisions that need the human. |
| Claude Opus 5.5 high | Architect and external consultant. Reviews a specific design question and makes a recommendation for the human to consider. |
| Sonnet 5.5 high | Developer |
| Terra 6.1 high | Developer |
| Gemini Neon high | Developer |

The human assigns each implementation recipe to a developer, who implements the slice and reports verification results.

## Load the project context

Start the coding client in the repository root. Codex reads `AGENTS.md`. In Claude Code, `CLAUDE.md` imports it. Gemini CLI imports it through `GEMINI.md`. [AGENTS.md repository](https://github.com/agentsmd/agents.md), [Codex instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [Claude Code imports](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools), [Gemini CLI context](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md)

Codex and Gemini CLI discover the shared skill in `.agents/skills/`. In Claude Code, read the `SKILL.md` linked from `AGENTS.md` when the task calls for it. In a chat without access to the checkout, provide `AGENTS.md`, the approved recipe, and the relevant files. [Agent Skills specification](https://github.com/agentskills/agentskills/blob/main/docs/specification.mdx), [Codex skills](https://learn.chatgpt.com/docs/build-skills), [Claude Code skill locations](https://code.claude.com/docs/en/skills#choose-where-skills-load), [Gemini CLI skills](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md)

## Project inputs

The challenge brief and fixtures sit one directory above this repository. Provide copies to an agent session that only has access to the checkout. [Pentice challenge brief](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf), [Harbor Lofts house rules](../../house-rules-harbor-lofts.md), [Pine Court house rules](../../house-rules-pine-court.md)

The [README](../README.md#approved-stack) records the approved application stack.

- The brief calls for fetching Markdown from a configurable raw URL and running with either building's rules through configuration. It calls for 5–8 questions with four options each and allows questions with several correct options. Use synthetic data for the challenge. [Brief, pp. 2–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)
- A correct single answer earns 4 points and a wrong one earns 0. Multiple-answer questions can earn proportional credit between 0 and 4. For zero-based question position `i`, the final weighted average is `sum(score[i] * 1.1^i) / sum(1.1^i)`. The handling of a mixed correct and incorrect selection needs an explicit decision. [Brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=2)
- Run, collect, and score guest attempts through a REST API or similar interface. Persist questions, answers, final scores, and per-attempt missed-question information that operations can read. Document HTTP calls if the optional UI is omitted. Explain what an attempt is and how reload behaves. [Brief, pp. 2–3](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=3)
- Validate prompts and structured model output, test deterministic scoring, give the LLM call a timeout and a fallback, and list only secret names in `.env.example`. Record one line per decision in the [README](../README.md#challenge-decisions) for unsupported questions, passing and front desk visibility, retakes, immutability after answering, and how staff use the most-missed list. [Brief, pp. 3–4](../../Pentice_Forward-Engineer_Challenge_Type-A.pdf#page=3)

## Turn intent into a recipe

Read the relevant brief section and prior approved decisions before drafting. Use one reviewable outcome per prompt. Ask the human to resolve missing decisions that affect that outcome and leave later slices for later prompts. If a request changes a prior decision, identify the previous decision and ask the human to confirm what supersedes it. [OpenAI prompt guide](https://github.com/openai/openai-cookbook/blob/main/examples/chatgpt/chatgpt_prompt_guide/chatgpt_prompt_guide.md), [Anthropic agentic coding guide](https://www.anthropic.com/research/claude-code-best-practices)

Fill in the parts that matter to the task before dispatch. A design review can have a read-only scope and a review checklist in place of file edits and test commands.

```text
Role and mode
[Named agent and mode: design review, implementation, or code review]

Outcome
[One behavior or decision to deliver, with its observable result]

Inputs and decisions
[Relevant files or brief pages, approved contracts and decisions, and any prerequisite task]

Scope
[Exact workspace area and expected changed files or components, or read-only scope]

Recipe
1. [Inspect the existing entry point, contract, or design evidence.]
2. [Specify inputs, outputs, ordered behavior, and failure handling for this task.]
3. [Verify the outcome with examples or repo commands.]

Acceptance and handoff
- [Concrete case with expected result, plus any relevant edge or failure case.]
- [Commands to run or review criteria to apply.]
- [Report deliverable, checks and results, and any remaining blocker.]

STOP rule
If any instruction is ambiguous, underspecified, or conflicts with earlier instructions,
stop before changes. State STOP, cite the gap or conflict, and ask the smallest
question needed for the human to resolve it.
```

## Example recipe for an architecture consultation

```text
Role and mode
Claude Opus 5.5 high, external architect. Read-only consultation.

Outcome
Recommend whether to adopt P1, the proposed single Node.js backend with a
deterministic quiz core and I/O adapters.

Inputs and scope
Read AGENTS.md, P1 in docs/engineering-proposal.md, and pages 2–4 of
../Pentice_Forward-Engineer_Challenge_Type-A.pdf. Deliver the review in chat.
Limit the recommendation to P1 and leave implementation choices for later tasks.

Recipe
1. Trace rules fetching and validated generation, an attempt and its submission,
   and front desk reporting through the proposed boundaries.
2. Identify any responsibility that is missing or crosses the wrong boundary.
3. Recommend adopt, adopt with changes, or revise. Give the smallest proposed
   change for each finding and cite the relevant brief page or proposal section.

Acceptance
Show where deterministic scoring lives and where invalid generation is handled.
Report any decision the human would need to make before applying a recommendation.

STOP rule
If the review request is ambiguous, underspecified, or conflicts with earlier
instructions, state STOP and ask the human for the specific clarification.
```

## Example of when to stop

For “implement partial credit” with no approved mixed-selection behavior, ask the scoring question before writing the implementation recipe.

> **STOP** The brief describes proportional credit without specifying how incorrect selections affect it. If A and B are correct, what score should a guest receive for selecting A and C?
