import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getDb, rows } from "@/lib/db";
import { rescoreGame } from "@/lib/ingest";
import { validateFrameworkForm } from "@/lib/framework-validation";
import Link from "next/link";
import { getCompetencies, getPhases, instructorCourses } from "@/lib/queries";
import { Card, PageTitle, Shell } from "@/components/ui";
import { INSTRUCTOR_NAV } from "../nav";

/** Games whose criteria this instructor may open: the games of the courses they teach, in course order. */
async function gamesFor(userId: number) {
  const seen = new Map<string, { id: string; name: string }>();
  for (const c of await instructorCourses(userId)) if (!seen.has(c.game_id)) seen.set(c.game_id, { id: c.game_id, name: c.game_name });
  return [...seen.values()];
}

interface TopicRow { id: number; phase_id: number; parent_id: number | null; code: string; name: string; metric: string | null; min: number | null; max: number | null; weight: number }

async function saveFramework(formData: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const GAME = String(formData.get("game") ?? "");
  if (!(await gamesFor(user.id)).some((g) => g.id === GAME)) redirect("/instructor/framework?denied=1");
  if (!user.can_edit_framework) redirect(`/instructor/framework?game=${encodeURIComponent(GAME)}&denied=1`);

  const db = await getDb();
  const topics = await rows<TopicRow>(
    "select id, name, metric, min_value::float8 as min, max_value::float8 as max, weight::float8 as weight from topic where game_id = $1",
    [GAME],
  );
  const comps = await getCompetencies(GAME);
  const validated = validateFrameworkForm(formData, topics, comps);
  if (!validated.ok) {
    redirect(`/instructor/framework?game=${encodeURIComponent(GAME)}&error=${encodeURIComponent(validated.errors.slice(0, 3).join(" · "))}`);
  }

  await db.transaction(async (tx) => {
    for (const c of validated.targets) {
      await tx.query("update competency set target_score = $2 where id = $1", [c.id, c.target]);
    }
    for (const t of validated.topicUpdates) {
      await tx.query("update topic set weight = $2 where id = $1", [t.id, t.weight]);
      if (t.min != null && t.max != null) {
        await tx.query("update topic set min_value = $2, max_value = $3 where id = $1", [t.id, t.min, t.max]);
      }
      await tx.query("delete from topic_competency where topic_id = $1", [t.id]);
    }
    for (const m of validated.mappings) {
      await tx.query("insert into topic_competency (topic_id, competency_id, weight) values ($1, $2, $3)", [m.topicId, m.competencyId, m.weight]);
    }
    await rescoreGame(tx, GAME);
  });
  revalidatePath("/", "layout");
  redirect(`/instructor/framework?game=${encodeURIComponent(GAME)}&saved=1`);
}

