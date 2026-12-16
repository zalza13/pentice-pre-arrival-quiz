import { randomUUID } from "node:crypto";

import { scoreQuiz } from "../domain/scoring.js";
import type {
  Answer,
  QuestionScore,
  ScoringIssue,
} from "../domain/scoring.js";

export type QuizQuestion = {
  readonly id: string;
  readonly topic: string;
  readonly prompt: string;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
  }[];
  readonly correctOptionIds: readonly string[];
  readonly supportingRules: readonly string[];
};

export type Quiz = {
  readonly buildingId: string;
  readonly buildingName: string;
  readonly rulesFile: string;
  readonly questions: readonly QuizQuestion[];
};

export type Submission = {
  answers: Answer[];
  finalScore: number;
  questionScores: QuestionScore[];
};

/** Includes the answer key, so it must not be sent to a guest as is. */
export type Attempt = {
  id: string;
  quiz: Quiz;
  rulesVersion?: string;
  submission: Submission | null;
};

export type SubmitResult =
  | { outcome: "saved"; submission: Submission }
  | { outcome: "unknown_attempt" }
  | { outcome: "already_submitted" }
  | { outcome: "invalid_response"; issues: ScoringIssue[] };

export type AttemptStore = {
  insert(attempt: { id: string; quiz: Quiz; rulesVersion?: string }): void;
  find(id: string): Attempt | undefined;
  /** Saves only while the attempt has no submission. False if nothing saved. */
  saveSubmission(id: string, submission: Submission): boolean;
};

export function createAttempts(store: AttemptStore) {
  function loadAttempt(id: string): Attempt | undefined {
    return store.find(id);
  }

  function startAttempt(quiz: Quiz, rulesVersion?: string): Attempt {
    const id = randomUUID();
    store.insert(
      rulesVersion === undefined ? { id, quiz } : { id, quiz, rulesVersion },
    );
    // Return the stored copy, which later changes to `quiz` cannot reach.
    return store.find(id)!;
  }

  function submitAttempt(
    id: string,
    answers: readonly Answer[],
  ): SubmitResult {
    const attempt = store.find(id);
    if (attempt === undefined) {
      return { outcome: "unknown_attempt" };
    }
    if (attempt.submission !== null) {
      return { outcome: "already_submitted" };
    }

    const questions = attempt.quiz.questions.map((question) => ({
      id: question.id,
      optionIds: question.options.map((option) => option.id),
      correctOptionIds: question.correctOptionIds,
    }));
    const result = scoreQuiz(questions, answers);
    if (!result.ok) {
      if (result.kind === "invalid_quiz") {
        throw new Error(`Attempt ${id} has a quiz that cannot be scored.`);
      }
      return { outcome: "invalid_response", issues: result.issues };
    }

    const submission: Submission = {
      answers: answers.map(({ questionId, selectedOptionIds }) => ({
        questionId,
        selectedOptionIds: [...selectedOptionIds],
      })),
      finalScore: result.finalScore,
      questionScores: result.questionScores,
    };
    // Another submission may have been saved since the read above.
    return store.saveSubmission(id, submission)
      ? { outcome: "saved", submission }
      : { outcome: "already_submitted" };
  }

  return { startAttempt, loadAttempt, submitAttempt };
}
