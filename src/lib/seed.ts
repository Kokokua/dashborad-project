// Deterministic MOCK data. Every person here is fictitious (student IDs 67999xxxx).
// Play data is generated as game events and pushed through ingestEvent, like a real game would.
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { ANEST_PHASES, COMPETENCIES, GRADE_SCALE, OTHER_GAMES, SUGGESTED_OUTCOMES, TOPIC_COMPETENCY, type TopicSeed } from "./framework-anest";
import { importFramework } from "./import-framework";
import { ingestEvent, sha256 } from "./ingest";
import { seedCourse } from "./seed-course";
import { seedScam } from "./seed-scam";

export const DEMO_API_KEY = "demo-anest-sim-key-0001"; // prototype only
export const GAME_ID = "anest_sim";
export const ACTIVITY_CODE = "anest_sim:case1";

const STUDENTS = 48;
const NEVER_PLAYED = new Set([7, 30, 45]);
const DECLINING = new Set([12, 38]);

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const studentCode = (i: number) => `67999${String(i).padStart(4, "0")}`;

export async function seedDatabase(db: PGlite) {
  await db.transaction(async (tx) => {
    await seedFramework(tx);
    await seedPeople(tx);
    await seedPlay(tx);
    await seedScam(tx);
    await seedCourse(tx);
  });
}

export async function seedFramework(db: Pick<PGlite, "query">) {
  await db.query(
    "insert into game (id, name, status, api_key_hash, api_key_hint) values ($1, 'Anest Sim', 'active', $2, $3)",
    [GAME_ID, sha256(DEMO_API_KEY), DEMO_API_KEY.slice(-4)]);
  for (const g of OTHER_GAMES) {
    await db.query("insert into game (id, name, description) values ($1, $2, $3)", [g.id, g.name, g.description]);
  }
  // Anest Sim goes through the same template import that future games will use.
  const r = await importFramework(db, {
    game: { id: GAME_ID, name: "Anest Sim", description: "งานวิสัญญีวิทยา: เตรียมผู้ป่วย ระงับความรู้สึก และดูแลหลังผ่าตัด" },
    activities: [{ code: ACTIVITY_CODE, name: "Case 1: ผ่าตัดแบบนัดหมาย ผู้ป่วย ASA II" }],
    phases: ANEST_PHASES,
    competencies: [...COMPETENCIES],
    mapping: TOPIC_COMPETENCY,
    suggested_outcomes: SUGGESTED_OUTCOMES,
    grade_scale: GRADE_SCALE,
  });
  if (!r.ok) throw new Error("Anest framework invalid: " + r.errors.join("; "));
}

async function seedPeople(db: Pick<PGlite, "query">) {
  const user = async (acc: string, name: string, role: string, code: string | null = null, edit = false) =>
    (await db.query<{ id: number }>(
      `insert into app_user (cmu_account, student_code, display_name, role, can_edit_framework)
       values ($1, $2, $3, $4, $5) returning id`, [acc, code, name, role, edit])).rows[0].id;

  await user("ditc.admin@mock.cmu.ac.th", "เจ้าหน้าที่ DITC (ตัวอย่าง)", "admin");
  const insA = await user("instructor.a@mock.cmu.ac.th", "อาจารย์ ก. (ตัวอย่าง)", "instructor", null, true);
  const insB = await user("instructor.b@mock.cmu.ac.th", "อาจารย์ ข. (ตัวอย่าง)", "instructor");

  const course = async (section: string) => (await db.query<{ id: number }>(
    `insert into course (code, name, section, term, game_id)
     values ('ANES-MOCK', 'วิสัญญีวิทยา (ข้อมูลสมมติ)', $1, '2/2569', $2) returning id`, [section, GAME_ID])).rows[0].id;
  const sec1 = await course("1");
  const sec2 = await course("2");
  for (const [c, u] of [[sec1, insA], [sec2, insA], [sec2, insB]]) {
    await db.query("insert into course_instructor (course_id, user_id) values ($1, $2)", [c, u]);
  }

  for (let i = 1; i <= STUDENTS; i++) {
    const code = studentCode(i);
    const uid = await user(`${code}@mock.cmu.ac.th`, `นศพ. ${code}`, "student", code);
    const pid = (await db.query<{ id: string }>(
      "insert into participant (user_id) values ($1) returning id", [uid])).rows[0].id;
    await db.query("insert into enrollment (course_id, participant_id) values ($1, $2)", [i <= STUDENTS / 2 ? sec1 : sec2, pid]);
  }
}

