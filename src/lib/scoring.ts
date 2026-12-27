// Pure scoring rules from "Anest score.xlsx". No DB access here, so it is easy to test.

export type Metric = "retry" | "move";

export interface TopicDef {
  id: number;
  parentId: number | null;
  metric: Metric | null; // null = parent topic
  min: number | null;
  max: number | null;
  weight: number;
}

export interface MappingDef {
  topicId: number;
  competencyId: number;
  weight: number;
}

export interface GradeStep {
  grade: string;
  minScore: number;
}

/** Excel: 100 - ((raw - min) / (max - min) * 100), clamped to 0..100. */
export function topicScore(raw: number, min: number, max: number): number {
  if (max <= min) return raw <= min ? 100 : 0;
  const s = 100 - ((raw - min) / (max - min)) * 100;
  return Math.min(100, Math.max(0, s));
}

/** Weighted mean that skips missing scores; null when nothing is scored. */
export function weightedMean(items: { score: number | null; weight: number }[]): number | null {
  let sum = 0;
  let w = 0;
  for (const it of items) {
    if (it.score == null || it.weight <= 0) continue;
    sum += it.score * it.weight;
    w += it.weight;
  }
  return w === 0 ? null : sum / w;
}

/** Score of a learning outcome in one round: the average of its topics. Null when none of them is scored. */
export function outcomeScore(topicIds: number[], scores: Map<number, number | null>): number | null {
  return weightedMean(topicIds.map((id) => ({ score: scores.get(id) ?? null, weight: 1 })));
}

/** Passed when the score shown on the page (rounded) reaches the mark, so "60" never reads as a fail at 60. */
export const passes = (score: number, passMark: number) => Math.round(score) >= passMark;

/** How a section shows the result of a round (chosen by its instructor). */
export const RESULT_FORMATS = ["grade", "su", "score"] as const;
export type ResultFormat = (typeof RESULT_FORMATS)[number];
export interface ResultRule { result_format: ResultFormat; pass_mark: number }

/** What stands next to the score: the letter, S or U, or nothing. */
export const resultLabel = (total: number, grade: string, rule: ResultRule): string | null =>
  rule.result_format === "score" ? null : rule.result_format === "su" ? (passes(total, rule.pass_mark) ? "S" : "U") : grade;

export function gradeFor(score: number, scale: GradeStep[]): string {
  const sorted = [...scale].sort((a, b) => b.minScore - a.minScore);
  return sorted.find((s) => score >= s.minScore)?.grade ?? sorted[sorted.length - 1]?.grade ?? "-";
}

export interface AttemptScore {
  topicScores: Map<number, number | null>;
  competencyScores: Map<number, number | null>;
  total: number | null; // rounded, as in the Excel sheet (ROUND(AVERAGE(...), 0))
  grade: string | null;
}

/**
 * raw: leaf topic id -> raw value reported by the game (wrong attempts or moves).
 * Parents average their children; the total averages top-level topics.
 * A leaf the game did not report counts as 0 (D-48, M-1), so skipping a topic never raises the score.
 * Only when nothing at all was reported does the round stay unscored (an empty round is a game bug, not an F).
 */
export function scoreAttempt(
  topics: TopicDef[],
  raw: Map<number, number>,
  mapping: MappingDef[],
  scale: GradeStep[],
): AttemptScore {
  const children = new Map<number, TopicDef[]>();
  for (const t of topics) {
    if (t.parentId == null) continue;
    const list = children.get(t.parentId) ?? [];
    list.push(t);
    children.set(t.parentId, list);
  }

  const anyReported = topics.some((t) => t.min != null && t.max != null && raw.has(t.id));
  const topicScores = new Map<number, number | null>();
  const scoreOf = (t: TopicDef): number | null => {
    if (topicScores.has(t.id)) return topicScores.get(t.id)!;
    let s: number | null;
    const kids = children.get(t.id);
    if (kids && kids.length) {
      s = weightedMean(kids.map((k) => ({ score: scoreOf(k), weight: k.weight })));
    } else {
      const v = raw.get(t.id);
      s = t.min == null || t.max == null ? null : v != null ? topicScore(v, t.min, t.max) : anyReported ? 0 : null;
    }
    topicScores.set(t.id, s);
    return s;
  };
  topics.forEach(scoreOf);

  const top = topics.filter((t) => t.parentId == null);
  const mean = weightedMean(top.map((t) => ({ score: topicScores.get(t.id) ?? null, weight: t.weight })));
  const total = mean == null ? null : Math.round(mean);

  const byComp = new Map<number, { score: number | null; weight: number }[]>();
  for (const m of mapping) {
    const list = byComp.get(m.competencyId) ?? [];
    list.push({ score: topicScores.get(m.topicId) ?? null, weight: m.weight });
    byComp.set(m.competencyId, list);
  }
  const competencyScores = new Map<number, number | null>();
  for (const [cid, items] of byComp) competencyScores.set(cid, weightedMean(items));

  return { topicScores, competencyScores, total, grade: total == null ? null : gradeFor(total, scale) };
}

/** Skills to practise (super review Q4, D-47): at most `max` skills still below their own target, weakest first.
 *  Empty when every scored skill meets its target, so a skill at 100 is never listed as "practise more". */
export function practiceSkills<T extends { score: number | null; target: number }>(skills: T[], max = 3): T[] {
  return skills.filter((s) => s.score != null && s.score < s.target).sort((a, b) => a.score! - b.score!).slice(0, max);
}

/** Who an instructor should look at first. Fixed rules, not a prediction; the values are drafts until the course instructor confirms them.
 *  A drop counts from 10 points: in a short game one extra mistake already costs 5 to 8, so a smaller drop is usually chance.
 *  One skill below 40 counts even when the total is good, because an average over many topics hides it. */
export const FOLLOW_UP = { below: 60, drop: 10, skillBelow: 40 };
export function followUpReasons(
  s: { attempts: number; latest: number | null; previous: number | null; skills: { name: string; score: number | null }[] },
  below = FOLLOW_UP.below,
): string[] {
  const out: string[] = [];
  if (s.attempts === 0) out.push("ยังไม่เคยเล่นจบ");
  if (s.latest != null && s.latest < below) out.push(`คะแนนล่าสุดต่ำกว่า ${below}`);
  if (s.latest != null && s.previous != null && s.previous - s.latest >= FOLLOW_UP.drop) out.push(`ลดลง ${s.previous - s.latest} คะแนน`);
  const weak = s.skills.filter((k) => k.score != null && Math.round(k.score) < FOLLOW_UP.skillBelow).sort((a, b) => a.score! - b.score!);
  if (weak.length) out.push(`ทักษะ ${weak[0].name} ${Math.round(weak[0].score!)} คะแนน${weak.length > 1 ? ` และอีก ${weak.length - 1} ทักษะ` : ""}`);
  return out;
}

/** Privacy rule (Q6): students only see the cohort average when at least MIN_COHORT people have played. */
export const MIN_COHORT = 5;
export function cohortVisible(viewer: "student" | "instructor", playedInCohort: number) {
  return viewer === "instructor" || playedInCohort >= MIN_COHORT;
}
