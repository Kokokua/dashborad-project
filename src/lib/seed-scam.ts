// MOCK data for the demo game "Spot the Scam" (D-27, R-29). Every person is fictitious.
// The game's framework comes from docs/spot-the-scam.json through the same template import as any new game.
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import template from "../../docs/spot-the-scam.json";
import { importFramework } from "./import-framework";
import { ingestEvent, sha256 } from "./ingest";
import { mulberry32, studentCode as code } from "./seed";

type Q = Pick<PGlite, "query">;

export const SCAM_GAME_ID = "spot_the_scam";
export const SCAM_ACTIVITY = "spot_the_scam:main";
export const DEMO_SCAM_API_KEY = "demo-spot-the-scam-key-0001"; // prototype only, never a real secret

/** Accounts the audience logs in with on 22 Dec (D-30): enrolled, no play yet. */
export const AUDIENCE = { from: 101, to: 110 };
const CLASS = { from: 111, to: 140 };
const NEVER_PLAYED = new Set([118, 133]);

export async function seedScam(db: Q) {
  await db.query(
    `insert into game (id, name, status, api_key_hash, api_key_hint) values ($1, $2, 'active', $3, $4)`,
    [SCAM_GAME_ID, template.game.name, sha256(DEMO_SCAM_API_KEY), DEMO_SCAM_API_KEY.slice(-4)]);
  const r = await importFramework(db, template);
  if (!r.ok) throw new Error("Spot the Scam framework invalid: " + r.errors.join("; "));

  const insA = (await db.query<{ id: number }>("select id from app_user where cmu_account = 'instructor.a@mock.cmu.ac.th'")).rows[0].id;
  const course = async (section: string) => (await db.query<{ id: number }>(
    `insert into course (code, name, section, term, game_id)
     values ('GE-DL101', 'ความฉลาดรู้ทางดิจิทัล (สมมติ)', $1, '2/2569', $2) returning id`, [section, SCAM_GAME_ID])).rows[0].id;
  const sec1 = await course("1");
  const sec2 = await course("2");
  const trial = await course("ทดลองเล่น");
  for (const c of [sec1, sec2, trial]) {
    await db.query("insert into course_instructor (course_id, user_id) values ($1, $2)", [c, insA]);
  }

  const enrol = async (i: number, courseId: number) => {
    const uid = (await db.query<{ id: number }>(
      `insert into app_user (cmu_account, student_code, display_name, role) values ($1, $2, $3, 'student') returning id`,
      [`${code(i)}@mock.cmu.ac.th`, code(i), `นักศึกษา ${code(i)}`])).rows[0].id;
    const pid = (await db.query<{ id: string }>("insert into participant (user_id) values ($1) returning id", [uid])).rows[0].id;
    await db.query("insert into enrollment (course_id, participant_id) values ($1, $2)", [courseId, pid]);
  };
  for (let i = AUDIENCE.from; i <= AUDIENCE.to; i++) await enrol(i, trial);
  const half = (CLASS.from + CLASS.to) >> 1;
  for (let i = CLASS.from; i <= CLASS.to; i++) await enrol(i, i <= half ? sec1 : sec2);

  // leaf topic -> metric and range, straight from the template
  const leaves = template.phases.flatMap((p) => p.topics.map((t) => ({ ...t, metric: t.metric as "retry" | "move" })));
  const skillsOf = (topic: string) => (template.mapping as Record<string, string[]>)[topic];
  const rnd = mulberry32(20261222);
  const send = (evt: unknown, at: Date) => ingestEvent(db, SCAM_GAME_ID, evt, new Date(at.getTime() + 1500).toISOString());

  for (let i = CLASS.from; i <= CLASS.to; i++) {
    if (NEVER_PLAYED.has(i)) continue;
    // a spread of strong, middle and weak players so the class view has something to show
    const tier = rnd();
    const base = tier < 0.25 ? 0.78 + rnd() * 0.17 : tier < 0.75 ? 0.5 + rnd() * 0.25 : 0.15 + rnd() * 0.3;
    const ability: Record<string, number> = {};
    for (const s of template.competencies) ability[s.code] = Math.min(0.98, Math.max(0.05, base + (rnd() - 0.5) * 0.4));
    const attempts = 1 + Math.floor(rnd() * 3);
    let day = new Date(Date.UTC(2026, 11, 1 + Math.floor(rnd() * 8), 2 + Math.floor(rnd() * 9), Math.floor(rnd() * 60)));

    for (let k = 0; k < attempts; k++) {
      const ev = { participant: { student_code: code(i) }, activity: SCAM_ACTIVITY, attempt: randomUUID() };
      let t = new Date(day);
      await send({ ...ev, event: "attempt_started", event_id: "start", occurred_at: t.toISOString(), payload: {} }, t);
      for (const l of leaves) {
        const skills = skillsOf(l.code);
        const ab = skills.reduce((s, c) => s + ability[c], 0) / skills.length;
        const perf = Math.min(1, Math.max(0, ab + 0.08 * k + (rnd() - 0.5) * 0.3));
        const value = l.metric === "move"
          ? Math.max(l.min, Math.min(l.max + 2, Math.round(l.min + (1 - perf) * (l.max - l.min) * 1.1 + (rnd() - 0.5))))
          : Math.max(0, Math.min(l.max, Math.round((1 - perf) * l.max * 1.1 + (rnd() - 0.6) * 0.8)));
        t = new Date(t.getTime() + (20 + rnd() * 60) * 1000);
        await send({ ...ev, event: "topic_completed", event_id: `topic-${l.code}`, occurred_at: t.toISOString(), payload: { topic: l.code, value } }, t);
      }
      t = new Date(t.getTime() + 15_000);
      await send({ ...ev, event: "attempt_completed", event_id: "end", occurred_at: t.toISOString(), payload: { duration_sec: Math.round((t.getTime() - day.getTime()) / 1000) } }, t);
      day = new Date(day.getTime() + (2 + rnd() * 4) * 86_400_000);
    }
  }

  // D-48 (P-38): the Anest demo student 679990003 also takes this GE course, so one student has two games.
  // One fixed round, no rnd(), so every other student's numbers stay the same.
  const anestPid = (await db.query<{ id: string }>(
    "select p.id from participant p join app_user u on u.id = p.user_id where u.student_code = '679990003'")).rows[0]?.id;
  if (anestPid) {
    await db.query("insert into enrollment (course_id, participant_id) values ($1, $2)", [sec1, anestPid]);
    const ev = { participant: { student_code: "679990003" }, activity: SCAM_ACTIVITY, attempt: randomUUID() };
    let t = new Date(Date.UTC(2026, 11, 9, 3, 0));
    await send({ ...ev, event: "attempt_started", event_id: "start", occurred_at: t.toISOString(), payload: {} }, t);
    for (const [k, l] of leaves.entries()) {
      t = new Date(t.getTime() + 40_000);
      const value = Math.round(l.min + (l.max - l.min) * [0, 0.5, 0.25, 0.75][k % 4]);
      await send({ ...ev, event: "topic_completed", event_id: `topic-${l.code}`, occurred_at: t.toISOString(), payload: { topic: l.code, value } }, t);
    }
    t = new Date(t.getTime() + 15_000);
    await send({ ...ev, event: "attempt_completed", event_id: "end", occurred_at: t.toISOString(), payload: { duration_sec: 300 } }, t);
  }
}
