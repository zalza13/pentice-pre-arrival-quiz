import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import type {
  Attempt,
  createAttempts,
  Quiz,
  Submission,
} from "../application/attempts.js";
import type { createFrontDesk } from "../application/front-desk.js";
import type { Answer } from "../domain/scoring.js";
import type { QuizSource } from "./quiz-source.js";

type Attempts = ReturnType<typeof createAttempts>;

type FrontDesk = ReturnType<typeof createFrontDesk>;

type Reply = { status: number; body: unknown };

// A full submission for the largest quiz is far smaller than this.
const MAX_BODY_BYTES = 16 * 1024;

/**
 * Serves attempts from `quizOrSource`, plus the front desk reports when
 * `frontDesk` is given. Neither has authentication. The caller listens and closes.
 */
export function createQuizServer(
  attempts: Attempts,
  quizOrSource: Quiz | QuizSource,
  frontDesk?: FrontDesk,
): Server {
  const quizSource: QuizSource =
    typeof quizOrSource === "function"
      ? quizOrSource
      : async () => ({ outcome: "ready", quiz: quizOrSource });

  return createServer((request, response) => {
    route(attempts, quizSource, frontDesk, request)
      .then((reply) => send(response, reply))
      .catch((error: unknown) => {
        console.error(error);
        send(response, failure(500, "Internal server error."));
      });
  });
}

async function route(
  attempts: Attempts,
  quizSource: QuizSource,
  frontDesk: FrontDesk | undefined,
  request: IncomingMessage,
): Promise<Reply> {
  const { method, url = "" } = request;
  const path = url.split("?", 1)[0]!;

  if (method === "POST" && path === "/attempts") {
    const resolved = await quizSource();
    if (resolved.outcome === "unavailable") {
      return failure(503, "Quiz temporarily unavailable.");
    }
    return {
      status: 201,
      body: toPublicAttempt(
        attempts.startAttempt(resolved.quiz, resolved.rulesVersion),
      ),
    };
  }

  const [, readId] = /^\/attempts\/([^/]+)$/.exec(path) ?? [];
  if (method === "GET" && readId !== undefined) {
    const attempt = attempts.loadAttempt(readId);
    return attempt === undefined
      ? failure(404, "Attempt not found.")
      : { status: 200, body: toPublicAttempt(attempt) };
  }

  const [, submitId] = /^\/attempts\/([^/]+)\/submit$/.exec(path) ?? [];
  if (method === "POST" && submitId !== undefined) {
    return submit(attempts, submitId, await readBody(request));
  }

  if (method === "GET" && frontDesk !== undefined) {
    const [, reportId] = /^\/front-desk\/attempts\/([^/]+)$/.exec(path) ?? [];
    if (reportId !== undefined) {
      const report = frontDesk.attemptReport(reportId);
      return report === undefined
        ? failure(404, "Attempt not found.")
        : { status: 200, body: report };
    }
    if (path === "/front-desk/most-missed") {
      return { status: 200, body: { questions: frontDesk.mostMissed() } };
    }
  }

  return failure(404, "Route not found.");
}

function submit(
  attempts: Attempts,
  id: string,
  body: string | undefined,
): Reply {
  if (body === undefined) {
    return failure(400, "Request body is too large.");
  }

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return failure(400, "Request body is not valid JSON.");
  }

  const answers = toAnswers(json);
  if (answers === undefined) {
    return failure(
      400,
      'Expected { "answers": [{ "questionId": string, "selectedOptionIds": string[] }] }.',
    );
  }

  const result = attempts.submitAttempt(id, answers);
  switch (result.outcome) {
    case "saved":
      return { status: 200, body: toPublicResult(result.submission) };
    case "unknown_attempt":
      return failure(404, "Attempt not found.");
    case "already_submitted":
      return failure(409, "Attempt has already been submitted.");
    case "invalid_response":
      return {
        status: 400,
        body: { error: "Invalid submission.", issues: result.issues },
      };
  }
}

/** Undefined if the body is over the limit. The rest is read and dropped. */
async function readBody(
  request: IncomingMessage,
): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size <= MAX_BODY_BYTES) {
      chunks.push(chunk as Buffer);
    }
  }
  return size <= MAX_BODY_BYTES
    ? Buffer.concat(chunks).toString("utf8")
    : undefined;
}

/** Checks shape and types only. The scorer checks what the answers say. */
function toAnswers(body: unknown): Answer[] | undefined {
  if (!isObject(body) || !Array.isArray(body.answers)) {
    return undefined;
  }
  return body.answers.every(isAnswer) ? body.answers : undefined;
}

function isAnswer(value: unknown): value is Answer {
  return (
    isObject(value) &&
    typeof value.questionId === "string" &&
    Array.isArray(value.selectedOptionIds) &&
    value.selectedOptionIds.every((id) => typeof id === "string")
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Names each field to send, so the answer key and excerpts stay behind. */
function toPublicAttempt({ id, quiz, submission }: Attempt) {
  return {
    id,
    buildingId: quiz.buildingId,
    buildingName: quiz.buildingName,
    questions: quiz.questions.map((question) => ({
      id: question.id,
      topic: question.topic,
      prompt: question.prompt,
      options: question.options.map(({ id, label }) => ({ id, label })),
    })),
    result: submission === null ? null : toPublicResult(submission),
  };
}

function toPublicResult({ finalScore, questionScores }: Submission) {
  return {
    finalScore: Math.round(finalScore * 100) / 100,
    missedQuestionIds: questionScores
      .filter(({ missed }) => missed)
      .map(({ questionId }) => questionId),
  };
}

function failure(status: number, error: string): Reply {
  return { status, body: { error } };
}

function send(response: ServerResponse, { status, body }: Reply): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}
