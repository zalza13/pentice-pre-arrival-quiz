import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";

import { openSqliteAttemptStore } from "../src/adapters/sqlite-attempt-store.js";
import { createAttempts } from "../src/application/attempts.js";
import type { Quiz } from "../src/application/attempts.js";
import { createFrontDesk } from "../src/application/front-desk.js";
import {
  createConfiguredQuizSource,
  VERIFIED_FALLBACK_VERSIONS,
} from "../src/http/quiz-source.js";
import type { QuizSource } from "../src/http/quiz-source.js";
import { createQuizServer } from "../src/http/server.js";

// Resolved from the compiled file in dist/test.
const fixtureUrl = new URL(
  "../../docs/fixtures/harbor-lofts-quiz.json",
  import.meta.url,
);
const pineFixtureUrl = new URL(
  "../../docs/fixtures/pine-court-quiz.json",
  import.meta.url,
);

const HARBOR_RULES_URL =
  "https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/66767148f65fc87e34e938a905faf220e024f7fc/house-rules-harbor-lofts.md";
const PINE_RULES_URL =
  "https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/ac33ed9daf615aff9b5e970e2fd499f0b3890c77/house-rules-pine-court.md";

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function rulesFromQuiz(quiz: Quiz): string {
  return quiz.questions.flatMap((q) => q.supportingRules).join("\n\n");
}

function groqCompletionResponse(content: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(content) } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

// In quiz order. Only q2 is short of full credit: A is one of its two answers.
const submission = {
  answers: ["B", "A", "D", "A", "C"].map((optionId, index) => ({
    questionId: `q${index + 1}`,
    selectedOptionIds: [optionId],
  })),
};
const expectedResult = { finalScore: 3.64, missedQuestionIds: ["q2"] };

async function startServer(
  t: TestContext,
  change: Partial<ReturnType<typeof createAttempts>> = {},
) {
  const quiz = JSON.parse(await readFile(fixtureUrl, "utf8")) as Quiz;
  const store = openSqliteAttemptStore(":memory:");
  const server = createQuizServer({ ...createAttempts(store), ...change }, quiz);
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
    store.close();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  async function call(method: string, path: string, body?: string) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      body: body ?? null,
    });
    const text = await response.text();
    return { status: response.status, text, json: JSON.parse(text) };
  }

  return { quiz, call };
}

test("creates, reloads, submits and keeps the first result", async (t) => {
  const { quiz, call } = await startServer(t);

  const created = await call("POST", "/attempts");
  assert.equal(created.status, 201);
  const { id } = created.json;
  assert.equal(typeof id, "string");
  assert.deepEqual(created.json, {
    id,
    buildingId: "harbor-lofts",
    buildingName: "Harbor Lofts",
    questions: quiz.questions.map((question) => ({
      id: question.id,
      topic: question.topic,
      prompt: question.prompt,
      options: question.options,
    })),
    result: null,
  });

  const reloaded = await call("GET", `/attempts/${id}`);
  assert.equal(reloaded.status, 200);
  assert.deepEqual(reloaded.json, created.json);

  // An excerpt that the fixture also uses word for word as an option label is
  // shown to the guest as that label, so it is left out of the text check.
  const labels = new Set(
    quiz.questions.flatMap(({ options }) => options.map(({ label }) => label)),
  );
  const excerpts = quiz.questions
    .flatMap(({ supportingRules }) => supportingRules)
    .filter((rule) => !labels.has(rule));
  assert.ok(excerpts.length > 0);
  for (const { text } of [created, reloaded]) {
    for (const hidden of ["correctOptionIds", "supportingRules", ...excerpts]) {
      assert.ok(!text.includes(hidden), `response includes ${hidden}`);
    }
  }

  const submitPath = `/attempts/${id}/submit`;
  const wrongShape = await call(
    "POST",
    submitPath,
    JSON.stringify({ answers: [{ questionId: "q1", selectedOptionIds: "B" }] }),
  );
  assert.equal(wrongShape.status, 400);
  assert.equal((await call("GET", `/attempts/${id}`)).json.result, null);

  const saved = await call("POST", submitPath, JSON.stringify(submission));
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json, expectedResult);

  const after = await call("GET", `/attempts/${id}`);
  assert.equal(after.status, 200);
  assert.deepEqual(after.json, { ...created.json, result: expectedResult });

  const repeated = await call("POST", submitPath, JSON.stringify(submission));
  assert.equal(repeated.status, 409);
  assert.deepEqual((await call("GET", `/attempts/${id}`)).json, after.json);
});

