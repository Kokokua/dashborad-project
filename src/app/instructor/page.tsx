import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { afterComment, latestComments, type LastComment } from "@/lib/comments";
import { setResultFormat } from "@/lib/courses";
import { getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { FOLLOW_UP, followUpReasons } from "@/lib/scoring";
import { courseOverview, getCompetencies, gradeLetters, instructorCourses, type StudentRow } from "@/lib/queries";
import { Card, GradeBadge, PageTitle, ScoreBar, Shell, Stat, fmt, fmtDate } from "@/components/ui";
import { GradeBars, SkillRadarSwitch } from "@/components/charts";
import { CriteriaNote } from "@/components/criteria-note";
import { Heatmap } from "@/components/heatmap";
import { getPhases } from "@/lib/queries";
import { ResultFormatForm } from "@/components/result-format";
import { INSTRUCTOR_NAV } from "./nav";

async function saveFormat(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const courseId = formId(form.get("course"));
  const error = await setResultFormat(await getDb(), { userId: user.id, courseId, format: String(form.get("format") ?? ""), passMark: formId(form.get("pass")) });
  if (!error) revalidatePath("/", "layout");
  redirect(`/instructor?course=${courseId}&${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

/** Bars of the distribution card: letters, S and U, or score ranges, as the section shows its results. */
const RANGES = [["80–100", 80], ["70–79", 70], ["60–69", 60], ["50–59", 50], ["0–49", 0]] as const;

const FIRST = 12; // a year of medical students can be a few hundred: show who to look at first, fold the rest

function FollowUpCards({ list, courseId, said }: { list: { s: StudentRow; why: string[] }[]; courseId: number; said: Map<string, LastComment> }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {list.map(({ s, why }) => {
        const c = said.get(s.participant_id);
        return (
        <li key={s.participant_id}>
          <Link href={`/instructor/students/${s.participant_id}?course=${courseId}`} className="flex items-start gap-3 rounded-lg border border-line p-3 hover:border-accent">
            <GradeBadge grade={s.grade} />
            <span className="min-w-0">
              <span className="block font-medium tabular">{s.student_code} <span className="text-sm text-muted">· {fmt(s.latest)} คะแนน</span></span>
              <span className="mt-1 flex flex-wrap gap-1">
                {why.map((w) => <span key={w} className="rounded-full bg-[#f8e0de] px-2 py-0.5 text-xs text-bad">{w}</span>)}
              </span>
              {c && <span className="mt-1 block text-xs text-muted">ความเห็นล่าสุด {fmtDate(c.created_at)} · {afterComment(c, s.last_played)}</span>}
            </span>
          </Link>
        </li>
        );
      })}
    </ul>
  );
}

export default async function InstructorPage({ searchParams }: { searchParams: Promise<{ course?: string; game?: string; saved?: string; error?: string }> }) {
  const user = await requireRole("instructor");
  const courses = await instructorCourses(user.id);
  const { course: courseParam, game: gameParam, saved, error } = await searchParams;
  // one tab per game (R-31), then the sections of that game's courses
  const games = [...new Map(courses.map((c) => [c.game_id, { id: c.game_id, name: c.game_name }])).values()];
  const course = courses.find((c) => String(c.id) === courseParam)
    ?? courses.find((c) => c.game_id === gameParam) ?? courses[0];

  if (!course) {
    return <Shell user={user} nav={INSTRUCTOR_NAV}><Card><p className="text-muted">ยังไม่มีรายวิชาที่คุณสอน · รอเจ้าหน้าที่เพิ่มคุณเป็นผู้สอนของ section</p></Card></Shell>;
  }

  const [said, o, comps, phases, letters] = await Promise.all([latestComments(await getDb(), course.id), courseOverview(course.id), getCompetencies(course.game_id), getPhases(course.game_id), gradeLetters(course.game_id)]);
  const played = o.students.filter((s) => s.attempts > 0);
  const avgLatest = played.length ? played.reduce((a, s) => a + (s.latest ?? 0), 0) / played.length : null;
  const riskBelow = course.result_format === "su" ? course.pass_mark : FOLLOW_UP.below; // everyone with U is on the follow-up list
  const format = course.result_format;
  const groupOf = (s: StudentRow) => (format === "score" ? RANGES.find(([, min]) => (s.latest ?? 0) >= min)![0] : s.grade);
  const grades = (format === "score" ? RANGES.map(([name]) => name) : format === "su" ? ["S", "U"] : letters).map((g) => {
    const who = played.filter((s) => groupOf(s) === g).sort((a, b) => (a.latest ?? 0) - (b.latest ?? 0));
    return { grade: g, n: who.length, students: who.map((s) => ({ id: s.participant_id, code: s.student_code, total: s.latest })) };
  });

  const cohortComp = new Map(o.cohort.competency.map((c) => [c.competency_id, c.score]));
  const cohortPhase = new Map(o.cohort.phase.map((p) => [p.phase_id, p.score]));
  const heat = new Map(o.heat.map((h) => [`${h.participant_id}:${h.competency_id}`, h.score]));
  const atRisk = o.students
    .map((s) => ({ s, why: followUpReasons({ ...s, skills: comps.map((c) => ({ name: c.short_name, score: heat.get(`${s.participant_id}:${c.id}`) ?? null })) }, riskBelow) }))
    .filter((x) => x.why.length).sort((a, b) => (a.s.latest ?? -1) - (b.s.latest ?? -1));
  const [flagged, notPlayed] = [atRisk.filter((x) => x.s.attempts > 0), atRisk.filter((x) => x.s.attempts === 0)];
  const heatRows = o.students.map((s) => ({
    id: s.participant_id, code: s.student_code, latest: s.latest, grade: s.grade, best: s.best, average: s.average,
    attempts: s.attempts, lastPlayed: fmtDate(s.last_played), skills: comps.map((c) => heat.get(`${s.participant_id}:${c.id}`) ?? null),
  }));
  const weakest = comps.map((c) => ({ c, s: cohortComp.get(c.id) })).filter((x) => x.s != null).sort((a, b) => a.s! - b.s!)[0];

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <PageTitle
        title="ภาพรวมรุ่น"
        game={course.game_name}
        sub={`${course.code} ${course.name} · ภาค ${course.term} · ผลรอบล่าสุดของแต่ละคน`}
        right={
          <div className="flex flex-wrap items-center gap-2">
          <a href={`/instructor/export?course=${course.id}`} className="no-print rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            title="1 แถวต่อคน: คะแนนล่าสุด ดีที่สุด เฉลี่ย และทักษะ">
            ดาวน์โหลด CSV คะแนนรายคน
          </a>
          <a href={`/instructor/export?course=${course.id}&rounds=all`} className="no-print rounded-lg border border-accent bg-surface px-3 py-1.5 text-sm text-accent hover:bg-accent-soft"
            title="1 แถวต่อรอบที่เล่นจบ">
            CSV ทุกรอบ
          </a>
          <Link href={`/instructor/import?course=${course.id}`} className="no-print rounded-lg border border-accent bg-surface px-3 py-1.5 text-sm text-accent hover:bg-accent-soft">
            นำเข้าผลจาก CSV
          </Link>
          {games.length > 1 && (
            <nav className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-sm" aria-label="เลือกเกม">
              {games.map((g) => (
                <Link key={g.id} href={`/instructor?game=${g.id}`} aria-current={g.id === course.game_id ? "page" : undefined}
                  className={`rounded-md px-3 py-1 ${g.id === course.game_id ? "bg-accent text-white" : "text-muted hover:text-accent"}`}>
                  {g.name}
                </Link>
              ))}
            </nav>
          )}
          <nav className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-sm" aria-label="เลือก section">
            {courses.filter((c) => c.game_id === course.game_id).map((c) => (
              <Link key={c.id} href={`/instructor?course=${c.id}`} aria-current={c.id === course.id ? "page" : undefined}
                className={`rounded-md px-3 py-1 ${c.id === course.id ? "bg-accent text-white" : "text-muted hover:text-accent"}`}>
                sec {c.section}
              </Link>
            ))}
          </nav>
          </div>
        }
      />

      {saved && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">บันทึกรูปแบบผลแล้ว นักศึกษาใน section นี้เห็นแบบใหม่ทันที</p>}
      {error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {error}</p>}
      <CriteriaNote gameId={course.game_id} of="course" id={course.id} viewer="staff" />
      <ResultFormatForm key={course.id} courseId={course.id} rule={course} action={saveFormat} />

      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="นักศึกษาในรายวิชา" value={course.students} hint={`เล่นจบแล้ว ${played.length} คน`} />
          <Stat label="คะแนนเฉลี่ยรอบล่าสุด" value={fmt(avgLatest)} hint="เฉลี่ยจากคนที่เล่นแล้ว" />
          <Stat label="ควรติดตาม" value={<span className={atRisk.length ? "text-bad" : ""}>{atRisk.length}</span>} hint={`รวม < ${riskBelow}, ลดลง ≥ ${FOLLOW_UP.drop}, มีทักษะ < ${FOLLOW_UP.skillBelow} หรือยังไม่เล่นจบ`} />
          <Stat label="ทักษะที่รุ่นอ่อนที่สุด" value={<span className="text-lg">{weakest?.c.name ?? "–"}</span>}
            hint={weakest ? `เฉลี่ย ${fmt(weakest.s)} คะแนน` : undefined} />
        </div>

        {played.length === 0 && (
          <Card title={o.students.length === 0 ? "ยังไม่มีนักศึกษาใน section นี้" : "ยังไม่มีใครเล่นจบ"}>
            <p className="text-sm">{o.students.length === 0
              ? <>เพิ่มรหัสนักศึกษาก่อน แล้วผลจะขึ้นเองเมื่อมีคนเล่นจบ · <Link href={`/roster?course=${course.id}`} className="font-medium text-accent hover:underline">เปิดหน้ารายชื่อ</Link></>
              : <>กราฟจะขึ้นเมื่อมีคนเล่นจบ 1 รอบ · ถ้าเกมส่งผลเองไม่ได้ <Link href={`/instructor/import?course=${course.id}`} className="font-medium text-accent hover:underline">นำเข้าจากไฟล์ CSV</Link></>}</p>
          </Card>
        )}
        {played.length > 0 && <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3" title="ทักษะเฉลี่ยของรุ่น" sub={`ค่าเฉลี่ยรอบล่าสุดของ ${o.cohort.n} คน`}>
            <SkillRadarSwitch youLabel="ค่าเฉลี่ยรุ่น" showCohort={false}
              skills={comps.map((c) => ({ label: c.short_name, you: r(cohortComp.get(c.id)), target: c.target }))}
              phases={phases.map((p) => ({ label: p.name, you: r(cohortPhase.get(p.id)) }))} />
          </Card>
          <div className="grid gap-4 lg:col-span-2">
            <Card title={format === "score" ? "การกระจายคะแนน" : "การกระจายผลการเล่น"}
              sub={`รอบล่าสุดของแต่ละคน${format === "score" ? "" : ` · ${format === "su" ? "S/U" : "A–F"} คือผลการเล่นในเกม ไม่ใช่ผลของวิชา`} · กดแท่งหรือปุ่มเพื่อดูรายชื่อ`}>
              <GradeBars data={grades} courseId={course.id} />
            </Card>
            <Card title="หัวข้อที่รุ่นทำได้น้อยที่สุด" sub="ใช้วางแผนสอนเสริม">
              <ul className="grid gap-1.5">
                {o.hardest.map((t) => (
                  <li key={t.topic_id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-sm">
                    <span className="min-w-0 break-words" title={`${t.name} (${t.phase})`}>{t.name}<span className="text-xs text-muted"> · {t.phase}</span></span>
                    <ScoreBar score={t.score} />
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>}

        {o.students.length > 0 && <Card title="นักศึกษาที่ควรติดตาม"
          sub={`เข้าข้อใดข้อหนึ่ง: คะแนนรอบล่าสุดต่ำกว่า ${riskBelow}${course.result_format === "su" ? " (เส้นผ่านของ S/U)" : ""} · ลดลงจากรอบก่อนตั้งแต่ ${FOLLOW_UP.drop} คะแนน · มีทักษะใดต่ำกว่า ${FOLLOW_UP.skillBelow} · ยังไม่เคยเล่นจบ (กฎตายตัว ไม่ใช่การทำนาย) · เรียงจากคะแนนล่าสุดต่ำไปสูง คลิกเพื่อดูรายละเอียดรายคน`}>
          {atRisk.length === 0 && <p className="text-sm text-muted">ไม่มี</p>}
          <FollowUpCards list={flagged.slice(0, FIRST)} courseId={course.id} said={said} />
          {flagged.length > FIRST && (
            <details className="print-open mt-2">
              <summary className="cursor-pointer text-sm font-medium text-accent">ดูอีก {flagged.length - FIRST} คน</summary>
              <div className="mt-2"><FollowUpCards list={flagged.slice(FIRST)} courseId={course.id} said={said} /></div>
            </details>
          )}
          {notPlayed.length > 0 && (
            <details className="print-open mt-3 text-sm">
              <summary className="cursor-pointer font-medium text-bad">ยังไม่เคยเล่นจบ {notPlayed.length} คน</summary>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {notPlayed.map(({ s }) => {
                  const c = said.get(s.participant_id);
                  return <span key={s.participant_id}><Link href={`/instructor/students/${s.participant_id}?course=${course.id}`} className="tabular text-accent hover:underline">{s.student_code}</Link>{c && <span className="text-xs text-muted"> (ความเห็นล่าสุด {fmtDate(c.created_at)} · {afterComment(c, null)})</span>}</span>;
                })}
              </p>
            </details>
          )}
        </Card>}

        {o.students.length > 0 && <Card title="Heatmap ทักษะรายคน" sub="แถว = นักศึกษา · คอลัมน์ = ทักษะของรอบล่าสุด · กดหัวคอลัมน์เพื่อเรียง กดรหัสเพื่อดูรายคน · สีเขียว ≥ 80, เหลือง 60–79, แดง < 60">
          <Heatmap rows={heatRows} courseId={course.id} skills={comps.map((c) => ({ name: c.name, title: c.name_en ?? c.name }))} />
        </Card>}
      </div>
    </Shell>
  );
}

const r = (n: number | null | undefined) => (n == null ? null : Math.round(n));
