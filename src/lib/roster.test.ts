import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoster } from "./roster";

test("roster text: heading, names, tabs, BOM and repeated codes", () => {
  const r = parseRoster('﻿student_code,name\r\n679990201,"นักศึกษา ก"\r\n\r\n679990202\t\r\n679990201,ซ้ำ\n');
  assert.deepEqual(r, { students: [{ code: "679990201", name: "นักศึกษา ก" }, { code: "679990202", name: "" }], errors: [] });
});

test("roster text: a code that is not a mock code is refused with its line number", () => {
  assert.match(parseRoster("679990201\n662119999").errors[0], /บรรทัด 2/); // a real-looking code never gets in
  assert.doesNotMatch(parseRoster("662119999").errors[0], /662119999/); // and is not repeated in the message
  assert.match(parseRoster("679990201,662119999").errors[0], /บรรทัด 1/);
  assert.match(parseRoster("6799902011").errors[0], /บรรทัด 1/);
  assert.equal(parseRoster(" \n ").errors.length, 1);
  assert.equal(parseRoster(Array.from({ length: 501 }, (_, i) => `67999${String(i).padStart(4, "0")}`).join("\n")).errors.length, 1);
});
