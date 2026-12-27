// Read models for the dashboards. Numeric columns are cast to float8 so they arrive as JS numbers.
import { rows, one } from "./db";
import { resultLabel, weightedMean, type ResultRule } from "./scoring";
import { LATEST_IN_COURSE } from "./sql";

export { MIN_COHORT, cohortVisible } from "./scoring";


export interface Competency { id: number; code: string; name: string; short_name: string; name_en: string | null; description: string; target: number }
export interface Phase { id: number; code: string; name: string }

/** Skills of one game (each game has its own set, D-28). */
export const getCompetencies = (gameId: string) =>
  rows<Competency>(
    "select id, code, name, coalesce(short_name, name) as short_name, name_en, description, target_score::float8 as target from competency where game_id = $1 order by sort",
    [gameId]);

export const getMapping = (gameId: string) =>
  rows<{ topic_id: number; competency_id: number }>(
    `select tc.topic_id, tc.competency_id from topic_competency tc join topic t on t.id = tc.topic_id where t.game_id = $1`,
    [gameId]);

/** Letters of the game's own scale, best first. */
export const gradeLetters = async (gameId: string) =>
  (await rows<{ grade: string }>("select grade from grade_scale where game_id = $1 order by min_score desc", [gameId])).map((g) => g.grade);

export const getPhases = (gameId: string) =>
  rows<Phase>("select id, code, name from phase where game_id = $1 order by sort", [gameId]);

// ---------------- student report ----------------

/** `grade` is what the section shows next to the score: A–F, S or U, or null when it shows the score only. */
export interface AttemptRow { attempt_id: string; completed_at: string; total: number; grade: string | null; no: number }
export interface ScoreRow { id: number; score: number | null }
export interface TopicScore { topic_id: number; code: string; name: string; phase_id: number; parent_id: number | null; score: number | null; raw: number | null; metric: string | null; min: number | null; max: number | null; weight: number }

export interface CourseRow extends ResultRule { course_id: number; code: string; name: string; section: string; term: string; game_id: string; game_name: string }
const COURSE_FROM = `select c.id as course_id, c.code, c.name, c.section, c.term, c.game_id, c.result_format, c.pass_mark, g.name as game_name
     from enrollment e join course c on c.id = e.course_id join game g on g.id = c.game_id`;

/** Every course a student is enrolled in: one student can play several games (D-48, P-38). */
export const participantCourses = (participantId: string) =>
  rows<CourseRow>(`${COURSE_FROM} where e.participant_id = $1 order by c.id`, [participantId]);

/** The courses of this student that this instructor teaches; empty = not allowed. An instructor never sees a game they don't teach. */
export const instructorCoursesFor = (userId: number, participantId: string) =>
  rows<CourseRow>(`${COURSE_FROM} join course_instructor ci on ci.course_id = c.id
     where ci.user_id = $1 and e.participant_id = $2 order by c.id`, [userId, participantId]);

/** Instructors who can see this student's rounds of a game: those of every section of the game the student is in. */
export const dataViewers = async (participantId: string, gameId: string) =>
  (await rows<{ display_name: string }>(
    `select distinct u.display_name from enrollment e join course c on c.id = e.course_id
     join course_instructor ci on ci.course_id = c.id join app_user u on u.id = ci.user_id
     where e.participant_id = $1 and c.game_id = $2 order by u.display_name`, [participantId, gameId])).map((r) => r.display_name);

/** ?course= wins, then ?game=, otherwise the first course. */
export const pickCourse = <T extends { course_id: number; game_id: string }>(list: T[], q: { course?: string; game?: string }) =>
  list.find((c) => String(c.course_id) === q.course) ?? list.find((c) => c.game_id === q.game) ?? list[0];

export async function participantForUser(userId: number) {
  return one<{ id: string }>("select id from participant where user_id = $1", [userId]);
}

