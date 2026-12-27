// Student list of a section, for its instructors and for staff. No scores here: staff may know who is in a class, not how they did.
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { MAX_ROSTER_LINES, addStudents, roster, rosterCourses, withdrawStudent } from "@/lib/roster";
import { Card, PageTitle, Shell } from "@/components/ui";
import { ADMIN_NAV } from "../admin/nav";
import { INSTRUCTOR_NAV } from "../instructor/nav";
import { Submit } from "@/components/submit";

function done(courseId: number, query: string): never {
  if (!query.startsWith("error")) revalidatePath("/", "layout");
  redirect(`/roster?course=${courseId}&${query}`);
}

async function add(form: FormData) {
  "use server";
  const user = await requireRole("instructor", "admin");
  const courseId = formId(form.get("course"));
  const file = form.get("file");
  if (file instanceof File && file.size > 200_000) done(courseId, `error=${encodeURIComponent("ไฟล์ใหญ่เกิน 200 KB")}`);
  const text = `${String(form.get("students") ?? "")}\n${file instanceof File ? await file.text() : ""}`;
  const r = await (await getDb()).transaction((tx) => addStudents(tx, { user, courseId, text }));
  done(courseId, "error" in r ? `error=${encodeURIComponent(r.error)}` : `added=${r.added}&already=${r.already}`);
}

async function withdraw(form: FormData) {
  "use server";
  const user = await requireRole("instructor", "admin");
  const courseId = formId(form.get("course"));
  const error = await withdrawStudent(await getDb(), { user, courseId, studentCode: String(form.get("student") ?? "") });
  done(courseId, error ? `error=${encodeURIComponent(error)}` : "withdrawn=1");
}

export default async function RosterPage({ searchParams }: { searchParams: Promise<{ course?: string; added?: string; already?: string; withdrawn?: string; error?: string }> }) {
  const user = await requireRole("instructor", "admin");
  const nav = user.role === "admin" ? ADMIN_NAV : INSTRUCTOR_NAV;
  const sp = await searchParams;
  const db = await getDb();
  const courses = await rosterCourses(db, user);
  const course = courses.find((c) => String(c.id) === sp.course) ?? courses[0];
  if (!course) return <Shell user={user} nav={nav}><Card><p className="text-muted">ยังไม่มีรายวิชา · เจ้าหน้าที่สร้างได้ที่หน้ารายวิชาและผู้สอน</p></Card></Shell>;
  const students = await roster(db, course.id);
  const count = (v?: string) => Number(v) || 0;

  return (
    <Shell user={user} nav={nav}>
      <PageTitle title="รายชื่อนักศึกษา" game={course.game_name} sub={`${course.code} ${course.name} · sec ${course.section} · ภาค ${course.term} · ${students.length} คน`} />
      <nav aria-label="เลือกรายวิชา" className="mb-4 flex flex-wrap gap-2 text-sm">
        {courses.map((c) => (
          <Link key={c.id} href={`/roster?course=${c.id}`} aria-current={c.id === course.id ? "page" : undefined}
            className={`rounded-lg border px-3 py-1.5 ${c.id === course.id ? "border-accent bg-accent text-white" : "border-line bg-surface text-muted hover:border-accent hover:text-accent"}`}>
            {c.code} sec {c.section}
          </Link>
        ))}
      </nav>
      {sp.added && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">เพิ่มแล้ว {count(sp.added)} คน{count(sp.already) > 0 && ` · อยู่ใน section นี้แล้ว ${count(sp.already)} คน`}</p>}
      {sp.withdrawn && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">ถอนแล้ว ผลการเล่นยังอยู่ ถ้าเพิ่มกลับจะเห็นเหมือนเดิม</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {sp.error}</p>}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="self-start lg:col-span-2" title="เพิ่มนักศึกษา" sub={`พิมพ์หรือวางรหัส บรรทัดละคน ใส่ชื่อหลังจุลภาคได้ · หรือเลือกไฟล์ CSV · ครั้งละไม่เกิน ${MAX_ROSTER_LINES} คน`}>
          <form key={sp.added ?? "form"} action={add} className="grid gap-3">
            <input type="hidden" name="course" value={course.id} />
            <label className="grid gap-1 text-sm">รหัสนักศึกษา
              <textarea name="students" rows={5} placeholder={"679990201, นักศึกษาตัวอย่าง\n679990202"} className="w-full rounded border border-field bg-surface px-2 py-1.5 text-sm tabular" />
            </label>
            <label className="grid gap-1 text-sm">ไฟล์ CSV (ไม่บังคับ)
              <input type="file" name="file" accept=".csv,text/csv,text/plain" className="w-full min-w-0 text-sm file:mr-3 file:rounded file:border file:border-line file:bg-bg file:px-3 file:py-1" />
            </label>
            <Submit className="justify-self-start rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90">เพิ่มเข้า section นี้</Submit>
            <p className="text-xs text-muted">เดโมรับเฉพาะรหัสสมมติ 67999xxxx ห้ามใส่รหัสจริง · ถ้ามีบรรทัดผิด ระบบจะไม่บันทึกเลยและบอกว่าบรรทัดไหน</p>
          </form>
        </Card>

        <Card className="lg:col-span-3" title={`ใน section นี้ ${students.length} คน`} sub="ถอนแล้วนักศึกษาจะไม่เห็นวิชานี้ แต่ผลการเล่นไม่ถูกลบ">
          {students.length === 0 ? <p className="text-sm text-muted">ยังไม่มีนักศึกษา</p> : (
            <ul className="grid max-h-[40rem] overflow-y-auto pr-1 print:max-h-none print:overflow-visible">
              {students.map((s) => (
                <li key={s.student_code} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
                  <span className="min-w-0"><span className="font-medium tabular">{s.student_code}</span> <span className="break-words text-muted">{s.display_name}</span></span>
                  <details className="text-right">
                    <summary className="cursor-pointer text-xs text-bad" aria-label={`ถอน ${s.student_code}`}>ถอน…</summary>
                    <form action={withdraw} className="mt-1">
                      <input type="hidden" name="course" value={course.id} /><input type="hidden" name="student" value={s.student_code} />
                      <Submit className="rounded border border-bad px-2 py-1 text-xs font-medium text-bad hover:bg-[#f8e0de]">ยืนยันถอน {s.student_code}</Submit>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Shell>
  );
}
