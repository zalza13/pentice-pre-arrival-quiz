import { DatabaseSync } from "node:sqlite";

import type {
  InboxMessage,
  RuleUpdateStore,
  Stay,
} from "../application/rule-updates.js";

type StayRow = {
  id: string;
  building_id: string;
  check_in: string;
  check_out: string;
  parking_reserved: number;
};

type MessageRow = {
  stay_id: string;
  revision: number;
  kind: InboxMessage["kind"];
  changes_json: string;
  rules_json: string;
};

function prepareStatements(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS stays (
      id TEXT PRIMARY KEY,
      building_id TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      parking_reserved INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS revisions (
      building_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      rules_json TEXT NOT NULL,
      PRIMARY KEY (building_id, revision)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inbox_messages (
      stay_id TEXT NOT NULL REFERENCES stays (id),
      revision INTEGER NOT NULL,
      kind TEXT NOT NULL,
      changes_json TEXT NOT NULL,
      rules_json TEXT NOT NULL,
      UNIQUE (stay_id, revision)
    ) STRICT
  `);

  return {
    findRevision: database.prepare(
      "SELECT rules_json FROM revisions WHERE building_id = ? AND revision = ?",
    ),
    latestRevision: database.prepare(
      "SELECT MAX(revision) AS revision FROM revisions WHERE building_id = ?",
    ),
    insertRevision: database.prepare(
      "INSERT INTO revisions (building_id, revision, rules_json) VALUES (?, ?, ?)",
    ),
    addStay: database.prepare(
      `INSERT INTO stays (id, building_id, check_in, check_out, parking_reserved)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    ),
    findStay: database.prepare("SELECT * FROM stays WHERE id = ?"),
    listStays: database.prepare(
      "SELECT * FROM stays WHERE building_id = ? ORDER BY id",
    ),
    latestMessage: database.prepare(
      `SELECT * FROM inbox_messages WHERE stay_id = ?
       ORDER BY revision DESC LIMIT 1`,
    ),
    listMessages: database.prepare(
      "SELECT * FROM inbox_messages WHERE stay_id = ? ORDER BY revision",
    ),
    insertMessage: database.prepare(
      `INSERT INTO inbox_messages (stay_id, revision, kind, changes_json, rules_json)
       VALUES (?, ?, ?, ?, ?)`,
    ),
  };
}

function toStay(row: StayRow): Stay {
  return {
    id: row.id,
    buildingId: row.building_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    parkingReserved: row.parking_reserved === 1,
  };
}

// Only this adapter writes the tables, so the rows are not revalidated.
function toMessage(row: MessageRow): InboxMessage {
  return {
    stayId: row.stay_id,
    revision: row.revision,
    kind: row.kind,
    changes: JSON.parse(row.changes_json),
    rules: JSON.parse(row.rules_json),
  };
}

export function openSqliteRuleUpdateStore(
  databasePath: string,
): RuleUpdateStore & { close(): void } {
  const database = new DatabaseSync(databasePath);
  let statements: ReturnType<typeof prepareStatements>;
  try {
    statements = prepareStatements(database);
  } catch (error) {
    database.close();
    throw error;
  }

  return {
    transaction(work) {
      // Takes the write lock before the first read that a write depends on.
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        if (database.isTransaction) {
          database.exec("ROLLBACK");
        }
        throw error;
      }
    },

    findRevision(buildingId, revision) {
      const row = statements.findRevision.get(buildingId, revision) as
        | { rules_json: string }
        | undefined;
      return row === undefined ? undefined : JSON.parse(row.rules_json);
    },

    latestRevision(buildingId) {
      const row = statements.latestRevision.get(buildingId) as {
        revision: number | null;
      };
      return row.revision ?? undefined;
    },

    insertRevision(buildingId, revision, rules) {
      statements.insertRevision.run(
        buildingId,
        revision,
        JSON.stringify(rules),
      );
    },

    addStay({ id, buildingId, checkIn, checkOut, parkingReserved }) {
      statements.addStay.run(
        id,
        buildingId,
        checkIn,
        checkOut,
        parkingReserved ? 1 : 0,
      );
    },

    findStay(id) {
      const row = statements.findStay.get(id) as StayRow | undefined;
      return row === undefined ? undefined : toStay(row);
    },

    listStays(buildingId) {
      return (statements.listStays.all(buildingId) as StayRow[]).map(toStay);
    },

    latestMessage(stayId) {
      const row = statements.latestMessage.get(stayId) as
        | MessageRow
        | undefined;
      return row === undefined ? undefined : toMessage(row);
    },

    listMessages(stayId) {
      return (statements.listMessages.all(stayId) as MessageRow[]).map(
        toMessage,
      );
    },

    insertMessage({ stayId, revision, kind, changes, rules }) {
      statements.insertMessage.run(
        stayId,
        revision,
        kind,
        JSON.stringify(changes),
        JSON.stringify(rules),
      );
    },

    close() {
      database.close();
    },
  };
}