/** One student's results in one course (its game); `courseId` must be one of the student's courses, otherwise the first is used. */
export async function studentReport(participantId: string, courseId?: number) {
  const courses = await participantCourses(participantId);
  const course = courses.find((c) => c.course_id === courseId) ?? courses[0];
  if (!course) return null;

  const attempts = (await rows<AttemptRow & { grade: string }>(
    `select a.id as attempt_id, a.completed_at, r.total_score::float8 as total, r.grade,
            row_number() over (order by a.completed_at, a.id)::int as no
     from attempt a join attempt_result r on r.attempt_id = a.id
     join activity ac on ac.id = a.activity_id
     where a.participant_id = $1 and ac.game_id = $2 order by a.completed_at, a.id`,
    [participantId, course.game_id])).map((a) => ({ ...a, grade: resultLabel(a.total, a.grade, course) }));
  const latest = attempts.at(-1) ?? null;
  const previous = attempts.at(-2) ?? null;

  const compByAttempt = await rows<{ attempt_id: string; competency_id: number; score: number | null }>(
    `select cr.attempt_id, cr.competency_id, cr.score::float8 as score
     from competency_result cr join attempt a on a.id = cr.attempt_id join activity ac on ac.id = a.activity_id
     where a.participant_id = $1 and ac.game_id = $2`, [participantId, course.game_id]); // this course's game only (P-38)

  const topics = latest ? await topicScores(latest.attempt_id) : [];
  const cohort = await cohortAverages(course.course_id);

  return {
    course,
    attempts,
    latest,
    previous,
    best: attempts.reduce<AttemptRow | null>((b, a) => (!b || a.total > b.total ? a : b), null),
    competencyByAttempt: compByAttempt,
    latestCompetency: latest ? compByAttempt.filter((c) => c.attempt_id === latest.attempt_id) : [],
    topics,
    cohort,
  };
}

export async function topicScores(attemptId: string) {
  return rows<TopicScore>(
    `select t.id as topic_id, t.code, t.name, t.phase_id, t.parent_id, tr.score::float8 as score,
            tr.raw_value::float8 as raw, t.metric, t.min_value::float8 as min, t.max_value::float8 as max, t.weight::float8 as weight
     from topic t left join topic_result tr on tr.topic_id = t.id and tr.attempt_id = $1
     where t.game_id = (select ac.game_id from attempt a join activity ac on ac.id = a.activity_id where a.id = $1)
     order by t.sort`, [attemptId]);
}

/** Everything needed to show how one attempt's JSON events became topic scores and skills (R-32). */
/** `courseId` = the section it was opened from; it decides how the result is shown when the student is in several sections of the game.
 *  With `teacherId` only the sections that instructor teaches are used. */
