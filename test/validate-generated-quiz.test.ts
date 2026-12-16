import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { Quiz, QuizQuestion } from "../src/application/attempts.js";
import { validateGeneratedQuiz } from "../src/application/validate-generated-quiz.js";

function loadQuiz(name: string): Quiz {
  // Compiled tests run from dist/test.
  const url = new URL(`../../docs/fixtures/${name}-quiz.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Quiz;
}

/** Synthetic rules made of the quiz's own excerpts. */
function rulesFor(quiz: Quiz): string {
  return quiz.questions.flatMap((q) => q.supportingRules).join("\n\n");
}

const pine = loadQuiz("pine-court");
const pineRules = rulesFor(pine);

/** Validates Pine Court with one question changed. */
function validateWith(id: string, change: Partial<Record<keyof QuizQuestion, unknown>>) {
  const questions = pine.questions.map((q) =>
    q.id === id ? { ...q, ...change } : q,
  );
  return validateGeneratedQuiz({ questions }, pineRules);
}

function assertOnlyRejected(
  result: ReturnType<typeof validateGeneratedQuiz>,
  id: string,
  message: RegExp,
): void {
  assert.deepEqual(
    result.acceptedQuestions.map((q) => q.id),
    pine.questions.map((q) => q.id).filter((other) => other !== id),
  );
  assert.ok(result.issues.every((issue) => issue.questionId === id));
  assert.match(result.issues.map((issue) => issue.message).join(" "), message);
}

function labelled(id: string, optionId: string, label: string) {
  const question = pine.questions.find((q) => q.id === id)!;
  return question.options.map((o) => (o.id === optionId ? { ...o, label } : o));
}

for (const name of ["harbor-lofts", "pine-court"]) {
  test(`accepts the reviewed ${name} quiz`, () => {
    const quiz = loadQuiz(name);
    assert.deepEqual(validateGeneratedQuiz(quiz, rulesFor(quiz)), {
      acceptedQuestions: quiz.questions,
      issues: [],
    });
  });
}

test("accepts excerpts that differ from the rules only in whitespace", () => {
  const wrapped = pineRules.replaceAll(" ", "\r\n  ");
  assert.deepEqual(validateGeneratedQuiz(pine, wrapped).issues, []);
});

test("rejects a malformed question and keeps the others in order", () => {
  const q3 = pine.questions[2]!;
  const result = validateWith("q3", {
    options: q3.options.slice(0, 3),
    supportingRules: [],
  });
  assertOnlyRejected(result, "q3", /four distinct options.*excerpts/);
});

test("rejects each malformed field", () => {
  const q1 = pine.questions[0]!;
  const changes = [
    { topic: " " },
    { prompt: 7 },
    { options: labelled("q1", "A", q1.options[1]!.label) },
    { options: q1.options.map((o) => ({ ...o, id: "A" })) },
    { correctOptionIds: [] },
    { correctOptionIds: ["A", "B", "C", "D"] },
    { correctOptionIds: ["B", "B"] },
    { correctOptionIds: ["E"] },
    { supportingRules: [""] },
  ];
  for (const change of changes) {
    assertOnlyRejected(validateWith("q1", change), "q1", /./);
  }
});

test("rejects an excerpt that is not in the rules", () => {
  const result = validateWith("q1", { supportingRules: ["Check-in is at noon."] });
  assertOnlyRejected(result, "q1", /does not appear/);
});

test("returns one batch issue when questions cannot be identified", () => {
  const [first, ...rest] = pine.questions;
  const payloads: unknown[] = [
    null,
    [],
    { questions: "none" },
    { questions: pine.questions.slice(0, 4) },
    { questions: [...pine.questions, ...pine.questions] },
    { questions: [null, ...rest] },
    { questions: [{ ...first, id: "" }, ...rest] },
    { questions: [{ ...first, id: "q2" }, ...rest] },
  ];
  for (const payload of payloads) {
    const result = validateGeneratedQuiz(payload, pineRules);
    assert.deepEqual(result.acceptedQuestions, []);
    assert.equal(result.issues.length, 1);
    assert.equal(result.issues[0]!.questionId, undefined);
  }
});

test("rejects a deposit answer cited to the no-deposit excerpt", () => {
  // An unrelated $250 fee elsewhere in the rules is no evidence for q4.
  const rules = `${pineRules}\n\nSmoking in a unit costs a **$250** cleaning fee.`;
  const questions = pine.questions.map((q) =>
    q.id === "q4" ? { ...q, correctOptionIds: ["A"] } : q,
  );
  assertOnlyRejected(
    validateGeneratedQuiz({ questions }, rules),
    "q4",
    /\$250/,
  );
});

test("rejects a parking answer without the excerpt for its charge", () => {
  const q2 = pine.questions[1]!;
  const result = validateWith("q2", {
    supportingRules: q2.supportingRules.slice(0, 1),
  });
  assertOnlyRejected(result, "q2", /option C states \$12/);
});

test("rejects quiet hours with the range reversed", () => {
  const result = validateWith("q3", {
    options: labelled("q3", "C", "Quiet hours are 7:00 AM to 9:00 PM."),
  });
  assertOnlyRejected(result, "q3", /7:00 AM to 9:00 PM/);
});
