import type {
  AttemptStore,
  Quiz,
  QuizQuestion,
  Submission,
} from "./attempts.js";

export type SubmittedAttempt = {
  readonly quiz: Quiz;
  readonly submission: Submission;
};

export type FrontDeskStore = Pick<AttemptStore, "find"> & {
  listSubmitted(): SubmittedAttempt[];
};

export type AttemptReport =
  | { status: "Quiz pending" }
  | {
      status: "All quiz questions correct" | "Review these rules with the guest";
      score: number;
      missedTopics: string[];
    };

export type MissedQuestion = {
  building: string;
  topic: string;
  prompt: string;
  timesAsked: number;
  timesMissed: number;
};

export function createFrontDesk(store: FrontDeskStore) {
  /** Undefined for an unknown attempt. */
  function attemptReport(id: string): AttemptReport | undefined {
    const attempt = store.find(id);
    if (attempt === undefined) {
      return undefined;
    }
    const { quiz, submission } = attempt;
    if (submission === null) {
      return { status: "Quiz pending" };
    }

    const missed = missedIds(submission);
    const topics = quiz.questions
      .filter((question) => missed.has(question.id))
      .map((question) => question.topic);
    return {
      status:
        missed.size === 0
          ? "All quiz questions correct"
          : "Review these rules with the guest",
      score: Math.round(submission.finalScore * 100) / 100,
      missedTopics: [...new Set(topics)],
    };
  }

  /** Questions missed at least once, counted over submitted attempts. */
  function mostMissed(): MissedQuestion[] {
    const totals = new Map<string, MissedQuestion>();
    for (const { quiz, submission } of store.listSubmitted()) {
      const missed = missedIds(submission);
      for (const question of quiz.questions) {
        const key = contentKey(quiz.buildingId, question);
        let total = totals.get(key);
        if (total === undefined) {
          total = {
            building: quiz.buildingName,
            topic: question.topic,
            prompt: question.prompt,
            timesAsked: 0,
            timesMissed: 0,
          };
          totals.set(key, total);
        }
        total.timesAsked += 1;
        if (missed.has(question.id)) {
          total.timesMissed += 1;
        }
      }
    }

    return [...totals.values()]
      .filter(({ timesMissed }) => timesMissed > 0)
      .sort(
        (a, b) =>
          b.timesMissed - a.timesMissed ||
          a.building.localeCompare(b.building, "en") ||
          a.prompt.localeCompare(b.prompt, "en"),
      );
  }

  return { attemptReport, mostMissed };
}

/** Uses the saved flag, so partial credit counts as a miss. */
function missedIds({ questionScores }: Submission): Set<string> {
  return new Set(
    questionScores
      .filter(({ missed }) => missed)
      .map(({ questionId }) => questionId),
  );
}

/**
 * Identifies a question across attempts. Its ID is left out because it is only
 * unique within one quiz.
 */
function contentKey(buildingId: string, question: QuizQuestion): string {
  return JSON.stringify([
    buildingId,
    question.topic,
    question.prompt,
    question.options.map(({ id, label }) => [id, label]),
    [...question.correctOptionIds].sort(),
  ]);
}
