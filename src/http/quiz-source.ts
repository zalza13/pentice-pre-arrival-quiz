import { createGroqQuizGenerator } from "../adapters/groq-quiz-generator.js";
import { fetchHouseRules } from "../adapters/house-rules.js";
import type { Quiz } from "../application/attempts.js";
import { generateQuiz } from "../application/generate-quiz.js";
import type {
  GenerateQuizResult,
  QuizGenerationProvider,
} from "../application/generate-quiz.js";

/** Independently verified SHA-256 hashes of the two published house-rules files. */
export const VERIFIED_FALLBACK_VERSIONS = {
  "harbor-lofts":
    "49c87a6a823a24889302860f74faf810a9816dab1a64a63aabe6588e46cb9a71",
  "pine-court":
    "2f5800b315c20cc18442f9b35ad776578b348ef5ad716ddccc1096d84655fd93",
} as const;

type BuildingId = keyof typeof VERIFIED_FALLBACK_VERSIONS;

type BuildingDefinition = {
  readonly buildingId: BuildingId;
  readonly buildingName: string;
  readonly rulesFile: string;
  readonly fixtureKey: "harborLofts" | "pineCourt";
};

const BUILDINGS_BY_FILENAME: Readonly<Record<string, BuildingDefinition>> = {
  "house-rules-harbor-lofts.md": {
    buildingId: "harbor-lofts",
    buildingName: "Harbor Lofts",
    rulesFile: "house-rules-harbor-lofts.md",
    fixtureKey: "harborLofts",
  },
  "house-rules-pine-court.md": {
    buildingId: "pine-court",
    buildingName: "Pine Court Residences",
    rulesFile: "house-rules-pine-court.md",
    fixtureKey: "pineCourt",
  },
};

/** True for a building that has a definition above. */
export function isSupportedBuilding(id: string): boolean {
  return Object.values(BUILDINGS_BY_FILENAME).some(
    ({ buildingId }) => buildingId === id,
  );
}

export type QuizSourceResult =
  | { outcome: "ready"; quiz: Quiz; rulesVersion?: string }
  | { outcome: "unavailable" };

export type QuizSource = () => Promise<QuizSourceResult>;

/** Everything a log line carries. Add no free text: errors can quote a response. */
export type QuizGenerationEvent = {
  readonly event: "quiz_generation";
  readonly buildingId: string;
  readonly groqEnabled: boolean;
  readonly elapsedMs: number;
  readonly outcome: GenerateQuizResult["outcome"];
};

export type QuizSourceConfig = {
  readonly houseRulesUrl?: string;
  readonly groqApiKey?: string;
  readonly fixtures: {
    readonly harborLofts: Quiz;
    readonly pineCourt: Quiz;
  };
  readonly fallbackVersions?: Readonly<Record<BuildingId, string>>;
  readonly rulesFetch?: typeof fetch;
  readonly groqFetch?: typeof fetch;
  readonly provider?: QuizGenerationProvider;
  /** The QUIZ_LLM_LOGS setting. Only "1" turns logging on. */
  readonly llmLogs?: string;
  readonly writeLog?: (line: string) => void;
};

function selectBuilding(rawUrl: string): BuildingDefinition {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      "Invalid HOUSE_RULES_URL: expected a valid URL ending in house-rules-harbor-lofts.md or house-rules-pine-court.md.",
    );
  }

  const filename = parsed.pathname.split("/").pop() ?? "";
  const building = Object.hasOwn(BUILDINGS_BY_FILENAME, filename)
    ? BUILDINGS_BY_FILENAME[filename]
    : undefined;
  if (building === undefined) {
    throw new Error(
      `Unsupported HOUSE_RULES_URL filename "${filename || "(none)"}". Expected "house-rules-harbor-lofts.md" or "house-rules-pine-court.md".`,
    );
  }
  return building;
}

export function createConfiguredQuizSource(
  config: QuizSourceConfig,
): QuizSource {
  const fallbackVersions =
    config.fallbackVersions ?? VERIFIED_FALLBACK_VERSIONS;
  const configuredUrl = config.houseRulesUrl?.trim() ?? "";

  if (configuredUrl === "") {
    return async () => ({
      outcome: "ready",
      quiz: config.fixtures.harborLofts,
      rulesVersion: fallbackVersions["harbor-lofts"],
    });
  }

  const building = selectBuilding(configuredUrl);
  const trimmedApiKey = config.groqApiKey?.trim() ?? "";
  const provider =
    config.provider ??
    (trimmedApiKey !== ""
      ? createGroqQuizGenerator(trimmedApiKey, config.groqFetch)
      : undefined);

  // Bind the vetted fixture to its independently verified hash, never the fetched hash.
  const fallback = {
    quiz: config.fixtures[building.fixtureKey],
    rulesVersion: fallbackVersions[building.buildingId],
  };

  const logsEnabled = config.llmLogs?.trim() === "1";
  const writeLog = config.writeLog ?? ((line: string) => console.log(line));

  async function resolveQuiz(): Promise<GenerateQuizResult> {
    let fetched: { markdown: string; rulesVersion: string };
    try {
      fetched = await fetchHouseRules(configuredUrl, config.rulesFetch);
    } catch {
      return { outcome: "unavailable", reason: "House rules fetch failed." };
    }

    return generateQuiz({
      buildingId: building.buildingId,
      buildingName: building.buildingName,
      rulesFile: building.rulesFile,
      markdown: fetched.markdown,
      rulesVersion: fetched.rulesVersion,
      provider,
      fallback,
    });
  }

  return async () => {
    const startedAt = performance.now();
    const generated = await resolveQuiz();
    if (logsEnabled) {
      const event: QuizGenerationEvent = {
        event: "quiz_generation",
        buildingId: building.buildingId,
        groqEnabled: provider !== undefined,
        elapsedMs: Math.round(performance.now() - startedAt),
        outcome: generated.outcome,
      };
      writeLog(JSON.stringify(event));
    }

    if (generated.outcome === "unavailable") {
      return { outcome: "unavailable" };
    }

    return {
      outcome: "ready",
      quiz: generated.quiz,
      rulesVersion: generated.rulesVersion,
    };
  };
}
