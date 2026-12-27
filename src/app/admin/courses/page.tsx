// Staff: sections, the game and instructors of each, and instructor accounts (proposal Feature 2).
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { addInstructor, allCourses, instructors, saveCourse, setEditRight, type CourseAdminRow, type Instructor } from "@/lib/courses";
import { criteriaGames } from "@/lib/criteria";
import { atomic, getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { Card, PageTitle, Shell } from "@/components/ui";
import { ADMIN_NAV } from "../nav";
import { Submit } from "@/components/submit";

const input = "w-full min-w-0 rounded border border-field bg-surface px-2 py-1.5 text-sm";
const button = "justify-self-start rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white hover:opacity-90";

function done(error: string | null): never {
  if (!error) revalidatePath("/", "layout");
  redirect(`/admin/courses?${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

async function save(form: FormData) {
  "use server";
  const user = await requireRole("admin");
  done(await atomic((tx) => saveCourse(tx, user, {
    id: form.has("id") ? formId(form.get("id")) || -1 : undefined, // a broken id must not create a new section
    code: text(form, "code"), name: text(form, "name"), section: text(form, "section"), term: text(form, "term"),
    gameId: text(form, "game"), instructorIds: form.getAll("instructor").map(formId),
  })));
}

async function newInstructor(form: FormData) {
  "use server";
  const user = await requireRole("admin");
  done(await addInstructor(await getDb(), user, { name: text(form, "name"), email: text(form, "email") }));
}

async function editRight(form: FormData) {
  "use server";
  const user = await requireRole("admin");
  done(await setEditRight(await getDb(), user, { instructorId: formId(form.get("instructor")), on: form.get("on") === "1" }));
}

export default async function CoursesPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireRole("admin");
  const sp = await searchParams;
  const db = await getDb();
  const [courses, people, games] = await Promise.all([allCourses(db), instructors(db), criteriaGames(db, user)]);
  const nameOf = new Map(people.map((p) => [p.id, p.display_name]));

  return (
    <Shell user={user} nav={ADMIN_NAV}>
      <PageTitle title="รายวิชาและผู้สอน" sub="สร้าง section เลือกเกม และกำหนดผู้สอน · ผู้สอนดูแลรายชื่อนักศึกษาของ section ตัวเอง" />
      {sp.saved && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">บันทึกแล้ว</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {sp.error}</p>}

      <div className="grid gap-4">
        <Card title="สร้าง section ใหม่">
          <CourseForm games={games} people={people} />
        </Card>

        <Card title={`section ทั้งหมด ${courses.length}`}>
          <ul className="grid gap-3">
            {courses.map((c) => (
              <li key={c.id} className="rounded-lg border border-line p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-medium">{c.code} sec {c.section} <span className="font-normal text-muted">· {c.name} · ภาค {c.term}</span></h3>
                    <p className="mt-1 text-xs text-muted">เกม {c.game_name} · นักศึกษา {c.students} คน · {c.instructors.length ? `ผู้สอน: ${c.instructors.map((i) => nameOf.get(i)).join(", ")}` : <span className="text-warn">ยังไม่มีผู้สอน</span>}</p>
                  </div>
                  <Link href={`/roster?course=${c.id}`} className="rounded-lg border border-accent px-3 py-1 text-accent hover:bg-accent-soft">รายชื่อนักศึกษา</Link>
                </div>
                <details className="mt-2">
                  <summary className="w-fit cursor-pointer text-accent" aria-label={`แก้ไข ${c.code} sec ${c.section}`}>แก้ไข</summary>
                  <div className="mt-2"><CourseForm course={c} games={games} people={people} /></div>
                </details>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`ผู้สอน ${people.length} คน`} sub="สิทธิ์แก้เกณฑ์ใช้กับหน้าเกณฑ์คะแนนและหน้า Learning outcome">
          <ul className="mb-4 grid gap-2 sm:grid-cols-2">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
                <span className="min-w-0"><span className="block font-medium">{p.display_name}</span><span className="block break-all text-xs text-muted">{p.cmu_account}</span></span>
                <form action={editRight} className="flex items-center gap-2 text-xs">
                  <input type="hidden" name="instructor" value={p.id} /><input type="hidden" name="on" value={p.can_edit_framework ? "0" : "1"} />
                  <span className={p.can_edit_framework ? "text-good" : "text-muted"}>{p.can_edit_framework ? "แก้เกณฑ์ได้" : "ดูเกณฑ์อย่างเดียว"}</span>
                  <button className="rounded border border-accent px-2 py-1 text-accent hover:bg-accent-soft" aria-label={`${p.can_edit_framework ? "ปิดสิทธิ์" : "เปิดสิทธิ์"}แก้เกณฑ์ของ ${p.display_name}`}>{p.can_edit_framework ? "ปิดสิทธิ์" : "เปิดสิทธิ์"}</button>
                </form>
              </li>
            ))}
          </ul>
          <details>
            <summary className="w-fit cursor-pointer text-sm text-accent">เพิ่มบัญชีผู้สอน</summary>
            <form action={newInstructor} className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">ชื่อ<input name="name" required maxLength={100} className={input} /></label>
              <label className="grid gap-1 text-sm">อีเมล (สมมติ)<input name="email" type="email" required placeholder="instructor.c@mock.cmu.ac.th" className={input} /></label>
              <Submit className={button}>เพิ่มผู้สอน</Submit>
            </form>
          </details>
        </Card>
      </div>
    </Shell>
  );
}

function CourseForm({ course: c, games, people }: { course?: CourseAdminRow; games: { id: string; name: string }[]; people: Instructor[] }) {
  return (
    <form action={save} className="grid gap-3" aria-label={c ? `แก้ไข ${c.code} sec ${c.section}` : "สร้าง section ใหม่"}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_6rem_7rem_12rem]">
        <label className="grid gap-1 text-sm">รหัสวิชา<input name="code" required maxLength={20} defaultValue={c?.code} className={input} /></label>
        <label className="col-span-2 row-start-2 grid gap-1 text-sm sm:col-span-1 sm:row-auto">ชื่อวิชา<input name="name" required maxLength={120} defaultValue={c?.name} className={input} /></label>
        <label className="grid gap-1 text-sm">section<input name="section" required maxLength={20} defaultValue={c?.section} className={input} /></label>
        <label className="grid gap-1 text-sm">ภาคเรียน<input name="term" required pattern="[1-3]/[0-9]{4}" title="เช่น 2/2569" defaultValue={c?.term ?? "2/2569"} className={input} /></label>
        <label className="grid gap-1 text-sm">เกม<select name="game" required defaultValue={c?.game_id ?? ""} className={input}>
          {!c && <option value="" disabled>เลือกเกม</option>}
          {c && !games.some((g) => g.id === c.game_id) && <option value={c.game_id}>{c.game_name} (ยังไม่มีเกณฑ์)</option>}{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="mb-1">ผู้สอน</legend>
        {people.map((p) => (
          <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="instructor" value={p.id} defaultChecked={c?.instructors.includes(p.id)} className="size-4 accent-accent" />{p.display_name}</label>
        ))}
      </fieldset>
      <Submit className={button}>{c ? "บันทึก" : "สร้าง section"}</Submit>
    </form>
  );
}
