import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { openSqliteAttemptStore } from "../adapters/sqlite-attempt-store.js";
import { openSqliteRuleUpdateStore } from "../adapters/sqlite-rule-update-store.js";
import { createAttempts } from "../application/attempts.js";
import type { Quiz } from "../application/attempts.js";
import { createFrontDesk } from "../application/front-desk.js";
import {
  createRuleUpdates,
  seedHarborLofts,
} from "../application/rule-updates.js";
import { createConfiguredQuizSource } from "./quiz-source.js";
import { createQuizServer } from "./server.js";

const HOST = "127.0.0.1";
const PORT = 3000;

// Resolved from the compiled file in dist/src/http.
const root = new URL("../../../", import.meta.url);

function loadFixture(filename: string): Quiz {
  // Checked-in, reviewed fixtures, so they are not revalidated here.
  return JSON.parse(
    readFileSync(new URL(`docs/fixtures/${filename}`, root), "utf8"),
  ) as Quiz;
}

const quizSource = createConfiguredQuizSource({
  houseRulesUrl: process.env["HOUSE_RULES_URL"],
  groqApiKey: process.env["GROQ_API_KEY"],
  llmLogs: process.env["QUIZ_LLM_LOGS"],
  fixtures: {
    harborLofts: loadFixture("harbor-lofts-quiz.json"),
    pineCourt: loadFixture("pine-court-quiz.json"),
  },
});

const dataDirectory = new URL("data/", root);
mkdirSync(dataDirectory, { recursive: true });
const store = openSqliteAttemptStore(
  fileURLToPath(new URL("attempts.sqlite", dataDirectory)),
);
const ruleUpdateStore = openSqliteRuleUpdateStore(
  fileURLToPath(new URL("rule-updates.sqlite", dataDirectory)),
);
seedHarborLofts(ruleUpdateStore);

const server = createQuizServer(
  createAttempts(store),
  quizSource,
  createFrontDesk(store),
  createRuleUpdates(ruleUpdateStore),
);
server.listen(PORT, HOST, () => {
  console.log(`Listening on http://${HOST}:${PORT}`);
});
