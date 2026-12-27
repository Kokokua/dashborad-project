// Scoring criteria of a game: who may see and edit them, saving with a reason, and the history of changes.
// Every read inside saveCriteria goes through the transaction it is given.
import type { PGlite } from "@electric-sql/pglite";
import type { User } from "./auth";
import { cleanText } from "./form";
import { validateFrameworkForm } from "./framework-validation";
import { rescoreGame } from "./ingest";

type Q = Pick<PGlite, "query">;

export const MAX_REASON = 300;
const TARGET = "เป้าหมาย "; // a skill's target moves no score
export interface CriteriaTopic { id: number; phase_id: number; parent_id: number | null; code: string; name: string; metric: string | null; min: number | null; max: number | null; weight: number }
export interface Change { what: string; from: string; to: string }
export interface CriteriaChange { id: number; reason: string; changes: Change[]; changed_at: string; who: string; role: string }

/** Staff see every game that has criteria; an instructor sees the games of the courses they teach, in course order. */
export const criteriaGames = async (db: Q, user: Pick<User, "id" | "role">) =>
  (await db.query<{ id: string; name: string }>(
    user.role === "admin"
      ? "select g.id, g.name from game g where exists (select 1 from topic t where t.game_id = g.id) order by g.name"
      : `select g.id, g.name from game g join course c on c.game_id = g.id join course_instructor ci on ci.course_id = c.id
         where ci.user_id = $1 group by g.id, g.name order by min(c.id)`, user.role === "admin" ? [] : [user.id])).rows;

/** Staff may always edit; an instructor needs the right that staff give. */
export const mayEditCriteria = (user: Pick<User, "role" | "can_edit_framework">) =>
  user.role === "admin" || (user.role === "instructor" && user.can_edit_framework);

export const criteriaTopics = async (db: Q, gameId: string) =>
  (await db.query<CriteriaTopic>(
    `select id, phase_id, parent_id, code, name, metric, min_value::float8 as min, max_value::float8 as max, weight::float8 as weight
     from topic where game_id = $1 order by sort`, [gameId])).rows;

export const criteriaMapping = async (db: Q, gameId: string) =>
  (await db.query<{ topic_id: number; competency_id: number; weight: number }>(
    `select tc.topic_id, tc.competency_id, tc.weight::float8 as weight
     from topic_competency tc join topic t on t.id = tc.topic_id where t.game_id = $1`, [gameId])).rows;

/** Saves the form, recalculates every completed round and writes one history row. Returns an error message, or null when saved.
 *  Run inside a transaction. */