export async function attemptTrace(attemptId: string, courseId = 0, teacherId = 0) {
  const head = await one<{
    attempt_id: string; participant_id: string; status: string; started_at: string; completed_at: string | null;
    game_id: string; game_name: string; activity: string; total: number | null; grade: string | null; course_id: number | null;
  } & ResultRule>(
    `select a.id as attempt_id, a.participant_id, a.status, a.started_at, a.completed_at, g.id as game_id, g.name as game_name,
            ac.code as activity, r.total_score::float8 as total, r.grade, coalesce(c.result_format, 'grade') as result_format, coalesce(c.pass_mark, 60) as pass_mark, c.id as course_id
     from attempt a join activity ac on ac.id = a.activity_id join game g on g.id = ac.game_id
     left join lateral (select c.* from enrollment e join course c on c.id = e.course_id
       where e.participant_id = a.participant_id and c.game_id = ac.game_id
         and ($3 = 0 or exists (select 1 from course_instructor ci where ci.course_id = c.id and ci.user_id = $3)) order by c.id = $2 desc, c.id limit 1) c on true
     left join attempt_result r on r.attempt_id = a.id where a.id = $1`, [attemptId, courseId, teacherId]);
  if (!head) return null;
  const [events, topics, skills, mapping] = await Promise.all([
    rows<{ id: number; type: string; event_id: string | null; occurred_at: string; received_at: string; payload: Record<string, unknown> }>(
      "select id, type, event_id, occurred_at, received_at, payload from event where attempt_id = $1 order by occurred_at, id", [attemptId]),
    topicScores(attemptId),
    rows<{ competency_id: number; name: string; score: number | null }>(
      `select c.id as competency_id, c.name, cr.score::float8 as score from competency c
       left join competency_result cr on cr.competency_id = c.id and cr.attempt_id = $1
       where c.game_id = $2 order by c.sort`, [attemptId, head.game_id]),
    rows<{ topic_id: number; competency_id: number; weight: number }>(
      `select tc.topic_id, tc.competency_id, tc.weight::float8 as weight
       from topic_competency tc join topic t on t.id = tc.topic_id where t.game_id = $1`, [head.game_id]),
  ]);
  // completed rounds of this student in this game, numbered the same way as the student page (R6-5)
  const rounds = (await rows<{ id: string }>(
    `select a.id from attempt a join attempt_result r on r.attempt_id = a.id join activity ac on ac.id = a.activity_id
     where a.participant_id = $1 and ac.game_id = $2 order by a.completed_at, a.id`, [head.participant_id, head.game_id])).map((x) => x.id);
  const i = rounds.indexOf(attemptId);
  const round = i < 0 ? { no: null, of: rounds.length, prev: null, next: null, latest: rounds.at(-1) ?? null }
    : { no: i + 1, of: rounds.length, prev: rounds[i - 1] ?? null, next: rounds[i + 1] ?? null, latest: rounds.at(-1)! };
  return { ...head, grade: head.total != null && head.grade ? resultLabel(head.total, head.grade, head) : null, events, topics, skills, mapping, round };
}

/** Score of each phase of the game: the weighted mean of its main topics, the same rule as the total. */
export function phaseScores(topics: TopicScore[]) {
  const main = topics.filter((t) => t.parent_id == null);
  return new Map([...new Set(main.map((t) => t.phase_id))].map((id) => [id, weightedMean(main.filter((t) => t.phase_id === id))]));
}

export async function cohortAverages(courseId: number) {
  const n = (await one<{ n: number }>(`with ${LATEST_IN_COURSE} select count(*)::int as n from latest`, [courseId]))?.n ?? 0;
  const competency = await rows<{ competency_id: number; score: number }>(
    `with ${LATEST_IN_COURSE}
     select cr.competency_id, avg(cr.score)::float8 as score
     from latest l join competency_result cr on cr.attempt_id = l.attempt_id group by cr.competency_id`, [courseId]);
  const phase = await rows<{ phase_id: number; score: number }>(
    `with ${LATEST_IN_COURSE}
     select t.phase_id, (sum(tr.score * t.weight) / nullif(sum(t.weight), 0))::float8 as score
     from latest l join topic_result tr on tr.attempt_id = l.attempt_id
     join topic t on t.id = tr.topic_id and t.parent_id is null and tr.score is not null
     group by t.phase_id`, [courseId]);
  return { n, competency, phase };
}

// ---------------- instructor ----------------

export async function instructorCourses(userId: number) {
  return rows<{ id: number; code: string; name: string; section: string; term: string; game_id: string; game_name: string; students: number } & ResultRule>(
    `select c.id, c.code, c.name, c.section, c.term, c.game_id, c.result_format, c.pass_mark, g.name as game_name,
            (select count(*)::int from enrollment e where e.course_id = c.id) as students
     from course c join course_instructor ci on ci.course_id = c.id join game g on g.id = c.game_id
     where ci.user_id = $1 order by c.id`, [userId]);
}

/** An instructor may open an attempt only if they teach a course whose game is the attempt's game and the player is enrolled in it. */
export async function instructorCanSeeAttempt(userId: number, attemptId: string) {
  return !!(await one(
    `select 1 from attempt a join activity ac on ac.id = a.activity_id
     join enrollment e on e.participant_id = a.participant_id
     join course c on c.id = e.course_id and c.game_id = ac.game_id
     join course_instructor ci on ci.course_id = c.id
     where a.id = $1 and ci.user_id = $2`, [attemptId, userId]));
}

