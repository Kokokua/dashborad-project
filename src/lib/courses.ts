// Settings of one section. Every write checks who may do it here, not only in the page.
import type { PGlite } from "@electric-sql/pglite";
import { RESULT_FORMATS, type ResultFormat } from "./scoring";

type Q = Pick<PGlite, "query">;

/** Any instructor of the section may choose the format: it changes how a result is shown, never a score. */
export async function setResultFormat(db: Q, o: { userId: number; courseId: number; format: string; passMark: number }): Promise<string | null> {
  if (!RESULT_FORMATS.includes(o.format as ResultFormat)) return "เลือกรูปแบบผล 1 แบบ";
  if (!Number.isInteger(o.passMark) || o.passMark < 1 || o.passMark > 100) return "เส้นผ่านต้องเป็นจำนวนเต็ม 1–100";
  const done = await db.query(
    `update course set result_format = $3, pass_mark = $4 where id = $2 and exists
       (select 1 from course_instructor ci join app_user u on u.id = ci.user_id where ci.course_id = $2 and u.id = $1 and u.role = 'instructor') returning id`,
    [o.userId, o.courseId, o.format, o.passMark]);
  return done.rows.length ? null : "คุณไม่ได้สอนรายวิชานี้";
}
