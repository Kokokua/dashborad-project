// Smoke check: build the in-memory DB exactly like the app does and print a few aggregates.
// Run: pnpm check:seed
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../src/lib/db";
import { seedDatabase } from "../src/lib/seed";

const db = new PGlite();
await applySchema(db);
const t0 = Date.now();
await seedDatabase(db);
console.log(`seed: ${Date.now() - t0} ms`);

const q = async (sql: string) => (await db.query(sql)).rows;
console.log(await q(`select
  (select count(*) from app_user where role='student') students,
  (select count(*) from attempt) attempts,
  (select count(*) from attempt where status='completed') completed,
  (select count(*) from event) events,
  (select count(*) from ingest_log where status='rejected') rejected,
  (select count(*) from topic where metric is not null) leaf_topics`));
console.log(await q(`select grade, count(*)::int n, round(avg(total_score),1) avg from attempt_result group by grade order by grade`));
console.log(await q(`select c.name, round(avg(cr.score),1) avg from competency_result cr join competency c on c.id=cr.competency_id group by c.name, c.sort order by c.sort`));
const leaked = await q(`select count(*)::int n from event where payload::text ~ '67999'`);
if ((leaked[0] as { n: number }).n !== 0) throw new Error("student code leaked into event payloads");
console.log("ok: no student codes stored in play events");

// rejected events must not leave a half-created attempt behind
const { ingestEvent, rescoreGame } = await import("../src/lib/ingest");
const before = Number((await q("select count(*)::int n from attempt"))[0].n);
const r = await ingestEvent(db, "anest_sim", {
  participant: { student_code: "679990001" }, activity: "anest_sim:case1", attempt: crypto.randomUUID(),
  event: "topic_completed", event_id: "nope-1", occurred_at: new Date().toISOString(), payload: { topic: "nope", value: 1 },
});
const after = Number((await q("select count(*)::int n from attempt"))[0].n);
if (r.ok || after !== before) throw new Error("rejected event created an attempt");
console.log("ok: rejected event leaves no attempt");

// editing the framework and re-scoring changes results (stricter WHO checklist -> lower safety scores)
const avgSafety = async () => Number((await q(`select avg(cr.score)::float8 s from competency_result cr
  join competency c on c.id = cr.competency_id where c.code = 'safety'`))[0].s);
const s0 = await avgSafety();
await db.query("update topic set max_value = 6 where code = 'who_checklist'");
const n = await rescoreGame(db, "anest_sim");
const s1 = await avgSafety();
if (!(s1 < s0)) throw new Error(`rescore did not lower safety (${s0} -> ${s1})`);
console.log(`ok: rescored ${n} attempts, safety avg ${s0.toFixed(1)} -> ${s1.toFixed(1)}`);

// the Excel transcription is complete: every leaf has a valid range, every top-level topic feeds a skill
const badLeaves = await q(`select code from topic where metric is not null and (min_value is null or max_value is null or max_value <= min_value)`);
const unmapped = await q(`select t.code from topic t where t.parent_id is null
  and not exists (select 1 from topic_competency tc where tc.topic_id = t.id)
  and not exists (select 1 from topic c join topic_competency tc on tc.topic_id = c.id where c.parent_id = t.id)`);
if (badLeaves.length || unmapped.length) throw new Error(`framework gaps: ${JSON.stringify({ badLeaves, unmapped })}`);
console.log("ok: every leaf topic has a valid min/max and every top-level topic maps to a skill");

// a new game can be added from a JSON template and scored without code changes
const { importFramework } = await import("../src/lib/import-framework");
const { readFileSync: read } = await import("node:fs");
const tpl = JSON.parse(read("docs/framework-template.json", "utf8"));
const bad = await importFramework(db, { ...tpl, mapping: { nope: ["crisis"] } });
if (bad.ok) throw new Error("template with a bad mapping was accepted");
// mapping may only use the game's own declared skills, and skill codes must be unique (R-28)
const undeclared = await importFramework(db, { ...tpl, mapping: { ...tpl.mapping, cs_fluid: ["safety"] } });
const dupSkill = await importFramework(db, { ...tpl, competencies: [...tpl.competencies, tpl.competencies[0]] });
if (undeclared.ok || !undeclared.errors.some((e) => e.includes("safety"))) throw new Error("mapping to an undeclared skill was accepted");
if (dupSkill.ok || !dupSkill.errors.some((e) => e.includes("รหัสทักษะซ้ำ"))) throw new Error("duplicate skill code was accepted");
// P-28: "check before adding" reports what would be added and writes nothing
const countFor = async () => Number((await q(`select (select count(*) from topic where game_id = '${tpl.game.id}')
  + (select count(*) from competency where game_id = '${tpl.game.id}') + (select count(*) from phase where game_id = '${tpl.game.id}')
  + (select count(*) from activity where game_id = '${tpl.game.id}') as n`))[0].n);
const beforeDry = await countFor();
const dry = await importFramework(db, tpl, { dryRun: true });
if (!dry.ok || !dry.dryRun || dry.summary.topics !== 7 || dry.summary.skills !== tpl.competencies.length || (await countFor()) !== beforeDry) {
  throw new Error(`dry run wrong or it wrote rows: ${JSON.stringify({ dry, beforeDry, after: await countFor() })}`);
}
console.log(`ok: checking a template first writes nothing and reports ${dry.summary.phases} phases, ${dry.summary.topics} topics, ${dry.summary.skills} skills, ${dry.summary.links} links`);
// what the import cannot store, or would silently leave out, is already found by the check
const [ph, sample] = [tpl.phases[0], tpl.phases[0].topics[0]];
const withTopic = (x: object) => ({ ...tpl, phases: [{ ...ph, topics: [...ph.topics, x] }, ...tpl.phases.slice(1)] });
const nested = (code: string, children?: object[]) => (children ? { code, name: code, children } : { ...sample, code });
for (const [what, t] of Object.entries({
  "phase twice": { ...tpl, phases: [...tpl.phases, { ...ph, topics: [nested("other")] }] }, "activity twice": { ...tpl, activities: [tpl.activities[0], tpl.activities[0]] },
  "grade twice": { ...tpl, grade_scale: [{ grade: "A", min: 80 }, { grade: "A", min: 0 }] }, "skill twice": { ...tpl, mapping: { ...tpl.mapping, [sample.code]: ["x", "x"].map(() => tpl.competencies[0].code) } },
  "a misspelt field": withTopic({ ...nested("other"), wieght: 2 }), "three levels": withTopic(nested("a", [nested("b", [nested("c")])])), "a weight that breaks the sums": withTopic({ ...nested("other"), weight: 1e307 }), "a code named __proto__": withTopic(nested("__proto__")), "a NUL": { ...tpl, game: { ...tpl.game, name: "a\u0000" } },
})) if ((await importFramework(db, t, { dryRun: true })).ok) throw new Error(`the check accepted a template with ${what}`);
const loose = await importFramework(db, { ...withTopic(nested("other")), competencies: [...tpl.competencies, { code: "lonely", name: "lonely" }] }, { dryRun: true });
if (dry.summary.warnings.length || !loose.ok || loose.summary.warnings.length !== 2) throw new Error("a topic without a skill, or a skill without a topic, should give a warning and nothing else");
console.log("ok: the check finds repeated codes, misspelt fields and a third level, and warns about topics and skills that are not connected");
const imp = await importFramework(db, tpl);
if (!imp.ok) throw new Error("template import failed: " + imp.errors.join("; "));
const again = await importFramework(db, tpl);
if (again.ok) throw new Error("importing the same game twice was accepted");
const att = crypto.randomUUID();
const base = { participant: { student_code: "679990001" }, activity: "circulatory_shock:case1", attempt: att };
const at = new Date().toISOString();
await ingestEvent(db, "circulatory_shock", { ...base, event: "attempt_started", event_id: "start", occurred_at: at, payload: {} });
for (const [topic, value] of [["cs_vital_signs", 0], ["cs_perfusion", 1], ["cs_shock_type", 2], ["cs_fluid", 0], ["cs_vasopressor", 3], ["cs_monitoring", 4]] as const) {
  const res = await ingestEvent(db, "circulatory_shock", { ...base, event: "topic_completed", event_id: `topic-${topic}`, occurred_at: at, payload: { topic, value } });
  if (!res.ok) throw new Error(res.reason);
}
await ingestEvent(db, "circulatory_shock", { ...base, event: "attempt_completed", event_id: "end", occurred_at: at, payload: {} });
const res2 = (await q(`select total_score::float8 t, grade from attempt_result where attempt_id = '${att}'`))[0] as { t: number; grade: string } | undefined;
// top-level: vital 100, perfusion 66.7, shock type 50, resuscitation mean(100, 0) = 50, monitoring 100 -> 73 (B)
if (!res2) throw new Error("new game attempt was not scored");
console.log(`ok: imported ${imp.topics} topics for a new game from docs/framework-template.json and scored an attempt (${res2.t}, ${res2.grade})`);

