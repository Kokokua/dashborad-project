import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { seedDatabase } from "./seed";

// ponytail: in-memory Postgres (PGlite) that is rebuilt from migrations + a deterministic
// mock seed on every server start. For Supabase, swap this for a postgres.js client with the
// same query(sql, params) shape and run supabase/migrations instead of the seed.

export type Db = PGlite;

const g = globalThis as unknown as { __skillDb?: Promise<Db> };

// 0002_rls.sql is Supabase-only (auth schema); the prototype checks permissions in code instead.
const MIGRATIONS = ["0001_schema.sql", "0003_competency_per_game.sql", "0004_outcomes_comments.sql", "0005_outcome_pass_mark.sql",
  "0006_result_format.sql", "0007_comment_read.sql", "0008_criteria_change.sql",
  "0009_course_once.sql", "0010_staff_request.sql"];

export async function applySchema(db: PGlite) {
  for (const f of MIGRATIONS) await db.exec(readFileSync(path.join(process.cwd(), "supabase", "migrations", f), "utf8"));
}

async function init(): Promise<Db> {
  const db = new PGlite();
  await applySchema(db);
  const t0 = Date.now();
  await seedDatabase(db);
  console.log(`[db] PGlite ready, mock data seeded in ${Date.now() - t0} ms`);
  return db;
}

export function getDb(): Promise<Db> {
  g.__skillDb ??= init().catch((err) => {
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
