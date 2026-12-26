// Learning outcomes of a course. The game team proposes drafts in the game template; a draft never counts
// until an instructor of the course confirms it. Every write checks the right to edit here, not only in the page.
import type { PGlite } from "@electric-sql/pglite";
import { cleanText } from "./form";
import { outcomeScore } from "./scoring";
import { LATEST_IN_COURSE } from "./sql";

type Q = Pick<PGlite, "query">;

export interface Draft { id: number; name: string; topic_ids: number[] }
export interface Outcome extends Draft { from_game: boolean; pass_mark: number }
export interface OutcomeResult { participant_id: string; student_code: string; score: number }

export const PASS_MARK = 60;
export interface OutcomeTopic { id: number; name: string; phase_id: number }

const TOPIC_IDS = "array(select ot.topic_id from outcome_topic ot join topic t on t.id = ot.topic_id where ot.outcome_id = lo.id order by t.sort) as topic_ids";

/** The outcomes that count in this course. */
export const confirmedOutcomes = async (db: Q, courseId: number) =>
  (await db.query<Outcome>(
    `select lo.id, lo.name, lo.from_id is not null as from_game, lo.pass_mark, ${TOPIC_IDS}
     from learning_outcome lo where lo.course_id = $1 order by lo.sort, lo.id`, [courseId])).rows;

/** Score of every student who has finished a round, for each outcome, lowest first (latest round, same rule as the student's page). */
export async function outcomeResults(db: Q, courseId: number, outcomes: Draft[]): Promise<Map<number, OutcomeResult[]>> {
  const rows = (await db.query<{ participant_id: string; student_code: string; topic_id: number; score: number | null }>(
    `with ${LATEST_IN_COURSE}
     select l.participant_id, u.student_code, tr.topic_id, tr.score::float8 as score
     from latest l join topic_result tr on tr.attempt_id = l.attempt_id
     join participant p on p.id = l.participant_id join app_user u on u.id = p.user_id`, [courseId])).rows;
  const students = new Map<string, { code: string; scores: Map<number, number | null> }>();
  for (const r of rows) {
    if (!students.has(r.participant_id)) students.set(r.participant_id, { code: r.student_code, scores: new Map() });
    students.get(r.participant_id)!.scores.set(r.topic_id, r.score);
  }
  return new Map(outcomes.map((o) => [o.id, [...students].flatMap(([participant_id, s]) => {
    const score = outcomeScore(o.topic_ids, s.scores);
    return score == null ? [] : [{ participant_id, student_code: s.code, score }];
  }).sort((a, b) => a.score - b.score)]));
}

/** Proposals of the game team that this course has not confirmed yet. */
export const draftOutcomes = async (db: Q, courseId: number) =>
  (await db.query<Draft>(
    `select lo.id, lo.name, ${TOPIC_IDS} from learning_outcome lo
     where lo.course_id is null and lo.game_id = (select game_id from course where id = $1)
       and not exists (select 1 from learning_outcome c where c.course_id = $1 and c.from_id = lo.id)
     order by lo.sort, lo.id`, [courseId])).rows;

/** Topics an outcome can use: top level only, so a topic and its sub-topics are never counted twice. */
export const outcomeTopics = async (db: Q, courseId: number) =>
  (await db.query<OutcomeTopic>(
    "select id, name, phase_id from topic where parent_id is null and game_id = (select game_id from course where id = $1) order by sort",
    [courseId])).rows;

/** The game of the course, or undefined when this user may not edit its outcomes. */
async function editableGame(db: Q, userId: number, courseId: number) {
  return (await db.query<{ game_id: string }>(
    `select c.game_id from course c join course_instructor ci on ci.course_id = c.id join app_user u on u.id = ci.user_id
     where c.id = $1 and u.id = $2 and u.role = 'instructor' and u.can_edit_framework`, [courseId, userId])).rows[0]?.game_id;
}

const DENIED = "บัญชีนี้แก้ learning outcome ของรายวิชานี้ไม่ได้";

export interface SaveOutcome { userId: number; courseId: number; name: string; topicIds: number[]; draftId?: number; outcomeId?: number; passMark?: number }

/** Confirms a draft, adds a new outcome, or changes one. Returns an error message, or null when saved.
 *  Run inside a transaction and roll it back when a message comes back. */
