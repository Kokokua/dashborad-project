// Sections and the accounts of their instructors (staff), and the result format of a section (its instructors).
// Every write checks who may do it here, not only in the page.
import type { PGlite } from "@electric-sql/pglite";
import type { User } from "./auth";
import { cleanText } from "./form";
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

// ---------------- staff ----------------

export interface CourseInput { id?: number; code: string; name: string; section: string; term: string; gameId: string; instructorIds: number[] }
export interface CourseAdminRow { id: number; code: string; name: string; section: string; term: string; game_id: string; game_name: string; students: number; outcomes: number; instructors: number[] }
export interface Instructor { id: number; display_name: string; cmu_account: string; can_edit_framework: boolean }

export const allCourses = async (db: Q) =>
  (await db.query<CourseAdminRow>(
    `select c.id, c.code, c.name, c.section, c.term, c.game_id, g.name as game_name,
            (select count(*)::int from enrollment e where e.course_id = c.id) as students,
            (select count(*)::int from learning_outcome lo where lo.course_id = c.id) as outcomes,
            array(select ci.user_id from course_instructor ci where ci.course_id = c.id order by ci.user_id) as instructors
     from course c join game g on g.id = c.game_id order by c.code, c.term desc, c.section`)).rows;

export const instructors = async (db: Q) =>
  (await db.query<Instructor>("select id, display_name, cmu_account, can_edit_framework from app_user where role = 'instructor' order by id")).rows;

const STAFF_ONLY = "เฉพาะเจ้าหน้าที่ทำได้";

/** Creates a section, or changes one. Returns an error message, or null when saved. Run inside a transaction. */
export async function saveCourse(db: Q, user: Pick<User, "role">, c: CourseInput): Promise<string | null> {
  if (user.role !== "admin") return STAFF_ONLY;
  const [code, name, section, term] = [c.code, c.name, c.section, c.term].map((v) => cleanText(v).replace(/\s+/g, " "));
  if (!code || code.length > 20 || !name || name.length > 120 || !section || section.length > 20) return "ใส่รหัสวิชา ชื่อวิชา และ section ให้ครบ";
  if (!/^[1-3]\/\d{4}$/.test(term)) return "ภาคเรียนต้องเป็นแบบ 2/2569";
  if (!(await db.query("select 1 from game g where g.id = $1 and exists (select 1 from topic t where t.game_id = g.id)", [c.gameId])).rows.length) return "เลือกเกมที่มีเกณฑ์แล้ว";
  const ids = [...new Set(c.instructorIds)];
  const known = (await db.query<{ n: number }>("select count(*)::int as n from app_user where role = 'instructor' and id = any($1::int[])", [ids])).rows[0].n;
  if (known !== ids.length) return "มีผู้สอนที่ไม่อยู่ในระบบ";
  if ((await db.query("select 1 from course where code = $1 and section = $2 and term = $3 and id <> $4", [code, section, term, c.id ?? 0])).rows.length) return `มี ${code} sec ${section} ภาค ${term} อยู่แล้ว`;

  let id = c.id;
  if (id) {
    const old = (await db.query<{ game_id: string }>("select game_id from course where id = $1", [id])).rows[0];
    if (!old) return "ไม่พบรายวิชานี้";
    // confirmed outcomes point at the topics of the old game
    if (old.game_id !== c.gameId && (await db.query("select 1 from learning_outcome where course_id = $1", [id])).rows.length) return "section นี้ยืนยัน LO ไว้แล้ว ให้อาจารย์เอา LO ออกก่อนจึงเปลี่ยนเกมได้";
    await db.query("update course set code = $2, name = $3, section = $4, term = $5, game_id = $6 where id = $1", [id, code, name, section, term, c.gameId]);
    await db.query("delete from course_instructor where course_id = $1", [id]);
  } else {
    id = (await db.query<{ id: number }>("insert into course (code, name, section, term, game_id) values ($1, $2, $3, $4, $5) returning id", [code, name, section, term, c.gameId])).rows[0].id;
  }
  await db.query("insert into course_instructor (course_id, user_id) select $1, unnest($2::int[])", [id, ids]);
  return null;
}

/** A new instructor account. The demo keeps fictitious people only, so the e-mail must be a mock one. */
export async function addInstructor(db: Q, user: Pick<User, "role">, i: { name: string; email: string }): Promise<string | null> {
  if (user.role !== "admin") return STAFF_ONLY;
  const name = cleanText(i.name).replace(/\s+/g, " "), email = cleanText(i.email).toLowerCase();
  if (!name || name.length > 100) return "ใส่ชื่อผู้สอน 1–100 ตัวอักษร";
  if (!/^[a-z0-9._-]{1,60}@mock\.cmu\.ac\.th$/.test(email)) return "เดโมใช้อีเมลสมมติ ลงท้ายด้วย @mock.cmu.ac.th";
  const made = await db.query("insert into app_user (cmu_account, display_name, role) values ($1, $2, 'instructor') on conflict do nothing returning id", [email, name]);
  return made.rows.length ? null : "มีบัญชีอีเมลนี้อยู่แล้ว";
}

/** Gives or takes the right to edit criteria and confirm outcomes. */
export async function setEditRight(db: Q, user: Pick<User, "role">, o: { instructorId: number; on: boolean }): Promise<string | null> {
  if (user.role !== "admin") return STAFF_ONLY;
  const done = await db.query("update app_user set can_edit_framework = $2 where id = $1 and role = 'instructor' returning id", [o.instructorId, o.on]);
  return done.rows.length ? null : "ไม่พบผู้สอนคนนี้";
}
