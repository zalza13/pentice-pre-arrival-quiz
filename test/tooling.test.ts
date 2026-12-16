import assert from "node:assert/strict";
import test from "node:test";

test("runs from the emitted JavaScript", () => {
  assert.match(import.meta.url, /\/dist\/test\/tooling\.test\.js$/);
});
