// Row-level rules as they will run on Supabase: what each role can read and write with the public key, without our server.
// Run: pnpm check:rls · Supabase is imitated by auth.uid(), its two roles and its default grants (every right on every table),
// so only row level security protects a table here. The same questions must be asked again on the real Supabase project.
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { seedDatabase } from "../src/lib/seed";

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;`);
for (const f of readdirSync("supabase/migrations").sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
await seedDatabase(db);
await db.exec(`update app_user set auth_user_id = gen_random_uuid();
  insert into criteria_change (game_id, user_id, reason, changes) values ('anest_sim', 1, 'one row, so an open table shows', '[]');
  -- a learner of both games who is also in the section of the instructor who teaches only Anest Sim
  insert into enrollment select 2, id from participant where user_id = 6 on conflict do nothing;`);

const need = (ok: boolean, what: string) => { if (!ok) throw new Error(`row-level rules: ${what}`); };
const num = async (sql: string, p: unknown[] = []) => (await db.query<{ n: number }>(sql, p)).rows[0].n;

// a view would show its rows with the rights of its owner, so it counts as open too
const tables = (await db.query<{ t: string; rls: boolean }>(
  "select relname as t, relrowsecurity as rls from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm') order by 1")).rows;
const open = tables.filter((t) => !t.rls).map((t) => t.t);
need(!open.length, `not protected: ${open.join(", ")}`);
const writing = (await db.query<{ w: string }>("select tablename || '.' || policyname as w from pg_policies where cmd <> 'SELECT'")).rows.map((r) => r.w);
need(!writing.length, `only the server writes, but these rules allow it: ${writing.join(", ")}`);
// a security definer function is called from a browser with the rights of its owner; these five only return what belongs to the caller
const KNOWN = ["current_app_user", "is_admin", "taught_courses", "visible_attempts", "visible_participants"];
const definer = (await db.query<{ f: string }>("select proname as f from pg_proc where pronamespace = 'public'::regnamespace and prosecdef")).rows.map((r) => r.f);
need(definer.every((f) => KNOWN.includes(f)), `new function that skips the rules, check what it gives away: ${definer.filter((f) => !KNOWN.includes(f)).join(", ")}`);

/** How many rows this signed-in user (null = not signed in) can read. */
async function reads(uid: string | null, table: string) {
  let n = 0;
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    n = (await tx.query<{ n: number }>(`select count(*)::int as n from "${table}"`)).rows[0].n;
    await tx.rollback();
  }).catch((e: Error) => { if (!e.message.includes("permission denied")) throw e; });
  return n;
}

// what each role may read directly (Table 3.1 of the proposal); a table that is not listed must show 0 rows. $1 = the user
const ROUNDS_OF = {
  student: "select a.id from attempt a join participant p on p.id = a.participant_id where p.user_id = $1",
  instructor: `select a.id from attempt a join activity ac on ac.id = a.activity_id join enrollment e on e.participant_id = a.participant_id
    join course c on c.id = e.course_id and c.game_id = ac.game_id join course_instructor ci on ci.course_id = c.id where ci.user_id = $1`,
};
const rounds = (role: "student" | "instructor") => ({
  attempt: `attempt where id in (${ROUNDS_OF[role]})`,
  ...Object.fromEntries(["event", "topic_result", "competency_result", "attempt_result"].map((t) => [t, `${t} where attempt_id in (${ROUNDS_OF[role]})`])),
});
const MINE = "select e.participant_id from enrollment e join course_instructor ci on ci.course_id = e.course_id where ci.user_id = $1";
const MAY: Record<string, Record<string, string>> = {
  visitor: {},
  student: { ...rounds("student"), app_user: "app_user where id = $1", participant: "participant where user_id = $1",
    enrollment: "enrollment where participant_id in (select id from participant where user_id = $1)" },
  instructor: { ...rounds("instructor"), participant: `participant where id in (${MINE})`,
    app_user: `app_user where id = $1 or id in (select user_id from participant where id in (${MINE}))`,
    enrollment: "enrollment where course_id in (select course_id from course_instructor where user_id = $1)" },
  admin: { app_user: "app_user where $1 > 0", ingest_log: "ingest_log where $1 > 0" }, // no link from a pseudonym to a person
};
const people = [{ id: 0, role: "visitor", uid: null as string | null },
  ...(await db.query<{ id: number; role: string; uid: string }>("select id, role, auth_user_id as uid from app_user where role <> 'student' or id = 6 order by id")).rows];
for (const p of people) for (const { t } of tables) {
  const [got, want] = [await reads(p.uid, t), MAY[p.role][t] ? await num(`select count(*)::int as n from ${MAY[p.role][t]}`, [p.id]) : 0];
  need(got === want, `${p.role} ${p.id} reads ${got} rows of ${t}, expected ${want}`);
}
const email = await db.transaction(async (tx) => { await tx.exec("set local role authenticated"); await tx.query("select cmu_account from app_user"); }).then(() => true, () => false);
need(!email, "a browser can read login e-mails");
console.log(`ok: ${tables.length} tables x ${people.length} people: each reads exactly the rows of their role, and nobody writes without the server`);
