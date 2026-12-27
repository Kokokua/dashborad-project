import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sha256 } from "./ingest";
import { DEMO_API_KEY, seedDatabase } from "./seed";
import { DEMO_SCAM_API_KEY } from "./seed-scam";

// ponytail: Postgres inside this process (PGlite) with a deterministic mock seed. By default it lives in memory and is
// rebuilt on every start; with DB_DIR it is kept in that folder (`pnpm demo --keep`), one server per folder.
// For Supabase, swap this for a pool of `pg` with the same query and transaction, and run supabase/migrations instead of the seed.
// Not postgres.js: it encodes a JSON text again, so payload->>'topic' reads null and no round can be scored.

export type Db = PGlite;

const g = globalThis as unknown as { __skillDb?: Promise<Db> };

/** The sign-in without real accounts: the PIN, the shortcuts, the cookie and the known game keys.
 *  `pnpm demo` and `pnpm dev` turn it on. A server that does not set DEMO_AUTH=1 lets nobody in. */
export const DEMO_AUTH = process.env.DEMO_AUTH === "1" || process.env.NODE_ENV === "development";

// 0002_rls.sql is Supabase-only (auth schema); the prototype checks permissions in code instead.
const MIGRATIONS = ["0001_schema.sql", "0003_competency_per_game.sql", "0004_outcomes_comments.sql", "0005_outcome_pass_mark.sql",
  "0006_result_format.sql", "0007_comment_read.sql", "0008_criteria_change.sql",
  "0009_course_once.sql", "0010_staff_request.sql", "0011_rls_every_table.sql"];

/** Runs the migrations this database has not had yet, each one completely or not at all. */
export async function applySchema(db: PGlite) {
  await db.exec("create table if not exists schema_migration (file text primary key, applied_at timestamptz not null default now()); alter table schema_migration enable row level security");
  const done = new Set((await db.query<{ file: string }>("select file from schema_migration")).rows.map((r) => r.file));
  for (const f of MIGRATIONS.filter((f) => !done.has(f))) {
    await db.transaction(async (tx) => {
      await tx.exec(readFileSync(path.join(process.cwd(), "supabase", "migrations", f), "utf8"));
      await tx.query("insert into schema_migration (file) values ($1)", [f]);
    });
  }
}

/** In memory without `dir`. The mock data goes in once, in one transaction, so a start that was cut short is not half filled. */
export async function openDb(dir?: string): Promise<Db> {
  if (dir) mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir);
  await applySchema(db);
  const t0 = Date.now();
  if ((await db.query("select 1 from app_user limit 1")).rows.length) console.log(`[db] opened ${dir}, data kept from last time`);
  else {
    await seedDatabase(db);
    console.log(`[db] PGlite ready, mock data seeded in ${Date.now() - t0} ms`);
  }
  // anyone can read the sample keys in the code; also when this folder was first filled by `pnpm demo --keep`
  if (!DEMO_AUTH) {
    console.log(`[db] demo sign-in is off and the sample keys stop working${dir ? ` in ${dir}, for good` : ""} · for the demo use: pnpm demo`);
    await db.query("update game set status = 'not_connected', api_key_hash = null, api_key_hint = null where api_key_hash = any($1::text[])", [[DEMO_API_KEY, DEMO_SCAM_API_KEY].map(sha256)]);
  }
  return db;
}

export function getDb(): Promise<Db> {
  g.__skillDb ??= openDb(process.env.DB_DIR || undefined).catch((err) => {
    g.__skillDb = undefined; // allow a retry on the next request
    throw err;
  });
  return g.__skillDb;
}

export async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await getDb();
  return (await db.query<T>(sql, params)).rows;
}

export async function one<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await rows<T>(sql, params))[0];
}

/** Runs a write that returns an error message or null, and undoes all of it when there is a message. */
export async function atomic(write: (tx: Pick<Db, "query">) => Promise<string | null>) {
  let error: string | null = null;
  await (await getDb()).transaction(async (tx) => {
    error = await write(tx);
    if (error) await tx.rollback();
  });
  return error;
}