/** leaf topic code -> competency codes, inherited from the nearest mapped ancestor */
function leafCompetencies() {
  const out = new Map<string, { metric: "retry" | "move"; min: number; max: number; comps: string[] }>();
  const walk = (t: TopicSeed, inherited: string[]) => {
    const comps = TOPIC_COMPETENCY[t.code] ?? inherited;
    if (t.children?.length) t.children.forEach((c) => walk(c, comps));
    else out.set(t.code, { metric: t.metric!, min: t.min!, max: t.max!, comps });
  };
  ANEST_PHASES.forEach((p) => p.topics.forEach((t) => walk(t, [])));
  return out;
}

async function seedPlay(db: Pick<PGlite, "query">) {
  const rnd = mulberry32(20261211);
  const leaves = leafCompetencies();
  const compCodes = COMPETENCIES.map((c) => c.code);
  const send = (evt: unknown, at: Date) =>
    ingestEvent(db, GAME_ID, evt, new Date(at.getTime() + 2000).toISOString());

  for (let i = 1; i <= STUDENTS; i++) {
    if (NEVER_PLAYED.has(i)) continue;
    const base = 0.38 + rnd() * 0.5;
    const ability = Object.fromEntries(compCodes.map((c) => [c, Math.min(0.98, Math.max(0.05, base + (rnd() - 0.5) * 0.45))]));
    const gain = DECLINING.has(i) ? -0.12 : 0.04 + rnd() * 0.1;
    const attempts = DECLINING.has(i) ? 3 : 1 + Math.floor(rnd() * 4);
    let day = new Date(Date.UTC(2026, 10, 2 + Math.floor(rnd() * 10), 2 + Math.floor(rnd() * 8), Math.floor(rnd() * 60)));

    for (let k = 0; k < attempts; k++) {
      const attempt = randomUUID();
      const base = { participant: { student_code: studentCode(i) }, activity: ACTIVITY_CODE, attempt };
      let t = new Date(day);
      await send({ ...base, event: "attempt_started", event_id: "start", occurred_at: t.toISOString(), payload: {} }, t);
      for (const [code, l] of leaves) {
        const ab = l.comps.reduce((s, c) => s + ability[c], 0) / Math.max(1, l.comps.length);
        const perf = Math.min(1, Math.max(0, ab + gain * k + (rnd() - 0.5) * 0.3));
        const span = l.max - l.min;
        let value = Math.round(l.min + (1 - perf) * span * 1.2 + (rnd() - 0.7) * 0.8);
        value = Math.max(l.metric === "move" ? l.min : 0, Math.min(l.max + 2, value));
        t = new Date(t.getTime() + (40 + rnd() * 140) * 1000);
        await send({ ...base, event: "topic_completed", event_id: `topic-${code}`, occurred_at: t.toISOString(), payload: { topic: code, value } }, t);
      }
      t = new Date(t.getTime() + 30_000);
      await send({ ...base, event: "attempt_completed", event_id: "end", occurred_at: t.toISOString(), payload: { duration_sec: Math.round((t.getTime() - day.getTime()) / 1000) } }, t);
      day = new Date(day.getTime() + (6 + rnd() * 6) * 86_400_000);
      if (day > new Date(Date.UTC(2026, 11, 10))) break;
    }
  }

  // one attempt still in progress
  const live = { participant: { student_code: studentCode(3) }, activity: ACTIVITY_CODE, attempt: randomUUID() };
  const now = new Date(Date.UTC(2026, 11, 10, 7, 30));
  await send({ ...live, event: "attempt_started", event_id: "start", occurred_at: now.toISOString(), payload: {} }, now);
  await send({ ...live, event: "topic_completed", event_id: "topic-ht_personal", occurred_at: now.toISOString(), payload: { topic: "ht_personal", value: 1 } }, now);

  // a few rejected deliveries so the admin log has something to show
  const bad = new Date(Date.UTC(2026, 11, 8, 3, 0));
  await ingestEvent(db, null, {}, bad.toISOString());
  await ingestEvent(db, GAME_ID, { ...live, attempt: randomUUID(), event: "topic_completed", event_id: "bad-1", occurred_at: bad.toISOString(), payload: { topic: "unknown_topic", value: 1 } }, bad.toISOString());
  await ingestEvent(db, GAME_ID, { participant: { student_code: "000000000" }, activity: ACTIVITY_CODE, attempt: randomUUID(), event: "attempt_started", event_id: "bad-2", occurred_at: bad.toISOString(), payload: {} }, bad.toISOString());
  await ingestEvent(db, GAME_ID, { activity: ACTIVITY_CODE, event: "attempt_started" }, bad.toISOString());
}