// each game owns its skills: the template's skills are separate rows, and its results use only them (R-28)
const skillCounts = await q(`select game_id, count(*)::int n from competency group by game_id order by game_id`);
const foreign = await q(`select count(*)::int n from competency_result cr join competency c on c.id = cr.competency_id
  where cr.attempt_id = '${att}' and c.game_id <> 'circulatory_shock'`);
const counts = Object.fromEntries(skillCounts.map((r) => [(r as { game_id: string }).game_id, (r as { n: number }).n]));
if (counts.anest_sim !== 7 || counts.circulatory_shock !== 4 || (foreign[0] as { n: number }).n !== 0) {
  throw new Error(`per-game skills broken: ${JSON.stringify({ counts, foreign })}`);
}
console.log("ok: each game has its own skills (anest_sim 7, circulatory_shock 4) and scores only into them");

// re-sending an event with the same event_id is acknowledged but not stored twice (safe retries)
const retryAttempt = crypto.randomUUID();
const ev = { participant: { student_code: "679990002" }, activity: "anest_sim:case1", attempt: retryAttempt,
  event: "topic_completed", event_id: "evt-1", occurred_at: new Date().toISOString(), payload: { topic: "npo", value: 1 } };
const first = await ingestEvent(db, "anest_sim", ev);
const second = await ingestEvent(db, "anest_sim", ev);
const stored = Number((await q(`select count(*)::int n from event where attempt_id = '${retryAttempt}'`))[0].n);
if (!first.ok || !second.ok || !("duplicate" in second && second.duplicate) || stored !== 1) {
  throw new Error(`idempotency failed: ${JSON.stringify({ first, second, stored })}`);
}
console.log("ok: a re-sent event (same event_id) is acknowledged once and stored once");

// D-48 (P-1/T-4): event_id is required, and occurred_at may be at most 1 day ahead (clock drift is fine, days ahead is not)
const strictBase = { participant: { student_code: "679990002" }, activity: "anest_sim:case1", event: "attempt_started", payload: {} };
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const noId = await ingestEvent(db, "anest_sim", { ...strictBase, attempt: crypto.randomUUID(), occurred_at: inHours(0) });
const farAhead = await ingestEvent(db, "anest_sim", { ...strictBase, attempt: crypto.randomUUID(), event_id: "start", occurred_at: inHours(48) });
const drift = await ingestEvent(db, "anest_sim", { ...strictBase, attempt: crypto.randomUUID(), event_id: "start", occurred_at: inHours(1) });
if (noId.ok || !("reason" in noId && noId.reason.includes("event_id")) || farAhead.ok
  || !("reason" in farAhead && farAhead.reason.includes("อนาคต")) || !drift.ok) {
  throw new Error(`event_id / future date rule failed: ${JSON.stringify({ noId, farAhead, drift })}`);
}
console.log("ok: an event without event_id is refused, a date 2 days ahead is refused, 1 hour ahead is accepted");

// Only what the scoring and the trace use is kept, whatever a game adds, and a long text cannot fill the log (T-4)
const extra = { ...strictBase, participant: { student_code: "679990003" }, activity: "spot_the_scam:sms", attempt: crypto.randomUUID(), occurred_at: inHours(0) };
const extraActivity = String((await q("select code from activity where game_id = 'spot_the_scam' limit 1"))[0].code);
const scamTopic = String((await q("select code from topic where game_id = 'spot_the_scam' and metric is not null limit 1"))[0].code);
for (const [event, payload] of [["attempt_started", { name: "ชื่อจริง", topic: "x" }], ["topic_completed", { topic: scamTopic, value: 1, student_code: "679990003" }],
  ["attempt_completed", { duration_sec: 60, email: "a@mock.cmu.ac.th" }]] as const) {
  const r = await ingestEvent(db, "spot_the_scam", { ...extra, activity: extraActivity, event, event_id: event, payload });
  if (!r.ok) throw new Error(`an extra field must not refuse the event: ${r.reason}`);
}
const kept = (await q(`select payload from event where attempt_id = '${extra.attempt}' order by id`)).map((r) => JSON.stringify((r as { payload: unknown }).payload)).join(" ");
await ingestEvent(db, "spot_the_scam", { ...extra, activity: extraActivity, attempt: crypto.randomUUID(), event: "topic_completed", event_id: "long", payload: { topic: "x".repeat(100_000), value: 1 } });
const longest = Number((await q("select max(length(reason))::int n from ingest_log"))[0].n);
if (/ชื่อจริง|679990003|email/.test(kept) || !kept.includes('"value":1') || !kept.includes('"duration_sec":60') || longest > 300) throw new Error(`payload or log keeps too much: ${kept} · longest reason ${longest}`);
console.log("ok: extra payload fields are accepted but not stored, and a reason in the log is at most 300 characters");

// A student who is not in any section of the game yet: the round is kept, the log says why no instructor sees it, once per round (T-9)
const loner = String((await q(`select u.student_code from app_user u join participant p on p.user_id = u.id where u.role = 'student'
  and not exists (select 1 from enrollment e join course c on c.id = e.course_id where e.participant_id = p.id and c.game_id = 'spot_the_scam') order by u.id limit 1`))[0].student_code);
const notes = async () => Number((await q("select count(*)::int n from ingest_log where status = 'accepted' and reason like 'ผู้เรียนยังไม่อยู่ใน section%'"))[0].n);
const notesBefore = await notes();
for (const [code, attempt] of [[loner, crypto.randomUUID()], ["679990003", crypto.randomUUID()]]) for (const event of ["attempt_started", "attempt_completed"]) {
  const r = await ingestEvent(db, "spot_the_scam", { participant: { student_code: code }, activity: extraActivity, attempt, event, event_id: event, occurred_at: inHours(0), payload: {} });
  if (!r.ok) throw new Error(r.reason);
}
if ((await notes()) - notesBefore !== 1) throw new Error("a round of a student outside every section must be noted once, a normal round never");
console.log("ok: a round of a student who is not in a section yet is kept and noted in the log");

// Spot the Scam demo game: own 3 skills, a class with strong and weak players, audience accounts not yet played (R-29)
const scamSkills = Number((await q(`select count(*)::int n from competency where game_id = 'spot_the_scam'`))[0].n);
// latest attempt per student, as the instructor page shows it
const grades = await q(`with latest as (
    select distinct on (a.participant_id) a.participant_id, r.total_score
    from attempt a join attempt_result r on r.attempt_id = a.id join activity ac on ac.id = a.activity_id
    where ac.game_id = 'spot_the_scam' order by a.participant_id, a.completed_at desc)
  select c.section, min(l.total_score)::float8 lo, max(l.total_score)::float8 hi, count(*)::int n
  from latest l join enrollment e on e.participant_id = l.participant_id join course c on c.id = e.course_id and c.game_id = 'spot_the_scam'
  group by c.section order by c.section`) as { section: string; lo: number; hi: number; n: number }[];
const enrolled = await q(`select c.section, count(*)::int n, count(a.id)::int played from course c
  join enrollment e on e.course_id = c.id left join attempt a on a.participant_id = e.participant_id
  where c.game_id = 'spot_the_scam' group by c.section order by c.section`) as { section: string; n: number; played: number }[];
const trial = enrolled.find((s) => s.section === "ทดลองเล่น");
const unplayedClass = Number((await q(`select count(*)::int n from app_user u join participant p on p.user_id = u.id
  where u.student_code in ('679990118', '679990133') and not exists (select 1 from attempt a where a.participant_id = p.id)
  and exists (select 1 from enrollment e join course c on c.id = e.course_id where e.participant_id = p.id and c.section in ('1', '2'))`))[0].n);
const spread = grades.length === 2 && grades.every((g) => g.hi >= 80 && g.lo < 60);
if (scamSkills !== 3 || !spread || trial?.n !== 10 || trial.played !== 0 || unplayedClass !== 2) {
  throw new Error(`Spot the Scam seed wrong: ${JSON.stringify({ scamSkills, grades, enrolled, unplayedClass })}`);
}
console.log(`ok: Spot the Scam has 3 skills, both sections span ${grades.map((g) => `${g.lo}-${g.hi}`).join(" / ")}, 10 audience accounts in 'ทดลองเล่น' unplayed, 2 class students never played`);

