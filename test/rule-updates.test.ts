import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";

import { openSqliteAttemptStore } from "../src/adapters/sqlite-attempt-store.js";
import { openSqliteRuleUpdateStore } from "../src/adapters/sqlite-rule-update-store.js";
import { createAttempts } from "../src/application/attempts.js";
import type { Quiz } from "../src/application/attempts.js";
import {
  createRuleUpdates,
  seedHarborLofts,
  toPublication,
} from "../src/application/rule-updates.js";
import type {
  RuleUpdateStore,
  Stay,
} from "../src/application/rule-updates.js";
import { createQuizServer } from "../src/http/server.js";

// Resolved from the compiled file in dist/test.
const fixtureUrl = new URL(
  "../../docs/fixtures/harbor-lofts-quiz.json",
  import.meta.url,
);

const TODAY = "2030-01-10";
const PUBLISH = "/buildings/harbor-lofts/rules-revisions";

const parkingV1 = {
  id: "parking-hours",
  appliesTo: "reserved-parking",
  value: "07:00-23:00",
};
const parkingV2 = { ...parkingV1, value: "06:00-00:00" };
const quiet = { id: "quiet-hours", appliesTo: "all", value: "22:00-08:00" };

function body(revision: number, ...rules: object[]): string {
  return JSON.stringify({ revision, rules });
}

const v1 = body(1, parkingV1, quiet);
const v2 = body(2, parkingV2, quiet);

const parkingUpdate = {
  stayId: "harbor-parking",
  revision: 2,
  kind: "rules-update",
  changes: [
    { id: "parking-hours", before: "07:00-23:00", after: "06:00-00:00" },
  ],
  rules: [parkingV2, quiet],
};

/**
 * A seeded server over temporary database files. `open` closes the previous
 * server and connections first, as a restart would.
 */
async function temporaryApp(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), "pentice-rules-"));
  const quiz = JSON.parse(await readFile(fixtureUrl, "utf8")) as Quiz;
  let close = async (): Promise<void> => {};

  t.after(async () => {
    await close();
    await rm(directory, { recursive: true });
  });

  async function open(
    wrap: (store: RuleUpdateStore) => RuleUpdateStore = (store) => store,
  ) {
    await close();
    const attemptStore = openSqliteAttemptStore(
      path.join(directory, "attempts.sqlite"),
    );
    const store = openSqliteRuleUpdateStore(
      path.join(directory, "rule-updates.sqlite"),
    );
    seedHarborLofts(store, TODAY);
    const server = createQuizServer(
      createAttempts(attemptStore),
      quiz,
      undefined,
      createRuleUpdates(wrap(store), () => TODAY),
    );
    close = async () => {
      close = async () => {};
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      store.close();
      attemptStore.close();
    };

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    async function call(method: string, url: string, requestBody?: string) {
      const response = await fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        body: requestBody ?? null,
      });
      return { status: response.status, json: await response.json() };
    }

    async function inbox(stayId: string) {
      const response = await call("GET", `/stays/${stayId}/inbox`);
      assert.equal(response.status, 200);
      return (response.json as { messages: unknown[] }).messages;
    }

    return { store, call, inbox };
  }

  return { open };
}

test("updates only the stay told something that changed, once", async (t) => {
  const app = await temporaryApp(t);
  const first = await app.open();

  const published = await first.call("POST", PUBLISH, v2);
  assert.deepEqual(published, {
    status: 201,
    json: { revision: 2, createdUpdates: 1 },
  });

  const parking = await first.inbox("harbor-parking");
  assert.deepEqual(parking, [
    {
      stayId: "harbor-parking",
      revision: 1,
      kind: "pre-arrival",
      changes: [],
      rules: [parkingV1, quiet],
    },
    parkingUpdate,
  ]);
  assert.equal((await first.inbox("harbor-no-parking")).length, 1);
  assert.deepEqual(await first.inbox("harbor-no-prior"), []);

  // Order and spacing do not make a different publication.
  const respaced = body(2, { ...quiet, value: "  22:00-08:00\n" }, parkingV2);
  const replayed = { status: 200, json: { revision: 2, createdUpdates: 0 } };
  assert.deepEqual(await first.call("POST", PUBLISH, v2), replayed);
  assert.deepEqual(await first.call("POST", PUBLISH, respaced), replayed);

  const reopened = await app.open();
  assert.deepEqual(await reopened.call("POST", PUBLISH, v2), replayed);
  assert.deepEqual(await reopened.inbox("harbor-parking"), parking);
});

