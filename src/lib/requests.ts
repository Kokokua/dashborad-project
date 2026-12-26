// Requests from an instructor to staff: one message, a status, and at most one answer.
import type { PGlite } from "@electric-sql/pglite";
import type { User } from "./auth";
import { cleanText } from "./form";

type Q = Pick<PGlite, "query">;
type Who = Pick<User, "id" | "role">;

export const MAX_REQUEST = 1000;
export const STATUSES = ["waiting", "doing", "done"] as const;
export type Status = (typeof STATUSES)[number];
export interface StaffRequest { id: number; body: string; status: Status; answer: string | null; created_at: string; updated_at: string | null; who: string; course: string | null; handled_by: string | null }

/** Only an instructor asks; a section may be named, and then it must be one they teach. */
export async function createRequest(db: Q, user: Who, r: { body: string; courseId?: number }): Promise<string | null> {
  if (user.role !== "instructor") return "เฉพาะผู้สอนส่งคำขอได้";
  const body = cleanText(r.body);
  if (!body || body.length > MAX_REQUEST) return `คำขอต้องมี 1–${MAX_REQUEST} ตัวอักษร`;
  if (r.courseId && !(await db.query("select 1 from course_instructor where course_id = $1 and user_id = $2", [r.courseId, user.id])).rows.length) return "คุณไม่ได้สอน section นี้";
  await db.query("insert into staff_request (user_id, course_id, body) values ($1, $2, $3)", [user.id, r.courseId ?? null, body]);
  return null;
}

/** Staff see every request, an instructor their own. Open ones first, then newest. */
export const requestsFor = async (db: Q, user: Who) =>
  (await db.query<StaffRequest>(
    `select r.id, r.body, r.status, r.answer, r.created_at, r.updated_at, u.display_name as who, c.code || ' sec ' || c.section as course, h.display_name as handled_by
     from staff_request r join app_user u on u.id = r.user_id left join course c on c.id = r.course_id left join app_user h on h.id = r.handled_by
     where $2 = 'admin' or ($2 = 'instructor' and r.user_id = $1) order by r.status = 'done', r.created_at desc, r.id desc limit 200`, [user.id, user.role])).rows;

export async function answerRequest(db: Q, user: Who, r: { id: number; status: string; answer: string }): Promise<string | null> {
  if (user.role !== "admin") return "เฉพาะเจ้าหน้าที่ตอบคำขอได้";
  if (!STATUSES.includes(r.status as Status)) return "เลือกสถานะ 1 แบบ";
  const answer = cleanText(r.answer);
  if (answer.length > MAX_REQUEST) return `คำตอบยาวได้ไม่เกิน ${MAX_REQUEST} ตัวอักษร`;
  const done = await db.query("update staff_request set status = $2, answer = $3, handled_by = $4, updated_at = now() where id = $1 returning id", [r.id, r.status, answer || null, user.id]);
  return done.rows.length ? null : "ไม่พบคำขอนี้";
}

export const openRequests = async (db: Q) =>
  (await db.query<{ n: number }>("select count(*)::int as n from staff_request where status <> 'done'")).rows[0].n;
