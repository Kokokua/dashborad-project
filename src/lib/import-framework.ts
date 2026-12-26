// Adds a game's scoring framework from a JSON template, so a new game needs data, not code.
// The template format is documented by docs/framework-template.json.
import { z } from "zod";
import type { PGlite } from "@electric-sql/pglite";
import { clearFrameworkCache } from "./ingest";

type Q = Pick<PGlite, "query">;

type TopicT = { code: string; name: string; metric?: "retry" | "move"; min?: number; max?: number; weight?: number; children?: TopicT[] };

const Code = z.string().regex(/^[a-z0-9_:]+$/, "ใช้ได้เฉพาะ a-z, 0-9, _ และ :");
const Topic: z.ZodType<TopicT> = z.lazy(() =>
  z.object({
    code: Code,
    name: z.string().min(1),
    metric: z.enum(["retry", "move"]).optional(),
    min: z.number().min(0).optional(),
    max: z.number().min(0).optional(),
    weight: z.number().positive().optional(),
    children: z.array(Topic).optional(),
  }).refine((t) => (t.children?.length ? t.metric == null : t.metric != null && t.min != null && t.max != null && t.max > t.min), {
    message: "หัวข้อย่อยต้องมี metric และ min < max ส่วนหัวข้อที่มี children ต้องไม่มี metric",
  }));

export const FrameworkTemplate = z.object({
  game: z.object({ id: Code, name: z.string().min(1), description: z.string().default("") }),
  activities: z.array(z.object({ code: Code, name: z.string().min(1) })).min(1),
  phases: z.array(z.object({ code: Code, name: z.string().min(1), topics: z.array(Topic).min(1) })).min(1),
  /** the game's own skills (D-28): codes are unique within the game */
  competencies: z.array(z.object({
    code: Code,
    name: z.string().min(1),
    short_name: z.string().optional(),
    name_en: z.string().optional(),
    description: z.string().optional(),
    target: z.number().min(0).max(100).optional(),
  })).min(1),
  /** topic code -> codes from `competencies` */
  mapping: z.record(z.string(), z.array(z.string()).min(1)),
  /** learning outcomes proposed by the game team: drafts that an instructor confirms per course */
  suggested_outcomes: z.array(z.object({
    name: z.string().trim().min(1).max(300),
    topics: z.array(z.string()).min(1),
  })).max(30).default([]),
  grade_scale: z.array(z.object({ grade: z.string().min(1), min: z.number() })).default([
    { grade: "A", min: 80 }, { grade: "B", min: 70 }, { grade: "C", min: 60 }, { grade: "D", min: 50 }, { grade: "F", min: 0 },
  ]),
});
export type FrameworkTemplateT = z.input<typeof FrameworkTemplate>;

export type ImportSummary = { phases: number; topics: number; leaves: number; skills: number; links: number; outcomes: number };
export type ImportResult = { ok: true; gameId: string; topics: number; summary: ImportSummary; dryRun: boolean } | { ok: false; errors: string[] };

/** Validates first and writes nothing unless the whole template is valid. Run inside a transaction.
 *  `dryRun` ("check before adding", R6-9) stops after the checks, which only read. */