export interface StudentRow {
  participant_id: string; student_code: string; display_name: string;
  attempts: number; latest: number | null; grade: string | null; previous: number | null; last_played: string | null;
  best: number | null; average: number | null;
}

const ruleOf = async (courseId: number) =>
  (await one<ResultRule>("select result_format, pass_mark from course where id = $1", [courseId])) ?? { result_format: "grade" as const, pass_mark: 60 };

export async function courseOverview(courseId: number) {
  const rule = await ruleOf(courseId);
  const students = (await rows<StudentRow>(
    `with done as (
       select a.participant_id, a.id, a.completed_at, r.total_score::float8 as total, r.grade,
              row_number() over (partition by a.participant_id order by a.completed_at desc, a.id desc) as rn
       from attempt a join attempt_result r on r.attempt_id = a.id
       join activity ac on ac.id = a.activity_id
       where ac.game_id = (select game_id from course where id = $1) -- only rounds of this course's game
     )
     select p.id as participant_id, u.student_code, u.display_name,
            (select count(*)::int from done d where d.participant_id = p.id) as attempts,
            (select total from done d where d.participant_id = p.id and rn = 1) as latest,
            (select grade from done d where d.participant_id = p.id and rn = 1) as grade,
            (select total from done d where d.participant_id = p.id and rn = 2) as previous,
            (select completed_at from done d where d.participant_id = p.id and rn = 1) as last_played,
            (select max(total) from done d where d.participant_id = p.id) as best,
            (select avg(total)::float8 from done d where d.participant_id = p.id) as average
     from enrollment e join participant p on p.id = e.participant_id join app_user u on u.id = p.user_id
     where e.course_id = $1 order by u.student_code`, [courseId]))
    .map((s) => ({ ...s, grade: s.latest != null && s.grade ? resultLabel(s.latest, s.grade, rule) : null }));

  const heat = await rows<{ participant_id: string; competency_id: number; score: number | null }>(
    `with ${LATEST_IN_COURSE}
     select l.participant_id, cr.competency_id, cr.score::float8 as score
     from latest l join competency_result cr on cr.attempt_id = l.attempt_id`, [courseId]);

  const hardest = await rows<{ topic_id: number; name: string; phase: string; score: number; n: number }>(
    `with ${LATEST_IN_COURSE}
     select t.id as topic_id, t.name, ph.name as phase, avg(tr.score)::float8 as score, count(tr.score)::int as n
     from latest l join topic_result tr on tr.attempt_id = l.attempt_id
     join topic t on t.id = tr.topic_id and t.parent_id is null
     join phase ph on ph.id = t.phase_id
     where tr.score is not null
     group by t.id, t.name, ph.name order by score asc limit 6`, [courseId]);

  return { students, heat, hardest, cohort: await cohortAverages(courseId) };
}

/** every completed round of the course's students in the course's game, with its skill scores (CSV "all rounds", R6-7) */
export async function courseRounds(courseId: number) {
  const from = `from enrollment e join participant p on p.id = e.participant_id join app_user u on u.id = p.user_id
     join attempt a on a.participant_id = p.id join attempt_result r on r.attempt_id = a.id join activity ac on ac.id = a.activity_id`;
  const where = "where e.course_id = $1 and ac.game_id = (select game_id from course where id = $1)";
  const [rule, list, skills] = await Promise.all([
    ruleOf(courseId),
    rows<{ attempt_id: string; student_code: string; no: number; completed_at: string; total: number; grade: string }>(
      `select a.id as attempt_id, u.student_code, a.completed_at, r.total_score::float8 as total, r.grade,
              row_number() over (partition by a.participant_id order by a.completed_at, a.id)::int as no
       ${from} ${where} order by u.student_code, a.completed_at, a.id`, [courseId]),
    rows<{ attempt_id: string; competency_id: number; score: number | null }>(
      `select a.id as attempt_id, cr.competency_id, cr.score::float8 as score
       ${from} join competency_result cr on cr.attempt_id = a.id ${where}`, [courseId]),
  ]);
  return { list: list.map((a) => ({ ...a, grade: resultLabel(a.total, a.grade, rule) })), skills };
}

