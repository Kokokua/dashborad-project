import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { gameForApiKey, ingestEvent } from "@/lib/ingest";
import { EVENTS_PER_MINUTE, REQUESTS_PER_MINUTE, overLimit } from "@/lib/rate-limit";

const MAX_BATCH = 500;
const MAX_BYTES = 512 * 1024; // 500 events of a few hundred bytes each fit comfortably

const tooMany = (what: string, wait: number) =>
  NextResponse.json({ error: `ส่งเกิน ${what}ต่อนาที ลองใหม่ในอีก ${wait} วินาที` }, { status: 429, headers: { "retry-after": String(wait) } });

/**
 * POST /api/v1/events  (header: x-api-key)
 * Body: one event object or an array of events. See docs/event-api-spec.md.
 * Events are processed in order; the response reports each one.
 */
export async function POST(req: Request) {
  const db = await getDb();
  const gameId = await gameForApiKey(db, req.headers.get("x-api-key"));
  // Before anything is read or logged. All unknown keys share one counter, so they cannot fill the log either.
  const wait = overLimit(gameId ?? "unknown key", REQUESTS_PER_MINUTE);
  if (wait) return tooMany(`${REQUESTS_PER_MINUTE} ครั้ง`, wait);
  // Reject a missing or wrong key before reading the body, so anonymous callers can't make the server
  // parse large payloads or fill the log (one log row per refused request, not per event).
  if (!gameId) {
    await ingestEvent(db, null, {});
    return NextResponse.json({ error: "API key ไม่ถูกต้อง (ส่ง key ใน header x-api-key)" }, { status: 401 });
  }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) return NextResponse.json({ error: `body ใหญ่เกิน ${MAX_BYTES / 1024} KB` }, { status: 413 });
  // ponytail: a body without content-length is read whole before this check; stream req.body with a byte counter if the API goes public
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) return NextResponse.json({ error: `body ใหญ่เกิน ${MAX_BYTES / 1024} KB` }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "body ต้องเป็น JSON" }, { status: 400 });
  }
  const events = Array.isArray(body) ? body : [body];
  if (events.length === 0 || events.length > MAX_BATCH) {
    return NextResponse.json({ error: `ส่งได้ 1–${MAX_BATCH} event ต่อครั้ง` }, { status: 400 });
  }

  const waitEvents = overLimit(`${gameId} events`, EVENTS_PER_MINUTE, events.length);
  if (waitEvents) return tooMany(`${EVENTS_PER_MINUTE} event`, waitEvents);

  // One transaction per event: an event, its attempt row and the scoring on completion are stored
  // together or not at all. On an internal error the whole request answers 500 so the game retries;
  // events already stored come back as duplicates (event_id), so a retry never double-counts.
  const results = [];
  try {
    for (const e of events) results.push(await db.transaction((tx) => ingestEvent(tx, gameId, e)));
  } catch (err) {
    console.error("[events] ingest failed", err);
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายใน ลองส่งใหม่ได้ event ที่บันทึกแล้วจะไม่ซ้ำ" }, { status: 500 });
  }
  const accepted = results.filter((r) => r.ok).length;
  return NextResponse.json({ accepted, rejected: results.length - accepted, results },
    { status: accepted === results.length ? 200 : accepted === 0 ? 422 : 207 });
}
