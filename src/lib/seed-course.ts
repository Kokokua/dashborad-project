// MOCK data for the course demo: some drafts already confirmed and two comments, so every page has something to show.
// Goes through the same functions as the web pages. Section 2 and the trial section have no outcomes, to demonstrate confirm and copy;
// GE-DL101 section 2 shows its results as S/U, so both formats can be compared.
import type { PGlite } from "@electric-sql/pglite";
import { addComment } from "./comments";
import { setResultFormat } from "./courses";
import { draftOutcomes, saveOutcome } from "./outcomes";
import { createRequest } from "./requests";

type Q = Pick<PGlite, "query">;

export async function seedCourse(db: Q) {
  const one = async <T>(sql: string, params: unknown[]) => (await db.query<T>(sql, params)).rows[0];
  const userId = (await one<{ id: number }>("select id from app_user where cmu_account = $1", ["instructor.a@mock.cmu.ac.th"])).id;
  const must = (error: string | null) => { if (error) throw new Error(`course seed: ${error}`); };

  for (const [gameId, student, body] of [
    ["anest_sim", "679990003", "รอบล่าสุดดีขึ้นแล้ว ลองทบทวน WHO checklist แล้วเล่นอีกรอบก่อนเรียนครั้งหน้า"],
    ["spot_the_scam", "679990111", "ด่าน 1 และ 2 ทำได้ครบแล้ว ลองทบทวนลำดับการรับมือในด่าน 3 อีกครั้ง"],
  ]) {
    const courseId = (await one<{ id: number }>("select id from course where game_id = $1 and section = '1'", [gameId])).id;
    for (const d of (await draftOutcomes(db, courseId)).slice(0, 2)) {
      must(await saveOutcome(db, { userId, courseId, name: d.name, topicIds: d.topic_ids, draftId: d.id }));
    }
    const participantId = (await one<{ id: string }>(
      "select p.id from participant p join app_user u on u.id = p.user_id where u.student_code = $1", [student])).id;
    must(await addComment(db, { userId, courseId, participantId, body }));
  }
  must(await createRequest(db, { id: userId, role: "instructor" }, { body: "ขอเปิด section 3 ของ GE-DL101 ภาคหน้า ใช้เกมเดิมครับ" }));
  // a second member of staff, so the history of criteria shows who changed what; last, because the sample links use fixed user ids
  await db.query("insert into app_user (cmu_account, display_name, role) values ('ditc.staff2@mock.cmu.ac.th', 'เจ้าหน้าที่ DITC คนที่ 2 (ตัวอย่าง)', 'admin')");
  const su = (await one<{ id: number }>("select id from course where code = 'GE-DL101' and section = '2'", [])).id;
  must(await setResultFormat(db, { userId, courseId: su, format: "su", passMark: 60 }));
}
