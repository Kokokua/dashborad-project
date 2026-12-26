import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "./auth";

test("safeNext keeps same-site paths only (R-30)", () => {
  for (const ok of ["/me", "/instructor?course=3", "/me?game=spot_the_scam", "/%2F%2Fevil"]) assert.equal(safeNext(ok), ok);
  for (const bad of ["//evil.example", String.raw`/\evil.example`, "/\t/evil.example", "/\n/evil.example", "https://evil.example", "me", "", null, 3]) {
    assert.equal(safeNext(bad), null, JSON.stringify(bad));
  }
});

test("pickCourse (P-38): ?course= wins over ?game=, an unknown value falls back to the first course", async () => {
  const { pickCourse } = await import("./queries");
  const list = [{ course_id: 1, game_id: "anest_sim" }, { course_id: 3, game_id: "spot_the_scam" }];
  assert.equal(pickCourse(list, {})?.course_id, 1);
  assert.equal(pickCourse(list, { game: "spot_the_scam" })?.course_id, 3);
  assert.equal(pickCourse(list, { course: "1", game: "spot_the_scam" })?.course_id, 1);
  // a course id outside this list (e.g. a course the instructor does not teach) never selects it
  assert.equal(pickCourse(list, { course: "99" })?.course_id, 1);
  assert.equal(pickCourse([], { course: "1" }), undefined);
});
