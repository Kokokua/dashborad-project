import { test } from "node:test";
import assert from "node:assert/strict";
import { sortRows } from "./sort-rows";

const rows = [{ code: "679990103", s: 50 }, { code: "679990101", s: null }, { code: "679990102", s: 90 }, { code: "679990104", s: 0 }];

test("numbers sort both ways and rows without a score stay last", () => {
  assert.deepEqual(sortRows(rows, (r) => r.s, 1).map((r) => r.s), [0, 50, 90, null]);
  assert.deepEqual(sortRows(rows, (r) => r.s, -1).map((r) => r.s), [90, 50, 0, null]);
});

test("strings sort as text and the input is not changed", () => {
  assert.deepEqual(sortRows(rows, (r) => r.code, 1).map((r) => r.code), ["679990101", "679990102", "679990103", "679990104"]);
  assert.deepEqual(sortRows(rows, (r) => r.code, -1).map((r) => r.code)[0], "679990104");
  assert.equal(rows[0].code, "679990103");
});
