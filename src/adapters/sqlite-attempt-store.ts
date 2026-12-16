import { DatabaseSync } from "node:sqlite";

import type { AttemptStore } from "../application/attempts.js";
import type { FrontDeskStore } from "../application/front-desk.js";

type AttemptRow = {
  quiz_json: string;
  submission_json: string | null;
};

function prepareStatements(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      quiz_json TEXT NOT NULL,
      submission_json TEXT
    ) STRICT
  `);

  return {
    insert: database.prepare(
      "INSERT INTO attempts (id, quiz_json) VALUES (?, ?)",
    ),
    select: database.prepare(
      "SELECT quiz_json, submission_json FROM attempts WHERE id = ?",
    ),
    update: database.prepare(
      `UPDATE attempts SET submission_json = ?
       WHERE id = ? AND submission_json IS NULL`,
    ),
    selectSubmitted: database.prepare(
      `SELECT quiz_json, submission_json FROM attempts
       WHERE submission_json IS NOT NULL ORDER BY rowid`,
    ),
  };
}

export function openSqliteAttemptStore(
  databasePath: string,
): AttemptStore & FrontDeskStore & { close(): void } {
  const database = new DatabaseSync(databasePath);
  let statements: ReturnType<typeof prepareStatements>;
  try {
    statements = prepareStatements(database);
  } catch (error) {
    database.close();
    throw error;
  }
  const { insert, select, update, selectSubmitted } = statements;

  return {
    insert({ id, quiz }) {
      insert.run(id, JSON.stringify(quiz));
    },

    find(id) {
      // Only this adapter writes the table, so the rows are not revalidated.
      const row = select.get(id) as AttemptRow | undefined;
      if (row === undefined) {
        return undefined;
      }
      return {
        id,
        quiz: JSON.parse(row.quiz_json),
        submission:
          row.submission_json === null
            ? null
            : JSON.parse(row.submission_json),
      };
    },

    saveSubmission(id, submission) {
      return update.run(JSON.stringify(submission), id).changes === 1;
    },

    listSubmitted() {
      const rows = selectSubmitted.all() as {
        quiz_json: string;
        submission_json: string;
      }[];
      return rows.map((row) => ({
        quiz: JSON.parse(row.quiz_json),
        submission: JSON.parse(row.submission_json),
      }));
    },

    close() {
      database.close();
    },
  };
}
