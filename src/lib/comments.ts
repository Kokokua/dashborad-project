// One-way comments from an instructor to one learner in one course. The learner reads them and cannot reply.
import type { PGlite } from "@electric-sql/pglite";
import { cleanText } from "./form";

type Q = Pick<PGlite, "query">;

export const MAX_COMMENT = 1000;
export interface Comment { id: number; body: string; created_at: string; read_at: string | null; author_id: number; author: string }

/** Saved only when the author teaches the course and the learner is in it. Returns an error message, or null when saved. */
export async function addComment(db: Q, c: { userId: number; courseId: number; participantId: string; body: string }): Promise<string | null> {
  const body = cleanText(c.body);
  if (!body || body.length > MAX_COMMENT) return `ความเห็นต้องมี 1–${MAX_COMMENT} ตัวอักษร`;
  const saved = await db.query(
    `insert into comment (course_id, participant_id, author_id, body)
     select ci.course_id, e.participant_id, ci.user_id, $4
     from course_instructor ci join enrollment e on e.course_id = ci.course_id
     where ci.course_id = $1 and e.participant_id = $2 and ci.user_id = $3 returning id`,
    [c.courseId, c.participantId, c.userId, body]);
  return saved.rows.length ? null : "ส่งได้เฉพาะนักศึกษาในรายวิชาที่คุณสอน";
}

/** Only the author can remove a comment. */
export async function deleteComment(db: Q, c: { userId: number; commentId: number }) {
  await db.query("delete from comment where id = $1 and author_id = $2", [c.commentId, c.userId]);
}

/** Only the learner it was written to can mark it as read; the first time counts. */
export async function markRead(db: Q, c: { userId: number; commentId: number }) {
  await db.query(
    "update comment set read_at = now() where id = $1 and read_at is null and participant_id = (select id from participant where user_id = $2)",
    [c.commentId, c.userId]);
}

/** New comments of one learner, counted per course: shown on the course tabs. */
export const unreadComments = async (db: Q, participantId: string) =>
  new Map((await db.query<{ course_id: number; n: number }>(
    "select course_id, count(*)::int as n from comment where participant_id = $1 and read_at is null group by course_id", [participantId]))
    .rows.map((r) => [r.course_id, r.n]));

export interface LastComment { participant_id: string; created_at: string; read_at: string | null }

/** The newest comment to each learner of one course. */
export const latestComments = async (db: Q, courseId: number) =>
  new Map((await db.query<LastComment>(
    "select distinct on (participant_id) participant_id, created_at, read_at from comment where course_id = $1 order by participant_id, created_at desc, id desc", [courseId]))
    .rows.map((r) => [r.participant_id, r]));

/** What happened after the comment, so an instructor sees who is still waiting for help. */
export const afterComment = (c: Pick<LastComment, "created_at" | "read_at">, lastPlayed: string | null) =>
  lastPlayed && new Date(lastPlayed) > new Date(c.created_at) ? "เล่นอีกรอบแล้ว" : c.read_at ? "อ่านแล้ว" : "ยังไม่อ่าน";

/** Newest first. The caller has already checked that the viewer is this learner or teaches this course. */
export const commentsFor = async (db: Q, participantId: string, courseId: number) =>
  (await db.query<Comment>(
    `select c.id, c.body, c.created_at, c.read_at, c.author_id, u.display_name as author from comment c join app_user u on u.id = c.author_id
     where c.participant_id = $1 and c.course_id = $2 order by c.created_at desc, c.id desc`, [participantId, courseId])).rows;
