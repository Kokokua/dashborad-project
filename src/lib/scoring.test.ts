// Checks the scoring rules against the worked examples inside "Anest score.xlsx".
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { followUpReasons, outcomeScore, passes, resultLabel, topicScore, gradeFor, scoreAttempt, practiceSkills, cohortVisible, MIN_COHORT, type TopicDef } from "./scoring";

test("practise list: only skills below their own target, weakest first, at most 3; empty when all targets are met", () => {
  const s = (id: number, score: number | null, target = 80) => ({ id, score, target });
  const picked = practiceSkills([s(1, 100), s(2, 71), s(3, 50, 60), s(4, 90, 95), s(5, null), s(6, 79), s(7, 80)]);
  // below target: 3 (50<60), 2 (71<80), 6 (79<80), 4 (90<95) → weakest 3 kept, so 4 is cut by max=3; 7 (80=80), 1 (100) and 5 (null) never listed
  assert.deepEqual(picked.map((x) => x.id), [3, 2, 6]);
  assert.deepEqual(practiceSkills([s(1, 100), s(2, 100), s(3, 85)]), []); // the demo student: nothing to practise
  assert.deepEqual(practiceSkills([s(1, 90, 95)], 3).map((x) => x.id), [1]); // a high score can still be below a high target
});

const SCALE = [
  { grade: "A", minScore: 80 },
  { grade: "B", minScore: 70 },
  { grade: "C", minScore: 60 },
  { grade: "D", minScore: 50 },
  { grade: "F", minScore: 0 },
];

test("retry table from the Excel example (min 1, max 4)", () => {
  const expected = [100, 100, 66.67, 33.33, 0, 0]; // retry 0..5
  expected.forEach((want, retry) => {
    assert.ok(Math.abs(topicScore(retry, 1, 4) - want) < 0.01, `retry ${retry}`);
  });
});

test("degenerate range does not divide by zero", () => {
  assert.equal(topicScore(0, 0, 0), 100);
  assert.equal(topicScore(1, 0, 0), 0);
});

test("grade cut-offs", () => {
  assert.equal(gradeFor(80, SCALE), "A");
  assert.equal(gradeFor(79, SCALE), "B");
  assert.equal(gradeFor(69, SCALE), "C");
  assert.equal(gradeFor(50, SCALE), "D");
  assert.equal(gradeFor(49, SCALE), "F");
});

test("grade example from Excel: avg(100,80,67,100,33,35) = 69 -> C", () => {
  // six top-level topics, each with one leaf whose raw value produces the listed score
  const wanted = [100, 80, 67, 100, 33, 35];
  const topics: TopicDef[] = [];
  const raw = new Map<number, number>();
  wanted.forEach((score, i) => {
    const parent = i * 10 + 1;
    const leaf = i * 10 + 2;
    topics.push({ id: parent, parentId: null, metric: null, min: null, max: null, weight: 1 });
    topics.push({ id: leaf, parentId: parent, metric: "retry", min: 0, max: 100, weight: 1 });
    raw.set(leaf, 100 - score); // range 0..100 makes score = 100 - raw
  });
  const r = scoreAttempt(topics, raw, [], SCALE);
  assert.equal(r.total, 69);
  assert.equal(r.grade, "C");
});

