import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanText, formId, isUuid } from "./form";

test("formId accepts only ids that can exist", () => {
  assert.equal(formId("12"), 12);
  for (const bad of [null, "", "abc", "0", "-3", "1.5", "1e21", "2147483648"]) assert.equal(formId(bad), 0, String(bad));
});

test("cleanText trims and removes NUL", () => {
  assert.equal(cleanText("  a\u0000b \n"), "ab");
});

test("isUuid refuses strings Postgres would fail on", () => {
  assert.equal(isUuid("0b0e7a52-6f0e-4b4e-9f4b-2f3a5c6d7e8f"), true);
  assert.equal(isUuid("-".repeat(36)), false);
  assert.equal(isUuid("0b0e7a52-6f0e-4b4e-9f4b-2f3a5c6d7e8f\n"), false);
});
