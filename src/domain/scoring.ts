export type Question = {
  readonly id: string;
  readonly optionIds: readonly string[];
  readonly correctOptionIds: readonly string[];
};

export type Answer = {
  readonly questionId: string;
  readonly selectedOptionIds: readonly string[];
};

export type QuestionScore = {
  questionId: string;
  score: number;
  weight: number;
  missed: boolean;
};

export type ScoringIssue = {
  questionId?: string;
  message: string;
};

export type ScoringResult =
  | { ok: true; finalScore: number; questionScores: QuestionScore[] }
  | {
      ok: false;
      kind: "invalid_quiz" | "invalid_submission";
      issues: ScoringIssue[];
    };

const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 8;
const OPTION_COUNT = 4;
const MAX_CORRECT_OPTIONS = 3;
const FULL_SCORE = 4;
const WEIGHT_BASE = 1.1;

/** Scores a submission in quiz order. Values are unrounded. */
export function scoreQuiz(
  questions: readonly Question[],
  answers: readonly Answer[],
): ScoringResult {
  const quizIssues = findQuizIssues(questions);
  if (quizIssues.length > 0) {
    return { ok: false, kind: "invalid_quiz", issues: quizIssues };
  }

  const submissionIssues = findSubmissionIssues(questions, answers);
  if (submissionIssues.length > 0) {
    return { ok: false, kind: "invalid_submission", issues: submissionIssues };
  }

  const selections = new Map(
    answers.map((answer) => [answer.questionId, answer.selectedOptionIds]),
  );
  const questionScores = questions.map((question, position) => {
    // Validation guarantees one answer for every question.
    const score = scoreQuestion(question, selections.get(question.id)!);
    return {
      questionId: question.id,
      score,
      weight: WEIGHT_BASE ** position,
      missed: score < FULL_SCORE,
    };
  });

  let weightedSum = 0;
  let totalWeight = 0;
  for (const { score, weight } of questionScores) {
    weightedSum += score * weight;
    totalWeight += weight;
  }

  return { ok: true, finalScore: weightedSum / totalWeight, questionScores };
}

/** Expects a selection that has already passed validation. */
function scoreQuestion(question: Question, picks: readonly string[]): number {
  const correct = new Set(question.correctOptionIds);
  const correctPicks = picks.filter((id) => correct.has(id)).length;

  if (correct.size === 1) {
    return correctPicks === 1 ? FULL_SCORE : 0;
  }

  const wrongPicks = picks.length - correctPicks;
  const wrongOptions = question.optionIds.length - correct.size;
  return Math.max(
    0,
    FULL_SCORE * (correctPicks / correct.size - wrongPicks / wrongOptions),
  );
}

function findQuizIssues(questions: readonly Question[]): ScoringIssue[] {
  const issues: ScoringIssue[] = [];

  if (questions.length < MIN_QUESTIONS || questions.length > MAX_QUESTIONS) {
    issues.push({
      message: `A quiz needs ${MIN_QUESTIONS} to ${MAX_QUESTIONS} questions.`,
    });
  }

  const seenIds = new Set<string>();
  for (const { id, optionIds, correctOptionIds } of questions) {
    const report = (message: string) => issues.push({ questionId: id, message });

    if (seenIds.has(id)) {
      report("Question ID is used more than once.");
    }
    seenIds.add(id);

    const options = new Set(optionIds);
    if (optionIds.length !== OPTION_COUNT || options.size !== OPTION_COUNT) {
      report(`A question needs ${OPTION_COUNT} distinct options.`);
    }

    const correct = new Set(correctOptionIds);
    if (correct.size < 1 || correct.size > MAX_CORRECT_OPTIONS) {
      report(
        `A question needs 1 to ${MAX_CORRECT_OPTIONS} correct options.`,
      );
    }
    if (correct.size < correctOptionIds.length) {
      report("A correct option is listed more than once.");
    }
    if (correctOptionIds.some((optionId) => !options.has(optionId))) {
      report("A correct option is not one of the question's options.");
    }
  }

  return issues;
}

/** Expects questions that have already passed validation. */
function findSubmissionIssues(
  questions: readonly Question[],
  answers: readonly Answer[],
): ScoringIssue[] {
  const issues: ScoringIssue[] = [];
  const questionsById = new Map(
    questions.map((question) => [question.id, question]),
  );
  const answeredIds = new Set<string>();

  for (const { questionId, selectedOptionIds } of answers) {
    const report = (message: string) => issues.push({ questionId, message });
    const question = questionsById.get(questionId);
    const picks = new Set(selectedOptionIds);

    if (question === undefined) {
      report("Unknown question.");
    }
    if (answeredIds.has(questionId)) {
      report("Question is answered more than once.");
    }
    answeredIds.add(questionId);

    if (picks.size === 0) {
      report("Select at least one option.");
    }
    if (picks.size < selectedOptionIds.length) {
      report("An option is selected more than once.");
    }

    if (question === undefined) {
      continue;
    }
    if (selectedOptionIds.some((id) => !question.optionIds.includes(id))) {
      report("Selection includes an unknown option.");
    }
    if (question.correctOptionIds.length === 1 && picks.size > 1) {
      report("Question accepts only one option.");
    }
  }

  for (const { id } of questions) {
    if (!answeredIds.has(id)) {
      issues.push({ questionId: id, message: "Question has no answer." });
    }
  }

  return issues;
}