test("rejects bad requests and leaves the attempt open", async (t) => {
  const { call } = await startServer(t);
  const { id } = (await call("POST", "/attempts")).json;
  const submitPath = `/attempts/${id}/submit`;

  const badBodies = [
    "",
    "{",
    "null",
    "[]",
    '{"answers":{}}',
    '{"answers":[null]}',
    '{"answers":[{"questionId":1,"selectedOptionIds":["B"]}]}',
    '{"answers":[{"questionId":"q1","selectedOptionIds":[1]}]}',
    " ".repeat(20_000) + JSON.stringify(submission),
  ];
  for (const body of badBodies) {
    const rejected = await call("POST", submitPath, body);
    assert.equal(rejected.status, 400, body.slice(0, 80));
    assert.equal(typeof rejected.json.error, "string");
  }

  const incomplete = await call(
    "POST",
    submitPath,
    JSON.stringify({ answers: submission.answers.slice(1) }),
  );
  assert.equal(incomplete.status, 400);
  assert.deepEqual(incomplete.json.issues, [
    { questionId: "q1", message: "Question has no answer." },
  ]);
  assert.equal((await call("GET", `/attempts/${id}`)).json.result, null);

  const missing = [
    await call("GET", "/attempts/missing"),
    await call("POST", "/attempts/missing/submit", JSON.stringify(submission)),
    await call("GET", "/attempts"),
    await call("GET", submitPath),
    await call("POST", "/elsewhere"),
  ];
  assert.deepEqual(
    missing.map(({ status }) => status),
    [404, 404, 404, 404, 404],
  );
});

async function startServerWithSource(t: TestContext, quizSource: QuizSource) {
  const store = openSqliteAttemptStore(":memory:");
  const attempts = createAttempts(store);
  const server = createQuizServer(attempts, quizSource, createFrontDesk(store));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
    store.close();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  async function call(method: string, path: string, body?: string) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      body: body ?? null,
    });
    const text = await response.text();
    return { status: response.status, text, json: JSON.parse(text) };
  }

  return { store, attempts, call };
}

async function loadFixtures() {
  return {
    harborLofts: JSON.parse(await readFile(fixtureUrl, "utf8")) as Quiz,
    pineCourt: JSON.parse(await readFile(pineFixtureUrl, "utf8")) as Quiz,
  };
}

test("answers an unexpected error with a generic 500", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const { call } = await startServer(t, {
    loadAttempt: () => {
      throw new Error("database is on fire");
    },
  });

  const response = await call("GET", "/attempts/any");

  assert.equal(response.status, 500);
  assert.deepEqual(response.json, { error: "Internal server error." });
  assert.equal(logged.mock.callCount(), 1);
});

test("preserves offline Harbor Lofts fixture when HOUSE_RULES_URL is blank and rejects unknown filenames", async (t) => {
  const fixtures = await loadFixtures();
  let rulesFetched = false;
  const offlineSource = createConfiguredQuizSource({
    houseRulesUrl: "   ",
    fixtures,
    rulesFetch: async () => {
      rulesFetched = true;
      return new Response("unused", { status: 200 });
    },
  });

  const { attempts, call } = await startServerWithSource(t, offlineSource);
  const created = await call("POST", "/attempts");

  assert.equal(rulesFetched, false);
  assert.equal(created.status, 201);
  assert.equal(created.json.buildingId, "harbor-lofts");
  assert.equal(
    attempts.loadAttempt(created.json.id)?.rulesVersion,
    VERIFIED_FALLBACK_VERSIONS["harbor-lofts"],
  );

  for (const filename of ["unknown-building.md", "toString"]) {
    assert.throws(
      () =>
        createConfiguredQuizSource({
          houseRulesUrl: `https://gist.githubusercontent.com/zalza13/123/raw/abc/${filename}`,
          fixtures,
        }),
      /Unsupported HOUSE_RULES_URL filename/,
    );
  }
  assert.throws(
    () =>
      createConfiguredQuizSource({
        houseRulesUrl: "not-a-url",
        fixtures,
      }),
    /Invalid HOUSE_RULES_URL/,
  );
});

