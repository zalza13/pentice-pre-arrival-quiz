import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";

import { openSqliteAttemptStore } from "../src/adapters/sqlite-attempt-store.js";
import { createAttempts } from "../src/application/attempts.js";
import type { Quiz, QuizQuestion } from "../src/application/attempts.js";
import { createFrontDesk } from "../src/application/front-desk.js";
import { createQuizServer } from "../src/http/server.js";

// Synthetic quizzes, so this test reads no files and runs from any build folder.
function question(
  id: string,
  topic: string,
  prompt: string,
  correctOptionIds: string[] = ["A"],
): QuizQuestion {
  return {
    id,
    topic,
    prompt,
    options: ["A", "B", "C", "D"].map((optionId) => ({
      id: optionId,
      label: `${prompt} ${optionId}`,
    })),
    correctOptionIds,
    supportingRules: [`Rule for ${prompt}`],
  };
}

/** Both buildings use the IDs q1 to q5. q2 has two correct options. */
function quizFor(buildingId: string, buildingName: string): Quiz {
  return {
    buildingId,
    buildingName,
    rulesFile: `${buildingId}.md`,
    questions: [
      question("q1", "Check-in", `${buildingId} check-in?`),
      question("q2", "Parking", `${buildingId} parking?`, ["A", "C"]),
      question("q3", "Quiet hours", `${buildingId} quiet hours?`),
      question("q4", "Deposits", `${buildingId} deposit?`),
      question("q5", "Pets", `${buildingId} pets?`),
    ],
  };
}

const alder = quizFor("alder", "Alder House");
const birch = quizFor("birch", "Birch House");

/** One pick per question in quiz order. These are all fully correct but q2. */
const PERFECT = [["A"], ["A", "C"], ["A"], ["A"], ["A"]];

async function startServer(t: TestContext) {
  const store = openSqliteAttemptStore(":memory:");
  const attempts = createAttempts(store);
  const server = createQuizServer(attempts, alder, createFrontDesk(store));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
    store.close();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  async function get(path: string) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: response.status, json: await response.json() };
  }

  /** Starts an attempt at `quiz` and submits the changes to a perfect run. */
  function submit(quiz: Quiz, changes: Record<string, string[]> = {}): string {
    const { id } = attempts.startAttempt(quiz);
    const answers = quiz.questions.map((item, index) => ({
      questionId: item.id,
      selectedOptionIds: changes[item.id] ?? PERFECT[index]!,
    }));
    assert.equal(attempts.submitAttempt(id, answers).outcome, "saved");
    return id;
  }

  return { attempts, get, submit };
}

test("reports a pending attempt and leaves it out of the counts", async (t) => {
  const { attempts, get } = await startServer(t);
  const { id } = attempts.startAttempt(alder);

  assert.deepEqual(await get(`/front-desk/attempts/${id}`), {
    status: 200,
    json: { status: "Quiz pending" },
  });
  assert.deepEqual(await get("/front-desk/most-missed"), {
    status: 200,
    json: { questions: [] },
  });
  assert.equal((await get("/front-desk/attempts/missing")).status, 404);
});

test("reports a fully correct attempt", async (t) => {
  const { get, submit } = await startServer(t);
  const id = submit(alder);

  assert.deepEqual((await get(`/front-desk/attempts/${id}`)).json, {
    status: "All quiz questions correct",
    score: 4,
    missedTopics: [],
  });
  assert.deepEqual((await get("/front-desk/most-missed")).json, {
    questions: [],
  });
});

test("counts partial credit as a miss", async (t) => {
  const { get, submit } = await startServer(t);
  const id = submit(alder, { q2: ["A"] });

  assert.deepEqual((await get(`/front-desk/attempts/${id}`)).json, {
    status: "Review these rules with the guest",
    score: 3.64,
    missedTopics: ["Parking"],
  });
});

test("keeps reused question IDs apart and sorts by misses", async (t) => {
  const { get, submit } = await startServer(t);
  submit(birch, { q1: ["B"] });
  submit(alder, { q1: ["B"], q3: ["B"] });
  submit(alder, { q3: ["B"] });
  submit(alder);

  const row = (
    building: string,
    topic: string,
    prompt: string,
    timesAsked: number,
    timesMissed: number,
  ) => ({ building, topic, prompt, timesAsked, timesMissed });

  assert.deepEqual((await get("/front-desk/most-missed")).json, {
    questions: [
      row("Alder House", "Quiet hours", "alder quiet hours?", 3, 2),
      row("Alder House", "Check-in", "alder check-in?", 3, 1),
      row("Birch House", "Check-in", "birch check-in?", 1, 1),
    ],
  });
});

test("counts a changed answer key or option as another question", async (t) => {
  const { get, submit } = await startServer(t);
  const [first, ...rest] = alder.questions;
  const rekeyed = {
    ...alder,
    questions: [{ ...first!, correctOptionIds: ["B"] }, ...rest],
  };
  const relabelled = {
    ...alder,
    questions: [
      {
        ...first!,
        options: first!.options.map((option) => ({
          ...option,
          label: `New ${option.label}`,
        })),
      },
      ...rest,
    ],
  };
  submit(alder, { q1: ["C"] });
  submit(rekeyed, { q1: ["C"] });
  submit(relabelled, { q1: ["C"] });

  const { questions } = (await get("/front-desk/most-missed")).json as {
    questions: { timesAsked: number; timesMissed: number }[];
  };
  assert.deepEqual(
    questions.map(({ timesAsked, timesMissed }) => [timesAsked, timesMissed]),
    [
      [1, 1],
      [1, 1],
      [1, 1],
    ],
  );
});