// a round of another game must not count in a course of this game (instructor overview, CSV)
const g = globalThis as unknown as { __skillDb?: Promise<PGlite> };
g.__skillDb = Promise.resolve(db);
const { courseOverview } = await import("../src/lib/queries");
const anestCourse = Number((await q(`select c.id from course c join enrollment e on e.course_id = c.id join participant p on p.id = e.participant_id
  join app_user u on u.id = p.user_id where u.student_code = '679990003' and c.game_id = 'anest_sim' limit 1`))[0].id);
const rowFor = async () => (await courseOverview(anestCourse)).students.find((s) => s.student_code === "679990003")!;
const beforeRow = await rowFor();
const scamAtt = crypto.randomUUID();
const scamBase = { participant: { student_code: "679990003" }, activity: "spot_the_scam:main", attempt: scamAtt, occurred_at: new Date().toISOString() };
await ingestEvent(db, "spot_the_scam", { ...scamBase, event: "attempt_started", event_id: "start", payload: {} });
await ingestEvent(db, "spot_the_scam", { ...scamBase, event: "topic_completed", event_id: "topic-sms_bank", payload: { topic: "sms_bank", value: 2 } });
await ingestEvent(db, "spot_the_scam", { ...scamBase, event: "attempt_completed", event_id: "end", payload: {} });
const afterRow = await rowFor();
if (afterRow.attempts !== beforeRow.attempts || afterRow.latest !== beforeRow.latest) {
  throw new Error(`another game's round leaked into the Anest overview: ${JSON.stringify({ beforeRow, afterRow })}`);
}
console.log(`ok: a Spot the Scam round by an Anest student leaves the Anest overview unchanged (${afterRow.attempts} rounds, latest ${afterRow.latest})`);

// P-25: a round that is left open gets no score; later events with the same attempt id continue it (resume),
// and it is scored only when attempt_completed arrives
const openAtt = crypto.randomUUID();
const scamEv = (event: string, event_id: string, payload: object) => ({
  participant: { student_code: "679990120" }, activity: "spot_the_scam:main", attempt: openAtt, event, event_id,
  occurred_at: new Date().toISOString(), payload });
await ingestEvent(db, "spot_the_scam", scamEv("attempt_started", "start", {}));
await ingestEvent(db, "spot_the_scam", scamEv("topic_completed", "topic-sms_bank", { topic: "sms_bank", value: 1 }));
const scoredEarly = Number((await q(`select count(*)::int n from attempt_result where attempt_id = '${openAtt}'`))[0].n);
const openStatus = (await q(`select status from attempt where id = '${openAtt}'`))[0] as { status: string };
for (const t of ["sms_parcel", "sms_invest", "web_url", "web_redflag"]) await ingestEvent(db, "spot_the_scam", scamEv("topic_completed", `topic-${t}`, { topic: t, value: 0 }));
await ingestEvent(db, "spot_the_scam", scamEv("topic_completed", "topic-respond_order", { topic: "respond_order", value: 3 }));
await ingestEvent(db, "spot_the_scam", scamEv("attempt_completed", "end", {}));
const scoredLater = (await q(`select total_score::float8 t from attempt_result where attempt_id = '${openAtt}'`))[0] as { t: number } | undefined;
if (scoredEarly !== 0 || openStatus.status === "completed" || !scoredLater) {
  throw new Error(`open/resumed attempt handling wrong: ${JSON.stringify({ scoredEarly, openStatus, scoredLater })}`);
}
console.log(`ok: an open round has no score; continuing it with the same attempt id and completing it scores it (${scoredLater.t})`);

// E-14: events that arrive after the end of the round: the score follows the times of the events, not the order of arrival.
{
  const id = crypto.randomUUID(), end = Date.now() - 60_000;
  const ev = (event: string, event_id: string, payload: object, secondsFromEnd: number) => ({ participant: { student_code: "679990120" }, activity: "spot_the_scam:main", attempt: id, event, event_id,
    occurred_at: new Date(end + secondsFromEnd * 1000).toISOString(), payload });
  const send = async (...a: Parameters<typeof ev>) => (await ingestEvent(db, "spot_the_scam", ev(...a))).ok;
  const total = async () => (await q(`select total_score::float8 t from attempt_result where attempt_id = '${id}'`) as { t: number }[])[0]?.t ?? null;
  const topic = (code: string, value: number, at: number, eventId = `topic-${code}`) => send("topic_completed", eventId, { topic: code, value }, at);
  await send("attempt_completed", "end", {}, 0); // the end overtakes everything else
  const empty = await total();
  const filled = [await send("attempt_started", "start", {}, -50), await topic("sms_bank", 0, -40), await topic("sms_parcel", 0, -35), await topic("sms_invest", 0, -30), await topic("web_url", 0, -25), await topic("web_redflag", 0, -20)];
  const gap = await total();
  filled.push(await topic("respond_order", 3, -10));
  const full = await total();
  const refused = [await topic("web_url", 3, 30, "after-the-end"), await send("attempt_completed", "end-2", {}, -1)];
  const older = [await topic("sms_bank", 2, -45, "older"), await total()], newer = [await topic("sms_bank", 2, -5, "newer"), await total()]; // the last value in game time wins, as in order
  if (empty !== null || !filled.every(Boolean) || gap !== 83 || full !== 100 || refused.some(Boolean) || older.join() !== "true,100" || newer.join() !== "true,83") {
    throw new Error(`late events handled wrong: ${JSON.stringify({ empty, filled, gap, full, refused, older, newer })}`);
  }
  console.log("ok: a round scores the same whatever the order of arrival; an event dated after the end is refused");
}

{
  // the score of a phase follows the weights, like the total
  const { phaseScores } = await import("../src/lib/queries");
  const t = (topic_id: number, phase_id: number, score: number | null, weight: number, parent_id: number | null = null) => ({ topic_id, phase_id, score, weight, parent_id }) as Parameters<typeof phaseScores>[0][number];
  const p = phaseScores([t(1, 1, 100, 1), t(2, 1, 0, 3), t(3, 1, 50, 9, 2), t(4, 2, null, 1)]);
  if (p.get(1) !== 25 || p.get(2) !== null) throw new Error(`phase score ignores the weights: ${JSON.stringify([...p])}`);
  console.log("ok: phase scores use the weights of the main topics");
}

// P-25: value must be a JSON number; an attempt id from another game is refused
const typeAtt = crypto.randomUUID();
const typed = (value: unknown) => ingestEvent(db, "spot_the_scam", { participant: { student_code: "679990121" }, activity: "spot_the_scam:main",
  attempt: typeAtt, event: "topic_completed", event_id: "typed", occurred_at: new Date().toISOString(), payload: { topic: "sms_bank", value } });
const badTypes = await Promise.all([true, "1", null, [1]].map(async (v) => (await typed(v)).ok));
const crossGame = await ingestEvent(db, "anest_sim", { participant: { student_code: "679990120" }, activity: "anest_sim:case1",
  attempt: openAtt, event: "topic_completed", event_id: "x-game", occurred_at: new Date().toISOString(), payload: { topic: "npo", value: 1 } });
if (badTypes.some(Boolean) || crossGame.ok || !("reason" in crossGame && crossGame.reason.includes("เกมอื่น"))) {
  throw new Error(`value type / cross-game check failed: ${JSON.stringify({ badTypes, crossGame })}`);
}
console.log("ok: value true/\"1\"/null/[1] refused, and an attempt id from another game is refused");

// P-26: the trace page numbers rounds the same way as the student page (completed rounds of this game only,
// so the Spot the Scam round added above for 679990003 is left out) and links the previous/next round
const { attemptTrace, studentReport } = await import("../src/lib/queries");
const pid = String((await q(`select p.id from participant p join app_user u on u.id = p.user_id where u.student_code = '679990003'`))[0].id);
const report = (await studentReport(pid))!;
const traces = await Promise.all(report.attempts.map((a) => attemptTrace(a.attempt_id)));
const roundsOk = report.attempts.length >= 2 && traces.every((tr, k) => tr?.round.no === report.attempts[k].no
  && tr.round.of === report.attempts.length && tr.round.prev === (report.attempts[k - 1]?.attempt_id ?? null)
  && tr.round.next === (report.attempts[k + 1]?.attempt_id ?? null) && tr.round.latest === report.latest?.attempt_id);
const openOnly = crypto.randomUUID();
await ingestEvent(db, "spot_the_scam", { participant: { student_code: "679990122" }, activity: "spot_the_scam:main",
  attempt: openOnly, event: "attempt_started", event_id: "start", occurred_at: new Date().toISOString(), payload: {} });
