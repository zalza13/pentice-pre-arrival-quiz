import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { openSqliteAttemptStore } from "../adapters/sqlite-attempt-store.js";
import { createAttempts } from "../application/attempts.js";
import type { Quiz } from "../application/attempts.js";
import { createQuizServer } from "./server.js";

const HOST = "127.0.0.1";
const PORT = 3000;

// Resolved from the compiled file in dist/src/http.
const root = new URL("../../../", import.meta.url);

// A checked-in, reviewed fixture, so it is not revalidated here.
const quiz = JSON.parse(
  readFileSync(new URL("docs/fixtures/harbor-lofts-quiz.json", root), "utf8"),
) as Quiz;

const dataDirectory = new URL("data/", root);
mkdirSync(dataDirectory, { recursive: true });
const store = openSqliteAttemptStore(
  fileURLToPath(new URL("attempts.sqlite", dataDirectory)),
);

createQuizServer(createAttempts(store), quiz).listen(PORT, HOST, () => {
  console.log(`Listening on http://${HOST}:${PORT}`);
});
