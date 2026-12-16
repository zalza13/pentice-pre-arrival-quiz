// Removes the repository's dist directory, so that JavaScript left over from a
// deleted TypeScript source is never run.
import { lstat, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

function fail(message) {
  console.error(`clean: ${message}`);
  process.exit(1);
}

if (process.argv.length > 2) {
  fail("this script takes no arguments");
}

const repoRoot = await realpath(fileURLToPath(new URL("..", import.meta.url)));
const dist = path.join(repoRoot, "dist");

let stats;
try {
  stats = await lstat(dist);
} catch (error) {
  if (error.code === "ENOENT") {
    process.exit(0);
  }
  throw error;
}

if (stats.isSymbolicLink()) {
  fail(`refusing to remove ${dist}: it is a symlink or junction`);
}
if (!stats.isDirectory()) {
  fail(`refusing to remove ${dist}: it is not a directory`);
}

const resolved = await realpath(dist);
if (resolved !== dist) {
  fail(`refusing to remove ${dist}: it resolves to ${resolved}`);
}

await rm(dist, { recursive: true });
