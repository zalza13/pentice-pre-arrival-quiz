import type { Quiz, QuizQuestion } from "./attempts.js";
import { validateGeneratedQuiz } from "./validate-generated-quiz.js";

const TARGET_QUESTION_COUNT = 5;
const MIN_VALID_QUESTIONS = 5;
export const GENERATION_DEADLINE_MS = 12_000;

export type AcceptedQuestionSummary = {
  readonly id: string;
  readonly topic: string;
  readonly prompt: string;
};

export type RejectedQuestionFeedback = {
  readonly id: string;
  readonly reasons: readonly string[];
};

export type GenerationRequest = {
  readonly buildingName: string;
  readonly questionCount: number;
  readonly rulesMarkdown: string;
};

export type RepairRequest = {
  readonly buildingName: string;
  readonly rulesMarkdown: string;
  readonly acceptedQuestions: readonly AcceptedQuestionSummary[];
  readonly rejectedQuestions: readonly RejectedQuestionFeedback[];
};

export type QuizGenerationProvider = {
  generate(request: GenerationRequest, signal: AbortSignal): Promise<unknown>;
  repair(request: RepairRequest, signal: AbortSignal): Promise<unknown>;
};

export type VettedQuizFallback = {
  readonly quiz: Quiz;
  readonly rulesVersion: string;
};

export type GenerateQuizInput = {
  readonly buildingId: string;
  readonly buildingName: string;
  readonly rulesFile: string;
  readonly markdown: string;
  readonly rulesVersion: string;
  readonly provider?: QuizGenerationProvider;
  readonly fallback?: VettedQuizFallback;
};

export type GenerateQuizResult =
  | { outcome: "generated"; quiz: Quiz; rulesVersion: string }
  | { outcome: "fallback"; quiz: Quiz; rulesVersion: string }
  | { outcome: "unavailable"; reason: string };

export async function generateQuiz(
  input: GenerateQuizInput,
): Promise<GenerateQuizResult> {
  if (input.provider === undefined) {
    return fallbackOrUnavailable(input, "Quiz generation provider is missing.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new Error(
        `Quiz generation timed out after ${GENERATION_DEADLINE_MS} ms.`,
      ),
    );
  }, GENERATION_DEADLINE_MS);

  try {
    let firstPayload: unknown;
    try {
      firstPayload = await withAbort(
        input.provider.generate(
          {
            buildingName: input.buildingName,
            questionCount: TARGET_QUESTION_COUNT,
            rulesMarkdown: input.markdown,
          },
          controller.signal,
        ),
        controller.signal,
      );
    } catch (error) {
      return fallbackOrUnavailable(
        input,
        errorMessage(error, "Quiz generation failed."),
      );
    }

    const firstValidation = validateGeneratedQuiz(firstPayload, input.markdown);
    if (firstValidation.acceptedQuestions.length >= MIN_VALID_QUESTIONS) {
      return generatedResult(input, firstValidation.acceptedQuestions);
    }

    const repairPlan = buildRepairPlan(firstPayload, firstValidation);
    if (repairPlan === undefined) {
      return fallbackOrUnavailable(
        input,
        "Generated quiz output was unusable and could not be repaired.",
      );
    }

    if (controller.signal.aborted) {
      return fallbackOrUnavailable(
        input,
        errorMessage(controller.signal.reason, "Quiz generation timed out."),
      );
    }

    let repairPayload: unknown;
    try {
      repairPayload = await withAbort(
        input.provider.repair(
          {
            buildingName: input.buildingName,
            rulesMarkdown: input.markdown,
            acceptedQuestions: firstValidation.acceptedQuestions.map(
              ({ id, topic, prompt }) => ({ id, topic, prompt }),
            ),
            rejectedQuestions: repairPlan.rejectedQuestions,
          },
          controller.signal,
        ),
        controller.signal,
      );
    } catch (error) {
      return fallbackOrUnavailable(
        input,
        errorMessage(error, "Quiz repair failed."),
      );
    }

    const mergedQuestions = mergeRepairedQuestions(
      repairPlan,
      firstValidation.acceptedQuestions,
      repairPayload,
    );
    if (mergedQuestions === undefined) {
      return fallbackOrUnavailable(
        input,
        "Quiz repair did not return exactly one replacement per rejected ID.",
      );
    }

    const secondValidation = validateGeneratedQuiz(
      { questions: mergedQuestions },
      input.markdown,
    );
    if (secondValidation.acceptedQuestions.length >= MIN_VALID_QUESTIONS) {
      return generatedResult(input, secondValidation.acceptedQuestions);
    }

    return fallbackOrUnavailable(
      input,
      "Quiz repair did not produce at least five valid questions.",
    );
  } finally {
    clearTimeout(timer);
  }
}

