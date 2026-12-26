import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanText, formId } from "./form";

test("formId accepts only ids that can exist", () => {
  assert.equal(formId("12"), 12);
  for (const bad of [null, "", "abc", "0", "-3", "1.5", "1e21", "2147483648"]) assert.equal(formId(bad), 0, String(bad));
});

test("cleanText trims and removes NUL", () => {
  assert.equal(cleanText("  a\u0000b \n"), "ab");
});