test("accepts unchanged revisions and refuses conflicting or older ones", async (t) => {
  const { call, inbox } = await (await temporaryApp(t)).open();
  const status = async (requestBody: string) =>
    (await call("POST", PUBLISH, requestBody)).status;

  assert.equal(await status(v1), 200);
  assert.equal(await status(v2), 201);
  assert.deepEqual(await call("POST", PUBLISH, body(3, parkingV2, quiet)), {
    status: 201,
    json: { revision: 3, createdUpdates: 0 },
  });
  assert.equal(await status(body(2, parkingV1, quiet)), 409);
  assert.equal(await status(body(2, parkingV2)), 409);
  assert.equal(await status(body(1, parkingV2, quiet)), 409);

  assert.equal(await status(body(5, parkingV2, quiet)), 201);
  assert.equal(await status(body(4, parkingV1, quiet)), 409);
  assert.equal((await inbox("harbor-parking")).length, 2);
});

test("combines changes and compares with the latest message", async (t) => {
  const { call, inbox } = await (await temporaryApp(t)).open();
  await call("POST", PUBLISH, v2);

  const pets = { id: "pets", appliesTo: "all", value: "No  pets" };
  const published = await call("POST", PUBLISH, body(3, parkingV1, pets));

  assert.deepEqual(published.json, { revision: 3, createdUpdates: 2 });
  const added = { id: "pets", before: null, after: "No pets" };
  const removed = { id: "quiet-hours", before: "22:00-08:00", after: null };
  const parking = await inbox("harbor-parking");
  assert.equal(parking.length, 3);
  assert.deepEqual((parking[2] as { changes: unknown }).changes, [
    { id: "parking-hours", before: "06:00-00:00", after: "07:00-23:00" },
    added,
    removed,
  ]);
  const noParking = await inbox("harbor-no-parking");
  assert.equal(noParking.length, 2);
  assert.deepEqual((noParking[1] as { changes: unknown }).changes, [
    added,
    removed,
  ]);
});

test("skips checked-out stays and stays at other buildings", async (t) => {
  const { store, call, inbox } = await (await temporaryApp(t)).open();
  const stay = (id: string, buildingId: string, checkOut: string): Stay => ({
    id,
    buildingId,
    checkIn: "2030-01-01",
    checkOut,
    parkingReserved: true,
  });
  for (const added of [
    stay("left-earlier", "harbor-lofts", "2030-01-05"),
    stay("leaves-today", "harbor-lofts", TODAY),
    stay("leaves-tomorrow", "harbor-lofts", "2030-01-11"),
    stay("elsewhere", "pine-court", "2030-01-20"),
  ]) {
    store.addStay(added);
    store.insertMessage({
      stayId: added.id,
      revision: 1,
      kind: "pre-arrival",
      changes: [],
      rules: [{ ...parkingV1, appliesTo: "reserved-parking" }],
    });
  }

  const published = await call("POST", PUBLISH, v2);

  // harbor-parking and leaves-tomorrow.
  assert.deepEqual(published.json, { revision: 2, createdUpdates: 2 });
  assert.equal((await inbox("leaves-tomorrow")).length, 2);
  for (const id of ["left-earlier", "leaves-today", "elsewhere"]) {
    assert.equal((await inbox(id)).length, 1, id);
  }
});

test("refuses an unknown building and records nothing for it", async (t) => {
  const { store, call } = await (await temporaryApp(t)).open();
  const publish = (buildingId: string) =>
    call("POST", `/buildings/${buildingId}/rules-revisions`, v2);

  assert.equal((await publish("harbor-loft")).status, 404);
  assert.equal(store.latestRevision("harbor-loft"), undefined);

  // Supported, with no seeded stays.
  assert.deepEqual(await publish("pine-court"), {
    status: 201,
    json: { revision: 2, createdUpdates: 0 },
  });
});

