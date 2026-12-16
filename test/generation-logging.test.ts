import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import type { Quiz } from "../src/application/attempts.js";
import type { QuizGenerationProvider } from "../src/application/generate-quiz.js";
import { createConfiguredQuizSource } from "../src/http/quiz-source.js";
import type { QuizSourceConfig } from "../src/http/quiz-source.js";

const PINE_RULES_URL =
  "https://gist.githubusercontent.com/synthetic/1/raw/1/house-rules-pine-court.md";
const API_KEY = "gsk_test_secret";

async function loadQuiz(name: string): Promise<Quiz> {
  // Resolved from the compiled file in dist/test.
  const url = new URL(`../../docs/fixtures/${name}-quiz.json`, import.meta.url);
  return JSON.parse(await readFile(url, "utf8")) as Quiz;
}

/** A configured Pine Court source whose rules and fallback hash agree. */
async function pineSetup() {
  const fixtures = {
    harborLofts: await loadQuiz("harbor-lofts"),
    pineCourt: await loadQuiz("pine-court"),
  };
  const rules = fixtures.pineCourt.questions
    .flatMap((question) => question.supportingRules)
    .join("\n\n");
  const rulesVersion = createHash("sha256").update(rules).digest("hex");
  const config: QuizSourceConfig = {
    houseRulesUrl: PINE_RULES_URL,
    fixtures,
    fallbackVersions: {
      "harbor-lofts": "unused",
      "pine-court": rulesVersion,
    },
    rulesFetch: async () => new Response(rules),
  };
  return { config, rules, questions: fixtures.pineCourt.questions };
}

function provider(
  generate: () => Promise<unknown>,
  repair: () => Promise<unknown> = generate,
): QuizGenerationProvider {
  return { generate, repair };
}

/** Each flow that can end a configured attempt, with its expected event. */
async function flows() {
  const { config, rules, questions } = await pineSetup();
  const [first, ...rest] = questions;
  const failing = provider(async () => {
    throw new Error(`Bad response: ${rules}`);
  });
  return [
    {
      name: "generated",
      config: {
        ...config,
        provider: provider(async () => ({ questions })),
      },
      groqEnabled: true,
      outcome: "generated",
    },
    {
      name: "generated after a repair",
      config: {
        ...config,
        provider: provider(
          async () => ({ questions: [{ ...first!, prompt: "" }, ...rest] }),
          async () => ({ questions: [first] }),
        ),
      },
      groqEnabled: true,
      outcome: "generated",
    },
    {
      name: "no key",
      config,
      groqEnabled: false,
      outcome: "fallback",
    },
    {
      name: "failed Groq call",
      config: { ...config, provider: failing },
      groqEnabled: true,
      outcome: "fallback",
    },
    {
      name: "failed rules fetch",
      config: {
        ...config,
        groqApiKey: API_KEY,
        rulesFetch: async () => new Response("gone", { status: 404 }),
      },
      groqEnabled: true,
      outcome: "unavailable",
    },
    {
      name: "changed rules with no key",
      config: {
        ...config,
        rulesFetch: async () => new Response(`${rules}\n\nChanged.`),
      },
      groqEnabled: false,
      outcome: "unavailable",
    },
  ];
}

test("logs one event with only the named fields for each flow", async () => {
  for (const { name, config, groqEnabled, outcome } of await flows()) {
    const lines: string[] = [];
    const source = createConfiguredQuizSource({
      ...config,
      llmLogs: "1",
      writeLog: (line) => lines.push(line),
    });

    await source();

    assert.equal(lines.length, 1, name);
    const { elapsedMs, ...event } = JSON.parse(lines[0]!);
    assert.deepEqual(
      event,
      { event: "quiz_generation", buildingId: "pine-court", groqEnabled, outcome },
      name,
    );
    assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0, name);

    await source();
    assert.equal(lines.length, 2, name);
  }
});

test("logs nothing unless the setting is 1, with the same results", async () => {
  for (const { name, config } of await flows()) {
    const lines: string[] = [];
    const writeLog = (line: string) => lines.push(line);
    const enabled = await createConfiguredQuizSource({
      ...config,
      llmLogs: "1",
      writeLog: () => {},
    })();

    for (const llmLogs of [undefined, "", "0", "true"]) {
      const result = await createConfiguredQuizSource({
        ...config,
        ...(llmLogs === undefined ? {} : { llmLogs }),
        writeLog,
      })();
      assert.deepEqual(result, enabled, name);
    }
    assert.deepEqual(lines, [], name);
  }
});

test("writes to standard output by default", async (t) => {
  const { config } = await pineSetup();
  const logged = t.mock.method(console, "log", () => {});

  await createConfiguredQuizSource({ ...config, llmLogs: "1" })();

  assert.equal(logged.mock.callCount(), 1);
  const [line] = logged.mock.calls[0]!.arguments;
  assert.equal(JSON.parse(line as string).event, "quiz_generation");
});

test("logs nothing for the offline fixture demo", async () => {
  const { config } = await pineSetup();
  const lines: string[] = [];
  const source = createConfiguredQuizSource({
    fixtures: config.fixtures,
    llmLogs: "1",
    writeLog: (line) => lines.push(line),
  });

  assert.equal((await source()).outcome, "ready");
  assert.deepEqual(lines, []);
});