const openTr = await attemptTrace(openOnly);
if (!roundsOk || openTr?.round.no !== null || openTr.round.prev !== null || openTr.round.next !== null) {
  throw new Error(`trace round numbering wrong: ${JSON.stringify({ report: report.attempts, rounds: traces.map((tr) => tr?.round), open: openTr?.round })}`);
}
console.log(`ok: trace pages number ${report.attempts.length} rounds like the student page with previous/next links; an open round has no number`);

// P-38 (D-48): one student in two games. The report follows the chosen course (default: the first),
// and an instructor only gets the courses they teach.
const { participantCourses, instructorCoursesFor } = await import("../src/lib/queries");
const both = await participantCourses(pid);
const scamCourse = both.find((c) => c.game_id === "spot_the_scam");
const scamRep = await studentReport(pid, scamCourse?.course_id);
const defRep = await studentReport(pid);
const userId = async (acct: string) => Number((await q(`select id from app_user where cmu_account = '${acct}'`))[0].id);
const forA = await instructorCoursesFor(await userId("instructor.a@mock.cmu.ac.th"), pid);
const forB = await instructorCoursesFor(await userId("instructor.b@mock.cmu.ac.th"), pid);
if (both.length !== 2 || defRep?.course.game_id !== "anest_sim" || scamRep?.course.game_id !== "spot_the_scam" || !scamRep.attempts.length
  || scamRep.attempts.some((a) => defRep.attempts.some((d) => d.attempt_id === a.attempt_id))
  || forA.length !== 2 || forB.some((c) => c.game_id === "spot_the_scam")) {
  throw new Error(`multi-game student wrong: ${JSON.stringify({ both, def: defRep?.course, scam: scamRep?.course, forA, forB })}`);
}
console.log(`ok: 679990003 is in 2 games (Anest ${defRep.attempts.length} rounds by default, Spot the Scam ${scamRep.attempts.length} rounds when chosen); อาจารย์ ก. sees both, อาจารย์ ข. never sees Spot the Scam`);

// review of P-25: topic must be a string; ["sms_bank"] used to be stored and then silently dropped when scoring
const arrTopic = await ingestEvent(db, "spot_the_scam", { participant: { student_code: "679990121" }, activity: "spot_the_scam:main",
  attempt: crypto.randomUUID(), event: "topic_completed", event_id: "arr-topic", occurred_at: new Date().toISOString(), payload: { topic: ["sms_bank"], value: 1 } });
if (arrTopic.ok) throw new Error("a topic given as an array was accepted");
console.log("ok: a topic given as an array is refused");

// a value outside the range is kept (more mistakes are possible) but answered with a warning: a game may be sending points
const outside = async (value: number, topic = "sms_bank") => ingestEvent(db, "spot_the_scam", { participant: { student_code: "679990121" }, activity: "spot_the_scam:main",
  attempt: crypto.randomUUID(), event: "topic_completed", event_id: "range", occurred_at: new Date().toISOString(), payload: { topic, value } });
const [far, edge, perfect] = [await outside(90), await outside(2), await outside(0, "respond_order")]; // respond_order starts at 3: fewer is a perfect answer
if (!far.ok || !far.warning?.includes("0–2") || !edge.ok || edge.warning || !perfect.ok || perfect.warning) throw new Error(`range warning wrong: ${JSON.stringify({ far, edge, perfect })}`);
console.log("ok: a value above the range is stored with a warning, a perfect one without");

// what Postgres cannot store must be refused: an error answers 500, and the game would send the same event for ever
const storable = { participant: { student_code: "679990121" }, activity: "spot_the_scam:main", attempt: crypto.randomUUID(), event: "topic_completed", event_id: "nul", occurred_at: new Date().toISOString(), payload: { topic: "sms_bank", value: 1 } };
for (const odd of [{ participant: { student_code: "6\u0000" } }, { activity: "a\u0000" }, { event_id: "a\u0000" }, { event_id: "a\ud800" }, { payload: { topic: "a\u0000", value: 1 } }, { occurred_at: "0000-01-01T00:00:00Z" }]) {
  if ((await ingestEvent(db, "spot_the_scam", { ...storable, ...odd })).ok) throw new Error(`accepted: ${JSON.stringify(odd)}`);
}
// a phone may write the attempt id in capitals, and a clock may carry an offset that Postgres does not know
const capitals = crypto.randomUUID().toUpperCase();
for (const event of ["attempt_started", "topic_completed", "attempt_completed"]) {
  const r = await ingestEvent(db, "spot_the_scam", { ...storable, attempt: capitals, event, event_id: event, occurred_at: "2026-12-20T03:00:00+23:00" });
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
}
if ((await q(`select 1 from attempt_result where attempt_id = '${capitals}'`)).length !== 1) throw new Error("a round with a capital attempt id has no score");
await q(`delete from attempt where id = '${capitals}'`);
console.log("ok: characters and dates that Postgres cannot store are refused with a reason; capital ids and odd offsets are stored");

// P-27: best and average in the overview/CSV and the "all rounds" CSV agree with the student page (this game's rounds only)
const { courseRounds } = await import("../src/lib/queries");
const row27 = await rowFor();
const totals = report.attempts.map((a) => a.total);
const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
const mine27 = (await courseRounds(anestCourse)).list.filter((x) => x.student_code === "679990003");
if (row27.best !== Math.max(...totals) || Math.abs((row27.average ?? -1) - mean) > 1e-9
  || mine27.length !== report.attempts.length || mine27.some((x, k) => x.no !== k + 1 || x.attempt_id !== report.attempts[k].attempt_id)) {
  throw new Error(`best/average/all-rounds wrong: ${JSON.stringify({ row27, totals, mine27 })}`);
}
console.log(`ok: overview best ${row27.best} and average ${row27.average?.toFixed(1)} match the student page; the all-rounds CSV lists the same ${mine27.length} rounds`);

// P-28 review: each admin log filter returns only matching rows (game, wrong key, status, period)
const { ingestLog } = await import("../src/lib/queries");
const [allLog, rejectedLog, noGameLog, scamLog, dayLog] = await Promise.all([ingestLog({}), ingestLog({ status: "rejected" }),
  ingestLog({ game: "none" }), ingestLog({ game: "spot_the_scam" }), ingestLog({ days: 1, status: "rejected" })]);
const dayAgo = Date.now() - 24 * 3600 * 1000;
if (!rejectedLog.length || rejectedLog.some((l) => l.status !== "rejected") || noGameLog.some((l) => l.game_id !== null)
  || !scamLog.length || scamLog.some((l) => l.game_id !== "spot_the_scam") || !dayLog.length
  || dayLog.some((l) => new Date(l.received_at).getTime() < dayAgo || l.status !== "rejected")) {
  throw new Error(`ingest log filter wrong: ${JSON.stringify({ all: allLog.length, rejected: rejectedLog.length, none: noGameLog.length, scam: scamLog.length, day: dayLog.length })}`);
}
console.log(`ok: admin log filters return only matching rows (rejected ${rejectedLog.length}, Spot the Scam ${scamLog.length}, rejected in the last day ${dayLog.length})`);

// P-44: an unlinked student account in app_user (no participant row) shows up in adminOverview().unlinked and Event API still refuses it
const { adminOverview } = await import("../src/lib/queries");
const beforeParts = Number((await q("select count(*)::int n from participant"))[0].n);
const beforeEnroll = Number((await q("select count(*)::int n from enrollment"))[0].n);
await db.query(
  "insert into app_user (cmu_account, student_code, display_name, role, can_edit_framework) values ('679990199@mock.cmu.ac.th', '679990199', 'นศพ. 679990199', 'student', false)",
);
const afterParts = Number((await q("select count(*)::int n from participant"))[0].n);
const afterEnroll = Number((await q("select count(*)::int n from enrollment"))[0].n);
const unlinkedList = (await adminOverview()).unlinked;
const unlinkedEv = await ingestEvent(db, "spot_the_scam", {
  participant: { student_code: "679990199" }, activity: "spot_the_scam:main",
  attempt: crypto.randomUUID(), event: "attempt_started", event_id: "start",
  occurred_at: new Date().toISOString(), payload: {},
});
if (afterParts !== beforeParts || afterEnroll !== beforeEnroll || !unlinkedList.some((u) => u.student_code === "679990199")
  || unlinkedEv.ok || !("reason" in unlinkedEv && unlinkedEv.reason.includes("ไม่พบผู้เรียนในระบบ"))) {
  throw new Error(`unlinked student check failed: ${JSON.stringify({ beforeParts, afterParts, beforeEnroll, afterEnroll, unlinkedList, unlinkedEv })}`);
}
console.log("ok: unlinked 679990199 does not add participant/enrollment, appears in admin unlinked list, and Event API rejects it");

