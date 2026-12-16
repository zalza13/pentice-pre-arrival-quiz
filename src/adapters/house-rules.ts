import { createHash } from "node:crypto";

const ALLOWED_HOSTS = new Set([
  "raw.githubusercontent.com",
  "gist.githubusercontent.com",
]);
const FETCH_TIMEOUT_MS = 5_000;
const MAX_BODY_BYTES = 64 * 1024;

export type HouseRulesDocument = {
  markdown: string;
  rulesVersion: string;
};

function parseHouseRulesUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("House rules URL must be a valid HTTPS URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("House rules URL must use HTTPS.");
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error(
      "House rules URL host must be raw.githubusercontent.com or gist.githubusercontent.com.",
    );
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("House rules URL must not include credentials.");
  }
  if (parsed.port !== "") {
    throw new Error("House rules URL must not specify a custom port.");
  }

  return parsed;
}

async function readBoundedBytes(response: Response): Promise<Buffer> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new Error(
        `House rules response exceeds the ${MAX_BODY_BYTES}-byte limit.`,
      );
    }
  }

  if (response.body === null) {
    return Buffer.alloc(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error(
          `House rules response exceeds the ${MAX_BODY_BYTES}-byte limit.`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export async function fetchHouseRules(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HouseRulesDocument> {
  const parsedUrl = parseHouseRulesUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new Error(`House rules fetch timed out after ${FETCH_TIMEOUT_MS} ms.`),
    );
  }, FETCH_TIMEOUT_MS);

  try {
    const response = await fetchImpl(parsedUrl.href, {
      redirect: "error",
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(
        `House rules fetch failed with status ${response.status}.`,
      );
    }

    const bytes = await readBoundedBytes(response);
    const markdown = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);

    if (markdown.trim().length === 0) {
      throw new Error("House rules response is empty.");
    }

    const rulesVersion = createHash("sha256").update(bytes).digest("hex");
    return { markdown, rulesVersion };
  } finally {
    clearTimeout(timer);
  }
}