export async function importFramework(db: Q, input: unknown, opts: { dryRun?: boolean } = {}): Promise<ImportResult> {
  const parsed = FrameworkTemplate.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  }
  const t = parsed.data;
  const errors: string[] = [];

  const codes: string[] = [];
  let leaves = 0;
  const walk = (x: TopicT) => { codes.push(x.code); if (!x.children?.length) leaves++; x.children?.forEach(walk); };
  t.phases.forEach((p) => p.topics.forEach(walk));
  const dup = codes.filter((c, i) => codes.indexOf(c) !== i);
  if (dup.length) errors.push(`รหัสหัวข้อซ้ำ: ${[...new Set(dup)].join(", ")}`);

  const compCodes = t.competencies.map((c) => c.code);
  const dupComp = compCodes.filter((c, i) => compCodes.indexOf(c) !== i);
  if (dupComp.length) errors.push(`รหัสทักษะซ้ำ: ${[...new Set(dupComp)].join(", ")}`);
  for (const [topic, list] of Object.entries(t.mapping)) {
    if (!codes.includes(topic)) errors.push(`mapping อ้างถึงหัวข้อที่ไม่มี: ${topic}`);
    for (const c of list) if (!compCodes.includes(c)) errors.push(`mapping อ้างถึงทักษะที่ไม่ได้ประกาศใน competencies: ${c}`);
  }
  const topLevel = new Set(t.phases.flatMap((p) => p.topics.map((x) => x.code)));
  for (const [i, o] of t.suggested_outcomes.entries()) {
    const bad = o.topics.filter((c) => !topLevel.has(c));
    if (bad.length) errors.push(`suggested_outcomes.${i}: ใช้ได้เฉพาะหัวข้อระดับบนสุดของเกมนี้ ไม่ใช่ ${bad.join(", ")}`);
  }
  const existing = (await db.query<{ n: number }>("select count(*)::int as n from topic where game_id = $1", [t.game.id])).rows[0].n;
  if (existing > 0) errors.push(`เกม ${t.game.id} มีเกณฑ์อยู่แล้ว (แก้ไขที่หน้าเกณฑ์แทน)`);
  const takenActs = (await db.query<{ code: string }>("select code from activity where code = any($1::text[])", [t.activities.map((a) => a.code)])).rows;
  if (takenActs.length) errors.push(`activity ซ้ำกับที่มีอยู่: ${takenActs.map((a) => a.code).join(", ")}`);
  if (errors.length) return { ok: false, errors };
  const summary = { phases: t.phases.length, topics: codes.length, leaves, skills: t.competencies.length,
    links: Object.values(t.mapping).reduce((a, l) => a + l.length, 0), outcomes: t.suggested_outcomes.length };
  if (opts.dryRun) return { ok: true, gameId: t.game.id, topics: codes.length, summary, dryRun: true };

  // A placeholder row may already exist (e.g. "ยังไม่เชื่อมต่อ" games); keep its status and key.
  await db.query(
    `insert into game (id, name, description) values ($1, $2, $3)
     on conflict (id) do update set name = excluded.name, description = excluded.description`,
    [t.game.id, t.game.name, t.game.description]);

  const comps = new Map<string, number>();
  for (const [i, c] of t.competencies.entries()) {
    const r = await db.query<{ id: number }>(
      `insert into competency (game_id, code, name, short_name, name_en, description, target_score, sort)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [t.game.id, c.code, c.name, c.short_name ?? null, c.name_en ?? null, c.description ?? null, c.target ?? 80, i]);
    comps.set(c.code, r.rows[0].id);
  }

  const ids = new Map<string, number>();
  let sort = 0;
  const insert = async (x: TopicT, phaseId: number, parentId: number | null) => {
    const r = await db.query<{ id: number }>(
      `insert into topic (game_id, phase_id, parent_id, code, name, metric, min_value, max_value, weight, sort)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [t.game.id, phaseId, parentId, x.code, x.name, x.metric ?? null, x.min ?? null, x.max ?? null, x.weight ?? 1, sort++]);
    ids.set(x.code, r.rows[0].id);
    for (const c of x.children ?? []) await insert(c, phaseId, r.rows[0].id);
  };
  for (const [i, p] of t.phases.entries()) {
    const r = await db.query<{ id: number }>(
      "insert into phase (game_id, code, name, sort) values ($1, $2, $3, $4) returning id", [t.game.id, p.code, p.name, i]);
    for (const x of p.topics) await insert(x, r.rows[0].id, null);
  }
  for (const [topic, list] of Object.entries(t.mapping)) {
    for (const c of list) {
      await db.query("insert into topic_competency (topic_id, competency_id) values ($1, $2)", [ids.get(topic), comps.get(c)]);
    }
  }
  for (const [i, o] of t.suggested_outcomes.entries()) {
    const r = await db.query<{ id: number }>("insert into learning_outcome (game_id, name, sort) values ($1, $2, $3) returning id", [t.game.id, o.name, i]);
    await db.query("insert into outcome_topic (outcome_id, topic_id) select $1, unnest($2::int[])", [r.rows[0].id, [...new Set(o.topics)].map((c) => ids.get(c))]);
  }
  for (const g of t.grade_scale) {
    await db.query("insert into grade_scale (game_id, grade, min_score) values ($1, $2, $3)", [t.game.id, g.grade, g.min]);
  }
  for (const a of t.activities) {
    await db.query("insert into activity (game_id, code, name) values ($1, $2, $3)", [t.game.id, a.code, a.name]);
  }
  clearFrameworkCache();
  return { ok: true, gameId: t.game.id, topics: codes.length, summary, dryRun: false };
}

/** Demo-only reset for Spot the Scam: removes its framework, key, attempts and ingest logs while keeping courses/enrollments. */
export async function resetDemoGameFramework(db: Q, gameId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (gameId !== "spot_the_scam") {
    return { ok: false, error: "อนุญาตให้รีเซ็ตโหมดเดโมเฉพาะเกม spot_the_scam เท่านั้น" };
  }
  await db.query("delete from learning_outcome where game_id = $1", [gameId]); // drafts and confirmed ones: their topics go too
  await db.query("delete from criteria_change where game_id = $1", [gameId]); // it names topics that are gone after the reset
  await db.query("delete from phase where game_id = $1", [gameId]);
  await db.query("delete from competency where game_id = $1", [gameId]);
  await db.query("delete from grade_scale where game_id = $1", [gameId]);
  await db.query("delete from activity where game_id = $1", [gameId]);
  await db.query("delete from ingest_log where game_id = $1", [gameId]);
  await db.query("update game set status = 'not_connected', api_key_hash = null, api_key_hint = null where id = $1", [gameId]);
  clearFrameworkCache();
  return { ok: true };
}
