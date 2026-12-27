// Requests to staff: an instructor writes and follows the status, staff change the status and answer once.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { MAX_REQUEST, STATUSES, answerRequest, createRequest, requestsFor, type StaffRequest, type Status } from "@/lib/requests";
import { rosterCourses } from "@/lib/roster";
import { Card, PageTitle, Shell, fmtDateTime } from "@/components/ui";
import { ADMIN_NAV } from "../admin/nav";
import { INSTRUCTOR_NAV } from "../instructor/nav";
import { Submit } from "@/components/submit";

const STATUS: Record<Status, { label: string; cls: string }> = {
  waiting: { label: "รอ", cls: "bg-[#fbeed6] text-warn" },
  doing: { label: "กำลังทำ", cls: "bg-accent-soft text-accent" },
  done: { label: "เสร็จ", cls: "bg-[#e3f1e4] text-good" },
};
const field = "w-full rounded border border-field bg-surface px-2 py-1.5 text-sm";

function done(error: string | null): never {
  if (!error) revalidatePath("/", "layout");
  redirect(`/requests?${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

async function send(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  done(await createRequest(await getDb(), user, { body: String(form.get("body") ?? ""), courseId: formId(form.get("course")) || undefined }));
}

async function answer(form: FormData) {
  "use server";
  const user = await requireRole("admin");
  done(await answerRequest(await getDb(), user, { id: formId(form.get("request")), status: String(form.get("status") ?? ""), answer: String(form.get("answer") ?? "") }));
}

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireRole("instructor", "admin");
  const staff = user.role === "admin";
  const sp = await searchParams;
  const db = await getDb();
  const [list, courses] = await Promise.all([requestsFor(db, user), staff ? [] : rosterCourses(db, user)]);
  const open = list.filter((r) => r.status !== "done").length;

  return (
    <Shell user={user} nav={staff ? ADMIN_NAV : INSTRUCTOR_NAV}>
      <PageTitle title={staff ? "คำขอจากผู้สอน" : "คำขอถึงเจ้าหน้าที่"}
        sub={staff ? `ยังไม่เสร็จ ${open} เรื่อง · ผู้สอนเห็นสถานะและคำตอบทันที` : "เช่น ขอเปิด section ใหม่ ขอแก้เกณฑ์ · เห็นเฉพาะคุณกับเจ้าหน้าที่"} />
      {sp.saved && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">บันทึกแล้ว</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {sp.error}</p>}

      <div className="grid gap-4">
        {!staff && (
          <Card title="ส่งคำขอ">
            <form action={send} className="grid gap-3">
              <label className="grid gap-1 text-sm">เกี่ยวกับ
                <select name="course" defaultValue="" className={`${field} max-w-xs`}>
                  <option value="">เรื่องทั่วไป</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.code} sec {c.section}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">อยากให้ช่วยอะไร<textarea name="body" rows={3} required maxLength={MAX_REQUEST} className={field} /></label>
              <Submit className="justify-self-start rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90">ส่งคำขอ</Submit>
            </form>
          </Card>
        )}
        <Card title={staff ? "ทั้งหมด" : "คำขอของฉัน"}>
          {list.length === 0 ? <p className="text-sm text-muted">ยังไม่มีคำขอ</p>
            : <ul className="grid gap-3">{list.map((r) => <RequestRow key={r.id} r={r} staff={staff} />)}</ul>}
        </Card>
      </div>
    </Shell>
  );
}

function RequestRow({ r, staff }: { r: StaffRequest; staff: boolean }) {
  return (
    <li className="rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 whitespace-pre-wrap break-words">{r.body}</p>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{staff && `${r.who} · `}{r.course ?? "เรื่องทั่วไป"} · {fmtDateTime(r.created_at)}</p>
      {r.answer && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg border-l-4 border-accent bg-accent-soft/50 px-3 py-2">{r.answer}</p>}
      {r.handled_by && <p className="mt-1 text-xs text-muted">อัปเดตโดย {r.handled_by} · {fmtDateTime(r.updated_at)}</p>}
      {staff && (
        <details className="mt-2" open={r.status === "waiting"}>
          <summary className="w-fit cursor-pointer text-accent" aria-label={`ตอบหรือเปลี่ยนสถานะ: ${r.body.slice(0, 60)}`}>ตอบหรือเปลี่ยนสถานะ</summary>
          <form action={answer} className="mt-2 grid gap-2">
            <input type="hidden" name="request" value={r.id} />
            <fieldset className="flex flex-wrap gap-4">
              <legend className="sr-only">สถานะ</legend>
              {STATUSES.map((s) => <label key={s} className="flex items-center gap-2"><input type="radio" name="status" value={s} defaultChecked={s === r.status} className="accent-accent" />{STATUS[s].label}</label>)}
            </fieldset>
            <label className="grid gap-1">คำตอบถึงผู้สอน (ไม่บังคับ)<textarea name="answer" rows={2} maxLength={MAX_REQUEST} defaultValue={r.answer ?? ""} className={field} /></label>
            <Submit className="justify-self-start rounded-lg bg-accent px-4 py-1.5 font-medium text-white hover:opacity-90">บันทึก</Submit>
          </form>
        </details>
      )}
    </li>
  );
}
