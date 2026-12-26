import { test } from "node:test";
import assert from "node:assert/strict";
import { validateFrameworkForm, type FrameworkCompInput, type FrameworkTopicInput } from "./framework-validation";

const TOPICS: FrameworkTopicInput[] = [
  { id: 1, name: "SMS ธนาคารปลอม", metric: "retry", min: 0, max: 2, weight: 1 },
  { id: 2, name: "หัวข้อรวม", metric: null, min: null, max: null, weight: 2 },
];
const COMPS: FrameworkCompInput[] = [
  { id: 10, name: "ตรวจจับสัญญาณหลอกลวง", target: 80 },
];

test("blank fields keep existing values instead of becoming 0", () => {
  const fd = new FormData();
  fd.set("t_10", "");
  fd.set("w_1", "   ");
  fd.set("min_1", "");
  fd.set("max_1", "");
  fd.set("w_2", "");
  fd.set("map_1_10", "");

  const r = validateFrameworkForm(fd, TOPICS, COMPS);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.targets[0].target, 80);
    assert.equal(r.topicUpdates[0].weight, 1);
    assert.equal(r.topicUpdates[0].min, 0);
    assert.equal(r.topicUpdates[0].max, 2);
    assert.equal(r.topicUpdates[1].weight, 2);
    assert.equal(r.mappings.length, 0);
  }
});

test("rejects weight 0 or negative with topic name", () => {
  for (const bad of ["0", "-1", "abc"]) {
    const fd = new FormData();
    fd.set("w_1", bad);
    const r = validateFrameworkForm(fd, TOPICS, COMPS);
    assert.equal(r.ok, false, `expected reject for weight=${bad}`);
    if (!r.ok) assert.ok(r.errors.some((e) => e.includes("SMS ธนาคารปลอม") && e.includes("มากกว่า 0")));
  }
});

test("rejects min >= max including when only one side is provided", () => {
  const fdEq = new FormData();
  fdEq.set("min_1", "2");
  fdEq.set("max_1", "2");
  const r1 = validateFrameworkForm(fdEq, TOPICS, COMPS);
  assert.equal(r1.ok, false);
  if (!r1.ok) assert.ok(r1.errors.some((e) => e.includes("max ต้องมากกว่า min")));

  const fdSingle = new FormData();
  fdSingle.set("min_1", "5"); // existing max is 2 -> 2 <= 5
  const r2 = validateFrameworkForm(fdSingle, TOPICS, COMPS);
  assert.equal(r2.ok, false);
});

test("rejects target outside 0..100", () => {
  for (const bad of ["-5", "105", "NaN"]) {
    const fd = new FormData();
    fd.set("t_10", bad);
    const r = validateFrameworkForm(fd, TOPICS, COMPS);
    assert.equal(r.ok, false, `expected reject for target=${bad}`);
    if (!r.ok) assert.ok(r.errors.some((e) => e.includes("0–100")));
  }
});

test("accepts valid decimal weight, updated min/max, target and mapping", () => {
  const fd = new FormData();
  fd.set("t_10", "85");
  fd.set("w_1", "0.5");
  fd.set("min_1", "1");
  fd.set("max_1", "4");
  fd.set("map_1_10", "50");

  const r = validateFrameworkForm(fd, TOPICS, COMPS);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.targets[0].target, 85);
    assert.deepEqual(r.topicUpdates[0], { id: 1, weight: 0.5, min: 1, max: 4 });
    assert.deepEqual(r.mappings, [{ topicId: 1, competencyId: 10, weight: 0.5 }]);
  }
});