// ---------------- admin ----------------

export async function adminOverview() {
  const games = await rows<{ id: string; name: string; description: string; status: string; api_key_hint: string | null; topics: number; events: number; attempts: number; last_event: string | null; latest_attempt: string | null }>(
    `select g.id, g.name, g.description, g.status, g.api_key_hint,
            (select a.id from attempt a join activity ac on ac.id = a.activity_id
             where ac.game_id = g.id and a.status = 'completed' order by a.completed_at desc limit 1) as latest_attempt,
            (select count(*)::int from topic t where t.game_id = g.id) as topics,
            (select count(*)::int from event e join attempt a on a.id = e.attempt_id join activity ac on ac.id = a.activity_id where ac.game_id = g.id) as events,
            (select count(*)::int from attempt a join activity ac on ac.id = a.activity_id where ac.game_id = g.id) as attempts,
            (select max(e.received_at) from event e join attempt a on a.id = e.attempt_id join activity ac on ac.id = a.activity_id where ac.game_id = g.id) as last_event
     from game g order by g.status, g.name`);
  const perDay = await rows<{ day: string; accepted: number; rejected: number }>(
    `select to_char(received_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day,
            count(*) filter (where status = 'accepted')::int as accepted,
            count(*) filter (where status = 'rejected')::int as rejected
     from ingest_log group by 1 order by 1`);
  const users = await rows<{ role: string; n: number }>(
    "select role, count(*)::int as n from app_user group by role order by role");
  const staff = await rows<{ id: number; display_name: string; cmu_account: string; role: string; can_edit_framework: boolean; courses: string | null }>(
    `select u.id, u.display_name, u.cmu_account, u.role, u.can_edit_framework,
            (select string_agg(c.code || ' sec ' || c.section, ', ' order by c.section)
             from course_instructor ci join course c on c.id = ci.course_id where ci.user_id = u.id) as courses
     from app_user u where u.role <> 'student' order by u.role, u.id`);
  const unlinked = await rows<{ id: number; student_code: string | null; display_name: string; cmu_account: string }>(
    `select u.id, u.student_code, u.display_name, u.cmu_account
     from app_user u left join participant p on p.user_id = u.id
     where u.role = 'student' and (p.id is null or not exists (select 1 from enrollment e where e.participant_id = p.id))
     order by u.id desc`);
  return { games, perDay, users, staff, unlinked };
}

/** admin ingest log, filtered from the query string (R6-8): game id or "none" (wrong key), status, last N days */
export async function ingestLog(f: { game?: string; status?: string; days?: number }) {
  const where: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
  if (f.game === "none") where.push("game_id is null");
  else if (f.game) add("game_id = ?", f.game);
  if (f.status === "accepted" || f.status === "rejected") add("status = ?", f.status);
  if (f.days) add("received_at > now() - make_interval(days => ?::int)", f.days);
  return rows<{ id: number; received_at: string; game_id: string | null; status: string; reason: string | null; event_type: string | null }>(
    `select id, received_at, game_id, status, reason, event_type from ingest_log ${where.length ? `where ${where.join(" and ")}` : ""}
     order by (status = 'rejected') desc, received_at desc limit 50`, args);
}

export async function loginChoices() {
  return rows<{ id: number; display_name: string; role: string; student_code: string | null; attempts: number }>(
    `select u.id, u.display_name, u.role, u.student_code,
            (select count(*)::int from participant p join attempt a on a.participant_id = p.id where p.user_id = u.id and a.status = 'completed') as attempts
     from app_user u order by case u.role when 'student' then 2 else 1 end, u.id`);
}
