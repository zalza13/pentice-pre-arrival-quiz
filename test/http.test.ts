import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";

import { openSqliteAttemptStore } from "../src/adapters/sqlite-attempt-store.js";
import { createAttempts } from "../src/application/attempts.js";
import type { Quiz } from "../src/application/attempts.js";
import { createQuizServer } from "../src/http/server.js";

// Resolved from the compiled file in dist/test.
const fixtureUrl = new URL(
  "../../docs/fixtures/harbor-lofts-quiz.json",
  import.meta.url,
);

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
