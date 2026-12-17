export type RuleScope = "all" | "reserved-parking";

export type Rule = {
  id: string;
  appliesTo: RuleScope;
  value: string;
};

export type Publication = {
  revision: number;
  rules: Rule[];
};

export type Stay = {
  id: string;
  buildingId: string;
  /** Calendar dates as YYYY-MM-DD, so they compare as strings. */
  checkIn: string;
  checkOut: string;
  parkingReserved: boolean;
};

/** A null side means the guest was not told the rule, or it no longer applies. */
export type RuleChange = {
  id: string;
  before: string | null;
  after: string | null;
};

export type InboxMessage = {
  stayId: string;
  revision: number;
  kind: "pre-arrival" | "rules-update";
  changes: RuleChange[];
  /** Every rule that applied to the stay when the guest was told. */
  rules: Rule[];
};

export type RuleUpdateStore = {
  /** Keeps all of the writes made by `work`, or none if it throws. */
  transaction<T>(work: () => T): T;
  findRevision(buildingId: string, revision: number): Rule[] | undefined;
  latestRevision(buildingId: string): number | undefined;
  insertRevision(buildingId: string, revision: number, rules: Rule[]): void;
  /** Leaves a stay that already has this ID as it is. */
  addStay(stay: Stay): void;
  findStay(id: string): Stay | undefined;
  listStays(buildingId: string): Stay[];
  /** The message with the highest revision. */
  latestMessage(stayId: string): InboxMessage | undefined;
  listMessages(stayId: string): InboxMessage[];
  insertMessage(message: InboxMessage): void;
};

export type PublishResult =
  | { outcome: "created" | "replayed"; createdUpdates: number }
  | { outcome: "conflict" };

/**
 * Checks a parsed request body. Values come back with whitespace collapsed and
 * rules sorted by ID, so equal publications compare equal. Undefined if invalid.
 */
export function toPublication(body: unknown): Publication | undefined {
  if (!isObject(body) || !Array.isArray(body.rules)) {
    return undefined;
  }
  const { revision } = body;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    return undefined;
  }

  const rules = new Map<string, Rule>();
  for (const item of body.rules as unknown[]) {
    const rule = toRule(item);
    if (rule === undefined || rules.has(rule.id)) {
      return undefined;
    }
    rules.set(rule.id, rule);
  }
  return { revision, rules: [...rules.values()].sort(byId) };
}

function toRule(item: unknown): Rule | undefined {
  if (!isObject(item)) {
    return undefined;
  }
  const { id, appliesTo, value } = item;
  if (typeof id !== "string" || id === "" || id !== id.trim()) {
    return undefined;
  }
  if (appliesTo !== "all" && appliesTo !== "reserved-parking") {
    return undefined;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const text = value.trim().replace(/\s+/g, " ");
  return text === "" ? undefined : { id, appliesTo, value: text };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function applicableRules(rules: readonly Rule[], stay: Stay): Rule[] {
  return rules.filter(
    ({ appliesTo }) => appliesTo === "all" || stay.parkingReserved,
  );
}

/** Compares values by rule ID. A change of scope alone is not news to a guest. */
function diffRules(
  told: readonly Rule[],
  current: readonly Rule[],
): RuleChange[] {
  const before = new Map(told.map(({ id, value }) => [id, value]));
  const after = new Map(current.map(({ id, value }) => [id, value]));
  return [...new Set([...before.keys(), ...after.keys()])]
    .map((id) => ({
      id,
      before: before.get(id) ?? null,
      after: after.get(id) ?? null,
    }))
    .filter((change) => change.before !== change.after)
    .sort(byId);
}

/** The UTC calendar date as YYYY-MM-DD. */
export function utcDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function createRuleUpdates(
  store: RuleUpdateStore,
  today: () => string = utcDate,
) {
  /** `publication` must come from `toPublication`. */
  function publish(
    buildingId: string,
    { revision, rules }: Publication,
  ): PublishResult {
    return store.transaction((): PublishResult => {
      const recorded = store.findRevision(buildingId, revision);
      if (recorded !== undefined) {
        return JSON.stringify(recorded) === JSON.stringify(rules)
          ? { outcome: "replayed", createdUpdates: 0 }
          : { outcome: "conflict" };
      }
      const latest = store.latestRevision(buildingId);
      if (latest !== undefined && revision < latest) {
        return { outcome: "conflict" };
      }
      store.insertRevision(buildingId, revision, rules);

      const date = today();
      let createdUpdates = 0;
      for (const stay of store.listStays(buildingId)) {
        if (stay.checkOut <= date) {
          continue;
        }
        const told = store.latestMessage(stay.id);
        if (told === undefined) {
          continue;
        }
        const current = applicableRules(rules, stay);
        const changes = diffRules(told.rules, current);
        if (changes.length === 0) {
          continue;
        }
        store.insertMessage({
          stayId: stay.id,
          revision,
          kind: "rules-update",
          changes,
          rules: current,
        });
        createdUpdates += 1;
      }
      return { outcome: "created", createdUpdates };
    });
  }

  /** Undefined for an unknown stay. */
  function inbox(stayId: string): InboxMessage[] | undefined {
    return store.findStay(stayId) === undefined
      ? undefined
      : store.listMessages(stayId);
  }

  return { publish, inbox };
}

const HARBOR_LOFTS = "harbor-lofts";

const HARBOR_LOFTS_V1: readonly Rule[] = [
  { id: "parking-hours", appliesTo: "reserved-parking", value: "07:00-23:00" },
  { id: "quiet-hours", appliesTo: "all", value: "22:00-08:00" },
];

function daysAfter(date: string, days: number): string {
  // A date without a time parses as midnight UTC.
  const later = new Date(date);
  later.setUTCDate(later.getUTCDate() + days);
  return utcDate(later);
}

/**
 * Adds synthetic Harbor Lofts data to a database without its revision 1. Stay
 * dates are set relative to `today` on that first run and then stay as saved.
 */
export function seedHarborLofts(
  store: RuleUpdateStore,
  today: string = utcDate(),
): void {
  store.transaction(() => {
    if (store.findRevision(HARBOR_LOFTS, 1) !== undefined) {
      return;
    }
    const rules = [...HARBOR_LOFTS_V1];
    store.insertRevision(HARBOR_LOFTS, 1, rules);

    for (const [id, parkingReserved, hasPreArrival] of [
      ["harbor-parking", true, true],
      ["harbor-no-parking", false, true],
      ["harbor-no-prior", true, false],
    ] as const) {
      const stay: Stay = {
        id,
        buildingId: HARBOR_LOFTS,
        checkIn: daysAfter(today, 7),
        checkOut: daysAfter(today, 10),
        parkingReserved,
      };
      store.addStay(stay);
      if (hasPreArrival) {
        store.insertMessage({
          stayId: id,
          revision: 1,
          kind: "pre-arrival",
          changes: [],
          rules: applicableRules(rules, stay),
        });
      }
    }
  });
}
