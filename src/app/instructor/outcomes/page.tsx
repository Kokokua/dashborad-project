import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getDb, type Db } from "@/lib/db";
import { PASS_MARK, confirmedOutcomes, copyOutcomes, deleteOutcome, draftOutcomes, outcomeResults, outcomeTopics, saveOutcome, type Draft, type OutcomeResult, type OutcomeTopic } from "@/lib/outcomes";
import { formId } from "@/lib/form";
import { passes } from "@/lib/scoring";
import { getPhases, instructorCourses, type Phase } from "@/lib/queries";
import { Card, PageTitle, ScoreBar, Shell, fmt } from "@/components/ui";
import { OutcomeCoverage } from "@/components/outcome-coverage";
import { INSTRUCTOR_NAV } from "../nav";

function done(courseId: number, error: string | null): never {
  if (!error) revalidatePath("/", "layout");
  redirect(`/instructor/outcomes?course=${courseId}&${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

/** Runs a write that returns an error message or null, and undoes all of it when there is a message. */
async function atomic(write: (tx: Pick<Db, "query">) => Promise<string | null>) {
  let error: string | null = null;
  await (await getDb()).transaction(async (tx) => {
    error = await write(tx);
    if (error) await tx.rollback();
  });
  return error;
}

async function save(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const courseId = formId(form.get("course"));
  done(courseId, await atomic((tx) => saveOutcome(tx, {
    userId: user.id, courseId, name: String(form.get("name") ?? ""), topicIds: form.getAll("topic").map(formId),
    draftId: formId(form.get("draft")) || undefined, outcomeId: formId(form.get("outcome")) || undefined,
    passMark: form.has("pass") ? formId(form.get("pass")) : undefined, // 0 when it is not a whole number: refused in saveOutcome
  })));
}

async function remove(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const courseId = formId(form.get("course"));
  done(courseId, await atomic((tx) => deleteOutcome(tx, { userId: user.id, courseId, outcomeId: formId(form.get("outcome")) })));
}

async function copy(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const courseId = formId(form.get("course"));
  done(courseId, await atomic((tx) => copyOutcomes(tx, { userId: user.id, fromCourseId: formId(form.get("from")), toCourseId: courseId })));
}

export default async function OutcomesPage({ searchParams }: { searchParams: Promise<{ course?: string; saved?: string; error?: string }> }) {
  const user = await requireRole("instructor");
  const sp = await searchParams;
  const courses = await instructorCourses(user.id);
  const course = courses.find((c) => String(c.id) === sp.course) ?? courses[0];
  if (!course) return <Shell user={user} nav={INSTRUCTOR_NAV}><Card><p className="text-muted">ยังไม่มีรายวิชาที่คุณสอน</p></Card></Shell>;

  const db = await getDb();
  const [confirmed, drafts, topics, phases] = await Promise.all([
    confirmedOutcomes(db, course.id), draftOutcomes(db, course.id), outcomeTopics(db, course.id), getPhases(course.game_id)]);
  const results = await outcomeResults(db, course.id, confirmed);
  const canEdit = user.can_edit_framework;
  const siblings = canEdit ? (await Promise.all(courses.filter((c) => c.id !== course.id && c.game_id === course.game_id)
    .map(async (c) => ({ ...c, n: (await confirmedOutcomes(db, c.id)).length })))).filter((c) => c.n > 0) : [];
  const common = { courseId: course.id, topics, phases, canEdit };

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <PageTitle title="Learning outcome (LO) ของรายวิชา" game={course.game_name}
        sub={`${course.code} ${course.name} · sec ${course.section} · LO คือสิ่งที่นักศึกษาต้องทำได้หลังเรียน`} />
      <nav aria-label="เลือกรายวิชา" className="mb-4 flex flex-wrap gap-2 text-sm">
        {courses.map((c) => (
          <Link key={c.id} href={`/instructor/outcomes?course=${c.id}`} aria-current={c.id === course.id ? "page" : undefined}
            className={`rounded-lg border px-3 py-1.5 ${c.id === course.id ? "border-accent bg-accent text-white" : "border-line bg-surface text-muted hover:border-accent hover:text-accent"}`}>
            {c.code} sec {c.section}
          </Link>
        ))}
      </nav>
      {sp.saved && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">บันทึกแล้ว ผลตาม LO ของทุกคนใน section นี้คิดใหม่แล้ว</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {sp.error}</p>}
      {!canEdit && <p role="status" className="mb-4 rounded-md bg-[#fbeed6] px-3 py-2 text-sm text-warn">บัญชีนี้ดู LO ได้อย่างเดียว การยืนยันหรือแก้ไขต้องมีสิทธิ์แก้เกณฑ์</p>}

      <ol className="mb-4 grid gap-2 text-sm sm:grid-cols-3">
        {["ทีมเกมเสนอว่าหัวข้อในเกมตรงกับ LO ไหน", "อาจารย์ตรวจ แก้ แล้วกดยืนยัน", "นักศึกษาเห็นผลตาม LO ที่ยืนยันแล้ว"].map((t, i) => (
          <li key={t} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-white">{i + 1}</span>{t}
          </li>
        ))}
      </ol>

      <div className="grid gap-4">
        <Card title={`ร่างจากทีมเกม รอตรวจ ${drafts.length} ข้อ`} sub="ยังไม่ใช้คิดผลและนักศึกษายังไม่เห็น จนกว่าจะกดยืนยัน">
          {drafts.length === 0 ? <p className="text-sm text-muted">ไม่มีร่างที่รอตรวจ</p>
            : <ul className="grid gap-3">{drafts.map((d) => <OutcomeForm key={d.id} item={d} kind="draft" {...common} />)}</ul>}
        </Card>

        <Card title={`ยืนยันแล้ว ${confirmed.length} ข้อ`} sub="นับจากรอบล่าสุดของคนที่เล่นจบแล้วใน section นี้">
          {confirmed.length === 0 ? <p className="text-sm text-muted">ยังไม่มี LO ที่ยืนยันแล้ว นักศึกษาจึงยังไม่เห็นผลตาม LO</p>
            : <ul className="grid gap-3">{confirmed.map((o, i) => <OutcomeForm key={o.id} item={o} kind="confirmed" no={i + 1} passMark={o.pass_mark} results={results.get(o.id)} fromGame={o.from_game} {...common} />)}</ul>}
          {siblings.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
              <span className="text-muted">คัดลอกจาก section ที่ยืนยันแล้ว:</span>
              {siblings.map((s) => (
                <form key={s.id} action={copy}>
                  <input type="hidden" name="course" value={course.id} /><input type="hidden" name="from" value={s.id} />
                  <button className="rounded-lg border border-accent px-3 py-1.5 font-medium text-accent hover:bg-accent-soft">sec {s.section} ({s.n} ข้อ)</button>
                </form>
              ))}
            </div>
          )}
        </Card>

        <OutcomeCoverage outcomes={confirmed} topics={topics} phases={phases} />

        {canEdit && (
          <Card title="เพิ่ม LO เอง" sub="ใช้เมื่อรายวิชามี LO ที่ทีมเกมไม่ได้เสนอมา">
            <ul><OutcomeForm item={{ id: 0, name: "", topic_ids: [] }} kind="new" {...common} /></ul>
          </Card>
        )}
      </div>
    </Shell>
  );
}

const WORDS = {
  draft: { open: "แก้ก่อนยืนยัน", save: "ยืนยัน LO นี้" },
  confirmed: { open: "แก้ไขหรือเอาออก", save: "บันทึกการแก้" },
  new: { open: "เพิ่ม LO", save: "เพิ่มและยืนยัน" },
};

/** One outcome: short to read, with the editing fields folded away. Fields in a closed <details> are still sent, so "ยืนยัน" works without opening it. */
function OutcomeForm({ item, kind, no, passMark = PASS_MARK, results = [], fromGame, courseId, topics, phases, canEdit }: {
  item: Draft; kind: keyof typeof WORDS; no?: number; passMark?: number; results?: OutcomeResult[]; fromGame?: boolean;
  courseId: number; topics: OutcomeTopic[]; phases: Phase[]; canEdit: boolean;
}) {
  const key = `${kind}-${item.id}`;
  const about = item.name || "LO ใหม่"; // names the repeated buttons for screen readers
  const chosen = topics.filter((t) => item.topic_ids.includes(t.id));
  const saveButton = (
    <button aria-label={`${WORDS[kind].save}: ${about}`}
      className="justify-self-start rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white hover:opacity-90">{WORDS[kind].save}</button>
  );
  return (
    <li className={kind === "new" ? "" : `rounded-lg border border-l-4 border-line p-3 ${kind === "draft" ? "border-l-warn" : "border-l-good"}`}>
      {kind !== "new" && (
        <div className="mb-2 grid items-start gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <div>
            <h3 className="break-words font-medium">{no && <span className="text-accent">LO {no} · </span>}{item.name}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-1 text-xs">
              <span className="text-muted">หัวข้อในเกม:</span>
              {chosen.map((t) => <span key={t.id} className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">{t.name}</span>)}
            </p>
          </div>
          {kind === "confirmed" && <div><span className="mb-1 block text-xs text-muted">เฉลี่ยทั้ง section</span><ScoreBar score={results.length ? results.reduce((a, r) => a + r.score, 0) / results.length : null} /></div>}
        </div>
      )}
      {kind === "confirmed" && <PassCount results={results} passMark={passMark} courseId={courseId} about={about} />}
      {canEdit && (
        <form action={save} aria-label={`${WORDS[kind].open}: ${about}`} className="grid gap-2">
          <input type="hidden" name="course" value={courseId} />
          {kind === "draft" && <input type="hidden" name="draft" value={item.id} />}
          {kind === "confirmed" && <input type="hidden" name="outcome" value={item.id} />}
          <details>
            <summary className="w-fit cursor-pointer text-sm text-accent" aria-label={`${WORDS[kind].open}: ${about}`}>{WORDS[kind].open}</summary>
            <div className="mt-2 grid gap-3">
              <div>
                <label htmlFor={`${key}-name`} className="mb-1 block text-sm">นักศึกษาต้องทำอะไรได้</label>
                <textarea id={`${key}-name`} name="name" defaultValue={item.name} required={kind !== "draft"} maxLength={300} rows={2}
                  placeholder="เช่น อธิบายวิธีตรวจสอบเว็บไซต์ก่อนกรอกข้อมูลได้" className="w-full rounded border border-field bg-surface px-2 py-1.5 text-sm" />
              </div>
              <div role="group" aria-label="หัวข้อในเกมที่ตรงกับ LO นี้" className="grid gap-3 sm:grid-cols-2">
                {phases.filter((p) => topics.some((t) => t.phase_id === p.id)).map((p) => (
                  <fieldset key={p.id} className="rounded border border-line px-2 pb-2">
                    <legend className="px-1 text-xs text-muted">{p.name}</legend>
                    {topics.filter((t) => t.phase_id === p.id).map((t) => (
                      <label key={t.id} className="flex items-center gap-2 py-0.5 text-sm">
                        <input type="checkbox" name="topic" value={t.id} defaultChecked={item.topic_ids.includes(t.id)} className="size-4 accent-accent" />{t.name}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              <label className="flex flex-wrap items-center gap-2 text-sm">
                ผ่านเมื่อได้ตั้งแต่
                <input type="number" name="pass" defaultValue={passMark} min={1} max={100} step={1} required
                  className="w-20 rounded border border-field bg-surface px-2 py-1 text-right tabular" />
                คะแนน (จาก 100)
              </label>
              {kind !== "draft" && (
                <div className="flex flex-wrap items-center gap-4">
                  {saveButton}
                  {kind === "confirmed" && (
                    <button formAction={remove} formNoValidate aria-label={`เอา LO ออก: ${about}`}
                      className="rounded-lg border border-bad px-3 py-1.5 text-sm text-bad hover:bg-[#f8e0de]">{fromGame ? "เอาออก (ร่างของทีมเกมจะกลับไปรอตรวจ)" : "ลบ LO นี้"}</button>
                  )}
                </div>
              )}
            </div>
          </details>
          {kind === "draft" && saveButton}
        </form>
      )}
    </li>
  );
}

/** How many students pass one outcome, and who to help first. */
function PassCount({ results, passMark, courseId, about }: { results: OutcomeResult[]; passMark: number; courseId: number; about: string }) {
  if (!results.length) return <p className="mb-2 text-sm text-muted">ยังไม่มีใครใน section นี้เล่นจบ</p>;
  const below = results.filter((r) => !passes(r.score, passMark));
  const n = results.length - below.length;
  return (
    <div className="mb-2 grid gap-1">
      <p className="text-sm"><span className="font-semibold tabular">ผ่าน {n} จาก {results.length} คน</span> <span className="text-muted">· เส้นผ่าน {passMark} คะแนน</span></p>
      <div className="h-2.5 overflow-hidden rounded-full bg-[#f0c9c5]" aria-hidden="true"><div className="h-full bg-good" style={{ width: `${(n / results.length) * 100}%` }} /></div>
      {below.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer text-sm text-accent" aria-label={`ดูคนที่ยังไม่ผ่าน ${below.length} คน: ${about}`}>ดูคนที่ยังไม่ผ่าน {below.length} คน</summary>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {below.map((r) => (
              <li key={r.participant_id}>
                <Link href={`/instructor/students/${r.participant_id}?course=${courseId}`} className="inline-block rounded-lg border border-line px-2 py-1 tabular hover:border-accent">
                  {r.student_code} <span className="text-bad">{fmt(r.score)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
