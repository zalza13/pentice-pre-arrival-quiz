---
name: pentice-node-typescript
description: Use when planning, implementing, or reviewing Node.js and TypeScript changes to The pre-arrival quiz, including runtime setup, backend boundaries, or verification.
---

# Node.js and TypeScript for the pre-arrival quiz

1. Start from the approved task, contracts, and acceptance checks. Inspect the relevant code and test entry points. For toolchain work, check the repository's runtime, `package.json`, and `tsconfig.json` when present. Ask for a decision when a missing setting or domain behavior affects the requested result.
2. For runtime or module questions, check Node.js documentation for the selected major release and the TypeScript configuration reference. Distinguish running TypeScript from type-checking it. Node.js type stripping leaves type-checking to the TypeScript compiler. [Node.js TypeScript documentation](https://raw.githubusercontent.com/nodejs/node/main/doc/api/typescript.md), [TypeScript module reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html)
3. When a slice changes external inputs such as HTTP data or LLM output, identify the runtime validation required by its contract. Type annotations and assertions alone cannot validate JSON at runtime. For malformed LLM results, use the approved fallback and verify the failure path with synthetic data. [TypeScript handbook](https://github.com/microsoft/TypeScript-Website/blob/v2/packages/documentation/copy/en/handbook-v2/Everyday%20Types.md), [OWASP input validation guidance](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Input_Validation_Cheat_Sheet.md)
4. For scoring, use the approved examples and verify that fixed input produces the same per-question and weighted result on each run. Run the applicable repository checks named in the recipe. Report their actual results and call out any check you could not run. [Node.js test runner](https://nodejs.org/api/test.html), [Anthropic verification guidance](https://code.claude.com/docs/en/best-practices)

Use the [engineering proposal](../../../docs/engineering-proposal.md) to discuss choices about boundaries, tooling, and security. Apply assessments to the approved slice and use only decisions the human has approved.
