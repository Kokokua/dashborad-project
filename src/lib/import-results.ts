// Results of a game that cannot send events: one CSV line per finished round, scored with the same rules as the Event API.
// Columns: student_code, completed_at, then one column per topic code with the number of wrong attempts or moves.
import { createHash } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import type { User } from "./auth";
import { MAX_FUTURE_MS, loadFramework, scoreAttempts } from "./ingest";

type Q = Pick<PGlite, "query">;

export const MAX_ROUNDS = 200;
export interface CsvRound { line: number; student: string; at: string; values: { topic: string; value: number }[] }
export type ImportOutcome = { ok: false; errors: string[] } | { ok: true; dryRun: boolean; rounds: number; students: number; already: number; missing: number };

/** Splits CSV text into cells: quotes, doubled quotes and both line endings. A heading with tabs means text pasted from a spreadsheet. */
export function csvCells(text: string): string[][] {
  const src = text.replace(/^﻿/, ""), sep = src.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const endCell = () => { rows.at(-1)!.push(cell.trim()); cell = ""; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) endCell();
    else if (c === "\n") { endCell(); rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  endCell();
  return rows;
}

/** "2026-12-27" or "2026-12-27 14:30" in Thai time -> ISO, or null when it is not a real date. */
export function thaiTime(s: string): string | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?$/);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] ?? "12", m[5] ?? "00"].map(Number);
  if (y < 2000) return null; // Date.UTC reads the years 0-99 as 1900-1999
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || h > 23 || mi > 59) return null; // 2026-02-30 would silently become March
  return new Date(t.getTime() - 7 * 3600_000).toISOString();
}

/** Checks the whole file against the topics of the game. Every problem names its line. */
export function parseResults(text: string, topics: Set<string>, now = Date.now()): { rounds: CsvRound[]; errors: string[] } {
  const errors: string[] = [], rounds: CsvRound[] = [], seen = new Set<string>();
  const [head, ...lines] = csvCells(text.replaceAll("\u0000", ""));
  const names = head.map((h) => h.trim());
  if (names[0] !== "student_code" || names[1] !== "completed_at") return { rounds, errors: ["บรรทัดแรกต้องขึ้นต้นด้วย student_code,completed_at ตามไฟล์ตัวอย่าง"] };
  const cols = names.slice(2);
  const unknown = cols.filter((c) => !topics.has(c));
  if (unknown.length) errors.push(`ไม่มีหัวข้อนี้ในเกม: ${unknown.slice(0, 5).map((c) => c.slice(0, 40) || "(ช่องว่าง)").join(", ")}`);
  if (new Set(cols).size !== cols.length) errors.push("มีคอลัมน์หัวข้อซ้ำกัน");
  if (!cols.length) errors.push("ต้องมีคอลัมน์หัวข้ออย่างน้อย 1 คอลัมน์");
  for (const [i, cells] of lines.entries()) {
    if (cells.every((c) => !c)) continue;
    const line = i + 2, at = thaiTime(cells[1] ?? "");
    if (!/^\d{1,20}$/.test(cells[0])) { errors.push(`บรรทัด ${line}: รหัสนักศึกษาไม่ถูกต้อง`); continue; }
    if (!at) { errors.push(`บรรทัด ${line}: วันที่ต้องเป็นแบบ 2026-12-27 หรือ 2026-12-27 14:30`); continue; }
    if (Date.parse(at) > now + MAX_FUTURE_MS) { errors.push(`บรรทัด ${line}: วันที่อยู่ในอนาคต`); continue; }
    if (cells.length > names.length) { errors.push(`บรรทัด ${line}: มีช่องเกินจำนวนคอลัมน์`); continue; }
    const values = cols.flatMap((topic, k) => {
      const v = cells[k + 2] ?? "";
      if (v === "") return []; // not reported: counts as 0 points, as in the Event API
      if (!/^\d{1,9}(\.\d{1,6})?$/.test(v)) { errors.push(`บรรทัด ${line}: ${topic} ต้องเป็นจำนวนครั้งตั้งแต่ 0`); return []; }
      return [{ topic, value: Number(v) }];
    });
    if (cols.every((_, k) => !(cells[k + 2] ?? ""))) { errors.push(`บรรทัด ${line}: ไม่มีค่าของหัวข้อไหนเลย`); continue; }
    const key = `${cells[0]} ${at}`;
    if (seen.has(key)) { errors.push(`บรรทัด ${line}: นักศึกษาและเวลาซ้ำกับบรรทัดก่อนหน้า`); continue; }
    seen.add(key);
    rounds.push({ line, student: cells[0], at, values });
  }
  if (!rounds.length && !errors.length) errors.push("ยังไม่มีรอบที่จะนำเข้า");
  if (rounds.length > MAX_ROUNDS) errors.push(`นำเข้าได้ครั้งละไม่เกิน ${MAX_ROUNDS} รอบ`);
  return { rounds, errors };
}

