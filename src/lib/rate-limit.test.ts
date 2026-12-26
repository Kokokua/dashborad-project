import { test } from "node:test";
import assert from "node:assert/strict";
import { overLimit } from "./rate-limit";

test("each caller has its own limit, and a new minute starts at zero", () => {
  const t = 1_000_000;
  assert.deepEqual([1, 2, 3].map(() => overLimit("game a", 3, 1, t)), [0, 0, 0]);
  assert.equal(overLimit("game a", 3, 1, t + 20_000), 40); // the 4th waits for the rest of the minute
  assert.equal(overLimit("game b", 3, 1, t + 20_000), 0);
  assert.equal(overLimit("game a", 3, 1, t + 60_000), 0);
  assert.deepEqual([500, 400, 200].map((events) => overLimit("batches", 1000, events, t)), [0, 0, 60]); // a batch counts every event in it
});
