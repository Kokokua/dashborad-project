// How many requests one caller may send per minute, so that a faulty game cannot overload the system.
// ponytail: counts in this process only; use the database or a shared cache when more than one server runs

export const PER_MINUTE = Number(process.env.EVENTS_PER_MINUTE) || 600; // a class of 100 sends about 200 a minute
const WINDOW = 60_000;
const windows = new Map<string, { start: number; n: number }>();

/** Seconds to wait before trying again, or 0 when the request is allowed. */
export function overLimit(caller: string, now = Date.now(), limit = PER_MINUTE): number {
  const w = windows.get(caller);
  if (!w || now - w.start >= WINDOW) { windows.set(caller, { start: now, n: 1 }); return 0; }
  w.n += 1;
  return w.n > limit ? Math.max(1, Math.ceil((w.start + WINDOW - now) / 1000)) : 0;
}
