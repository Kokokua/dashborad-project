import Link from "next/link";
import { SkillExplorer, TrendChart } from "./charts";
import { CriteriaNote } from "./criteria-note";
import { Card, GradeBadge, ScoreBar, Stat, band, fmt, fmtDate } from "./ui";
import {
  MIN_COHORT, cohortVisible, getCompetencies, getMapping, getPhases, phaseScores, studentReport, type TopicScore,
} from "@/lib/queries";
import { getDb } from "@/lib/db";
import { confirmedOutcomes } from "@/lib/outcomes";
import { outcomeScore, passes, practiceSkills, type ResultRule } from "@/lib/scoring";

/** Tabs for a student enrolled in several games/courses (D-48, P-38); nothing when there is only one. */
export function CourseSwitcher({ courses, current, path, unread }: {
  courses: { course_id: number; game_name: string; code: string; section: string }[]; current: number; path: string;
  unread?: Map<number, number>; // new comments per course
}) {
  if (courses.length < 2) return null;
  return (
    <nav aria-label="เลือกเกม/รายวิชา" className="no-print mb-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">เกม/รายวิชา:</span>
      {courses.map((c) => (
        <Link key={c.course_id} href={`${path}?course=${c.course_id}`} aria-current={c.course_id === current ? "page" : undefined}
          className={`rounded-lg border px-3 py-1.5 ${c.course_id === current ? "border-accent bg-accent text-white" : "border-line bg-surface text-muted hover:border-accent hover:text-accent"}`}>
          {c.game_name} <span className="opacity-80">· {c.code} sec {c.section}</span>
          {!!unread?.get(c.course_id) && <span className="ml-2 rounded-full bg-[#fbeed6] px-2 py-0.5 text-xs font-medium text-warn">ความเห็นใหม่ {unread.get(c.course_id)}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Shared by the student's own page and the instructor's per-student page. */
export async function StudentReport({ participantId, courseId, viewer }: {
  participantId: string; courseId?: number; viewer: "student" | "instructor";
}) {
  const r = await studentReport(participantId, courseId);
  if (!r) return <Card><p className="text-muted">ไม่พบข้อมูลการลงทะเบียนรายวิชา</p></Card>;
  const [comps, phases, mapping, outcomes] = await Promise.all([
    getCompetencies(r.course.game_id), getPhases(r.course.game_id), getMapping(r.course.game_id), confirmedOutcomes(await getDb(), r.course.course_id)]);

  if (!r.latest) {
    return (
      <Card title="ยังไม่มีผลการเล่น">
        <p className="text-muted">
          {viewer === "student"
            ? `เมื่อเล่น ${r.course.game_name} จบหนึ่งรอบ ระบบจะคำนวณทักษะและแสดงผลที่หน้านี้`
            : "นักศึกษาคนนี้ยังไม่ได้เล่นเกมจนจบ ควรติดตาม"}
        </p>
      </Card>
    );
  }

  const cohortOk = cohortVisible("student", r.cohort.n);
  const showCohort = cohortVisible(viewer, r.cohort.n);
  const mine = new Map(r.latestCompetency.map((c) => [c.competency_id, c.score]));
  const cohortComp = new Map(r.cohort.competency.map((c) => [c.competency_id, c.score]));
  const myPhase = phaseScores(r.topics);
  const cohortPhase = new Map(r.cohort.phase.map((p) => [p.phase_id, p.score]));

  const skills = comps.map((c) => ({ id: c.id, label: c.short_name, you: round(mine.get(c.id)), cohort: showCohort ? round(cohortComp.get(c.id)) : null, target: c.target }));
  const metTargets = comps.filter((c) => (mine.get(c.id) ?? -1) >= c.target).length;
  const phaseAxes = phases.map((p) => ({ id: p.id, label: p.name, you: round(myPhase.get(p.id)), cohort: showCohort ? round(cohortPhase.get(p.id)) : null }));

  const delta = r.previous ? r.latest.total - r.previous.total : null;
  // M-1 (D-48): a leaf topic the game did not report counts as 0, so say how complete the round was
  const leafTopics = r.topics.filter((t) => t.metric != null);
  const reported = leafTopics.filter((t) => t.raw != null).length;
  const did = (t: TopicScore) => (t.raw == null ? "ไม่ได้เล่น" : `${t.metric === "move" ? "ย้าย" : "ผิด"} ${fmt(t.raw)}`);
  const ranked = comps.map((c) => ({ ...c, score: mine.get(c.id) ?? null })).filter((c) => c.score != null)
    .sort((a, b) => a.score! - b.score!);
  const weakest = practiceSkills(ranked); // below target only (D-47): a skill at 100 is never "practise more"
  const strongest = ranked.at(-1);

  const topicById = new Map(r.topics.map((t) => [t.topic_id, t]));
  const topicScoreById = new Map(r.topics.map((t) => [t.topic_id, t.score]));
  const leavesOf = (id: number): TopicScore[] => {
    const kids = r.topics.filter((t) => t.parent_id === id);
    return kids.length ? kids.flatMap((k) => leavesOf(k.topic_id)) : [topicById.get(id)!];
  };
  // sub-items share names ("Proper management"), so show "Intraoperative event 2 · Proper management"
  const label = (t: TopicScore) => (t.parent_id != null ? `${topicById.get(t.parent_id)?.name} · ${t.name}` : t.name);
  // leaf topics behind each skill, for the clickable spider chart
  const skillTopics = Object.fromEntries(comps.map((c) => [c.id,
    [...new Set(mapping.filter((m) => m.competency_id === c.id).flatMap((m) => leavesOf(m.topic_id)).filter(Boolean).map((t) => t.topic_id))]]));
  const practiceFor = (competencyId: number) =>
    mapping.filter((m) => m.competency_id === competencyId)
      .flatMap((m) => leavesOf(m.topic_id))
      .filter((t) => t && t.score != null && t.score < 100)
      .sort((a, b) => a.score! - b.score!)
      .slice(0, 3);

  return (
    <>
    <CriteriaNote gameId={r.course.game_id} of="participant" id={participantId} viewer={viewer === "student" ? "student" : "staff"} />
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="คะแนนรอบล่าสุด" value={fmt(r.latest.total)} hint={<>
          {delta == null ? `เล่นเมื่อ ${fmtDate(r.latest.completed_at)}`
            : <span className={delta >= 0 ? "text-good" : "text-bad"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)} จากรอบก่อน</span>}
          <Link href={`/attempts/${r.latest.attempt_id}?course=${r.course.course_id}`} className="no-print mt-1 block font-medium text-accent hover:underline">
            ดูที่มาของคะแนนรอบนี้ →
          </Link>
        </>}><GradeBadge grade={r.latest.grade} /></Stat>
        <Stat label="คะแนนดีที่สุด" value={fmt(r.best?.total)} hint={<>รอบที่ {r.best?.no} จาก {r.attempts.length} รอบที่เล่นจบ{r.course.result_format === "su" && <span className="block">S = ได้ตั้งแต่ {r.course.pass_mark} คะแนน</span>}</>}>
          <GradeBadge grade={r.best?.grade} />
        </Stat>
        <Stat label="ถึงเป้าหมายแล้ว" value={`${metTargets}/${comps.length}`} hint="ทักษะที่คะแนนรอบล่าสุดถึงเป้าของทักษะนั้น" />
        <Stat label="ทักษะที่ดีที่สุด" value={<span className="text-lg">{strongest?.name ?? "–"}</span>}
          hint={strongest ? `${fmt(strongest.score)} คะแนน` : undefined} />
      </div>

      {outcomes.length > 0 && (
        <Card title="ผลตาม Learning outcome (LO) ของรายวิชา" sub="สิ่งที่ต้องทำได้หลังเรียน ตามที่อาจารย์ยืนยัน · คะแนนรอบล่าสุด เฉลี่ยจากหัวข้อในเกมที่ตรงกัน กดที่แต่ละข้อเพื่อดูหัวข้อ">
          <ul className="grid gap-2">
            {outcomes.map((o) => ({ ...o, score: outcomeScore(o.topic_ids, topicScoreById) })).map((o) => (
              <li key={o.id}>
                <details>
                  <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-bg">
                    <span className="min-w-0 break-words font-medium">{o.name}{" "}
                      {o.score != null && (passes(o.score, o.pass_mark)
                        ? <span className="whitespace-nowrap text-xs font-normal text-good">ผ่านแล้ว</span>
                        : <span className="whitespace-nowrap text-xs font-normal text-bad">ยังไม่ผ่าน (ต้องได้ {o.pass_mark})</span>)}
                    </span><ScoreBar score={o.score} />
                  </summary>
                  <ul className="mb-2 ml-4 grid gap-0.5 border-l border-line pl-3">
                    {o.topic_ids.map((id) => (
                      <li key={id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-xs text-muted">
                        <span className="min-w-0 break-words">{topicById.get(id)?.name}</span><ScoreBar score={topicScoreById.get(id) ?? null} />
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {outcomes.length === 0 && viewer === "instructor" && (
        <p className="rounded-lg border border-line bg-surface p-3 text-sm text-muted">
          section นี้ยังไม่ได้ยืนยัน learning outcome นักศึกษาจึงยังไม่เห็นผลตาม LO ·{" "}
          <Link href={`/instructor/outcomes?course=${r.course.course_id}`} className="font-medium text-accent hover:underline">ตรวจร่างจากทีมเกม</Link>
        </p>
      )}

      {reported < leafTopics.length && (
        <p className={`rounded-lg p-3 text-sm ${band(65).bg}`}>
          รอบล่าสุดเล่นครบ {reported}/{leafTopics.length} หัวข้อ · หัวข้อที่เกมไม่ได้ส่งมานับเป็น 0 คะแนน
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="แผนภาพทักษะ (spider chart)"
          sub={showCohort ? `รอบล่าสุดเทียบค่าเฉลี่ยรุ่น (sec ${r.course.section}, ${r.cohort.n} คนที่เล่นแล้ว)` : "รอบล่าสุด"}>
          <SkillExplorer skills={skills} phases={phaseAxes} showCohort={showCohort}
            initialSkill={(weakest.length ? weakest : ranked).find((c) => skillTopics[c.id].length > 0)?.id} skillTopics={skillTopics}
            topics={r.topics.filter((t) => t.metric != null).map((t) => ({ id: t.topic_id, label: label(t), phaseId: t.phase_id, score: t.score, raw: t.raw, metric: t.metric }))}
            note={!cohortOk ? `ค่าเฉลี่ยรุ่นจะแสดงเมื่อมีผู้เล่นอย่างน้อย ${MIN_COHORT} คน` : undefined} />
        </Card>

        <Card className="lg:col-span-2" title="ควรฝึกเพิ่ม" sub="ทักษะที่ยังต่ำกว่าเป้าหมายในรอบล่าสุด (สูงสุด 3 ทักษะ) และหัวข้อในเกมที่ควรกลับไปเล่นซ้ำ">
          {weakest.length === 0 && ranked.length > 0 && (
            <p className="rounded-lg bg-[#e3f1e4] p-3 text-sm text-good">
              ทุกทักษะถึงเป้าหมายแล้ว · หัวข้อที่ยังไม่เต็มดูได้ที่แผนภาพทักษะ
            </p>
          )}
          {weakest.length > 0 && <ol className="grid gap-3">
            {weakest.map((c) => {
              const b = band(c.score);
              const items = practiceFor(c.id);
              return (
                <li key={c.id} className={`rounded-lg p-3 ${b.bg}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{c.name}</span>
                    <span className={`text-lg font-semibold tabular ${b.text}`}>{fmt(c.score)}</span>
                  </div>
                  <p className="text-xs">{c.description}</p>
                  {items.length > 0 && (
                    <ul className="mt-2 grid gap-1 text-sm">
                      {items.map((t) => (
                        <li key={t.topic_id} className="flex justify-between gap-2">
                          <span className="min-w-0 break-words" title={label(t)}>{label(t)}</span>
                          <span className="shrink-0 tabular">
                            {t.raw == null ? did(t) : `${did(t)} ครั้ง`} · {fmt(t.score)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="แนวโน้มคะแนนรวม" sub={`ทุกรอบที่เล่นจบ${trendNote(r.course)}${viewer === "student" ? "" : " · เล่นโจทย์เดิมซ้ำ คะแนนอาจเพิ่มเพราะจำโจทย์ได้ด้วย"}`}>
          {r.attempts.length > 1
            ? <TrendChart points={r.attempts.map((a) => ({ label: `รอบ ${a.no}`, total: a.total }))}
                lines={r.course.result_format === "grade" ? [{ y: 80, label: "A" }, { y: 60, label: "C" }] : r.course.result_format === "su" ? [{ y: r.course.pass_mark, label: "S" }] : []} />
            : <p className="py-8 text-center text-sm text-muted">เล่นอย่างน้อย 2 รอบเพื่อดูแนวโน้ม</p>}
        </Card>
        <Card className="lg:col-span-2" title="ประวัติการเล่น">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th scope="col" className="py-1 font-medium">รอบ</th><th scope="col" className="font-medium">วันที่</th><th scope="col" className="text-right font-medium">คะแนน</th>{r.course.result_format !== "score" && <th scope="col" className="text-right font-medium">ผล</th>}<th scope="col" className="no-print text-right font-medium"><span className="sr-only">ที่มาของคะแนน</span></th></tr></thead>
              <tbody>
                {[...r.attempts].reverse().map((a) => (
                  <tr key={a.attempt_id} className="border-t border-line">
                    <td className="py-1.5">{a.no}</td>
                    <td>{fmtDate(a.completed_at)}</td>
                    <td className="text-right tabular">{fmt(a.total)}</td>
                    {r.course.result_format !== "score" && <td className="text-right"><GradeBadge grade={a.grade} /></td>}
                    <td className="no-print text-right"><Link href={`/attempts/${a.attempt_id}?course=${r.course.course_id}`} className="text-xs text-accent hover:underline" aria-label={`ที่มาของคะแนนรอบ ${a.no}`}>ที่มา</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title={`รายละเอียดทักษะ ${comps.length} ด้าน`} sub="เทียบกับเป้าหมายของแต่ละทักษะ · กดที่ทักษะเพื่อดูหัวข้อในเกมที่สร้างทักษะนั้น">
        <ul className="grid gap-1.5">
          {comps.map((c) => {
            const score = mine.get(c.id) ?? null;
            const gap = score == null ? null : c.target - score;
            const items = mapping.filter((m) => m.competency_id === c.id).flatMap((m) => leavesOf(m.topic_id)).filter(Boolean);
            return (
              <li key={c.id}>
                <details>
                  <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-x-3 rounded-md sm:grid-cols-[minmax(0,1fr)_9rem_6.5rem] px-1 py-1 text-sm hover:bg-bg">
                    <span className="col-span-2 min-w-0 break-words sm:col-span-1"><span className="font-medium">{c.name}</span> <span className="text-xs text-muted">{c.name_en}</span></span>
                    <ScoreBar score={score} />
                    <span className={`text-right text-xs tabular ${gap != null && gap > 0 ? "text-bad" : "text-good"}`}>
                      {gap == null ? "–" : gap > 0 ? `ขาดอีก ${fmt(gap)} (เป้า ${fmt(c.target)})` : `ถึงเป้า ${fmt(c.target)}`}
                    </span>
                  </summary>
                  <ul className="mb-2 ml-4 grid gap-0.5 border-l border-line pl-3">
                    {items.map((t) => (
                      <li key={t.topic_id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-xs text-muted">
                        <span className="min-w-0 break-words" title={label(t)}>{label(t)} · {did(t)}</span><ScoreBar score={t.score} />
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      </Card>

      {r.attempts.length > 1 && (
        <Card title="ทักษะรายรอบ" sub="ดูว่าคะแนนทักษะไหนเพิ่มหรือลดระหว่างรอบ · สีเขียว ≥ 80, เหลือง 60–79, แดง < 60">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0.5 text-sm">
              <thead>
                <tr className="text-xs text-muted">
                  <th scope="col" className="px-2 py-1 text-left font-medium">รอบ</th>
                  <th scope="col" className="px-1 font-medium">รวม</th>
                  {comps.map((c) => <th scope="col" key={c.id} className="px-1 font-medium" title={c.name}>{c.short_name}</th>)}
                </tr>
              </thead>
              <tbody>
                {r.attempts.map((a) => {
                  const byComp = new Map(r.competencyByAttempt.filter((x) => x.attempt_id === a.attempt_id).map((x) => [x.competency_id, x.score]));
                  return (
                    <tr key={a.attempt_id}>
                      <td className="whitespace-nowrap px-2 py-1">รอบ {a.no} <span className="text-xs text-muted">· {fmtDate(a.completed_at)}</span></td>
                      <td className="px-1 text-center"><span className="inline-flex items-center gap-1 tabular">{fmt(a.total)}<GradeBadge grade={a.grade} /></span></td>
                      {comps.map((c) => {
                        const v = byComp.get(c.id);
                        const b = band(v);
                        return <td key={c.id} className={`rounded px-1 py-1 text-center tabular ${b.bg} ${b.text}`}>{fmt(v)}</td>;
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="คะแนนรายหัวข้อ (รอบล่าสุด)" sub="ตามเกณฑ์ของเกมนี้: คะแนนเต็มเมื่อทำผิดไม่เกินจำนวนที่กำหนด และลดลงตามจำนวนครั้งที่ผิด">
        <div className="grid gap-5 md:grid-cols-2">
          {phases.map((p) => (
            <div key={p.id} className="min-w-0">
              <h3 className="mb-1 flex items-baseline justify-between text-sm font-semibold">
                <span>{p.name}</span><span className={`tabular ${band(myPhase.get(p.id)).text}`}>{fmt(myPhase.get(p.id))}</span>
              </h3>
              <ul className="grid gap-1">
                {r.topics.filter((t) => t.phase_id === p.id && t.parent_id == null).map((t) => {
                  const kids = r.topics.filter((k) => k.parent_id === t.topic_id);
                  return (
                    <li key={t.topic_id}>
                      {kids.length ? (
                        <details>
                          <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-sm">
                            <span className="min-w-0 break-words" title={t.name}>{t.name}</span><ScoreBar score={t.score} />
                          </summary>
                          <ul className="mb-1 ml-4 grid gap-0.5 border-l border-line pl-3">
                            {kids.map((k) => (
                              <li key={k.topic_id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-xs text-muted">
                                <span className="min-w-0 break-words" title={k.name}>{k.name} · {did(k)}</span><ScoreBar score={k.score} />
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <div className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2 text-sm">
                          <span className="min-w-0 break-words" title={t.name}>{t.name}</span><ScoreBar score={t.score} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </div>
    </>
  );
}

const trendNote = (c: ResultRule) => c.result_format === "grade" ? " เส้นประคือเกณฑ์ระดับ A (80) และ C (60) · A–F คือระดับผลการเล่นในเกม ไม่ใช่เกรดวิชา"
  : c.result_format === "su" ? ` เส้นประคือเส้นผ่าน (${c.pass_mark}) · S/U คือผลการเล่นในเกม ไม่ใช่ผลของวิชา` : "";

const round = (n: number | null | undefined) => (n == null ? null : Math.round(n));
