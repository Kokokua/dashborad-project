// Trace of one play round (R-32, D-31, R6-5): the JSON the game sent → each topic's score → each skill.
// Admin sees every round without identity; instructors see rounds of students they teach; students see their own.
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { one } from "@/lib/db";
import { formId, isUuid } from "@/lib/form";
import { attemptTrace, instructorCanSeeAttempt, participantForUser } from "@/lib/queries";
import { CriteriaNote } from "@/components/criteria-note";
import { Card, GradeBadge, More, PageTitle, ScoreBar, Shell, fmt, fmtDateTime } from "@/components/ui";
import { ADMIN_NAV } from "../../admin/nav";
import { INSTRUCTOR_NAV } from "../../instructor/nav";

const METRIC: Record<string, string> = { retry: "ครั้งที่ผิด", move: "ครั้งที่ย้าย" };
const VERB: Record<string, string> = { retry: "ผิด", move: "ย้าย" };

export default async function AttemptTrace({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ course?: string }> }) {
  const user = await requireRole("student", "instructor", "admin");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const t = await attemptTrace(id, formId((await searchParams).course ?? null), user.role === "instructor" ? user.id : 0);
  if (!t) notFound();

  const allowed = user.role === "admin"
    || (user.role === "instructor" && (await instructorCanSeeAttempt(user.id, t.attempt_id)))
    || (user.role === "student" && (await participantForUser(user.id))?.id === t.participant_id);
  if (!allowed) notFound();

  // DITC works with pseudonyms only (A-07); people who teach or own the round see the student code
  const who = user.role === "admin"
    ? `รหัสแฝง ${t.participant_id.slice(0, 8)}…`
    : `รหัส ${(await one<{ student_code: string }>(
        "select u.student_code from participant p join app_user u on u.id = p.user_id where p.id = $1", [t.participant_id]))?.student_code}`;
  const nav = user.role === "instructor" ? INSTRUCTOR_NAV
    : user.role === "admin" ? ADMIN_NAV : [{ href: "/me", label: "ทักษะของฉัน" }];
  const back = user.role === "instructor" ? { href: `/instructor/students/${t.participant_id}?course=${t.course_id}`, label: "← กลับไปหน้ารายคน" }
    : user.role === "admin" ? { href: "/admin", label: "← กลับไป Monitoring" } : { href: `/me?course=${t.course_id}`, label: "← กลับไปทักษะของฉัน" };
  const reportPage = user.role === "student" ? "ทักษะของฉัน" : "รายคน";
  const isStudent = user.role === "student";

  const topicById = new Map(t.topics.map((x) => [x.topic_id, x]));
  const topicByCode = new Map(t.topics.map((x) => [x.code, x]));
  const depth = (parent: number | null) => (parent == null ? 0 : 1);
  const hasChildren = new Set(t.topics.filter((x) => x.parent_id != null).map((x) => x.parent_id));
  // DITC sees only the keys the scoring uses, so a game that puts personal data in a payload can't leak it here (A-07)
  // and even those keys are free text on start/end events, so strings are cut short and long digit runs masked
  const ADMIN_KEYS = ["topic", "value", "duration_sec"];
  const mask = (s: string) => s.replace(/\d{6,}/g, "•••");
  const shownPayload = (p: Record<string, unknown>) => user.role !== "admin" ? p : Object.fromEntries(Object.entries(p)
    .filter(([k, v]) => ADMIN_KEYS.includes(k) && (typeof v === "number" || typeof v === "string"))
    .map(([k, v]) => [k, typeof v === "string" ? mask(v.slice(0, 60)) : v]));
  const shownEventId = (id: string | null) => (user.role === "admin" && id ? mask(id) : id);

  // one plain-language line per event; the JSON itself is folded underneath
  const describe = (type: string, p: Record<string, unknown>) => {
    if (type === "attempt_started") return "เริ่มเล่นรอบนี้";
    if (type === "attempt_completed") return "จบรอบ → ระบบคิดคะแนน";
    if (type === "topic_completed") {
      const topic = topicByCode.get(String(p.topic));
      return `จบหัวข้อ “${topic?.name ?? String(p.topic)}” · ${VERB[topic?.metric ?? ""] ?? "ค่า"} ${String(p.value)} ครั้ง`;
    }
    return type;
  };

  const skillFrom = (competencyId: number) => t.mapping.filter((m) => m.competency_id === competencyId)
    .flatMap((m) => { const topic = topicById.get(m.topic_id); return topic ? [{ topic, weight: m.weight }] : []; });
  const pct = (w: number) => `${Math.round(w * 100)}%`;

  // worked examples taken from this round: a topic that lost some points, and a skill built from several topics
  const leaves = t.topics.filter((x) => x.metric && x.raw != null && x.score != null);
  const topicEx = leaves.find((x) => x.score! > 0 && x.score! < 100) ?? leaves.find((x) => x.max! > x.min!);
  const clamped = topicEx && (topicEx.raw! < topicEx.min! || topicEx.raw! > topicEx.max!);
  const skillExs = t.skills.map((s) => ({ s, from: skillFrom(s.competency_id).filter((f) => f.topic.score != null) }));
  const skillEx = skillExs.find((x) => x.from.length >= 2) ?? skillExs.find((x) => x.from.length === 1);

  const from = t.course_id && user.role !== "admin" ? `?course=${t.course_id}` : "";
  const r = t.round;
  const fromCsv = t.events.some((e) => e.event_id === "csv:start"); // entered by the instructor, not sent by the game
  // M-1 (D-48): sub-topics the game did not send count as 0, but only in a scored round
  // (a round still being played, or one with nothing reported, has no score at all; its raw values are written
  // to topic_result only when the round is scored, so an open round would always read "0 of y" here)
  const leafRows = t.topics.filter((x) => x.metric);
  const sent = leafRows.filter((x) => x.raw != null).length;
  const scored = t.total != null;
  const isLatest = r.no != null && r.no === r.of;
  // a finished round whose topics all lacked a value gets no result row, so it has no number either
  const finishedNoScore = r.no == null && t.status === "completed";

  return (
    <Shell user={user} nav={nav}>
      <Link href={back.href} className="no-print text-sm text-accent hover:underline">{back.label}</Link>
      <PageTitle title={r.no != null ? `ที่มาของคะแนน รอบที่ ${r.no} จาก ${r.of}` : finishedNoScore ? "ที่มาของคะแนน (รอบที่จบแต่ไม่มีคะแนน)" : "ที่มาของคะแนน (รอบที่ยังไม่จบ)"} game={t.game_name}
        sub={`${who}${fromCsv ? " · นำเข้าจากไฟล์ CSV" : ""} · ${t.completed_at ? `เล่นจบ ${fmtDateTime(t.completed_at)}` : `เริ่ม ${fmtDateTime(t.started_at)}`}`}
        right={t.total != null && (
          <div className="flex items-center gap-2"><span className="text-sm text-muted">คะแนนรวมรอบนี้</span>
            <span className="text-2xl font-semibold tabular">{fmt(t.total)}</span><GradeBadge grade={t.grade} /></div>
        )} />

      <CriteriaNote gameId={t.game_id} of="attempt" id={t.attempt_id} viewer={user.role === "student" ? "student" : "staff"} />
      {r.no != null && r.of > 1 && (
        <nav aria-label="เลือกรอบ" className="no-print mb-3 flex flex-wrap gap-2 text-sm">
          {r.prev
            ? <Link href={`/attempts/${r.prev}${from}`} className="rounded-lg border border-line bg-surface px-3 py-1.5 hover:border-accent hover:text-accent">← รอบที่ {r.no - 1}</Link>
            : <span className="rounded-lg border border-line px-3 py-1.5 text-muted">← รอบก่อน</span>}
          {r.next
            ? <Link href={`/attempts/${r.next}${from}`} className="rounded-lg border border-line bg-surface px-3 py-1.5 hover:border-accent hover:text-accent">รอบที่ {r.no + 1} →</Link>
            : <span className="rounded-lg border border-line px-3 py-1.5 text-muted">รอบถัดไป →</span>}
          {!isLatest && r.latest && <Link href={`/attempts/${r.latest}${from}`} className="px-1 py-1.5 text-accent hover:underline">ไปรอบล่าสุด (รอบที่ {r.of})</Link>}
        </nav>
      )}

      <div className="mb-4 max-w-3xl rounded-lg border border-accent bg-accent-soft px-3 py-2 text-sm">
        {r.no != null ? (
          <>
            <p><strong>คะแนนในหน้านี้มาจากรอบที่ {r.no} รอบเดียว</strong> ไม่ใช่ค่าเฉลี่ยของหลายรอบ ·{" "}
              {isLatest ? `นี่คือรอบล่าสุด ซึ่งเป็นรอบที่หน้า${reportPage}ใช้แสดงผล` : `หน้า${reportPage}แสดงรอบล่าสุด (รอบที่ ${r.of})`}</p>
            <More summary="คะแนนรวมกับทักษะต่างกันอย่างไร" className="mt-1 text-sm">
              คะแนนรวมมาจากคะแนนหัวข้อในขั้นที่ 2 (เฉลี่ยตามน้ำหนักหัวข้อ) · ทักษะในขั้นที่ 3 คิดแยกจากหัวข้อเดียวกัน จึงไม่ทำให้คะแนนรวมเปลี่ยน
            </More>
          </>
        ) : finishedNoScore ? (
          <p><strong>รอบนี้จบแล้วแต่ไม่มีหัวข้อที่ได้คะแนน</strong> จึงไม่นับเป็นรอบที่เล่นจบ และไม่อยู่ในประวัติการเล่น</p>
        ) : (
          <p><strong>รอบนี้ยังไม่จบ จึงยังไม่มีคะแนน</strong> · ระบบคิดคะแนนเมื่อเกมส่ง <code>attempt_completed</code> ถ้าเกมเล่นต่อด้วยรหัสรอบเดิม รอบนี้จะได้คะแนนเมื่อจบ</p>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={isStudent ? `1. เกมบันทึกอะไรไว้ (${t.events.length} รายการ)` : `1. เกมส่งอะไรมา (${t.events.length} รายการ)`}
          sub={isStudent
            ? "ทุกครั้งที่คุณจบหัวข้อ เกมบอกระบบว่าทำผิดกี่ครั้ง พร้อมเวลาที่ส่งมา เรียงตามลำดับที่เกิดขึ้น"
            : "ทุกครั้งที่ผู้เล่นจบหัวข้อ เกมส่งข้อความสั้น ๆ (event) บอกว่าทำผิดกี่ครั้ง · กดที่แต่ละบรรทัดเพื่อดู JSON ที่ได้รับจริง"}>
          <ol className="grid gap-1.5">
            {t.events.map((e) => isStudent ? (
              // students are not technical (D-49): one plain line and the time, no JSON
              <li key={e.id} className="flex items-baseline justify-between gap-3 rounded-lg border border-line px-2 py-1.5 text-sm">
                <span>{describe(e.type, e.payload)}</span>
                <span className="shrink-0 text-xs text-muted">{fmtDateTime(e.received_at)}</span>
              </li>
            ) : (
              <li key={e.id} className="rounded-lg border border-line">
                <details>
                  <summary className="cursor-pointer px-2 py-1.5 text-sm">
                    <span>{describe(e.type, e.payload)}</span>{" "}
                    <span className="text-xs text-muted">· {fmtDateTime(e.received_at)}</span>
                  </summary>
                  <pre className="whitespace-pre-wrap break-all border-t border-line bg-bg px-2 py-1.5 text-xs leading-snug">
                    {JSON.stringify({ attempt: t.attempt_id, event: e.type, event_id: shownEventId(e.event_id), occurred_at: e.occurred_at, payload: shownPayload(e.payload) }, null, 2)}
                  </pre>
                </details>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-muted">
            {user.role === "admin"
              ? "รหัสนักศึกษาถูกแยกเก็บเป็นรหัสแฝงก่อนบันทึก · มุมมอง DITC แสดงเฉพาะข้อมูลที่ใช้คิดคะแนน"
              : isStudent
                ? "ข้อมูลการเล่นไม่เก็บรหัสนักศึกษาไว้คู่กัน (ระบบใช้รหัสแทนตัว)"
                : "รหัสนักศึกษาถูกแยกเก็บเป็นรหัสแฝงก่อนบันทึก จึงไม่อยู่ใน JSON ที่บันทึกไว้"} · รหัสรอบ {t.attempt_id.slice(0, 8)}…
          </p>
        </Card>

        <Card title="2. คะแนนรายหัวข้อ" sub="แต่ละหัวข้อเริ่มที่ 100 แล้วลดลงตามจำนวนครั้งที่ผิด: ผิดไม่เกินค่า min ได้ 100 ผิดถึงค่า max ขึ้นไปได้ 0 ระหว่างนั้นลดลงเท่า ๆ กัน">
          {topicEx && (
            <p className="mb-3 rounded-lg bg-bg p-2 text-xs">
              <span className="font-medium">ตัวอย่างจากรอบนี้:</span> {topicEx.name} {VERB[topicEx.metric!] ?? ""} {topicEx.raw} ครั้ง (เกณฑ์ {topicEx.min}–{topicEx.max})
              <span className="mt-0.5 block font-mono">100 − ({topicEx.raw} − {topicEx.min}) ÷ ({topicEx.max} − {topicEx.min}) × 100{clamped ? " จำกัด 0–100" : ""} = {fmt(topicEx.score)}</span>
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th scope="col" className="py-1 font-medium">หัวข้อ</th>
                  <th scope="col" className="text-right font-medium">ค่าที่นับ</th>
                  <th scope="col" className="px-2 text-right font-medium">min–max</th>
                  <th scope="col" className="text-right font-medium">คะแนน</th>
                </tr>
              </thead>
              <tbody>
                {t.topics.map((x) => (
                  <tr key={x.topic_id} className="border-t border-line align-top">
                    <td className="py-1.5" style={{ paddingLeft: depth(x.parent_id) * 16 }}>
                      <span className={x.parent_id == null ? "font-medium" : ""}>{x.name}</span>
                      <span className="block font-mono text-xs text-muted">{x.code}{x.metric ? ` · ${METRIC[x.metric] ?? x.metric}` : hasChildren.has(x.topic_id) ? " · เฉลี่ยข้อย่อย" : ""}</span>
                    </td>
                    <td className="text-right tabular">{x.raw ?? (x.metric && scored ? "ไม่ได้ส่ง" : "–")}</td>
                    <td className="px-2 text-right tabular text-muted">{x.metric ? `${x.min}–${x.max}` : ""}</td>
                    <td className="text-right font-medium tabular">{fmt(x.score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">สูตร: 100 − (ค่าที่นับ − min) ÷ (max − min) × 100 จำกัด 0–100 · หัวข้อที่มีข้อย่อยใช้ค่าเฉลี่ยของข้อย่อย{scored ? ` · เกมส่งมา ${sent} จาก ${leafRows.length} หัวข้อย่อย หัวข้อที่ไม่ได้ส่งนับเป็น 0` : ""}</p>
        </Card>

        <Card title="3. ทักษะ" sub="แต่ละทักษะคือค่าเฉลี่ยของหัวข้อที่อาจารย์ผูกไว้กับทักษะนั้น หัวข้อที่น้ำหนัก (×%) มากกว่ามีผลมากกว่า">
          {skillEx && (
            <p className="mb-3 rounded-lg bg-bg p-2 text-xs">
              <span className="font-medium">ตัวอย่างจากรอบนี้:</span> {skillEx.s.name}
              <span className="mt-0.5 block font-mono">
                {skillEx.from.length === 1 ? `= คะแนนหัวข้อ ${fmt(skillEx.from[0].topic.score)}`
                  : `(${skillEx.from.map((f) => `${fmt(f.topic.score)}×${pct(f.weight)}`).join(" + ")}) ÷ (${skillEx.from.map((f) => pct(f.weight)).join(" + ")}) ≈ ${fmt(skillEx.s.score)}`}
              </span>
            </p>
          )}
          <ul className="grid gap-3">
            {t.skills.map((s) => {
              const from = skillFrom(s.competency_id);
              // topics without a score are skipped by the weighted mean, so they get no share
              const sum = from.reduce((a, f) => a + (f.topic.score != null ? f.weight : 0), 0);
              return (
                <li key={s.competency_id} className="rounded-lg border border-line p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{s.name}</span><span className="text-lg font-semibold tabular">{fmt(s.score)}</span>
                  </div>
                  <ScoreBar score={s.score} />
                  {from.length === 0 ? <p className="mt-1.5 text-xs text-muted">ยังไม่ได้ผูกหัวข้อเข้าทักษะนี้</p> : (
                    <ul className="mt-1.5 grid gap-0.5 text-xs text-muted">
                      {from.map((f) => (
                        <li key={f.topic.topic_id} className="flex justify-between gap-2">
                          <span>
                            {f.topic.name}{hasChildren.has(f.topic.topic_id) ? " (เฉลี่ยข้อย่อย)" : ""}{" "}
                            <span className="font-mono">×{pct(f.weight)}</span>
                            {sum > 0 && f.topic.score != null && <span> · สัดส่วน {Math.round((f.weight / sum) * 100)}%</span>}
                          </span>
                          <span className="tabular">{fmt(f.topic.score)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-muted">×% คือน้ำหนัก mapping ในหน้าเกณฑ์ · สัดส่วนคือส่วนที่หัวข้อนั้นมีผลต่อทักษะในรอบนี้</p>
        </Card>
      </div>
    </Shell>
  );
}