export async function saveCriteria(db: Q, o: { user: User; gameId: string; form: FormData; reason: string }): Promise<string | null> {
  if (!mayEditCriteria(o.user) || !(await criteriaGames(db, o.user)).some((g) => g.id === o.gameId)) return "บัญชีนี้แก้เกณฑ์ของเกมนี้ไม่ได้";
  const reason = cleanText(o.reason);
  if (!reason || reason.length > MAX_REASON) return `ใส่เหตุผลที่แก้ 1–${MAX_REASON} ตัวอักษร`;

  await db.query("select 1 from game where id = $1 for no key update", [o.gameId]); // one change at a time, and no round is scored meanwhile
  // the form carries every value of the page, so an old page would put back what somebody else has just changed
  const [last] = await criteriaHistory(db, o.gameId, 1);
  if (String(last?.id ?? 0) !== o.form.get("version")) return `${last?.who ?? "มีคน"} แก้เกณฑ์ของเกมนี้ไปแล้วหลังจากคุณเปิดหน้า ดูประวัติด้านล่าง แล้วแก้อีกครั้ง`;
  const topics = await criteriaTopics(db, o.gameId), mapping = await criteriaMapping(db, o.gameId);
  const skills = (await db.query<{ id: number; name: string; target: number }>(
    "select id, name, target_score::float8 as target from competency where game_id = $1 order by sort", [o.gameId])).rows;
  const v = validateFrameworkForm(o.form, topics, skills);
  if (!v.ok) return v.errors.slice(0, 3).join(" · ");

  // sub-topics of different topics can share a name, so the parent is part of it
  const nameOf = new Map(topics.map((t) => [t.id, t.parent_id == null ? t.name : `${topics.find((p) => p.id === t.parent_id)?.name} › ${t.name}`]));
  const changes: Change[] = [];
  const note = (what: string, from: number | null | undefined, to: number | null | undefined, unit = "") => {
    if ((from ?? null) !== (to ?? null)) changes.push({ what, from: from == null ? "–" : `${from}${unit}`, to: to == null ? "–" : `${to}${unit}` });
  };
  for (const s of v.targets) note(`${TARGET}${skills.find((x) => x.id === s.id)!.name}`, skills.find((x) => x.id === s.id)!.target, s.target);
  const pct = (list: { topic: number; skill: number; weight: number }[]) => new Map(list.map((m) => [`${m.topic}:${m.skill}`, Math.round(m.weight * 100)]));
  const before = pct(mapping.map((m) => ({ topic: m.topic_id, skill: m.competency_id, weight: m.weight })));
  const after = pct(v.mappings.map((m) => ({ topic: m.topicId, skill: m.competencyId, weight: m.weight })));
  for (const t of v.topicUpdates) {
    const old = topics.find((x) => x.id === t.id)!, name = nameOf.get(t.id);
    note(`${name} · min`, old.min, t.min); note(`${name} · max`, old.max, t.max); note(`${name} · น้ำหนัก`, old.weight, t.weight);
    for (const s of skills) note(`${name} → ${s.name}`, before.get(`${t.id}:${s.id}`), after.get(`${t.id}:${s.id}`), "%");
  }
  if (!changes.length) return "ไม่มีค่าไหนเปลี่ยนจากเดิม";

  for (const s of v.targets) await db.query("update competency set target_score = $2 where id = $1", [s.id, s.target]);
  for (const t of v.topicUpdates) {
    await db.query("update topic set weight = $2, min_value = $3, max_value = $4 where id = $1", [t.id, t.weight, t.min, t.max]);
    await db.query("delete from topic_competency where topic_id = $1", [t.id]);
  }
  for (const m of v.mappings) await db.query("insert into topic_competency (topic_id, competency_id, weight) values ($1, $2, $3)", [m.topicId, m.competencyId, m.weight]);
  await db.query("insert into criteria_change (game_id, user_id, reason, changes, changed_at) values ($1, $2, $3, $4, clock_timestamp())", [o.gameId, o.user.id, reason, JSON.stringify(changes)]);
  await rescoreGame(db, o.gameId);
  return null;
}

export const criteriaHistory = async (db: Q, gameId: string, limit = 20) =>
  (await db.query<CriteriaChange>(
    `select h.id, h.reason, h.changes, h.changed_at, u.display_name as who, u.role
     from criteria_change h join app_user u on u.id = h.user_id where h.game_id = $1 order by h.changed_at desc, h.id desc limit $2`, [gameId, limit])).rows;

const NEWS_DAYS = 14;
const ROUNDS = {
  attempt: "a.id = $2::uuid", participant: "a.participant_id = $2::uuid",
  course: "a.participant_id in (select participant_id from enrollment where course_id = $2::int)",
};
/** The last change of the past 14 days that calculated these rounds again: one round, one learner's, or one section's.
 *  Compared with the time the server received the round, not the clock of the game: nobody saw an old score of a round that came later. */
export const recentRescore = async (db: Q, gameId: string, of: keyof typeof ROUNDS, id: string | number) =>
  (await db.query<CriteriaChange>(
    `select h.id, h.reason, h.changes, h.changed_at, u.display_name as who, u.role
     from criteria_change h join app_user u on u.id = h.user_id
     where h.game_id = $1 and h.changed_at > now() - interval '${NEWS_DAYS} days'
       and exists (select 1 from jsonb_array_elements(h.changes) c where c->>'what' not like '${TARGET}%')
       and exists (select 1 from event e join attempt a on a.id = e.attempt_id join activity ac on ac.id = a.activity_id
                   join attempt_result r on r.attempt_id = a.id
                   where ac.game_id = h.game_id and e.type = 'attempt_completed' and e.received_at < h.changed_at and ${ROUNDS[of]})
     order by h.changed_at desc, h.id desc limit 1`, [gameId, id])).rows[0];
