// How much one caller may send per minute, so that a faulty game cannot overload the system.
// ponytail: counts in this process only; use the database or a shared cache when more than one server runs

export const REQUESTS_PER_MINUTE = 600; // a class of 100 sends about 200 a minute
export const EVENTS_PER_MINUTE = 3000; // one request may carry up to 500 events
const WINDOW = 60_000;
const windows = new Map<string, { start: number; n: number }>();

/** Counts `cost` against the caller. Seconds to wait before trying again, or 0 when it is allowed. */
export function overLimit(caller: string, limit: number, cost = 1, now = Date.now()): number {
  const w = windows.get(caller);
  if (!w || now - w.start >= WINDOW) { windows.set(caller, { start: now, n: cost }); return 0; }
  w.n += cost;
  return w.n > limit ? Math.max(1, Math.ceil((w.start + WINDOW - now) / 1000)) : 0;
}
