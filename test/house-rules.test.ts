import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { fetchHouseRules } from "../src/adapters/house-rules.js";

const RAW_GITHUB_URL =
  "https://raw.githubusercontent.com/pentice/rules/main/house-rules-harbor-lofts.md";
const RAW_GIST_URL =
  "https://gist.githubusercontent.com/pentice/0123456789abcdef/raw/house-rules-pine-court.md";

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

test("fetches both raw-host URL forms, preserves Markdown, and versions by bytes", async () => {
  const harborMarkdown = "  # Harbor Lofts\r\n\r\n- Quiet hours: 10:00 PM.\n";
  const pineMarkdown = "# Pine Court Residences\n\n- Quiet hours: 9:00 PM.\n";
  const seenCalls: Array<{ input: string; init: RequestInit | undefined }> = [];

  const stubFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seenCalls.push({ input: url, init });
    if (url === RAW_GITHUB_URL) {
      return new Response(harborMarkdown, { status: 200 });
    }
    if (url === RAW_GIST_URL) {
      return new Response(pineMarkdown, { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const harbor = await fetchHouseRules(RAW_GITHUB_URL, stubFetch);
  const pine = await fetchHouseRules(RAW_GIST_URL, stubFetch);

  assert.equal(harbor.markdown, harborMarkdown);
  assert.equal(harbor.rulesVersion, sha256Hex(harborMarkdown));
  assert.match(harbor.rulesVersion, /^[0-9a-f]{64}$/);

  assert.equal(pine.markdown, pineMarkdown);
  assert.equal(pine.rulesVersion, sha256Hex(pineMarkdown));
  assert.notEqual(harbor.rulesVersion, pine.rulesVersion);

  assert.equal(seenCalls.length, 2);
  for (const call of seenCalls) {
    assert.equal(call.init?.redirect, "error");
    assert.ok(call.init?.signal instanceof AbortSignal);
    assert.equal(call.init.signal.aborted, false);
  }
});

test("rejects disallowed URLs without calling fetch", async () => {
  let called = false;
  const stubFetch: typeof fetch = async () => {
    called = true;
    return new Response("# Unused", { status: 200 });
  };

  const disallowedUrls = [
    "not-a-url",
    "http://raw.githubusercontent.com/pentice/rules/main/rules.md",
    "https://github.com/pentice/rules/blob/main/rules.md",
    "https://raw.githubusercontent.com.evil.example/pentice/rules.md",
    "https://user:pass@raw.githubusercontent.com/pentice/rules/main/rules.md",
    "https://token@gist.githubusercontent.com/pentice/123/raw/rules.md",
    "https://raw.githubusercontent.com:8443/pentice/rules/main/rules.md",
  ];

  for (const url of disallowedUrls) {
    await assert.rejects(
      () => fetchHouseRules(url, stubFetch),
      /House rules URL/,
      url,
    );
  }
  assert.equal(called, false);
});

test("rejects unsuccessful HTTP responses", async () => {
  const stubFetch: typeof fetch = async () =>
    new Response("Not found", { status: 404 });

  await assert.rejects(
    () => fetchHouseRules(RAW_GITHUB_URL, stubFetch),
    /status 404/,
  );
});

test("rejects empty and whitespace-only bodies", async () => {
  for (const body of ["", "   \r\n\t  "]) {
    const stubFetch: typeof fetch = async () =>
      new Response(body, { status: 200 });

    await assert.rejects(
      () => fetchHouseRules(RAW_GITHUB_URL, stubFetch),
      /empty/i,
    );
  }
});

test("allows a 64 KiB body and rejects bodies above 64 KiB while streaming", async () => {
  const exactLimit = "a".repeat(64 * 1024);
  const atLimit = await fetchHouseRules(
    RAW_GITHUB_URL,
    async () => new Response(exactLimit, { status: 200 }),
  );
  assert.equal(atLimit.markdown.length, 64 * 1024);
  assert.equal(atLimit.rulesVersion, sha256Hex(exactLimit));

  let chunksPulled = 0;
  let cancelled = false;
  const oversizedStream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(40 * 1024).fill(97));
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );

  await assert.rejects(
    () =>
      fetchHouseRules(
        RAW_GITHUB_URL,
        async () => new Response(oversizedStream, { status: 200 }),
      ),
    /65536-byte limit/,
  );
  assert.equal(chunksPulled, 2);
  assert.equal(cancelled, true);
});

test("aborts the request signal at the five-second deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let capturedSignal: AbortSignal | undefined;

  const stubFetch: typeof fetch = (_input, init) => {
    capturedSignal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      capturedSignal?.addEventListener("abort", () => {
        reject(capturedSignal?.reason ?? new Error("aborted"));
      });
    });
  };

  const pending = fetchHouseRules(RAW_GITHUB_URL, stubFetch);
  assert.ok(capturedSignal instanceof AbortSignal);

  t.mock.timers.tick(4_999);
  assert.equal(capturedSignal.aborted, false);

  t.mock.timers.tick(1);
  assert.equal(capturedSignal.aborted, true);
  await assert.rejects(pending, /timed out after 5000 ms/i);
});