/** The same student, game and time always give the same id, so importing a file twice adds nothing. Built from the pseudonym, never the student code. */
function attemptId(gameId: string, participantId: string, at: string) {
  const h = createHash("sha256").update(`csv|${gameId}|${participantId}|${at}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** For an instructor of the section. Saves every round or none. Run inside a transaction; with dryRun nothing is written. */
export async function importResults(db: Q, o: { user: Pick<User, "id" | "role">; courseId: number; text: string; dryRun: boolean }): Promise<ImportOutcome> {
  const course = (await db.query<{ game_id: string }>(
    "select c.game_id from course c join course_instructor ci on ci.course_id = c.id join game g on g.id = c.game_id where c.id = $1 and ci.user_id = $2 for share of g", [o.courseId, o.user.id])).rows[0];
  if (!course || o.user.role !== "instructor") return { ok: false, errors: ["คุณไม่ได้สอน section นี้"] };
  const gameId = course.game_id, fw = await loadFramework(db, gameId);
  const leaves = fw.topics.filter((t) => t.metric != null).map((t) => t.code);
  const { rounds, errors } = parseResults(o.text, new Set(leaves));

  const inSection = new Map((await db.query<{ code: string; id: string }>(
    "select u.student_code as code, p.id from enrollment e join participant p on p.id = e.participant_id join app_user u on u.id = p.user_id where e.course_id = $1", [o.courseId]))
    .rows.map((r) => [r.code, r.id]));
  for (const r of rounds) if (!inSection.has(r.student)) errors.push(`บรรทัด ${r.line}: ไม่มีนักศึกษาคนนี้ในรายชื่อของ section`);
  const activity = (await db.query<{ id: number }>("select id from activity where game_id = $1 order by id limit 1", [gameId])).rows[0];
  if (!activity) errors.push("เกมนี้ยังไม่มีกิจกรรมใน template");
  if (errors.length) return { ok: false, errors };

  const withId = rounds.map((r) => ({ ...r, participant: inSection.get(r.student)!, id: attemptId(gameId, inSection.get(r.student)!, r.at) }));
  const old = new Set((await db.query<{ id: string }>("select id from attempt where id = any($1::uuid[])", [withId.map((r) => r.id)])).rows.map((r) => r.id));
  const fresh = withId.filter((r) => !old.has(r.id));
  const missing = fresh.reduce((n, r) => n + leaves.length - r.values.length, 0);
  if (!o.dryRun) {
    await db.query(
      `insert into attempt (id, participant_id, activity_id, started_at, completed_at, status)
       select x.id, x.participant, $2, x.at, x.at, 'completed' from jsonb_to_recordset($1::jsonb) as x(id uuid, participant uuid, at timestamptz)`,
      [JSON.stringify(fresh.map(({ id, participant, at }) => ({ id, participant, at }))), activity.id]);
    const events = fresh.flatMap(({ id, at, values }) => [{ type: "attempt_started", event_id: "csv:start", payload: {} },
      ...values.map((v) => ({ type: "topic_completed", event_id: `csv:${v.topic}`, payload: { topic: v.topic, value: v.value } })),
      { type: "attempt_completed", event_id: "csv:end", payload: {} }].map((e) => ({ ...e, id, at })));
    await db.query(
      `insert into event (attempt_id, type, event_id, occurred_at, payload)
       select x.id, x.type, x.event_id, x.at, x.payload from jsonb_to_recordset($1::jsonb) as x(id uuid, type text, event_id text, at timestamptz, payload jsonb)`,
      [JSON.stringify(events)]);
    await scoreAttempts(db, gameId, fresh.map((r) => r.id));
    await db.query("insert into ingest_log (game_id, status, reason, event_type) select $1, 'accepted', 'นำเข้าจาก CSV 1 รอบ', 'csv_import' from generate_series(1, $2::int)", [gameId, fresh.length]);
  }
  return { ok: true, dryRun: o.dryRun, rounds: fresh.length, students: new Set(fresh.map((r) => r.student)).size, already: old.size, missing };
}
