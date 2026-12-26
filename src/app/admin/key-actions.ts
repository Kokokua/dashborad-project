"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { clearFrameworkCache, sha256 } from "@/lib/ingest";
import { importFramework, resetDemoGameFramework, type ImportResult } from "@/lib/import-framework";

export type IssueKeyState = { gameId: string; key?: string; error?: string } | null;

/** Creates a new ingest key for a game. Only the hash is stored; the key is returned once. */
export async function issueKey(_prev: IssueKeyState, formData: FormData): Promise<IssueKeyState> {
  await requireRole("admin");
  const gameId = String(formData.get("game_id") ?? "");
  const db = await getDb();
  const game = (await db.query<{ topics: number }>(
    "select (select count(*)::int from topic t where t.game_id = g.id) as topics from game g where g.id = $1", [gameId])).rows[0];
  if (!game) return { gameId, error: "ไม่พบเกมนี้" };
  if (game.topics === 0) return { gameId, error: "ต้องเพิ่มเกณฑ์ของเกมก่อน จึงจะออก API key ได้" };

  const key = `sk_${gameId}_${randomBytes(18).toString("base64url")}`;
  await db.query("update game set api_key_hash = $2, api_key_hint = $3, status = 'active' where id = $1",
    [gameId, sha256(key), key.slice(-4)]);
  revalidatePath("/admin");
  return { gameId, key };
}

export type ImportState = { result: ImportResult } | null;

/** Adds a game from a JSON template, or with mode=check only validates it and writes nothing (R6-9). */
export async function importGame(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireRole("admin");
  const dryRun = formData.get("mode") === "check";
  let result: ImportResult;
  try {
    const json = JSON.parse(String(formData.get("template") ?? ""));
    const db = await getDb();
    result = await db.transaction((tx) => importFramework(tx, json, { dryRun }));
  } catch (e) {
    result = { ok: false, errors: [e instanceof SyntaxError ? "ไม่ใช่ JSON ที่ถูกต้อง: " + e.message : String(e)] };
  }
  if (result.ok && !dryRun) revalidatePath("/admin");
  return { result };
}

/** Revokes the current key; the game stops being able to send events until a new key is issued. */
export async function revokeKey(formData: FormData) {
  await requireRole("admin");
  const db = await getDb();
  await db.query("update game set api_key_hash = null, api_key_hint = null, status = 'not_connected' where id = $1",
    [String(formData.get("game_id") ?? "")]);
  revalidatePath("/admin");
}

/** Demo-only reset for Spot the Scam: clears framework, key, attempts and logs while keeping courses/enrollments. */
export async function resetDemoGame(formData: FormData) {
  await requireRole("admin");
  const gameId = String(formData.get("game_id") ?? "");
  if (gameId !== "spot_the_scam") return;
  const db = await getDb();
  await db.transaction((tx) => resetDemoGameFramework(tx, gameId));
  clearFrameworkCache(); // also clear after COMMIT for concurrent Postgres/Supabase
  revalidatePath("/", "layout");
}