type RepairPlan = {
  readonly originalIds: readonly string[];
  readonly rejectedQuestions: readonly RejectedQuestionFeedback[];
};

function buildRepairPlan(
  payload: unknown,
  validation: ReturnType<typeof validateGeneratedQuiz>,
): RepairPlan | undefined {
  if (
    validation.issues.length === 0 ||
    validation.issues.some((issue) => issue.questionId === undefined)
  ) {
    return undefined;
  }

  const originalIds = extractOriginalQuestionIds(payload);
  if (originalIds === undefined) {
    return undefined;
  }

  const reasonsById = new Map<string, string[]>();
  for (const issue of validation.issues) {
    const id = issue.questionId!;
    const existing = reasonsById.get(id);
    if (existing === undefined) {
      reasonsById.set(id, [issue.message]);
    } else {
      existing.push(issue.message);
    }
  }

  const rejectedQuestions: RejectedQuestionFeedback[] = [];
  for (const id of originalIds) {
    const reasons = reasonsById.get(id);
    if (reasons !== undefined) {
      rejectedQuestions.push({ id, reasons });
    }
  }

  return rejectedQuestions.length > 0
    ? { originalIds, rejectedQuestions }
    : undefined;
}

function mergeRepairedQuestions(
  plan: RepairPlan,
  acceptedQuestions: readonly QuizQuestion[],
  repairPayload: unknown,
): unknown[] | undefined {
  if (!isRecord(repairPayload) || !Array.isArray(repairPayload["questions"])) {
    return undefined;
  }

  const items: unknown[] = repairPayload["questions"];
  const rejectedIds = new Set(plan.rejectedQuestions.map((item) => item.id));
  if (items.length !== rejectedIds.size) {
    return undefined;
  }

  const replacementsById = new Map<string, Record<string, unknown>>();
  for (const item of items) {
    if (!isRecord(item) || typeof item["id"] !== "string") {
      return undefined;
    }
    const id = item["id"];
    if (!rejectedIds.has(id) || replacementsById.has(id)) {
      return undefined;
    }
    replacementsById.set(id, item);
  }

  if (replacementsById.size !== rejectedIds.size) {
    return undefined;
  }

  const acceptedById = new Map(
    acceptedQuestions.map((question) => [question.id, question]),
  );
  const merged: unknown[] = [];
  for (const id of plan.originalIds) {
    const question = acceptedById.get(id) ?? replacementsById.get(id);
    if (question === undefined) {
      return undefined;
    }
    merged.push(question);
  }
  return merged;
}

function extractOriginalQuestionIds(payload: unknown): string[] | undefined {
  if (!isRecord(payload) || !Array.isArray(payload["questions"])) {
    return undefined;
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of payload["questions"] as unknown[]) {
    if (
      !isRecord(item) ||
      typeof item["id"] !== "string" ||
      item["id"].trim() === "" ||
      seen.has(item["id"])
    ) {
      return undefined;
    }
    seen.add(item["id"]);
    ids.push(item["id"]);
  }
  return ids;
}

function generatedResult(
  input: GenerateQuizInput,
  questions: readonly QuizQuestion[],
): GenerateQuizResult {
  return {
    outcome: "generated",
    quiz: {
      buildingId: input.buildingId,
      buildingName: input.buildingName,
      rulesFile: input.rulesFile,
      questions,
    },
    rulesVersion: input.rulesVersion,
  };
}

function fallbackOrUnavailable(
  input: GenerateQuizInput,
  reason: string,
): GenerateQuizResult {
  if (
    input.fallback !== undefined &&
    input.fallback.quiz.buildingId === input.buildingId &&
    input.fallback.rulesVersion === input.rulesVersion
  ) {
    return {
      outcome: "fallback",
      quiz: input.fallback.quiz,
      rulesVersion: input.fallback.rulesVersion,
    };
  }
  return { outcome: "unavailable", reason };
}

async function withAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    throw signal.reason ?? new Error("Quiz generation aborted.");
  }
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason ?? new Error("Quiz generation aborted."));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ""
    ? error.message
    : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