// P-45a: demo reset removes only Spot the Scam framework/key/attempts/logs (refuses anest_sim),
// keeps courses/enrollments and anest_sim intact, and re-importing + ingesting works (nothing of the old framework is remembered).
const { resetDemoGameFramework } = await import("../src/lib/import-framework");
const { readFileSync } = await import("node:fs");
const refusedAnest = await resetDemoGameFramework(db, "anest_sim");
const anestAttBefore = Number((await q("select count(*)::int n from attempt a join activity ac on ac.id = a.activity_id where ac.game_id = 'anest_sim'"))[0].n);
const scamLogsBefore = Number((await q("select count(*)::int n from ingest_log where game_id = 'spot_the_scam'"))[0].n);
const anestLogsBefore = Number((await q("select count(*)::int n from ingest_log where game_id = 'anest_sim'"))[0].n);
const scamCoursesBefore = Number((await q("select count(*)::int n from course where game_id = 'spot_the_scam'"))[0].n);
const enrollBefore45 = Number((await q("select count(*)::int n from enrollment"))[0].n);
const resetOk = await db.transaction((tx) => resetDemoGameFramework(tx, "spot_the_scam"));
const scamTopicsAfter = Number((await q("select count(*)::int n from topic where game_id = 'spot_the_scam'"))[0].n);
const scamCompAfter = Number((await q("select count(*)::int n from competency where game_id = 'spot_the_scam'"))[0].n);
const scamScaleAfter = Number((await q("select count(*)::int n from grade_scale where game_id = 'spot_the_scam'"))[0].n);
const scamActAfter = Number((await q("select count(*)::int n from activity where game_id = 'spot_the_scam'"))[0].n);
const scamLogsAfter = Number((await q("select count(*)::int n from ingest_log where game_id = 'spot_the_scam'"))[0].n);
const anestLogsAfter = Number((await q("select count(*)::int n from ingest_log where game_id = 'anest_sim'"))[0].n);
const scamAttAfter = Number((await q("select count(*)::int n from attempt a join activity ac on ac.id = a.activity_id where ac.game_id = 'spot_the_scam'"))[0].n);
const scamGameAfter = (await q("select status, api_key_hash, api_key_hint from game where id = 'spot_the_scam'"))[0] as { status: string; api_key_hash: string | null; api_key_hint: string | null };
const scamCoursesAfter = Number((await q("select count(*)::int n from course where game_id = 'spot_the_scam'"))[0].n);
const enrollAfter45 = Number((await q("select count(*)::int n from enrollment"))[0].n);
const anestAttAfter = Number((await q("select count(*)::int n from attempt a join activity ac on ac.id = a.activity_id where ac.game_id = 'anest_sim'"))[0].n);
if (refusedAnest.ok || !resetOk.ok || scamLogsBefore === 0 || scamTopicsAfter !== 0 || scamCompAfter !== 0
  || scamScaleAfter !== 0 || scamActAfter !== 0 || scamLogsAfter !== 0 || anestLogsAfter !== anestLogsBefore
  || scamAttAfter !== 0 || scamGameAfter.status !== "not_connected"
  || scamGameAfter.api_key_hash !== null || scamGameAfter.api_key_hint !== null || scamCoursesAfter !== 3 || scamCoursesAfter !== scamCoursesBefore
  || enrollAfter45 !== enrollBefore45 || anestAttAfter !== anestAttBefore) {
  throw new Error(`demo reset check failed: ${JSON.stringify({ refusedAnest, resetOk, scamLogsBefore, scamLogsAfter, anestLogsBefore, anestLogsAfter, scamTopicsAfter, scamCompAfter, scamScaleAfter, scamActAfter, scamAttAfter, scamGameAfter, scamCoursesBefore, scamCoursesAfter, enrollBefore45, enrollAfter45, anestAttBefore, anestAttAfter })}`);
}
const scamTpl = JSON.parse(readFileSync(new URL("../docs/spot-the-scam.json", import.meta.url), "utf8"));
const reimportRes = await db.transaction((tx) => importFramework(tx, scamTpl));
if (!reimportRes.ok) throw new Error(`reimport spot_the_scam failed: ${JSON.stringify(reimportRes)}`);
const { sha256 } = await import("../src/lib/ingest");
await db.query("update game set status = 'active', api_key_hash = $1, api_key_hint = 'reim' where id = 'spot_the_scam'", [sha256("demo-spot-the-scam-reimport-key")]);
const reAtt = crypto.randomUUID();
const reEv = (event: string, event_id: string, payload: object) => ({
  participant: { student_code: "679990102" }, activity: "spot_the_scam:main", attempt: reAtt, event, event_id,
  occurred_at: new Date().toISOString(), payload,
});
const reResults = [
  await ingestEvent(db, "spot_the_scam", reEv("attempt_started", "start", {})),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-sms_bank", { topic: "sms_bank", value: 1 })),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-sms_parcel", { topic: "sms_parcel", value: 0 })),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-sms_invest", { topic: "sms_invest", value: 0 })),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-web_url", { topic: "web_url", value: 0 })),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-web_redflag", { topic: "web_redflag", value: 0 })),
  await ingestEvent(db, "spot_the_scam", reEv("topic_completed", "topic-respond_order", { topic: "respond_order", value: 3 })),
  await ingestEvent(db, "spot_the_scam", reEv("attempt_completed", "end", {})),
];
const reScore = (await q(`select total_score::float8 t from attempt_result where attempt_id = '${reAtt}'`))[0] as { t: number } | undefined;
if (reResults.some((x) => !x.ok) || !reScore) {
  throw new Error(`post-reset ingest failed: ${JSON.stringify({ reResults, reScore })}`);
}
console.log(`ok: demo reset refuses anest_sim, resets spot_the_scam keeping 3 courses & anest_sim intact, and re-import + 8-event ingest scores (${reScore.t})`);

