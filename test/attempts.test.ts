import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";

import { openSqliteAttemptStore } from "../src/adapters/sqlite-attempt-store.js";
import { createAttempts } from "../src/application/attempts.js";
import type { Quiz, Submission } from "../src/application/attempts.js";
import type { Answer } from "../src/domain/scoring.js";

// Resolved from the compiled file in dist/test.
const fixtureUrl = new URL(
  "../../docs/fixtures/harbor-lofts-quiz.json",
  import.meta.url,
);

async function readQuiz(): Promise<Quiz> {
  return JSON.parse(await readFile(fixtureUrl, "utf8")) as Quiz;
}

function answer(questionId: string, ...selectedOptionIds: string[]): Answer {
  return { questionId, selectedOptionIds };
}

// Fully correct except q2, which picks only A of its two correct options.
const answers = [
  answer("q1", "B"),
  answer("q2", "A"),
  answer("q3", "D"),
  answer("q4", "A"),
  answer("q5", "C"),
];

/** A temporary database file. `open` closes any earlier connection first. */
async function temporaryDatabase(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), "pentice-attempts-"));
  let store: ReturnType<typeof openSqliteAttemptStore> | undefined;

  function close(): void {
    store?.close();
    store = undefined;
  }

  t.after(async () => {
    close();
    await rm(directory, { recursive: true });
  });

  function open() {
    close();
    store = openSqliteAttemptStore(path.join(directory, "attempts.sqlite"));
    return { store, ...createAttempts(store) };
  }

  return { open };
}

test("keeps an attempt and its first result across reopens", async (t) => {
  const database = await temporaryDatabase(t);
  const quiz = await readQuiz();

  const started = database.open().startAttempt(quiz);

  assert.match(
    started.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(started, { id: started.id, quiz, submission: null });

  // Changing the caller's quiz must not reach the stored snapshot.
  const changed = quiz.questions[1] as { prompt: string };
  changed.prompt = "Changed after the attempt started.";
  const original = await readQuiz();

  const reopened = database.open();
  assert.deepEqual(reopened.loadAttempt(started.id), {
    id: started.id,
    quiz: original,
    submission: null,
  });

  const rejected = reopened.submitAttempt(started.id, answers.slice(1));
  assert.deepEqual(rejected, {
    outcome: "invalid_response",
    issues: [{ questionId: "q1", message: "Question has no answer." }],
  });
  assert.equal(reopened.loadAttempt(started.id)?.submission, null);

  const saved = reopened.submitAttempt(started.id, answers);
  assert.ok(saved.outcome === "saved", JSON.stringify(saved));
  const { submission } = saved;
  assert.deepEqual(submission.answers, answers);
  assert.deepEqual(
    submission.questionScores.map(({ score }) => score),
    [4, 2, 4, 4, 4],
  );
  assert.deepEqual(
    submission.questionScores
      .filter(({ missed }) => missed)
      .map(({ questionId }) => questionId),
    ["q2"],
  );
  // Every question earns 4 except q2, which loses 2 at weight 1.1.
  assert.ok(Math.abs(submission.finalScore - (4 - 2.2 / 6.1051)) < 1e-9);

  const later = database.open();
  const expected = { id: started.id, quiz: original, submission };
  assert.deepEqual(later.loadAttempt(started.id), expected);

  // A second submit is refused, whether or not its answers are valid.
  const perfect = answers.map((item) =>
    item.questionId === "q2" ? answer("q2", "A", "C") : item,
  );
  for (const second of [perfect, []]) {
    assert.deepEqual(later.submitAttempt(started.id, second), {
      outcome: "already_submitted",
    });
  }
  assert.deepEqual(later.loadAttempt(started.id), expected);
});

test("saves a submission only while none is stored", async (t) => {
  const database = await temporaryDatabase(t);
  const { store, startAttempt, loadAttempt } = database.open();
  const { id } = startAttempt(await readQuiz());
  const first: Submission = { answers, finalScore: 1, questionScores: [] };
  const second: Submission = { ...first, finalScore: 2 };

  assert.equal(store.saveSubmission(id, first), true);
  assert.equal(store.saveSubmission(id, second), false);

  assert.deepEqual(loadAttempt(id)?.submission, first);
});

test("keeps the first result when a submit loses the race", async (t) => {
  const database = await temporaryDatabase(t);
  const { store, startAttempt, loadAttempt, submitAttempt } = database.open();
  const { id } = startAttempt(await readQuiz());
  const stale = store.find(id);
  assert.equal(submitAttempt(id, answers).outcome, "saved");
  const first = loadAttempt(id);

  // This submit still sees the attempt as it was before the first one saved.
  const late = createAttempts({ ...store, find: () => stale });
  const other = answers.map((item) =>
    item.questionId === "q1" ? answer("q1", "A") : item,
  );

  assert.deepEqual(late.submitAttempt(id, other), {
    outcome: "already_submitted",
  });
  assert.deepEqual(loadAttempt(id), first);
});

test("reports an attempt that does not exist", async (t) => {
  const database = await temporaryDatabase(t);
  const { loadAttempt, submitAttempt } = database.open();

  assert.equal(loadAttempt("missing"), undefined);
  assert.deepEqual(submitAttempt("missing", answers), {
    outcome: "unknown_attempt",
  });
});

test("persists rulesVersion with new snapshots and still reads legacy 3-column snapshots", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "pentice-legacy-"));
  const dbPath = path.join(directory, "attempts.sqlite");
  let store: ReturnType<typeof openSqliteAttemptStore> | undefined;
  t.after(async () => {
    store?.close();
    store = undefined;
    await rm(directory, { recursive: true });
  });

  const quiz = await readQuiz();
  const legacyId = "legacy-attempt-1";

  // Seed a pre-migration 3-column database (no rules_version column).
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    CREATE TABLE attempts (
      id TEXT PRIMARY KEY,
      quiz_json TEXT NOT NULL,
      submission_json TEXT
    ) STRICT
  `);
  legacyDb
    .prepare("INSERT INTO attempts (id, quiz_json) VALUES (?, ?)")
    .run(legacyId, JSON.stringify(quiz));
  legacyDb.close();

  store = openSqliteAttemptStore(dbPath);
  const attempts = createAttempts(store);

  // Older snapshot reloads cleanly without rulesVersion and still scores.
  const loadedLegacy = attempts.loadAttempt(legacyId);
  assert.deepEqual(loadedLegacy, { id: legacyId, quiz, submission: null });
  assert.equal(attempts.submitAttempt(legacyId, answers).outcome, "saved");

  // New attempt stores quiz and rulesVersion together and survives reopen.
  const version =
    "49c87a6a823a24889302860f74faf810a9816dab1a64a63aabe6588e46cb9a71";
  const created = attempts.startAttempt(quiz, version);
  assert.equal(created.rulesVersion, version);

  store.close();
  store = openSqliteAttemptStore(dbPath);
  assert.deepEqual(createAttempts(store).loadAttempt(created.id), {
    id: created.id,
    quiz,
    rulesVersion: version,
    submission: null,
  });
});
