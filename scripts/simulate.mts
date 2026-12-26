// Game simulator: plays one full Anest Sim attempt for a student by POSTing events to the API,
// exactly as the real game would. Use it to demo the live pipeline (event -> score -> dashboard).
//
//   pnpm simulate --student 679990007                 (random skill level)
//   pnpm simulate --student 679990007 --skill 0.95    (0 = guesses everything, 1 = perfect)
//   options: --url http://localhost:3000  --key demo-anest-sim-key-0001
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { ANEST_PHASES, type TopicSeed } from "../src/lib/framework-anest";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    key: { type: "string", default: "demo-anest-sim-key-0001" },
    student: { type: "string", default: "679990007" },
    skill: { type: "string" },
  },
});

const skill = values.skill != null ? Number(values.skill) : 0.4 + Math.random() * 0.5;
const leaves: TopicSeed[] = [];
const walk = (t: TopicSeed) => (t.children?.length ? t.children.forEach(walk) : leaves.push(t));
ANEST_PHASES.forEach((p) => p.topics.forEach(walk));

const attempt = randomUUID();
const base = { participant: { student_code: values.student! }, activity: "anest_sim:case1", attempt };
let t = Date.now() - leaves.length * 60_000;
const at = () => new Date((t += 45_000 + Math.random() * 60_000)).toISOString();

const events: object[] = [{ ...base, event: "attempt_started", event_id: "start", occurred_at: at(), payload: {} }];
for (const l of leaves) {
  const span = l.max! - l.min!;
  const miss = Math.max(0, Math.round((1 - skill) * span * 1.2 + (Math.random() - 0.5)));
  const value = l.metric === "move" ? l.min! + miss : Math.max(0, l.min! - 1 + miss);
  events.push({ ...base, event: "topic_completed", event_id: `topic-${l.code}`, occurred_at: at(), payload: { topic: l.code, value } });
}
events.push({ ...base, event: "attempt_completed", event_id: "end", occurred_at: at(), payload: {} });

const res = await fetch(`${values.url}/api/v1/events`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-api-key": values.key! },
  body: JSON.stringify(events),
});
const body = await res.json();
console.log(`HTTP ${res.status} · student ${values.student} · skill ${skill.toFixed(2)} · accepted ${body.accepted ?? 0}/${events.length}`);
if (body.rejected) console.log(body.results.filter((r: { ok: boolean }) => !r.ok));
process.exit(res.ok ? 0 : 1);
