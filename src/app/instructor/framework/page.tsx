import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { MAX_REASON, criteriaGames, criteriaHistory, criteriaMapping, criteriaTopics, mayEditCriteria, saveCriteria, type CriteriaChange, type CriteriaTopic } from "@/lib/criteria";
import { atomic, getDb } from "@/lib/db";
import Link from "next/link";
import { getCompetencies, getPhases } from "@/lib/queries";
import { Card, PageTitle, Shell, fmtDateTime } from "@/components/ui";
import { ADMIN_NAV } from "../../admin/nav";
import { INSTRUCTOR_NAV } from "../nav";
import { Submit } from "@/components/submit";

async function saveFramework(form: FormData) {
  "use server";
  const user = await requireRole("instructor", "admin");
  const gameId = String(form.get("game") ?? "");
  const error = await atomic((tx) => saveCriteria(tx, { user, gameId, form, reason: String(form.get("reason") ?? "") }));
  if (!error) revalidatePath("/", "layout");
  redirect(`/instructor/framework?game=${encodeURIComponent(gameId)}&${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

export default async function FrameworkPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; game?: string }> }) {
  const user = await requireRole("instructor", "admin");
  const nav = user.role === "admin" ? ADMIN_NAV : INSTRUCTOR_NAV;
  const sp = await searchParams;
  const canEdit = mayEditCriteria(user);
  const db = await getDb();
  const games = await criteriaGames(db, user);
  const game = games.find((g) => g.id === sp.game) ?? games[0];
  if (!game) {
    return <Shell user={user} nav={nav}><Card><p className="text-muted">ยังไม่มีเกมในรายวิชาที่คุณสอน · รอเจ้าหน้าที่เพิ่มคุณเป็นผู้สอนของ section</p></Card></Shell>;
  }
  const GAME = game.id;
  const history = await criteriaHistory(db, GAME); // first: a save in between then makes this page too old, instead of hiding that save
  const [phases, comps, topics, mapping] = await Promise.all([getPhases(GAME), getCompetencies(GAME), criteriaTopics(db, GAME), criteriaMapping(db, GAME)]);
  // mapping weight shown as 10–100 %, stored as 0.1–1 (relative influence inside the skill average)
  const mapPct = new Map(mapping.map((m) => [`${m.topic_id}_${m.competency_id}`, Math.round(m.weight * 100)]));
  const depth = (t: CriteriaTopic) => (t.parent_id == null ? 0 : 1);

  return (
    <Shell user={user} nav={nav}>
      <PageTitle title="เกณฑ์คะแนนและ mapping ทักษะ" game={game.name}
        sub={`${GAME === "anest_sim" ? "ค่าตั้งต้นจากไฟล์ Anest score.xlsx" : "ค่าตั้งต้นจาก template ของเกม"} · เมื่อบันทึก ระบบคำนวณคะแนนทุกรอบของเกมนี้ใหม่ทันที มีผลกับทุก section ที่ใช้เกมนี้`}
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
      {!canEdit && (
        <p role="status" className="mb-4 rounded-md bg-[#fbeed6] px-3 py-2 text-sm text-warn">
          บัญชีนี้ดูเกณฑ์ได้อย่างเดียว ถ้าต้องการแก้ ให้เจ้าหน้าที่เปิดสิทธิ์แก้เกณฑ์ให้บัญชีนี้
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
        <input type="hidden" name="version" value={history[0]?.id ?? 0} />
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
          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-bg/95 py-3 backdrop-blur">
            <label className="flex min-w-0 grow flex-wrap items-center gap-2 text-sm">
              เหตุผลที่แก้
              <input name="reason" required maxLength={MAX_REASON} placeholder="เช่น อาจารย์ผู้สอนขอให้เข้มขึ้น" className="min-w-0 grow basis-52 rounded border border-field bg-surface px-2 py-1.5" />
            </label>
            <Submit className="rounded-lg bg-accent px-5 py-2 font-medium text-white hover:opacity-90">บันทึกและคำนวณใหม่</Submit>
          </div>
        )}
      </form>

      <Card className="mt-4" title="ประวัติการแก้เกณฑ์" sub="ใครแก้ เมื่อไร เพราะอะไร และค่าก่อนหลัง · แก้หรือลบประวัติจากหน้านี้ไม่ได้">
        {history.length === 0 ? <p className="text-sm text-muted">ยังไม่เคยแก้ ใช้ค่าตั้งต้นอยู่</p>
          : <ul className="grid gap-2">{history.map((h) => <HistoryRow key={h.id} h={h} />)}</ul>}
      </Card>
    </Shell>
  );
}

function HistoryRow({ h }: { h: CriteriaChange }) {
  return (
    <li className="rounded-lg border border-line p-3 text-sm">
      <p className="break-words font-medium">{h.reason}</p>
      <p className="text-xs text-muted">{h.who} · {h.role === "admin" ? "เจ้าหน้าที่" : "ผู้สอน"} · {fmtDateTime(h.changed_at)}</p>
      <details className="mt-1">
        <summary className="w-fit cursor-pointer text-accent" aria-label={`ค่าที่เปลี่ยน ${h.changes.length} ค่า: ${h.reason}`}>ค่าที่เปลี่ยน {h.changes.length} ค่า</summary>
        <ul className="mt-1 grid gap-0.5 border-l border-line pl-3 text-xs">
          {h.changes.map((c) => <li key={c.what} className="break-words">{c.what}: <span className="tabular text-muted">{c.from}</span> <span aria-hidden="true">→</span><span className="sr-only">เปลี่ยนเป็น</span> <span className="tabular font-semibold">{c.to}</span></li>)}
        </ul>
      </details>
    </li>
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