export async function saveOutcome(db: Q, o: SaveOutcome): Promise<string | null> {
  const gameId = await editableGame(db, o.userId, o.courseId);
  if (!gameId) return DENIED;
  const name = cleanText(o.name).replace(/\s+/g, " ");
  if (!name || name.length > 300) return "ข้อความ learning outcome ต้องมี 1–300 ตัวอักษร";
  const passMark = o.passMark ?? PASS_MARK;
  if (!Number.isInteger(passMark) || passMark < 1 || passMark > 100) return "เส้นผ่านต้องเป็นจำนวนเต็ม 1–100";
  const topicIds = [...new Set(o.topicIds)];
  if (!topicIds.length) return "เลือกหัวข้อในเกมอย่างน้อย 1 หัวข้อ";
  const known = (await db.query<{ n: number }>(
    "select count(*)::int as n from topic where game_id = $1 and parent_id is null and id = any($2::int[])", [gameId, topicIds])).rows[0].n;
  if (known !== topicIds.length) return "มีหัวข้อที่ไม่ได้อยู่ในเกมของรายวิชานี้";

  let id: number | undefined;
  if (o.outcomeId) {
    id = (await db.query<{ id: number }>(
      "update learning_outcome set name = $3, confirmed_by = $4, confirmed_at = now(), pass_mark = coalesce($5, pass_mark) where id = $1 and course_id = $2 returning id",
      [o.outcomeId, o.courseId, name, o.userId, o.passMark ?? null])).rows[0]?.id;
    if (!id) return "ไม่พบ learning outcome นี้ในรายวิชา";
    await db.query("delete from outcome_topic where outcome_id = $1", [id]);
  } else {
    if (o.draftId && !(await db.query("select 1 from learning_outcome where id = $1 and course_id is null and game_id = $2", [o.draftId, gameId])).rows.length) {
      return "ไม่พบร่างนี้";
    }
    id = (await db.query<{ id: number }>(
      `insert into learning_outcome (game_id, course_id, from_id, name, sort, confirmed_by, confirmed_at, pass_mark)
       values ($1, $2, $3, $4, (select coalesce(max(sort), -1) + 1 from learning_outcome where course_id = $2), $5, now(), $6)
       on conflict (course_id, from_id) do nothing returning id`,
      [gameId, o.courseId, o.draftId ?? null, name, o.userId, passMark])).rows[0]?.id;
    if (!id) return "ร่างนี้ยืนยันไปแล้ว";
  }
  await db.query("insert into outcome_topic (outcome_id, topic_id) select $1, unnest($2::int[])", [id, topicIds]);
  return null;
}

/** Removes an outcome from the course. If it came from the game team, its draft shows up again. */
export async function deleteOutcome(db: Q, o: { userId: number; courseId: number; outcomeId: number }): Promise<string | null> {
  if (!(await editableGame(db, o.userId, o.courseId))) return DENIED;
  await db.query("delete from learning_outcome where id = $1 and course_id = $2", [o.outcomeId, o.courseId]);
  return null;
}

/** Copies the confirmed outcomes of another section of the same game; the ones already there (same draft or same text) are skipped.
 *  Run inside a transaction and roll it back when a message comes back. */
export async function copyOutcomes(db: Q, o: { userId: number; fromCourseId: number; toCourseId: number }): Promise<string | null> {
  const [from, to] = [await editableGame(db, o.userId, o.fromCourseId), await editableGame(db, o.userId, o.toCourseId)];
  if (!from || !to) return DENIED;
  if (from !== to) return "คัดลอกได้เฉพาะ section ที่ใช้เกมเดียวกัน";
  const source = (await db.query<{ id: number; name: string; from_id: number | null; pass_mark: number }>(
    `select id, name, from_id, pass_mark from learning_outcome s where course_id = $1 and not exists
       (select 1 from learning_outcome t where t.course_id = $2 and (t.from_id = s.from_id or t.name = s.name)) order by sort, id`,
    [o.fromCourseId, o.toCourseId])).rows;
  for (const s of source) {
    const topics = (await db.query<{ topic_id: number }>("select topic_id from outcome_topic where outcome_id = $1", [s.id])).rows;
    const err = await saveOutcome(db, { userId: o.userId, courseId: o.toCourseId, name: s.name, topicIds: topics.map((t) => t.topic_id), draftId: s.from_id ?? undefined, passMark: s.pass_mark });
    if (err) return err;
  }
  return null;
}
