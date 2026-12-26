// One-way comments from an instructor to one learner in one course. The learner reads them and cannot reply.
import type { PGlite } from "@electric-sql/pglite";
import { cleanText } from "./form";

type Q = Pick<PGlite, "query">;

export const MAX_COMMENT = 1000;
export interface Comment { id: number; body: string; created_at: string; author_id: number; author: string }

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

/** Newest first. The caller has already checked that the viewer is this learner or teaches this course. */
export const commentsFor = async (db: Q, participantId: string, courseId: number) =>
  (await db.query<Comment>(
    `select c.id, c.body, c.created_at, c.author_id, u.display_name as author from comment c join app_user u on u.id = c.author_id
     where c.participant_id = $1 and c.course_id = $2 order by c.created_at desc, c.id desc`, [participantId, courseId])).rows;