export default async function FrameworkPage({ searchParams }: { searchParams: Promise<{ saved?: string; denied?: string; error?: string; game?: string }> }) {
  const user = await requireRole("instructor");
  const sp = await searchParams;
  const canEdit = user.can_edit_framework;
  const games = await gamesFor(user.id);
  const game = games.find((g) => g.id === sp.game) ?? games[0];
  if (!game) {
    return <Shell user={user} nav={INSTRUCTOR_NAV}><Card><p className="text-muted">ยังไม่มีเกมในรายวิชาที่คุณสอน · รอเจ้าหน้าที่ผูกวิชาให้ (ต้นแบบยังไม่มีหน้าผูกวิชา)</p></Card></Shell>;
  }
  const GAME = game.id;
  const [phases, comps, topics, mapping] = await Promise.all([
    getPhases(GAME),
    getCompetencies(GAME),
    rows<TopicRow>(
      `select id, phase_id, parent_id, code, name, metric, min_value::float8 as min, max_value::float8 as max, weight::float8 as weight
       from topic where game_id = $1 order by sort`, [GAME]),
    rows<{ topic_id: number; competency_id: number; weight: number }>(
      `select tc.topic_id, tc.competency_id, tc.weight::float8 as weight
       from topic_competency tc join topic t on t.id = tc.topic_id where t.game_id = $1`, [GAME]),
  ]);
  // mapping weight shown as 10–100 %, stored as 0.1–1 (relative influence inside the skill average)
  const mapPct = new Map(mapping.map((m) => [`${m.topic_id}_${m.competency_id}`, Math.round(m.weight * 100)]));
  const depth = (t: TopicRow) => (t.parent_id == null ? 0 : 1);

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <PageTitle title="เกณฑ์คะแนนและ mapping ทักษะ" game={game.name}
        sub={`${GAME === "anest_sim" ? "ค่าตั้งต้นจากไฟล์ Anest score.xlsx" : "ค่าตั้งต้นจาก template ของเกม"} · เมื่อบันทึก ระบบคำนวณคะแนนทุกรอบของเกมนี้ใหม่ทันที`}
        right={games.length > 1 && (
          <nav className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-sm" aria-label="เลือกเกม">
            {games.map((g) => (
              <Link key={g.id} href={`/instructor/framework?game=${g.id}`} aria-current={g.id === GAME ? "page" : undefined}
                className={`rounded-md px-3 py-1 ${g.id === GAME ? "bg-accent text-white" : "text-muted hover:text-accent"}`}>
                {g.name}
              </Link>
            ))}
          </nav>
        )} />

      {sp.saved && <p role="status" className="mb-4 rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">บันทึกแล้ว และคำนวณคะแนนทุกรอบใหม่เรียบร้อย</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้บันทึก: {sp.error}</p>}
      {(sp.denied || !canEdit) && (
        <p role="status" className="mb-4 rounded-md bg-[#fbeed6] px-3 py-2 text-sm text-warn">
          บัญชีนี้ดูเกณฑ์ได้อย่างเดียว การแก้ไขต้องมีสิทธิ์ &quot;แก้เกณฑ์คะแนน&quot; (can_edit_framework)
        </p>
      )}

      <Card title="แก้อะไรได้บ้าง" sub="แต่ละสีตรงกับกลุ่มช่องในตารางด้านล่าง">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="w-48 py-1 font-medium">แก้อะไร</th>
                <th scope="col" className="font-medium">หมายความว่า</th>
                {GAME === "anest_sim" && <th scope="col" className="font-medium">ตัวอย่าง</th>}
              </tr>
            </thead>
            <tbody>
              {GUIDE.map((g) => (
                <tr key={g.group} className="border-t border-line align-top">
                  <th scope="row" className={`py-2 pl-2 text-left font-medium ${GROUP[g.group].bg}`}>
                    <Swatch group={g.group} /> {g.what}
                  </th>
                  <td className="px-3 py-2">{g.means}</td>
                  {GAME === "anest_sim" && <td className="px-3 py-2 text-muted">{g.example}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-accent">สูตรคำนวณ</summary>
          <ul className="mt-2 grid gap-1 text-muted">
            <li>คะแนนหัวข้อย่อย = 100 − (ค่าที่นับได้ − min) ÷ (max − min) × 100 แล้วจำกัดให้อยู่ในช่วง 0–100 · ค่าที่นับได้ = จำนวนครั้งที่ผิด (retry) หรือจำนวนครั้งที่ย้าย (move)</li>
            <li>หัวข้อที่มีหัวข้อย่อย = ค่าเฉลี่ยถ่วงน้ำหนักของหัวข้อย่อย · คะแนนรวม = ค่าเฉลี่ยถ่วงน้ำหนักของหัวข้อหลัก ปัดเป็นจำนวนเต็ม แล้วแปลงเป็นระดับผลการเล่น A ≥ 80, B ≥ 70, C ≥ 60, D ≥ 50, F (ไม่ใช่เกรดวิชา)</li>
            <li>หัวข้อย่อยที่เกมไม่ได้ส่งมาในรอบนั้นนับเป็น 0 (ถ้าไม่ได้ส่งเลยสักหัวข้อ รอบนั้นไม่มีคะแนน)</li>
            <li>คะแนนทักษะ = ค่าเฉลี่ยถ่วงน้ำหนักของหัวข้อที่เลือกไว้ในคอลัมน์ทักษะ · 100% = นับเต็ม, 50% = มีผลครึ่งหนึ่งเมื่อเทียบกับหัวข้ออื่นในทักษะเดียวกัน, ว่าง = ไม่นับ (หัวข้อหนึ่งนับได้หลายทักษะ)</li>
          </ul>
        </details>
      </Card>

      <form action={saveFramework} className="mt-4 grid gap-4">
        <input type="hidden" name="game" value={GAME} />
        <Card title="เป้าหมายของแต่ละทักษะ" sub="ใช้วาดวงเป้าหมายใน spider chart และนับว่าถึงเป้ากี่ทักษะ (ค่าเริ่มต้น 80 = ระดับ A)">
          <p className="mb-2 text-xs font-medium"><Swatch group="target" /> เป้าหมายทักษะ</p>
          <div className={`grid grid-cols-2 gap-3 rounded-lg border-l-4 p-3 sm:grid-cols-4 lg:grid-cols-7 ${GROUP.target.bg} ${GROUP.target.edge}`}>
            {comps.map((c) => (
              <label key={c.id} htmlFor={`t_${c.id}`} className="grid gap-1 text-sm">
                <span className="min-h-10 leading-tight">{c.name}</span>
                <input type="number" id={`t_${c.id}`} name={`t_${c.id}`} defaultValue={c.target} min={0} max={100} step={5} disabled={!canEdit}
                  className="w-20 rounded border border-field bg-surface px-1.5 py-0.5 text-right tabular disabled:bg-bg disabled:text-muted" />
              </label>
            ))}
          </div>
        </Card>
        {phases.map((p) => (
          <Card key={p.id} title={p.name}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-sm">
                <colgroup>
                  <col />
                  <col span={3} className={GROUP.range.bg} />
                  <col className={GROUP.weight.bg} />
                  <col span={comps.length} className={GROUP.map.bg} />
                </colgroup>
                <thead>
                  <tr className="text-xs">
                    <td />
                    <th scope="colgroup" colSpan={3} className={`border-t-4 px-1 py-1 text-left font-medium ${GROUP.range.edge}`}>
                      <Swatch group="range" /> เกณฑ์ผิดได้ (min / max)
                    </th>
                    <th scope="colgroup" className={`border-t-4 px-1 py-1 text-left font-medium leading-tight ${GROUP.weight.edge}`}>
                      <Swatch group="weight" /> น้ำหนัก
                    </th>
                    <th scope="colgroup" colSpan={comps.length} className={`border-t-4 px-1 py-1 text-left font-medium ${GROUP.map.edge}`}>
                      <Swatch group="map" /> นับเข้าทักษะ (mapping 10–100%)
                    </th>
                  </tr>
                  <tr className="text-left text-xs text-muted">
                    <th scope="col" className="py-1 font-medium">หัวข้อ</th>
                    <th scope="col" className="font-medium">นับ</th>
                    <th scope="col" className="w-16 font-medium">min</th>
                    <th scope="col" className="w-16 font-medium">max</th>
                    <th scope="col" className="w-16 font-medium">น้ำหนัก</th>
                    {comps.map((c) => <th scope="col" key={c.id} className="px-1 text-center text-xs font-medium leading-tight">{c.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {topics.filter((t) => t.phase_id === p.id).map((t) => (
                    <tr key={t.id} className="border-t border-line">
                      <td className="py-1.5" style={{ paddingLeft: depth(t) * 20 }}>
                        <span className={depth(t) ? "text-muted" : "font-medium"}>{t.name}</span>
                        <span className="ml-1 font-mono text-xs text-muted">{t.code}</span>
                      </td>
                      <td className="text-xs text-muted">{t.metric === "move" ? "ย้าย" : t.metric === "retry" ? "ผิด" : "เฉลี่ยย่อย"}</td>
                      <td>{t.metric && <NumberInput name={`min_${t.id}`} value={t.min} disabled={!canEdit} label={`min ${t.name}`} />}</td>
                      <td>{t.metric && <NumberInput name={`max_${t.id}`} value={t.max} disabled={!canEdit} label={`max ${t.name}`} />}</td>
                      <td><NumberInput name={`w_${t.id}`} value={t.weight} disabled={!canEdit} label={`น้ำหนัก ${t.name}`} step="0.5" min={0.5} /></td>
                      {comps.map((c) => (
                        <td key={c.id} className="text-center">
                          <select id={`map_${t.id}_${c.id}`} name={`map_${t.id}_${c.id}`} defaultValue={mapPct.get(`${t.id}_${c.id}`) ?? ""}
                            disabled={!canEdit} aria-label={`${t.name} นับเป็น ${c.name} (น้ำหนัก)`}
                            className={`w-16 rounded border px-0.5 py-0.5 text-xs tabular disabled:opacity-100 ${mapPct.has(`${t.id}_${c.id}`) ? "border-accent bg-accent font-medium text-white" : "border-field bg-surface text-muted"}`}>
                            <option value="">–</option>
                            {[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((v) => <option key={v} value={v}>{v}%</option>)}
                          </select>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
        {canEdit && (
          <div className="sticky bottom-0 flex justify-end border-t border-line bg-bg/95 py-3 backdrop-blur">
            <button className="rounded-lg bg-accent px-5 py-2 font-medium text-white hover:opacity-90">บันทึกและคำนวณใหม่</button>
          </div>
        )}
      </form>
    </Shell>
  );
}

// Colour groups: each editable kind of value has its own tint, always paired with a text label (colour is never the only cue).
type Group = "range" | "weight" | "map" | "target";
const GROUP: Record<Group, { bg: string; edge: string; swatch: string }> = {
  range: { bg: "bg-grp-range", edge: "border-grp-range-edge", swatch: "bg-grp-range-edge" },
  weight: { bg: "bg-grp-weight", edge: "border-grp-weight-edge", swatch: "bg-grp-weight-edge" },
  map: { bg: "bg-grp-map", edge: "border-grp-map-edge", swatch: "bg-grp-map-edge" },
  target: { bg: "bg-grp-target", edge: "border-grp-target-edge", swatch: "bg-grp-target-edge" },
};

const GUIDE: { group: Group; what: string; means: string; example: string }[] = [
  { group: "range", what: "min / max ของหัวข้อย่อย", means: "ผิดได้กี่ครั้งยังได้เต็ม (min) และผิดถึงกี่ครั้งได้ 0 (max)",
    example: "NPO time (งดน้ำงดอาหาร) ตั้งไว้ 0–3 · ลด max เป็น 2 = เข้มขึ้น: ผิด 1 ครั้งจาก 66.7 เหลือ 50" },
  { group: "weight", what: "น้ำหนักหัวข้อ", means: "หัวข้อนี้สำคัญกว่าหัวข้ออื่นแค่ไหนในคะแนนรวม (ค่าเริ่มต้น 1)",
    example: "ให้ WHO Surgical safety checklist น้ำหนัก 2 = นับเป็นสองเท่า" },
  { group: "map", what: "mapping 10–100%", means: "หัวข้อนี้นับเข้าทักษะไหน และนับมากน้อยแค่ไหน · ว่าง = ไม่นับ · หัวข้อหนึ่งนับได้หลายทักษะ",
    example: "Postoperative care (ยาหลังผ่าตัด) นับเข้า \"การใช้ยา\" 100% และ \"ดูแลหลังผ่าตัด\" 50%" },
  { group: "target", what: "เป้าหมายทักษะ", means: "ระดับที่อยากให้นักศึกษาไปถึง ใช้วาดวงเป้าหมายและนับว่าถึงเป้ากี่ทักษะ",
    example: "ตั้งเป้า \"ความปลอดภัยและจริยธรรม\" 90 เพราะสำคัญมาก" },
];

function Swatch({ group }: { group: Group }) {
  return <span aria-hidden className={`mr-1 inline-block size-2.5 rounded-sm align-middle ${GROUP[group].swatch}`} />;
}

function NumberInput({ name, value, disabled, label, step = "1", min = 0 }: { name: string; value: number | null; disabled: boolean; label: string; step?: string; min?: number }) {
  return (
    <input type="number" id={name} name={name} defaultValue={value ?? ""} min={min} step={step} disabled={disabled} aria-label={label}
      className="w-14 rounded border border-field bg-surface px-1.5 py-0.5 text-right tabular disabled:bg-bg disabled:text-muted" />
  );
}
