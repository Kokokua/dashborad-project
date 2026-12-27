// Event ingest: validate -> resolve pseudonym -> store -> score when the attempt completes.
// The same function serves the HTTP API and the mock seed, so the demo data exercises the real path.
import { createHash } from "node:crypto";
import { z } from "zod";
import { th } from "zod/locales";
import type { PGlite } from "@electric-sql/pglite";
import { scoreAttempt, type GradeStep, type MappingDef, type TopicDef } from "./scoring";

type Q = Pick<PGlite, "query">;

z.config(th()); // the reasons are read by game teams and staff: on the API and in the log, for events and templates

export const EventSchema = z.object({
  participant: z.object({ student_code: z.string().min(1) }),
  activity: z.string().min(1),
  attempt: z.uuid(),
  event: z.enum(["attempt_started", "topic_completed", "attempt_completed"]),
  event_id: z.string().min(1).max(100), // required (D-48, P-1/T-4): makes every retry safe
  occurred_at: z.iso.datetime({ offset: true }),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type GameEvent = z.infer<typeof EventSchema>;
export const MAX_FUTURE_MS = 24 * 3600_000;

export type IngestResult = { ok: true; duplicate?: boolean } | { ok: false; reason: string };

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function gameForApiKey(db: Q, apiKey: string | null): Promise<string | null> {
  if (!apiKey) return null;
  const r = await db.query<{ id: string }>(
    "select id from game where api_key_hash = $1 and status = 'active'", [sha256(apiKey)]);
  return r.rows[0]?.id ?? null;
}

interface Framework {
  topics: (TopicDef & { code: string })[];
  byCode: Map<string, TopicDef & { code: string }>;
  mapping: MappingDef[];
  scale: GradeStep[];
}

/** Read again for every round. Kept in memory, a second server would go on scoring with the criteria from before a change. */
export async function loadFramework(db: Q, gameId: string): Promise<Framework> {
  const topics = (await db.query<{
    id: number; parent_id: number | null; metric: "retry" | "move" | null;
    min_value: string | null; max_value: string | null; weight: string; code: string;
  }>("select id, parent_id, metric, min_value, max_value, weight, code from topic where game_id = $1", [gameId]))
    .rows.map((t) => ({
      id: t.id, code: t.code, parentId: t.parent_id, metric: t.metric,
      min: t.min_value == null ? null : Number(t.min_value),
      max: t.max_value == null ? null : Number(t.max_value),
      weight: Number(t.weight),
    }));
  const mapping = (await db.query<{ topic_id: number; competency_id: number; weight: string }>(
    `select tc.topic_id, tc.competency_id, tc.weight from topic_competency tc
     join topic t on t.id = tc.topic_id where t.game_id = $1`, [gameId]))
    .rows.map((m) => ({ topicId: m.topic_id, competencyId: m.competency_id, weight: Number(m.weight) }));
  const scale = (await db.query<{ grade: string; min_score: string }>(
    "select grade, min_score from grade_scale where game_id = $1", [gameId]))
    .rows.map((s) => ({ grade: s.grade, minScore: Number(s.min_score) }));
  return { topics, byCode: new Map(topics.map((t) => [t.code, t])), mapping, scale };
}

// Small lookup caches: a game sends dozens of events per attempt for the same student and activity.
// Only hits are cached (a student enrolled later is still found). Keyed per DB/transaction handle,
// so a rolled-back transaction never leaks cached rows.
// The API uses a new handle for each event, so only the seed and the checks reuse rows.
let lookups = new WeakMap<object, Map<string, { id: number | string }>>();
export const clearLookups = () => { lookups = new WeakMap(); };

async function cached<T extends { id: number | string }>(db: Q, key: string, load: () => Promise<T | undefined>) {
  let m = lookups.get(db);
  if (!m) lookups.set(db, (m = new Map()));
  const hit = m.get(key) as T | undefined;
  if (hit) return hit;
  const row = await load();
  if (row) m.set(key, row);
  return row;
}

const lookupActivity = (db: Q, gameId: string, code: string) =>
  cached(db, `a:${gameId}:${code}`, async () =>
    (await db.query<{ id: number }>("select id from activity where code = $1 and game_id = $2", [code, gameId])).rows[0]);

const lookupTopic = (db: Q, gameId: string, code: string) =>
  cached(db, `t:${gameId}:${code}`, async () =>
    (await db.query<{ id: number }>("select id from topic where game_id = $1 and code = $2 and metric is not null", [gameId, code])).rows[0]);

const lookupParticipant = (db: Q, studentCode: string) =>
  cached(db, `p:${studentCode}`, async () =>
    (await db.query<{ id: string }>(
      `select p.id from participant p join app_user u on u.id = p.user_id
       where u.student_code = $1 and u.role = 'student'`, [studentCode])).rows[0]);

async function log(db: Q, gameId: string | null, status: "accepted" | "rejected", eventType: string | null, reason?: string, at?: string) {
  await db.query(
    "insert into ingest_log (game_id, status, reason, event_type, received_at) values ($1, $2, $3, $4, coalesce($5::timestamptz, now()))",
    [gameId, status, reason?.slice(0, 300) ?? null, eventType, at ?? null]); // a reason can quote text from the game
}

/** `receivedAt` lets the mock seed backdate log rows; the API leaves it empty. */
export async function ingestEvent(db: Q, gameId: string | null, input: unknown, receivedAt?: string): Promise<IngestResult> {
  const reject = async (reason: string, type: string | null = null): Promise<IngestResult> => {
    await log(db, gameId, "rejected", type, reason, receivedAt);
    return { ok: false, reason };
  };
  if (!gameId) return reject("API key ไม่ถูกต้องหรือเกมยังไม่เปิดใช้งาน");

  const parsed = EventSchema.safeParse(input);
  if (!parsed.success) {
    return reject("รูปแบบ event ไม่ถูกต้อง: " + parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; "));
  }
  const e = parsed.data;
  // a clock a few hours off is fine; a date days ahead is a bug or a forged event (D-48, P-1).
  // Measured against receivedAt when the seed backdates, so the mock data never depends on today's date.
  if (Date.parse(e.occurred_at) > (receivedAt ? Date.parse(receivedAt) : Date.now()) + MAX_FUTURE_MS) {
    return reject("occurred_at อยู่ในอนาคตเกิน 1 วัน (ตรวจนาฬิกาของเครื่องที่ส่ง)", e.event);
  }

  const act = await lookupActivity(db, gameId, e.activity);
  if (!act) return reject(`ไม่พบ activity "${e.activity}" ของเกมนี้`, e.event);

  // Pseudonymize: the student code is used only to look up the pseudonym and is never stored with play data.
  const p = await lookupParticipant(db, e.participant.student_code);
  if (!p) return reject("ไม่พบผู้เรียนในระบบ (ยังไม่ได้ลงทะเบียน)", e.event);

  if (e.event === "topic_completed") {
    // a string only: ["sms_bank"] would pass String() here but read back as '["sms_bank"]' when scoring
    const code = typeof e.payload.topic === "string" ? e.payload.topic : "";
    const value = e.payload.value;
    if (!(await lookupTopic(db, gameId, code))) return reject(`ไม่พบหัวข้อ "${code}" (ต้องเป็นหัวข้อย่อยที่มีเกณฑ์)`, e.event);
    // a JSON number only: true, null, "3" or [3] would score as NaN or full marks when re-read later
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return reject("payload.value ต้องเป็นตัวเลข (number) ตั้งแต่ 0 ขึ้นไป", e.event);
  }

  // A re-sent event (same event_id in the same attempt) is acknowledged but not stored twice,
  // so the game can safely retry after a network error.
  const dup = (await db.query("select 1 from event where attempt_id = $1 and event_id = $2", [e.attempt, e.event_id])).rows[0];
  if (dup) {
    await log(db, gameId, "accepted", e.event, "ส่งซ้ำ (event_id เดิม) ไม่ได้บันทึกซ้ำ", receivedAt);
    return { ok: true, duplicate: true };
  }

  // validate everything before writing, so a rejected event leaves no half-created attempt
  // (the row stays locked, so on a shared database two late events of one round are scored one after the other)
  const existing = (await db.query<{ participant_id: string; status: string; game_id: string; completed_at: string | null }>(
    `select a.participant_id, a.status, ac.game_id, a.completed_at from attempt a join activity ac on ac.id = a.activity_id where a.id = $1 for update of a`,
    [e.attempt])).rows[0];
  if (existing && existing.game_id !== gameId) return reject("attempt นี้เป็นของเกมอื่น", e.event);
  if (existing && existing.participant_id !== p.id) return reject("attempt นี้เป็นของผู้เรียนคนอื่น", e.event);
  // An attempt that is not completed stays open: a game that lets players stop and come back later keeps
  // sending events with the same attempt id, and the round is scored only when attempt_completed arrives.
  // An event held up on the way (a retry after a lost connection) still counts when it happened before the end: the round is scored
  // again from the times of the events, so the order of arrival never changes a score. Without this the topic would silently be 0.
  const late = existing?.status === "completed" && e.event !== "attempt_completed" && Date.parse(e.occurred_at) <= new Date(existing.completed_at!).getTime();
  if (existing?.status === "completed" && !late) return reject("attempt นี้จบไปแล้ว", e.event);
  let note = late ? "มาถึงหลังจบรอบ คิดคะแนนใหม่แล้ว" : undefined;
  if (!existing) {
    // kept, not refused: students may play before the roster is ready. Staff see why no instructor can find the round yet.
    const inClass = (await db.query("select 1 from enrollment e join course c on c.id = e.course_id where e.participant_id = $1 and c.game_id = $2 limit 1", [p.id, gameId])).rows[0];
    if (!inClass) note = "ผู้เรียนยังไม่อยู่ใน section ของเกมนี้ ผู้สอนจะเห็นเมื่อเพิ่มรายชื่อและรอบนี้จบ";
    await db.query(
      "insert into attempt (id, participant_id, activity_id, started_at) values ($1, $2, $3, $4)",
      [e.attempt, p.id, act.id, e.occurred_at]);
  }

  // only what the scoring and the trace use: a name or an account that a game adds must not sit next to the pseudonym
  const { topic, value, duration_sec } = e.payload;
  const kept = e.event === "topic_completed" ? { topic, value } : e.event === "attempt_completed" && typeof duration_sec === "number" ? { duration_sec } : {};
  await db.query(
    "insert into event (attempt_id, type, event_id, occurred_at, payload, received_at) values ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()))",
    [e.attempt, e.event, e.event_id, e.occurred_at, JSON.stringify(kept), receivedAt ?? null]);

  if (e.event === "attempt_completed") {
    await db.query("update attempt set status = 'completed', completed_at = $2 where id = $1", [e.attempt, e.occurred_at]);
    await scoreAttemptInDb(db, gameId, e.attempt);
  } else if (late) await scoreAttemptInDb(db, gameId, e.attempt);
  await log(db, gameId, "accepted", e.event, note, receivedAt);
  return { ok: true };
}

export async function scoreAttemptInDb(db: Q, gameId: string, attemptId: string, criteria?: Framework) {
  const fw = criteria ?? await loadFramework(db, gameId);
  // last reported value per topic wins
  const ev = await db.query<{ topic: string; value: string }>(
    `select distinct on (payload->>'topic') payload->>'topic' as topic, payload->>'value' as value
     from event where attempt_id = $1 and type = 'topic_completed'
     order by payload->>'topic', occurred_at desc, id desc`, [attemptId]);
  const raw = new Map<number, number>();
  for (const r of ev.rows) {
    const t = fw.byCode.get(r.topic);
    if (t) raw.set(t.id, Number(r.value));
  }
  const res = scoreAttempt(fw.topics, raw, fw.mapping, fw.scale);

  await db.query("delete from topic_result where attempt_id = $1", [attemptId]);
  await db.query("delete from competency_result where attempt_id = $1", [attemptId]);
  await db.query("delete from attempt_result where attempt_id = $1", [attemptId]);

  const tr = fw.topics.map((t) => [t.id, raw.get(t.id) ?? null, res.topicScores.get(t.id) ?? null]);
  if (tr.length) {
    await db.query(
      `insert into topic_result (attempt_id, topic_id, raw_value, score)
       select $1, x.topic_id, x.raw_value, x.score
       from jsonb_to_recordset($2::jsonb) as x(topic_id int, raw_value numeric, score numeric)`,
      [attemptId, JSON.stringify(tr.map(([topic_id, raw_value, score]) => ({ topic_id, raw_value, score })))]);
  }
  const cr = [...res.competencyScores].map(([competency_id, score]) => ({ competency_id, score }));
  if (cr.length) {
    await db.query(
      `insert into competency_result (attempt_id, competency_id, score)
       select $1, x.competency_id, x.score from jsonb_to_recordset($2::jsonb) as x(competency_id int, score numeric)`,
      [attemptId, JSON.stringify(cr)]);
  }
  if (res.total != null && res.grade != null) {
    await db.query("insert into attempt_result (attempt_id, total_score, grade) values ($1, $2, $3)",
      [attemptId, res.total, res.grade]);
  }
}

/** Re-score every completed attempt of a game (after the framework changes). */
export async function rescoreGame(db: Q, gameId: string) {
  const fw = await loadFramework(db, gameId);
  const atts = await db.query<{ id: string }>(
    `select a.id from attempt a join activity ac on ac.id = a.activity_id
     where ac.game_id = $1 and a.status = 'completed'`, [gameId]);
  for (const a of atts.rows) await scoreAttemptInDb(db, gameId, a.id, fw);
  return atts.rows.length;
}