test("serves both buildings via keyless matching fallback and stores rulesVersion", async (t) => {
  const fixtures = await loadFixtures();
  const harborRules = rulesFromQuiz(fixtures.harborLofts);
  const pineRules = rulesFromQuiz(fixtures.pineCourt);
  const fallbackVersions = {
    "harbor-lofts": sha256Hex(harborRules),
    "pine-court": sha256Hex(pineRules),
  };

  // Pin verification against the grading draft's independently verified hashes.
  assert.equal(
    VERIFIED_FALLBACK_VERSIONS["harbor-lofts"],
    "49c87a6a823a24889302860f74faf810a9816dab1a64a63aabe6588e46cb9a71",
  );
  assert.equal(
    VERIFIED_FALLBACK_VERSIONS["pine-court"],
    "2f5800b315c20cc18442f9b35ad776578b348ef5ad716ddccc1096d84655fd93",
  );

  let groqCalled = false;
  const rulesFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === HARBOR_RULES_URL) {
      return new Response(harborRules, { status: 200 });
    }
    if (url === PINE_RULES_URL) {
      return new Response(pineRules, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  const groqFetch: typeof fetch = async () => {
    groqCalled = true;
    throw new Error("Groq should not be called when GROQ_API_KEY is blank");
  };

  for (const [url, expectedId, expectedVersion] of [
    [HARBOR_RULES_URL, "harbor-lofts", fallbackVersions["harbor-lofts"]],
    [PINE_RULES_URL, "pine-court", fallbackVersions["pine-court"]],
  ] as const) {
    const source = createConfiguredQuizSource({
      houseRulesUrl: url,
      groqApiKey: "  ",
      fixtures,
      fallbackVersions,
      rulesFetch,
      groqFetch,
    });
    const { attempts, call } = await startServerWithSource(t, source);
    const created = await call("POST", "/attempts");

    assert.equal(created.status, 201);
    assert.equal(created.json.buildingId, expectedId);
    assert.equal(
      attempts.loadAttempt(created.json.id)?.rulesVersion,
      expectedVersion,
    );
  }
  assert.equal(groqCalled, false);
});

test("creates an attempt from a live Groq-generated quiz and saves its fetched rulesVersion", async (t) => {
  const fixtures = await loadFixtures();
  const updatedPineRules = `${rulesFromQuiz(fixtures.pineCourt)}\n\nPool closes at 8:00 PM.`;
  const updatedVersion = sha256Hex(updatedPineRules);
  const generatedQuestions = fixtures.pineCourt.questions.map((question, index) =>
    index === 0
      ? { ...question, prompt: "Generated Pine Court check-in question?" }
      : question,
  );

  let groqCalls = 0;
  const source = createConfiguredQuizSource({
    houseRulesUrl: PINE_RULES_URL,
    groqApiKey: "gsk_test_key",
    fixtures,
    rulesFetch: async () => new Response(updatedPineRules, { status: 200 }),
    groqFetch: async () => {
      groqCalls += 1;
      return groqCompletionResponse({ questions: generatedQuestions });
    },
  });

  const { attempts, call } = await startServerWithSource(t, source);
  const created = await call("POST", "/attempts");

  assert.equal(groqCalls, 1);
  assert.equal(created.status, 201);
  assert.equal(created.json.buildingId, "pine-court");
  assert.equal(
    created.json.questions[0].prompt,
    "Generated Pine Court check-in question?",
  );

  const saved = attempts.loadAttempt(created.json.id);
  assert.equal(saved?.rulesVersion, updatedVersion);
  assert.equal(
    saved?.quiz.questions[0]?.prompt,
    "Generated Pine Court check-in question?",
  );
});

test("returns 503 without creating an attempt on fallback version mismatch or rules fetch failure", async (t) => {
  const fixtures = await loadFixtures();
  const mismatchedRules = `${rulesFromQuiz(fixtures.pineCourt)}\n\nChanged line.`;

  // Uses default VERIFIED_FALLBACK_VERSIONS: downloaded hash differs from trusted hash.
  const mismatchSource = createConfiguredQuizSource({
    houseRulesUrl: PINE_RULES_URL,
    groqApiKey: "",
    fixtures,
    rulesFetch: async () => new Response(mismatchedRules, { status: 200 }),
  });

  let insertCount = 0;
  const store = openSqliteAttemptStore(":memory:");
  const countedStore = {
    ...store,
    insert(attempt: Parameters<typeof store.insert>[0]) {
      insertCount += 1;
      store.insert(attempt);
    },
  };
  const server = createQuizServer(
    createAttempts(countedStore),
    mismatchSource,
    createFrontDesk(store),
  );
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
    store.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  const mismatchResponse = await fetch(`http://127.0.0.1:${port}/attempts`, {
    method: "POST",
  });
  assert.equal(mismatchResponse.status, 503);
  assert.deepEqual(await mismatchResponse.json(), {
    error: "Quiz temporarily unavailable.",
  });
  assert.equal(insertCount, 0);

  // Rules fetch failure also returns 503 without creating an attempt.
  const failingFetchSource = createConfiguredQuizSource({
    houseRulesUrl: HARBOR_RULES_URL,
    fixtures,
    rulesFetch: async () => new Response("upstream down", { status: 502 }),
  });
  const failing = await startServerWithSource(t, failingFetchSource);
  const failedResponse = await failing.call("POST", "/attempts");
  assert.equal(failedResponse.status, 503);
  assert.deepEqual(failedResponse.json, {
    error: "Quiz temporarily unavailable.",
  });
  assert.equal(failing.store.listSubmitted().length, 0);
});

test("reloads and scores an existing attempt against its saved snapshot after the source switches", async (t) => {
  const fixtures = await loadFixtures();
  const harborRules = rulesFromQuiz(fixtures.harborLofts);
  const pineRules = rulesFromQuiz(fixtures.pineCourt);
  const fallbackVersions = {
    "harbor-lofts": sha256Hex(harborRules),
    "pine-court": sha256Hex(pineRules),
  };

  let activeSource = createConfiguredQuizSource({
    houseRulesUrl: HARBOR_RULES_URL,
    fixtures,
    fallbackVersions,
    rulesFetch: async () => new Response(harborRules, { status: 200 }),
  });

  const { attempts, call } = await startServerWithSource(t, () =>
    activeSource(),
  );

  // Create attempt while serving Harbor Lofts.
  const harborAttempt = await call("POST", "/attempts");
  assert.equal(harborAttempt.status, 201);
  assert.equal(harborAttempt.json.buildingId, "harbor-lofts");
  const harborId: string = harborAttempt.json.id;

  // Switch active source to Pine Court before reloading or submitting.
  activeSource = createConfiguredQuizSource({
    houseRulesUrl: PINE_RULES_URL,
    fixtures,
    fallbackVersions,
    rulesFetch: async () => new Response(pineRules, { status: 200 }),
  });

  const pineAttempt = await call("POST", "/attempts");
  assert.equal(pineAttempt.status, 201);
  assert.equal(pineAttempt.json.buildingId, "pine-court");

  // Existing Harbor Lofts attempt still reloads and scores against its saved snapshot.
  const reloadedHarbor = await call("GET", `/attempts/${harborId}`);
  assert.equal(reloadedHarbor.status, 200);
  assert.equal(reloadedHarbor.json.buildingId, "harbor-lofts");
  assert.deepEqual(
    reloadedHarbor.json.questions,
    harborAttempt.json.questions,
  );

  const scored = await call(
    "POST",
    `/attempts/${harborId}/submit`,
    JSON.stringify(submission),
  );
  assert.equal(scored.status, 200);
  assert.deepEqual(scored.json, expectedResult);
  assert.equal(
    attempts.loadAttempt(harborId)?.rulesVersion,
    fallbackVersions["harbor-lofts"],
  );

  const report = await call("GET", `/front-desk/attempts/${harborId}`);
  assert.equal(report.status, 200);
  assert.deepEqual(report.json, {
    status: "Review these rules with the guest",
    score: 3.64,
    missedTopics: ["Parking"],
  });
});
