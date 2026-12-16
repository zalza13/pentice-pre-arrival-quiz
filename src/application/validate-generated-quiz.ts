import type { QuizQuestion } from "./attempts.js";

export type QuizValidationIssue = {
  /** Absent when the whole batch is unusable and no question can be replaced. */
  questionId?: string;
  message: string;
};

export type QuizValidationResult = {
  acceptedQuestions: QuizQuestion[];
  issues: QuizValidationIssue[];
};

const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 8;
const OPTION_IDS = ["A", "B", "C", "D"];
const MAX_CORRECT_OPTIONS = 3;

/**
 * Checks model output against the active rules. The evidence checks cover
 * excerpt provenance, dollar amounts, and the order of clock ranges. They do
 * not establish that an excerpt supports an answer in any other respect.
 */
export function validateGeneratedQuiz(
  payload: unknown,
  rulesMarkdown: string,
): QuizValidationResult {
  if (!isRecord(payload) || !Array.isArray(payload["questions"])) {
    return rejectBatch("Expected an object with a questions array.");
  }
  const items: unknown[] = payload["questions"];
  if (items.length < MIN_QUESTIONS || items.length > MAX_QUESTIONS) {
    return rejectBatch(
      `A quiz needs ${MIN_QUESTIONS} to ${MAX_QUESTIONS} questions.`,
    );
  }

  const candidates: { id: string; item: Record<string, unknown> }[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    if (!isRecord(item) || !isText(item["id"]) || seenIds.has(item["id"])) {
      return rejectBatch("Every question needs a unique, nonempty ID.");
    }
    seenIds.add(item["id"]);
    candidates.push({ id: item["id"], item });
  }

  const rules = collapseWhitespace(rulesMarkdown);
  const acceptedQuestions: QuizQuestion[] = [];
  const issues: QuizValidationIssue[] = [];
  for (const { id, item } of candidates) {
    const parsed = parseQuestion(id, item);
    const messages = Array.isArray(parsed)
      ? parsed
      : findEvidenceProblems(parsed, rules);
    if (!Array.isArray(parsed) && messages.length === 0) {
      acceptedQuestions.push(parsed);
    }
    issues.push(...messages.map((message) => ({ questionId: id, message })));
  }

  return { acceptedQuestions, issues };
}

function rejectBatch(message: string): QuizValidationResult {
  return { acceptedQuestions: [], issues: [{ message }] };
}

/** Returns the question with only its known fields, or what is wrong with it. */
function parseQuestion(
  id: string,
  item: Record<string, unknown>,
): QuizQuestion | string[] {
  const { topic, prompt, options, correctOptionIds, supportingRules } = item;
  const parsedOptions = parseOptions(options);
  const correct = isTextList(correctOptionIds) ? correctOptionIds : undefined;
  const excerpts = isTextList(supportingRules) ? supportingRules : undefined;

  const problems: string[] = [];
  if (!isText(topic)) {
    problems.push("Topic must be a nonempty string.");
  }
  if (!isText(prompt)) {
    problems.push("Prompt must be a nonempty string.");
  }
  if (parsedOptions === undefined) {
    problems.push("A question needs four distinct options labeled A to D.");
  }
  if (
    correct === undefined ||
    correct.length < 1 ||
    correct.length > MAX_CORRECT_OPTIONS ||
    new Set(correct).size !== correct.length ||
    correct.some((optionId) => !OPTION_IDS.includes(optionId))
  ) {
    problems.push(
      `A question needs 1 to ${MAX_CORRECT_OPTIONS} distinct correct option IDs from its options.`,
    );
  }
  if (excerpts === undefined || excerpts.length === 0) {
    problems.push("Supporting excerpts must be nonempty strings.");
  }

  if (
    problems.length > 0 ||
    !isText(topic) ||
    !isText(prompt) ||
    parsedOptions === undefined ||
    correct === undefined ||
    excerpts === undefined
  ) {
    return problems;
  }
  return {
    id,
    topic,
    prompt,
    options: parsedOptions,
    correctOptionIds: [...correct],
    supportingRules: [...excerpts],
  };
}

function parseOptions(value: unknown): { id: string; label: string }[] | undefined {
  if (!Array.isArray(value) || value.length !== OPTION_IDS.length) {
    return undefined;
  }
  const options: { id: string; label: string }[] = [];
  for (const option of value as unknown[]) {
    if (!isRecord(option) || !isText(option["id"]) || !isText(option["label"])) {
      return undefined;
    }
    options.push({ id: option["id"], label: option["label"] });
  }
  const ids = new Set(options.map((option) => option.id));
  const labels = new Set(
    options.map((option) => collapseWhitespace(option.label)),
  );
  return OPTION_IDS.every((id) => ids.has(id)) &&
    labels.size === OPTION_IDS.length
    ? options
    : undefined;
}

function findEvidenceProblems(question: QuizQuestion, rules: string): string[] {
  const excerpts = question.supportingRules.map(collapseWhitespace);
  if (excerpts.some((excerpt) => !rules.includes(excerpt))) {
    return ["A supporting excerpt does not appear in the active rules."];
  }

  // Read each excerpt separately so a range cannot span two of them.
  const citedAmounts = new Set(excerpts.flatMap(dollarAmounts));
  const citedRanges = new Set(excerpts.flatMap(clockRanges));
  const problems: string[] = [];
  for (const { id, label } of question.options) {
    if (!question.correctOptionIds.includes(id)) {
      continue;
    }
    for (const amount of dollarAmounts(label)) {
      if (!citedAmounts.has(amount)) {
        problems.push(
          `Keyed option ${id} states $${amount}, which no cited excerpt contains.`,
        );
      }
    }
    for (const range of clockRanges(label)) {
      if (!citedRanges.has(range)) {
        problems.push(
          `Keyed option ${id} states the range ${range}, which no cited excerpt contains in that order.`,
        );
      }
    }
  }
  return problems;
}

function dollarAmounts(text: string): number[] {
  return Array.from(
    text.matchAll(/\$\s?(\d+(?:,\d{3})*(?:\.\d+)?)/g),
    (match) => Number(match[1]!.replaceAll(",", "")),
  );
}

const CLOCK = String.raw`(\d{1,2})(?::(\d{2}))?\s?([AP]M)\b`;
const CLOCK_RANGE = new RegExp(
  String.raw`\b${CLOCK}\s?(?:to|until|-|–|—)\s?${CLOCK}`,
  "gi",
);

/** Ranges such as "9 PM to 7:00 AM", as "9:00 PM to 7:00 AM". */
function clockRanges(text: string): string[] {
  const plain = collapseWhitespace(text.replace(/[*_]/g, ""));
  return Array.from(plain.matchAll(CLOCK_RANGE), (match) => {
    const [, hour, minute, half, endHour, endMinute, endHalf] = match;
    return `${clock(hour!, minute, half!)} to ${clock(endHour!, endMinute, endHalf!)}`;
  });
}

function clock(hour: string, minute: string | undefined, half: string): string {
  return `${Number(hour)}:${minute ?? "00"} ${half.toUpperCase()}`;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}
