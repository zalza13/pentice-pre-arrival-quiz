import assert from "node:assert/strict";
import test from "node:test";

import { scoreQuiz } from "../src/domain/scoring.js";
import type { Answer, Question, ScoringResult } from "../src/domain/scoring.js";

const OPTIONS = ["A", "B", "C", "D"];

function question(id: string, ...correctOptionIds: string[]): Question {
  return { id, optionIds: OPTIONS, correctOptionIds };
}

function answer(questionId: string, ...selectedOptionIds: string[]): Answer {
  return { questionId, selectedOptionIds };
}

// Five single-answer questions keyed to A, and a fully correct submission.
const quiz = ["q1", "q2", "q3", "q4", "q5"].map((id) => question(id, "A"));
const perfect = quiz.map(({ id }) => answer(id, "A"));

function assertClose(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `expected ${expected}, got ${actual}`,
  );
}

function assertScored(result: ScoringResult) {
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}

const scoreTable: [correct: string, picks: string, expected: number][] = [
  ["AB", "A", 2],
  ["AB", "AC", 0],
  ["AB", "AB", 4],
  ["AB", "ABCD", 0],
  ["AB", "ABC", 2],
  ["AB", "C", 0],
  ["ABC", "A", 4 / 3],
  ["ABC", "AB", 8 / 3],
  ["ABC", "ABD", 0],
  ["ABC", "ABCD", 0],
  ["B", "B", 4],
  ["B", "A", 0],
];

for (const [correct, picks, expected] of scoreTable) {
  test(`scores picks ${picks} against key ${correct}`, () => {
    const questions = [question("q1", ...correct), ...quiz.slice(1)];
    const answers = [answer("q1", ...picks), ...perfect.slice(1)];

    const [first] = assertScored(scoreQuiz(questions, answers)).questionScores;

    assert.ok(first);
    assertClose(first.score, expected);
    assert.equal(first.missed, expected < 4);
  });
}

test("weights scores by quiz position, not by submission order", () => {
  const questions = [
    question("q1", "A"),
    question("q2", "A", "B"),
    question("q3", "A"),
    question("q4", "A", "B", "C"),
    question("q5", "A"),
  ];
  const answers = [
    answer("q4", "A", "B"),
    answer("q5", "A"),
    answer("q2", "A"),
    answer("q1", "A"),
    answer("q3", "B"),
  ];

  const result = assertScored(scoreQuiz(questions, answers));

  assertClose(result.finalScore, 468172 / 183153);
  assert.deepEqual(
    result.questionScores.map((item) => item.questionId),
    ["q1", "q2", "q3", "q4", "q5"],
  );
  assert.deepEqual(
    result.questionScores.filter((item) => item.missed).map((i) => i.questionId),
    ["q2", "q3", "q4"],
  );
  [4, 2, 0, 8 / 3, 4].forEach((expected, i) => {
    assertClose(result.questionScores[i]!.score, expected);
  });
  [1, 1.1, 1.21, 1.331, 1.4641].forEach((expected, i) => {
    assertClose(result.questionScores[i]!.weight, expected);
  });
});

test("accepts a quiz of eight questions", () => {
  const questions = Array.from({ length: 8 }, (_, i) => question(`q${i}`, "A"));
  const answers = questions.map(({ id }) => answer(id, "A"));

  const result = assertScored(scoreQuiz(questions, answers));

  assert.equal(result.questionScores.length, 8);
  assertClose(result.finalScore, 4);
});

test("leaves the inputs intact", () => {
  const questions = [question("q1", "B", "A"), ...quiz.slice(1)];
  const answers = [...perfect.slice(1), answer("q1", "B", "A")];
  const before = structuredClone({ questions, answers });

  assertScored(scoreQuiz(questions, answers));

  assert.deepEqual({ questions, answers }, before);
});

const malformedSubmissions: [
  name: string,
  answers: Answer[],
  questionId: string,
  message: string,
][] = [
  ["a missing question", perfect.slice(1), "q1", "Question has no answer."],
  [
    "an unknown question",
    [...perfect, answer("q9", "A")],
    "q9",
    "Unknown question.",
  ],
  [
    "a duplicate answer",
    [...perfect, answer("q1", "A")],
    "q1",
    "Question is answered more than once.",
  ],
  [
    "an empty selection",
    [answer("q1"), ...perfect.slice(1)],
    "q1",
    "Select at least one option.",
  ],
  [
    "a duplicate option",
    [answer("q1", "A", "A"), ...perfect.slice(1)],
    "q1",
    "An option is selected more than once.",
  ],
  [
    "an unknown option",
    [answer("q1", "Z"), ...perfect.slice(1)],
    "q1",
    "Selection includes an unknown option.",
  ],
  [
    "two picks on a single-answer question",
    [answer("q1", "A", "B"), ...perfect.slice(1)],
    "q1",
    "Question accepts only one option.",
  ],
];

for (const [name, answers, questionId, message] of malformedSubmissions) {
  test(`rejects ${name}`, () => {
    assert.deepEqual(scoreQuiz(quiz, answers), {
      ok: false,
      kind: "invalid_submission",
      issues: [{ questionId, message }],
    });
  });
}

test("returns every submission issue together and no scores", () => {
  const answers = [
    answer("q1"),
    answer("q2", "Z", "Z"),
    answer("q3", "A", "B"),
    answer("q4", "A"),
    answer("q4", "A"),
    answer("q9", "A"),
  ];

  assert.deepEqual(scoreQuiz(quiz, answers), {
    ok: false,
    kind: "invalid_submission",
    issues: [
      { questionId: "q1", message: "Select at least one option." },
      { questionId: "q2", message: "An option is selected more than once." },
      { questionId: "q2", message: "Selection includes an unknown option." },
      { questionId: "q3", message: "Question accepts only one option." },
      { questionId: "q4", message: "Question is answered more than once." },
      { questionId: "q9", message: "Unknown question." },
      { questionId: "q5", message: "Question has no answer." },
    ],
  });
});

function withFirst(change: Partial<Question>): Question[] {
  return [{ ...question("q1", "A"), ...change }, ...quiz.slice(1)];
}

const invalidQuizzes: [name: string, questions: Question[]][] = [
  ["four questions", quiz.slice(1)],
  [
    "nine questions",
    Array.from({ length: 9 }, (_, i) => question(`q${i}`, "A")),
  ],
  ["duplicate question IDs", withFirst({ id: "q2" })],
  ["three options", withFirst({ optionIds: ["A", "B", "C"] })],
  ["five options", withFirst({ optionIds: [...OPTIONS, "E"] })],
  ["duplicate option IDs", withFirst({ optionIds: ["A", "B", "C", "C"] })],
  ["no correct option", withFirst({ correctOptionIds: [] })],
  ["four correct options", withFirst({ correctOptionIds: OPTIONS })],
  ["a repeated correct option", withFirst({ correctOptionIds: ["A", "A"] })],
  ["a correct ID outside the options", withFirst({ correctOptionIds: ["Z"] })],
];

for (const [name, questions] of invalidQuizzes) {
  test(`rejects a quiz with ${name}`, () => {
    const result = scoreQuiz(questions, perfect);

    assert.ok(!result.ok);
    assert.equal(result.kind, "invalid_quiz");
    assert.equal(result.issues.length, 1);
    assert.deepEqual(Object.keys(result).sort(), ["issues", "kind", "ok"]);
  });
}
