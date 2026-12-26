// The student list of one section. Its instructors and staff may change it; play history is never deleted here.
import type { PGlite } from "@electric-sql/pglite";
import type { User } from "./auth";
import { cleanText } from "./form";

type Q = Pick<PGlite, "query">;
type Editor = Pick<User, "id" | "role">;

export const MAX_ROSTER_LINES = 500;
export interface RosterLine { code: string; name: string }
/** No pseudonym here: next to a student code it would tell staff whose rounds they see on the monitoring page. */
export interface RosterRow { student_code: string; display_name: string }
export interface RosterCourse { id: number; code: string; name: string; section: string; term: string; game_name: string }

// The demo holds fictitious people only, so a real student code is refused before it is stored.
const CODE = /^67999\d{4}$/;

/** One student per line: code, then an optional name after a comma or tab. A heading line is skipped. All lines must be right. */
export function parseRoster(text: string): { students: RosterLine[]; errors: string[] } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).map((l) => cleanText(l));
  const students = new Map<string, RosterLine>(), errors: string[] = [];
  let first = true;
  for (const [i, line] of lines.entries()) {
    if (!line) continue;
    const [code, ...rest] = line.split(/[,\t;]/).map((x) => x.trim().replace(/^"(.*)"$/, "$1").trim());
    const heading = first && !/\d/.test(code);
    first = false;
    if (heading) continue;
    const name = rest.find(Boolean) ?? "";
    if (!CODE.test(code)) errors.push(`บรรทัด ${i + 1}: ไม่ใช่รหัสสมมติ 67999xxxx`); // never repeat the text: it could be a real code, and errors travel in the URL
    else if (name.length > 100) errors.push(`บรรทัด ${i + 1}: ชื่อยาวเกิน 100 ตัวอักษร`);
    else if (/\d{6}/.test(name)) errors.push(`บรรทัด ${i + 1}: ช่องชื่อมีตัวเลขยาว ใส่เฉพาะชื่อสมมติ`);
    else if (!students.has(code)) students.set(code, { code, name });
  }
  if (!students.size && !errors.length) errors.push("ยังไม่มีรหัสนักศึกษา");
  if (students.size > MAX_ROSTER_LINES) errors.push(`ใส่ได้ครั้งละไม่เกิน ${MAX_ROSTER_LINES} คน`);
  return { students: [...students.values()], errors };
}

/** Staff see every section, an instructor the ones they teach. */
export const rosterCourses = async (db: Q, user: Editor) =>
  (await db.query<RosterCourse>(
    `select c.id, c.code, c.name, c.section, c.term, g.name as game_name from course c join game g on g.id = c.game_id
     where $2 = 'admin' or ($2 = 'instructor' and exists (select 1 from course_instructor ci where ci.course_id = c.id and ci.user_id = $1))
     order by c.id`, [user.id, user.role])).rows;

const DENIED = "บัญชีนี้แก้รายชื่อของ section นี้ไม่ได้";
const mayEdit = async (db: Q, user: Editor, courseId: number) => (await rosterCourses(db, user)).some((c) => c.id === courseId);

export const roster = async (db: Q, courseId: number) =>
  (await db.query<RosterRow>(
    `select u.student_code, u.display_name from enrollment e
     join participant p on p.id = e.participant_id join app_user u on u.id = p.user_id where e.course_id = $1 order by u.student_code`, [courseId])).rows;

/** Adds every student in the text, creating the account when it is new. Nothing is saved if one line is wrong. Run inside a transaction. */
export async function addStudents(db: Q, o: { user: Editor; courseId: number; text: string }): Promise<{ error: string } | { added: number; already: number }> {
  if (!(await mayEdit(db, o.user, o.courseId))) return { error: DENIED };
  const { students, errors } = parseRoster(o.text);
  if (errors.length) return { error: errors.slice(0, 3).join(" · ") + (errors.length > 3 ? ` · และอีก ${errors.length - 3} บรรทัด` : "") };
  let added = 0;
  for (const s of students) {
    await db.query(
      `insert into app_user (cmu_account, student_code, display_name, role) values ($1, $2, $3, 'student') on conflict do nothing`,
      [`${s.code}@mock.cmu.ac.th`, s.code, s.name || `นักศึกษา ${s.code}`]);
    await db.query("insert into participant (user_id) select id from app_user where student_code = $1 and role = 'student' on conflict do nothing", [s.code]);
    added += (await db.query(
      `insert into enrollment (course_id, participant_id) select $1, p.id from participant p join app_user u on u.id = p.user_id where u.student_code = $2
       on conflict do nothing returning participant_id`, [o.courseId, s.code])).rows.length;
  }
  return { added, already: students.length - added };
}

/** Takes a student out of the section. Rounds and comments stay, so adding the student again brings everything back. */
export async function withdrawStudent(db: Q, o: { user: Editor; courseId: number; studentCode: string }): Promise<string | null> {
  if (!(await mayEdit(db, o.user, o.courseId))) return DENIED;
  const gone = await db.query(
    `delete from enrollment where course_id = $1 and participant_id = (select p.id from participant p join app_user u on u.id = p.user_id where u.student_code = $2)
     returning course_id`, [o.courseId, cleanText(o.studentCode)]);
  return gone.rows.length ? null : "ไม่พบนักศึกษาคนนี้ใน section";
}