// ---------------------------------------------------------------- course version: learning outcomes and comments
{
  const { confirmedOutcomes, copyOutcomes, deleteOutcome, draftOutcomes, outcomeResults, outcomeTopics, saveOutcome } = await import("../src/lib/outcomes");
  const { addComment, commentsFor, deleteComment, markRead, unreadComments } = await import("../src/lib/comments");
  const need = (ok: boolean, what: string) => { if (!ok) throw new Error(`course check failed: ${what}`); };
  const num = async (sql: string) => Number(((await q(sql))[0] as { n: number }).n);
  const insA = await num("select id n from app_user where cmu_account = 'instructor.a@mock.cmu.ac.th'");
  const insB = await num("select id n from app_user where cmu_account = 'instructor.b@mock.cmu.ac.th'");
  const courseId = (code: string, sec: string) => num(`select id n from course where code = '${code}' and section = '${sec}'`);
  const [anes1, anes2, ge1, ge2] = [await courseId("ANES-MOCK", "1"), await courseId("ANES-MOCK", "2"), await courseId("GE-DL101", "1"), await courseId("GE-DL101", "2")];

  // the demo reset above removed the outcomes of Spot the Scam; the re-import brought the 3 drafts back, confirmed for nobody
  need((await draftOutcomes(db, ge1)).length === 3 && (await confirmedOutcomes(db, ge1)).length === 0, "drafts come back after the template is imported again");
  need((await draftOutcomes(db, anes1)).length === 2 && (await confirmedOutcomes(db, anes1)).length === 2, "Anest section 1 has 2 confirmed, 2 drafts");
  {
    const los = await confirmedOutcomes(db, anes1), results = await outcomeResults(db, anes1, los);
    const played = await num(`select count(distinct a.participant_id) n from attempt a join enrollment e on e.participant_id = a.participant_id
      join activity ac on ac.id = a.activity_id where e.course_id = ${anes1} and ac.game_id = 'anest_sim' and a.status = 'completed'`);
    need(played > 5 && los.every((o) => results.get(o.id)!.length === played), "every student who finished a round has one score per outcome");
    need(los.every((o) => o.pass_mark === 60 && results.get(o.id)!.every((r, i, all) => r.score >= 0 && r.score <= 100 && (i === 0 || all[i - 1].score <= r.score))), "scores 0-100, lowest first, pass mark 60 by default");
    const one = results.get(los[0].id)![0]; // the same number as a plain SQL average over the topics of that student's latest round
    const sql = (await q(`select avg(tr.score)::float8 n from topic_result tr where tr.topic_id = any('{${los[0].topic_ids}}') and tr.attempt_id =
      (select a.id from attempt a join activity ac on ac.id = a.activity_id where a.participant_id = '${one.participant_id}' and ac.game_id = 'anest_sim' and a.status = 'completed' order by a.completed_at desc limit 1)`))[0] as { n: number };
    need(Math.abs(sql.n - one.score) < 1e-9, "the outcome score is the average of its topics in the latest round");
  }

  const [d1, d2] = await draftOutcomes(db, ge1);
  const save = (o: Partial<Parameters<typeof saveOutcome>[1]>) =>
    db.transaction((tx) => saveOutcome(tx, { userId: insA, courseId: ge1, name: d1.name, topicIds: d1.topic_ids, draftId: d1.id, ...o }));
  need((await save({ userId: insB })) !== null, "an instructor of another course cannot confirm");
  need((await save({ userId: insB, courseId: anes2, draftId: undefined, topicIds: (await outcomeTopics(db, anes2)).slice(0, 1).map((t) => t.id) })) !== null, "an instructor without the edit right cannot add");
  need((await save({ topicIds: [] })) !== null, "at least one topic");
  need((await save({ topicIds: [(await outcomeTopics(db, anes1))[0].id] })) !== null, "topics of another game are refused");
  const child = await num("select min(id) n from topic where parent_id is not null");
  need((await save({ courseId: anes1, draftId: undefined, topicIds: [child] })) !== null, "sub-topics are refused");
  need((await save({ passMark: 0 })) !== null && (await save({ passMark: 101 })) !== null && (await save({ passMark: 60.5 })) !== null, "pass mark 1-100, whole number");
  need((await save({ name: "\u0000 " })) !== null, "a name of only NUL and spaces is empty");
  need((await save({ name: " " })) !== null && (await save({ name: "x".repeat(301) })) !== null, "name length");
  need((await confirmedOutcomes(db, ge1)).length === 0, "refused writes leave nothing behind");
  need((await save({})) === null, "confirm a draft");
  need((await save({})) !== null, "the same draft cannot be confirmed twice");
  need((await save({ draftId: undefined, name: "LO ที่อาจารย์เพิ่มเอง", topicIds: d2.topic_ids })) === null, "add an own outcome");
  need((await draftOutcomes(db, ge1)).length === 2 && (await draftOutcomes(db, ge2)).length === 3, "confirming in one section does not change another");
  const mine = (await confirmedOutcomes(db, ge1)).find((o) => o.from_game)!;
  need((await save({ draftId: undefined, outcomeId: mine.id, name: "แก้แล้ว", topicIds: [d1.topic_ids[0]], passMark: 75 })) === null, "edit an outcome");
  const edited = (await confirmedOutcomes(db, ge1)).find((o) => o.id === mine.id)!;
  need(edited.name === "แก้แล้ว" && edited.topic_ids.length === 1 && edited.pass_mark === 75, "the edit is stored");
  need((await save({ courseId: ge2, draftId: undefined, outcomeId: mine.id })) !== null, "an outcome cannot be edited through another section");
  need((await copyOutcomes(db, { userId: insB, fromCourseId: ge1, toCourseId: ge2 })) !== null, "copy needs the right to edit");
  need((await copyOutcomes(db, { userId: insA, fromCourseId: ge1, toCourseId: anes1 })) !== null, "copy only within one game");
  need((await copyOutcomes(db, { userId: insA, fromCourseId: ge1, toCourseId: ge2 })) === null
    && (await copyOutcomes(db, { userId: insA, fromCourseId: ge1, toCourseId: ge2 })) === null
    && (await confirmedOutcomes(db, ge2)).map((o) => o.pass_mark).join() === "75,60", "copying twice does not duplicate, and the pass marks come along");
  need((await deleteOutcome(db, { userId: insB, courseId: ge1, outcomeId: mine.id })) !== null, "delete needs the right to edit");
  await deleteOutcome(db, { userId: insA, courseId: ge1, outcomeId: mine.id });
  need((await draftOutcomes(db, ge1)).length === 3 && (await confirmedOutcomes(db, ge2)).length === 2, "deleting returns the draft and leaves the copy alone");
  console.log("ok: drafts count only after confirmation; edit rights, other sections, other games and sub-topics are checked");

  const badTpl = await importFramework(db, { ...scamTpl, game: { ...scamTpl.game, id: "bad_outcomes" }, activities: [{ code: "bad_outcomes:main", name: "x" }],
    suggested_outcomes: [{ name: "x", topics: ["no_such_topic"] }] }, { dryRun: true });
  need(!badTpl.ok && badTpl.errors.some((e) => e.includes("suggested_outcomes.0")), "a template with an unknown topic in suggested_outcomes is refused");

  const { setResultFormat } = await import("../src/lib/courses");
  const fmtOf = async (id: number) => (await q(`select result_format f, pass_mark m from course where id = ${id}`))[0] as { f: string; m: number };
  const set = (o: Partial<Parameters<typeof setResultFormat>[1]>) => setResultFormat(db, { userId: insB, courseId: anes2, format: "su", passMark: 70, ...o });
  need((await fmtOf(anes1)).f === "grade" && (await fmtOf(ge2)).f === "su", "A–F by default, GE-DL101 section 2 shows S/U");
  need((await set({ courseId: anes1 })) !== null && (await fmtOf(anes1)).f === "grade", "an instructor of another section cannot change the format");
  need((await set({ userId: await num("select min(id) n from app_user where role = 'student'") })) !== null, "a student cannot change the format");
  need((await set({ format: "x" })) !== null && (await set({ passMark: 0 })) !== null, "only the three formats, pass mark 1-100");
  need((await set({})) === null && (await fmtOf(anes2)).f === "su" && (await fmtOf(anes2)).m === 70, "the section's own instructor can, without the right to edit criteria");
  await set({ format: "grade", passMark: 60 });
  console.log("ok: the result format belongs to one section and only its instructors change it");

  // criteria: staff and instructors with the right can save, with a reason; the history keeps every value before and after
  const { criteriaGames, criteriaHistory, criteriaMapping, criteriaTopics, saveCriteria } = await import("../src/lib/criteria");
  const userRow = async (acct: string) => (await q(`select * from app_user where cmu_account = '${acct}'`))[0] as unknown as Parameters<typeof saveCriteria>[1]["user"];
  const [staff2, uA, uB] = [await userRow("ditc.staff2@mock.cmu.ac.th"), await userRow("instructor.a@mock.cmu.ac.th"), await userRow("instructor.b@mock.cmu.ac.th")];
  const mapOf = await criteriaMapping(db, "anest_sim"), npo = (await criteriaTopics(db, "anest_sim")).find((t) => t.name === "NPO time")!;
  const formWith = (o: Record<string, string>) => {
    const f = new FormData(); // blank numbers keep their value; the mapping is always sent in full
    for (const m of mapOf) f.set(`map_${m.topic_id}_${m.competency_id}`, String(Math.round(m.weight * 100)));
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  const saveC = async (user: typeof staff2, o: Record<string, string>, reason = "ทดสอบ", gameId = "anest_sim") => {
    const form = formWith({ version: String((await criteriaHistory(db, gameId, 1))[0]?.id ?? 0), ...o });
    return db.transaction((tx) => saveCriteria(tx, { user, gameId, form, reason }));
  };
  const totals = () => q("select attempt_id, total_score from attempt_result order by attempt_id").then((r) => JSON.stringify(r));
  const before = await totals(), stricter = { [`max_${npo.id}`]: String(npo.max! - 1) };
  need((await criteriaGames(db, staff2)).length > (await criteriaGames(db, uB)).length, "staff see every game, an instructor only their own");
  need((await saveC(uB, stricter)) !== null, "no right to edit criteria");
  need((await saveC(uB, stricter, "x", "spot_the_scam")) !== null, "a game the instructor does not teach");
  need((await saveC(staff2, stricter, "  ")) !== null && (await saveC(staff2, stricter, "x".repeat(301))) !== null, "a reason is required");
  need((await saveC(staff2, {})) !== null, "nothing changed, nothing saved");
  need((await criteriaHistory(db, "anest_sim")).length === 0 && (await totals()) === before, "refused saves leave nothing behind");
  need((await saveC(staff2, stricter, "อาจารย์ผู้สอนขอให้เข้มขึ้น")) === null, "staff save with a reason");
  const [h] = await criteriaHistory(db, "anest_sim");
  need(h.who.includes("คนที่ 2") && h.reason.includes("เข้มขึ้น") && h.changes.map((c) => `${c.what} ${c.from}>${c.to}`).join() === `NPO time · max ${npo.max}>${npo.max! - 1}`, "history: who, why, one value before and after");
  need((await totals()) !== before, "every completed round is scored again");
  need((await saveC(uA, { [`max_${npo.id}`]: String(npo.max) }, "กลับค่าเดิม")) === null && (await totals()) === before, "an instructor with the right can set it back, and the scores return");
  need((await criteriaHistory(db, "anest_sim")).length === 2, "both changes are kept");
  need((await saveC(uA, { ...stricter, version: "0" }, "หน้าเก่า"))?.includes("ไปแล้ว") && (await totals()) === before, "a page opened before somebody else's change cannot undo it");
  // who is told that scores were calculated again
  const { recentRescore } = await import("../src/lib/criteria");
  const told = async (of: "participant" | "course", id: string | number) => (await recentRescore(db, "anest_sim", of, id))?.reason;
  const [player, empty] = [(await q("select participant_id as id from attempt a join activity ac on ac.id = a.activity_id where ac.game_id = 'anest_sim' and a.status = 'completed' limit 1"))[0] as { id: string },
    (await q("insert into course (code, name, section, term, game_id) values ('NEWS', 'x', '1', '2/2569', 'anest_sim') returning id"))[0] as { id: number }];
  need((await told("participant", player.id)) === "กลับค่าเดิม" && (await told("course", 1)) === "กลับค่าเดิม" && (await told("course", empty.id)) === undefined, "the learner and the section with older rounds are told, an empty section is not");
  await q("update criteria_change set changed_at = now() - interval '15 days'");
  need((await told("course", 1)) === undefined, "after 14 days it is no longer news");
  const skill = (await q("select id, target_score::float8 as t from competency where game_id = 'anest_sim' order by sort limit 1"))[0] as { id: number; t: number };
  need((await saveC(staff2, { [`t_${skill.id}`]: String(skill.t - 5) }, "ลดเป้าหมาย")) === null && (await told("course", 1)) === undefined, "a new target moves no score, so nobody is told");
  need((await saveC(staff2, { [`t_${skill.id}`]: String(skill.t) }, "กลับเป้าหมายเดิม")) === null, "target back");
  await q(`delete from course where id = ${empty.id}`);
  const pid = async (code: string) => ((await q(`select p.id from participant p join app_user u on u.id = p.user_id where u.student_code = '${code}'`))[0] as { id: string }).id;
  const [s3, s30] = [await pid("679990003"), await pid("679990030")]; // section 1 and section 2 of Anest
  // a round that ends without a single topic has no score: it must not hide the student's last scored round from the class pages
  {
    const { ingestEvent } = await import("../src/lib/ingest");
    const los = await confirmedOutcomes(db, anes1), snap = async () => JSON.stringify([...(await outcomeResults(db, anes1, los)).values()]);
    const was = await snap(), attempt = "0b0e7a52-6f0e-4b4e-9f4b-2f3a5c6d7e8f";
    for (const event of ["attempt_started", "attempt_completed"]) {
      const r = await ingestEvent(db, "anest_sim", { event, event_id: event, attempt, activity: "anest_sim:case1", participant: { student_code: "679990003" }, occurred_at: "2026-12-20T03:00:00Z", payload: {} }, "2026-12-20T03:00:01Z");
      need(r.ok, `empty round: ${JSON.stringify(r)}`);
    }
    need((await snap()) === was, "an empty finished round changes nothing on the class pages");
  }

  // sections, instructor accounts and rosters
  const { addInstructor, allCourses, saveCourse, setEditRight } = await import("../src/lib/courses");
  const { addStudents, roster, withdrawStudent } = await import("../src/lib/roster");
  const mk = (user: typeof staff2, o: Partial<Parameters<typeof saveCourse>[2]> = {}) => db.transaction((tx) => saveCourse(tx, user,
    { code: "GE-DL101", name: "ความฉลาดรู้ทางดิจิทัล (สมมติ)", section: "9", term: "2/2569", gameId: "spot_the_scam", instructorIds: [insB], ...o }));
  const nCourses = (await allCourses(db)).length;
  need((await mk(uA)) !== null, "an instructor cannot create a section");
  need((await mk(staff2, { section: "1" })) !== null && (await mk(staff2, { term: "2569" })) !== null && (await mk(staff2, { gameId: "csi" })) !== null
    && (await mk(staff2, { instructorIds: [insB, 999999] })) !== null && (await mk(staff2, { id: -1 })) !== null, "same section twice, bad term, game without criteria, unknown instructor, broken id");
  need((await allCourses(db)).length === nCourses, "refused sections leave nothing behind");
  need((await mk(staff2)) === null, "staff create a section");
  const sec9 = await courseId("GE-DL101", "9");
  need((await mk(staff2, { id: sec9, gameId: "anest_sim" })) === null && (await mk(staff2, { id: sec9 })) === null, "the game can change while no outcome is confirmed");
  need((await mk(staff2, { id: anes1, code: "ANES-MOCK", section: "1", gameId: "spot_the_scam", instructorIds: [insA] })) !== null, "not after outcomes are confirmed");
  need((await addInstructor(db, uA, { name: "x", email: "x@mock.cmu.ac.th" })) !== null && (await addInstructor(db, staff2, { name: "x", email: "x@cmu.ac.th" })) !== null
    && (await addInstructor(db, staff2, { name: "อาจารย์ ค.", email: "instructor.c@mock.cmu.ac.th" })) === null && (await addInstructor(db, staff2, { name: "ซ้ำ", email: "Instructor.C@mock.cmu.ac.th" })) !== null, "only staff add instructors, mock e-mails only, once");
  need((await setEditRight(db, uB, { instructorId: insB, on: true })) !== null && (await setEditRight(db, staff2, { instructorId: await num("select min(id) n from app_user where role = 'student'"), on: true })) !== null, "the edit right is given by staff to instructors only");
  need((await setEditRight(db, staff2, { instructorId: insB, on: true })) === null && (await userRow("instructor.b@mock.cmu.ac.th")).can_edit_framework && (await setEditRight(db, staff2, { instructorId: insB, on: false })) === null, "give and take the right");
  const addTo = (user: typeof staff2, course: number, text: string) => db.transaction((tx) => addStudents(tx, { user, courseId: course, text }));
  need("error" in (await addTo(uA, sec9, "679990301")), "only the instructors of the section");
  need("error" in (await addTo(uB, sec9, "679990301\n662119999")) && (await roster(db, sec9)).length === 0 && (await num("select count(*) n from app_user where student_code = '679990301'")) === 0, "one wrong line: nothing is saved");
  const r1 = await addTo(uB, sec9, "student_code,name\n679990301,นักศึกษาใหม่\n679990003"), r2 = await addTo(staff2, sec9, "679990301\n679990302");
  need(!("error" in r1) && r1.added === 2 && !("error" in r2) && r2.added === 1 && r2.already === 1, "instructor and staff add students; the ones already there are counted apart");
  const played3 = () => num(`select count(*) n from attempt where participant_id = '${s3}'`), had = await played3();
  need((await withdrawStudent(db, { user: uA, courseId: sec9, studentCode: "679990003" })) !== null && (await withdrawStudent(db, { user: uB, courseId: sec9, studentCode: "x" })) !== null, "withdraw: own section, existing student");
  need((await withdrawStudent(db, { user: uB, courseId: sec9, studentCode: "679990003" })) === null && (await roster(db, sec9)).length === 2 && had > 0 && (await played3()) === had, "withdrawing keeps the rounds");
  // requests to staff
  const { answerRequest, createRequest, openRequests, requestsFor } = await import("../src/lib/requests");
  need((await openRequests(db)) === 1, "one sample request");
  need((await createRequest(db, staff2, { body: "x" })) !== null && (await createRequest(db, uB, { body: "  " })) !== null && (await createRequest(db, uB, { body: "x", courseId: anes1 })) !== null, "instructors only, not empty, own section");
  need((await createRequest(db, uB, { body: "ขอสิทธิ์แก้เกณฑ์", courseId: anes2 })) === null && (await requestsFor(db, uB)).length === 1 && (await requestsFor(db, uA)).length === 1 && (await requestsFor(db, staff2)).length === 2, "an instructor sees own requests, staff see all");
  const reqB = (await requestsFor(db, uB))[0];
  need((await answerRequest(db, uB, { id: reqB.id, status: "done", answer: "" })) !== null && (await answerRequest(db, staff2, { id: reqB.id, status: "x", answer: "" })) !== null && (await answerRequest(db, staff2, { id: 0, status: "done", answer: "" })) !== null, "staff only, known status, existing request");
  need((await answerRequest(db, staff2, { id: reqB.id, status: "done", answer: "เปิดให้แล้ว" })) === null, "staff answer");
  const doneB = (await requestsFor(db, uB))[0];
  need(doneB.status === "done" && doneB.answer === "เปิดให้แล้ว" && doneB.handled_by!.includes("คนที่ 2") && (await openRequests(db)) === 1, "the instructor sees the status, the answer and who gave it");
  // results from a CSV file: the same rounds give the same scores as the Event API
  const { importResults } = await import("../src/lib/import-results");
  const imp = (user: typeof uA, text: string, dryRun = false, course = ge1) => db.transaction((tx) => importResults(tx, { user, courseId: course, text, dryRun }));
  const api = (await q(`select a.id, u.student_code, r.total_score::float8 as total, (select jsonb_object_agg(e.payload->>'topic', e.payload->'value') from event e where e.attempt_id = a.id and e.type = 'topic_completed') as v
    from attempt a join attempt_result r on r.attempt_id = a.id join participant p on p.id = a.participant_id join app_user u on u.id = p.user_id join enrollment en on en.participant_id = p.id
    where en.course_id = ${anes1} and a.id in (select a2.id from attempt a2 join activity ac on ac.id = a2.activity_id where ac.game_id = 'anest_sim') limit 1`))[0] as { student_code: string; total: number; v: Record<string, number> };
  const codes = Object.keys(api.v), csv = `student_code,completed_at,${codes.join(",")}\n${api.student_code},2026-12-02 09:00,${codes.map((c) => api.v[c]).join(",")}\n`;
  const nAtt = () => num("select count(*) n from attempt"), n0 = await nAtt();
  need(!(await imp(uB, csv, false, anes1)).ok, "only an instructor of the section can import");
  need(!(await imp(uA, csv.replace(api.student_code, "679990030"), false, anes1)).ok, "only students of the section");
  need(!(await imp(uA, `${csv}${api.student_code},2026-12-03,x\n`, false, anes1)).ok && (await nAtt()) === n0, "one wrong line: nothing is saved");
  const dry = await imp(uA, csv, true, anes1);
  need(dry.ok && dry.rounds === 1 && (await nAtt()) === n0, "check first writes nothing");
  need((await imp(uA, csv, false, anes1)).ok && (await nAtt()) === n0 + 1, "import one round");
  const again = await imp(uA, csv, false, anes1);
  need(again.ok && again.rounds === 0 && again.already === 1 && (await nAtt()) === n0 + 1, "the same file twice adds nothing");
  need((await num(`select r.total_score::float8 n from attempt_result r join event e on e.attempt_id = r.attempt_id where e.event_id = 'csv:start'`)) === api.total, "an imported round scores the same as the round the game sent");
  console.log("ok: CSV import is for own sections, all-or-nothing, adds a file once, and scores like the Event API");
  console.log("ok: requests go from an instructor to staff, with a status and one answer, and stay between them");
  // a student in two sections of the same game: the score trace follows the section it was opened from
  const { attemptTrace, dataViewers } = await import("../src/lib/queries");
  const seenBy = await dataViewers(s3, "anest_sim");
  await addTo(uB, anes2, "679990003"); await set({ format: "su", passMark: 70 });
  const last3 = ((await q(`select a.id from attempt a join attempt_result r on r.attempt_id = a.id join activity ac on ac.id = a.activity_id where a.participant_id = '${s3}' and ac.game_id = 'anest_sim' order by a.completed_at desc limit 1`))[0] as { id: string }).id;
  const [t1, t2, t0] = [await attemptTrace(last3, anes1), await attemptTrace(last3, anes2), await attemptTrace(last3, ge1)];
  need(/^[A-F]$/.test(t1!.grade!) && /^[SU]$/.test(t2!.grade!) && t2!.course_id === anes2 && t0!.course_id === anes1, "A–F in section 1, S/U in section 2, and a section of another game is ignored");
  need((await attemptTrace(last3, anes1, insB))!.course_id === anes2, "an instructor gets the format of a section they teach");
  need(seenBy.length === 1 && (await dataViewers(s3, "anest_sim")).length === 2, "the student page names every instructor who can see the rounds, also of a second section");
  await withdrawStudent(db, { user: uB, courseId: anes2, studentCode: "679990003" }); await set({ format: "grade", passMark: 60 });
  console.log("ok: staff make sections, instructor accounts and the edit right; rosters are all-or-nothing, own sections only, and withdrawing keeps the rounds");
  console.log("ok: criteria changes need the right and a reason; the history has who, why, before and after; scores follow");

  need((await commentsFor(db, s3, anes1)).length === 1 && (await commentsFor(db, s3, ge1)).length === 0, "a comment belongs to one course");
  {
    const { afterComment, latestComments } = await import("../src/lib/comments");
    const [here, there] = [await latestComments(db, anes1), await latestComments(db, ge1)];
    need(here.has(s3) && !there.has(s3), "the follow-up list knows the last comment of its own section only");
    const [at, before, after] = ["2026-12-20T10:00:00Z", "2026-12-19T10:00:00Z", "2026-12-21T10:00:00Z"];
    need(afterComment({ created_at: at, read_at: null }, before) === "ยังไม่อ่าน" && afterComment({ created_at: at, read_at: after }, before) === "อ่านแล้ว"
      && afterComment({ created_at: at, read_at: null }, after) === "เล่นอีกรอบแล้ว" && afterComment({ created_at: at, read_at: null }, null) === "ยังไม่อ่าน", "status after a comment");
  }
  need((await addComment(db, { userId: insB, courseId: anes1, participantId: s3, body: "x" })) !== null, "only an instructor of the course can comment");
  need((await addComment(db, { userId: insA, courseId: anes1, participantId: s30, body: "x" })) !== null, "only to a student of that section");
  need((await addComment(db, { userId: insB, courseId: anes2, participantId: s30, body: "  " })) !== null
    && (await addComment(db, { userId: insB, courseId: anes2, participantId: s30, body: "x".repeat(1001) })) !== null, "comment length");
  need((await addComment(db, { userId: insB, courseId: anes2, participantId: s30, body: "ดีขึ้นมาก" })) === null, "instructor B comments in section 2");
  const mineC = (await commentsFor(db, s30, anes2))[0];
  const userOf = (code: string) => num(`select id n from app_user where student_code = '${code}'`);
  await markRead(db, { userId: insB, commentId: mineC.id });
  await markRead(db, { userId: await userOf("679990003"), commentId: mineC.id });
  need((await commentsFor(db, s30, anes2))[0].read_at === null && (await unreadComments(db, s30)).get(anes2) === 1, "only the learner it was written to can mark it as read");
  await markRead(db, { userId: await userOf("679990030"), commentId: mineC.id });
  const firstRead = (await commentsFor(db, s30, anes2))[0].read_at;
  await markRead(db, { userId: await userOf("679990030"), commentId: mineC.id });
  need(firstRead !== null && String((await commentsFor(db, s30, anes2))[0].read_at) === String(firstRead) && !(await unreadComments(db, s30)).size, "read once, the first time is kept");
  await deleteComment(db, { userId: insA, commentId: mineC.id });
  need((await commentsFor(db, s30, anes2)).length === 1, "another instructor cannot delete it");
  await deleteComment(db, { userId: insB, commentId: mineC.id });
  need((await commentsFor(db, s30, anes2)).length === 0, "the author can delete it");
  console.log("ok: comments stay in one course, only its instructors write to its students, only the author deletes");
}

// ---------------------------------------------------------------- data kept in a folder (pnpm demo --keep)
{
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { openDb } = await import("../src/lib/db");
  const dir = mkdtempSync(`${tmpdir()}/skill-db-`);
  const first = await openDb(dir);
  await first.query("update app_user set display_name = 'แก้แล้ว' where student_code = '679990003'");
  const count = async (d: typeof first) => (await d.query<{ n: number }>("select count(*)::int as n from event")).rows[0].n;
  const n = await count(first);
  const setKey = (id: string, key: string) => first.query("update game set status = 'active', api_key_hash = $2, api_key_hint = 'test' where id = $1", [id, sha256(key)]);
  await setKey("anest_sim", "demo-anest-sim-key-0001"); // as a folder filled by `pnpm demo --keep`
  await setKey("spot_the_scam", "sk_issued_by_staff");
  await first.close();
  const second = await openDb(dir);
  const name = (await second.query<{ display_name: string }>("select display_name from app_user where student_code = '679990003'")).rows[0].display_name;
  if (name !== "แก้แล้ว" || (await count(second)) !== n) throw new Error("data in a folder was not kept, or the sample data went in twice");
  const open = (await second.query<{ id: string }>("select id from game where api_key_hash is not null")).rows.map((r) => r.id).join();
  if (open !== "spot_the_scam") throw new Error(`without DEMO_AUTH only the key from staff may work, not ${open}`);
  await second.close();
  rmSync(dir, { recursive: true, force: true });
  console.log("ok: data in a folder survives a restart, and the sample data goes in only once; without DEMO_AUTH the known sample key stops working");
}