test("parent averages children, competency averages mapped topics, a topic not reported counts as 0 (M-1)", () => {
  const topics: TopicDef[] = [
    { id: 1, parentId: null, metric: null, min: null, max: null, weight: 1 },
    { id: 2, parentId: 1, metric: "retry", min: 1, max: 4, weight: 1 },
    { id: 3, parentId: 1, metric: "retry", min: 1, max: 4, weight: 1 },
    { id: 4, parentId: null, metric: "move", min: 3, max: 12, weight: 1 },
    { id: 5, parentId: null, metric: "retry", min: 0, max: 4, weight: 1 }, // never played
  ];
  const raw = new Map([[2, 0], [3, 3], [4, 12]]); // 100, 33.3 -> parent 66.7 ; topic4 = 0
  const r = scoreAttempt(topics, raw, [
    { topicId: 1, competencyId: 10, weight: 1 },
    { topicId: 4, competencyId: 10, weight: 1 },
    { topicId: 5, competencyId: 20, weight: 1 },
  ], SCALE);
  assert.ok(Math.abs((r.topicScores.get(1) ?? 0) - 66.67) < 0.01);
  assert.equal(r.topicScores.get(5), 0); // not reported -> 0, not skipped
  assert.equal(r.total, 22); // mean(66.7, 0, 0) = 22.2 (it was 33 when the missing topic was skipped)
  assert.ok(Math.abs((r.competencyScores.get(10) ?? 0) - 33.33) < 0.01);
  assert.equal(r.competencyScores.get(20), 0);

  // a round with nothing reported stays unscored instead of becoming 0 / F
  const empty = scoreAttempt(topics, new Map(), [{ topicId: 5, competencyId: 20, weight: 1 }], SCALE);
  assert.equal(empty.total, null);
  assert.equal(empty.topicScores.get(5), null);
  assert.equal(empty.competencyScores.get(20), null);
});

test("cohort average is hidden from students below the minimum cohort size", () => {
  assert.equal(MIN_COHORT, 5);
  assert.equal(cohortVisible("student", 4), false);
  assert.equal(cohortVisible("student", 5), true);
  assert.equal(cohortVisible("instructor", 1), true); // instructors always see their own section
});

test("a learning outcome is the average of its scored topics; null when none is scored", () => {
  const scores = new Map<number, number | null>([[1, 100], [2, 50], [3, null]]);
  assert.equal(outcomeScore([1, 2], scores), 75);
  assert.equal(outcomeScore([1, 2, 3], scores), 75); // an unscored topic does not count as 0 here
  assert.equal(outcomeScore([3, 99], scores), null);
});

test("a student passes when the rounded score on the page reaches the mark", () => {
  assert.equal(passes(59.4, 60), false);
  assert.equal(passes(59.6, 60), true); // shown as 60
  assert.equal(passes(100, 100), true);
});

test("each section shows a letter, S/U with its own pass mark, or the score only", () => {
  assert.equal(resultLabel(65, "C", { result_format: "grade", pass_mark: 60 }), "C");
  assert.equal(resultLabel(65, "C", { result_format: "su", pass_mark: 60 }), "S");
  assert.equal(resultLabel(65, "C", { result_format: "su", pass_mark: 70 }), "U");
  assert.equal(resultLabel(65, "C", { result_format: "score", pass_mark: 60 }), null);
});

test("follow-up list: low total, a real drop, one weak skill behind a good total, or no finished round", () => {
  const s = (latest: number | null, previous: number | null, skills: (number | null)[] = [], attempts = 2) =>
    followUpReasons({ attempts, latest, previous, skills: skills.map((score, i) => ({ name: ` ${i + 1}`, score })) });
  assert.deepEqual(s(95, 100, [100, 90]), []); // one extra mistake in a short game is not a reason
  assert.deepEqual(s(80, 90), ["ลดลง 10 คะแนน"]);
  assert.deepEqual(s(86, 85, [100, 0, 90]), ["ทักษะ 2 0 คะแนน"]); // all three crisis events wrong still gives 86 in total
  assert.deepEqual(s(70, null, [39.4, 20, 39.6]), ["ทักษะ 2 20 คะแนน และอีก 1 ทักษะ"]); // 39.6 is shown as 40
  assert.deepEqual(s(null, null, [null], 0), ["ยังไม่เคยเล่นจบ"]);
  assert.deepEqual(followUpReasons({ attempts: 1, latest: 65, previous: null, skills: [] }, 70), ["คะแนนล่าสุดต่ำกว่า 70"]); // pass mark of an S/U section
});