test("rejects malformed publications without recording them", async (t) => {
  const { call } = await (await temporaryApp(t)).open();

  const badBodies = [
    "",
    "{",
    "null",
    "[]",
    '{"revision":2}',
    '{"revision":2,"rules":{}}',
    '{"revision":2,"rules":[null]}',
    body(0, quiet),
    body(1.5, quiet),
    '{"revision":"2","rules":[]}',
    body(2, quiet, quiet),
    body(2, { ...quiet, id: " " }),
    body(2, { ...quiet, value: " \n " }),
    body(2, { ...quiet, value: 8 }),
    body(2, { ...quiet, appliesTo: "pets" }),
    " ".repeat(20_000) + v2,
  ];
  for (const requestBody of badBodies) {
    const rejected = await call("POST", PUBLISH, requestBody);
    assert.equal(rejected.status, 400, requestBody.slice(0, 80));
  }

  assert.equal((await call("POST", PUBLISH, v2)).status, 201);
  assert.equal((await call("GET", "/stays/missing/inbox")).status, 404);
});

test("keeps neither the revision nor any update when a write fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const app = await temporaryApp(t);
  let inserted = 0;
  const failing = await app.open((store) => ({
    ...store,
    insertMessage(message) {
      store.insertMessage(message);
      inserted += 1;
      throw new Error("disk is full");
    },
  }));

  assert.equal((await failing.call("POST", PUBLISH, v2)).status, 500);
  assert.equal(inserted, 1);
  assert.equal((await failing.inbox("harbor-parking")).length, 1);

  const healthy = await app.open();
  assert.deepEqual(await healthy.call("POST", PUBLISH, v2), {
    status: 201,
    json: { revision: 2, createdUpdates: 1 },
  });
});

test("leaves an existing quiz attempt and its scoring unchanged", async (t) => {
  const app = await temporaryApp(t);
  const before = await app.open();
  const created = await before.call("POST", "/attempts");
  assert.equal(created.status, 201);
  const { id } = created.json as { id: string };
  assert.equal((await before.call("POST", PUBLISH, v2)).status, 201);

  const after = await app.open();
  assert.deepEqual((await after.call("GET", `/attempts/${id}`)).json, {
    ...(created.json as object),
  });
  const answers = ["B", "A", "D", "A", "C"].map((optionId, index) => ({
    questionId: `q${index + 1}`,
    selectedOptionIds: [optionId],
  }));
  assert.deepEqual(
    await after.call(
      "POST",
      `/attempts/${id}/submit`,
      JSON.stringify({ answers }),
    ),
    { status: 200, json: { finalScore: 3.64, missedQuestionIds: ["q2"] } },
  );
});

test("seeds and publishes by the UTC date, not the local date", (t) => {
  const zone = process.env["TZ"];
  process.env["TZ"] = "America/Mexico_City";
  t.after(() => {
    if (zone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = zone;
    }
  });
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2030-01-10T00:30:00Z"),
  });
  // Fails here if the time zone did not take effect.
  assert.equal(new Date().getDate(), 9);

  const store = openSqliteRuleUpdateStore(":memory:");
  t.after(() => store.close());
  // The default date and clock, as the server uses them.
  seedHarborLofts(store);
  const seeded = store.findStay("harbor-parking");
  assert.equal(seeded?.checkIn, "2030-01-17");
  assert.equal(seeded?.checkOut, "2030-01-20");
  for (const checkOut of ["2030-01-10", "2030-01-11"]) {
    store.addStay({
      id: checkOut,
      buildingId: "harbor-lofts",
      checkIn: "2030-01-01",
      checkOut,
      parkingReserved: true,
    });
    store.insertMessage({
      stayId: checkOut,
      revision: 1,
      kind: "pre-arrival",
      changes: [],
      rules: [{ ...parkingV1, appliesTo: "reserved-parking" }],
    });
  }

  createRuleUpdates(store).publish(
    "harbor-lofts",
    toPublication(JSON.parse(v2))!,
  );

  assert.equal(store.listMessages("2030-01-10").length, 1);
  assert.equal(store.listMessages("2030-01-11").length, 2);
});
