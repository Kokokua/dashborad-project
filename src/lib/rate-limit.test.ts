import { test } from "node:test";
import assert from "node:assert/strict";
import { overLimit } from "./rate-limit";

test("each caller has its own limit, and a new minute starts at zero", () => {
  const t = 1_000_000;
  assert.deepEqual([1, 2, 3].map(() => overLimit("game a", t, 3)), [0, 0, 0]);
  assert.equal(overLimit("game a", t + 20_000, 3), 40); // the 4th waits for the rest of the minute
  assert.equal(overLimit("game b", t + 20_000, 3), 0);
  assert.equal(overLimit("game a", t + 60_000, 3), 0);
});
