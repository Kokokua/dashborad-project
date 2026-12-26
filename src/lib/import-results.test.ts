import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCells, parseResults, thaiTime } from "./import-results";

const TOPICS = new Set(["a", "b"]);
const NOW = Date.parse("2026-12-27T00:00:00Z");
const parse = (text: string) => parseResults(text, TOPICS, NOW);

test("CSV cells: quotes, doubled quotes, CRLF, BOM and tabs", () => {
  assert.deepEqual(csvCells('﻿x,"a, ""b"""\r\n1,2'), [["x", 'a, "b"'], ["1", "2"]]);
  assert.deepEqual(csvCells("x\ty\n1\t2"), [["x", "y"], ["1", "2"]]);
});

test("times are Thai time and must exist", () => {
  assert.equal(thaiTime("2026-12-01 14:30"), "2026-12-01T07:30:00.000Z");
  assert.equal(thaiTime("2026-12-01"), "2026-12-01T05:00:00.000Z");
  for (const bad of ["2026-02-30", "2026-13-01", "01/12/2026", "2026-12-01 25:00", "0026-12-27", ""]) assert.equal(thaiTime(bad), null, bad);
});

test("results: a blank value is not reported, 0 is a value", () => {
  const r = parse("student_code,completed_at,a,b\n679990001,2026-12-01 10:00,0,\n\n");
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rounds, [{ line: 2, student: "679990001", at: "2026-12-01T03:00:00.000Z", values: [{ topic: "a", value: 0 }] }]);
});

test("results: each problem names its line, and nothing is guessed", () => {
  const head = "student_code,completed_at,a,b\n";
  assert.match(parse("code,date,a").errors[0], /student_code,completed_at/);
  assert.match(parse("student_code,completed_at,zzz\n1,2026-12-01,1").errors[0], /zzz/);
  assert.match(parse(`${head}679990001,2026-12-01,-1,1`).errors[0], /บรรทัด 2: a/);
  assert.match(parse(`${head}679990001,2026-12-01,1e3,1`).errors[0], /บรรทัด 2: a/);
  assert.match(parse(`${head}679990001,2026-12-01,${"9".repeat(400)},1`).errors[0], /บรรทัด 2: a/); // would become Infinity
  assert.match(parse(`${head}679990001,2026-12-01,,`).errors[0], /บรรทัด 2/);
  assert.match(parse(`${head}679990001,2027-01-05,1,1`).errors[0], /อนาคต/);
  assert.match(parse(`${head}679990001,2026-12-01,1,1\n679990001,2026-12-01,2,2`).errors[0], /บรรทัด 3/);
  assert.match(parse(`${head}679990001,2026-12-01,1,1,9`).errors[0], /เกิน/);
  assert.equal(parse(head).errors.length, 1);
});
