import Link from "next/link";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireRole } from "@/lib/auth";
import { cleanText } from "@/lib/form";
import { IssueKey } from "@/components/issue-key";
import { ImportGame } from "@/components/import-game";
import { revokeKey, resetDemoGame } from "./key-actions";
import { ADMIN_NAV } from "./nav";
import { getDb } from "@/lib/db";
import { adminOverview, ingestLog } from "@/lib/queries";
import { openRequests } from "@/lib/requests";
import { Card, PageTitle, Shell, Stat, fmtDateTime } from "@/components/ui";
import { EventsPerDay } from "@/components/charts";

const STATUS = {
  active: { label: "เชื่อมต่อแล้ว", cls: "bg-[#e3f1e4] text-good" },
  not_connected: { label: "ยังไม่เชื่อมต่อ", cls: "bg-line/60 text-muted" },
  disabled: { label: "ปิดใช้งาน", cls: "bg-[#f8e0de] text-bad" },
} as const;

const ROLE = { student: "ผู้เรียน", instructor: "ผู้สอน", admin: "ผู้ดูแลระบบ" } as const;
const PERIODS = [["", "ทั้งหมด"], ["1", "24 ชั่วโมง"], ["7", "7 วัน"], ["30", "30 วัน"]] as const;
const select = "rounded-lg border border-field bg-surface px-2 py-1.5 text-sm";

type Param = string | string[] | undefined;
const first = (v: Param) => cleanText((Array.isArray(v) ? v[0] : v) ?? "") || undefined; // ?lg=a&lg=b arrives as an array

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ lg?: Param; ls?: Param; ld?: Param }> }) {
  const user = await requireRole("admin");
  const raw = await searchParams;
  // log filter from the query string (R6-8): lg = game id or "none", ls = status, ld = last N days
  const sp = { lg: first(raw.lg), ls: first(raw.ls), ld: first(raw.ld) };
  const days = PERIODS.some(([v]) => v && v === sp.ld) ? Number(sp.ld) : undefined;
  const [o, log, example, scamExample] = await Promise.all([
    adminOverview(),
    ingestLog({ game: sp.lg, status: sp.ls, days }),
    // the example is a convenience: a missing docs/ folder must not take the admin page down
    readFile(path.join(process.cwd(), "docs", "framework-template.json"), "utf8").catch(() => ""),
    readFile(path.join(process.cwd(), "docs", "spot-the-scam.json"), "utf8").catch(() => ""),
  ]);
  const rejected = o.perDay.reduce((s, d) => s + d.rejected, 0);
  const accepted = o.perDay.reduce((s, d) => s + d.accepted, 0);
  const waiting = await openRequests(await getDb());
  const filtered = Boolean(sp.lg || sp.ls || days);

  return (
    <Shell user={user} nav={ADMIN_NAV}>
      <PageTitle title="Monitoring ระบบ" sub="สถานะการรับข้อมูลจากเกม ผู้ใช้ และการเชื่อมต่อ (DITC)" />
      {waiting > 0 && (
        <Link href="/requests" className="mb-4 block rounded-lg border border-line bg-[#fbeed6] px-4 py-2 text-sm text-warn hover:border-accent">มีคำขอจากผู้สอนที่ยังไม่เสร็จ {waiting} เรื่อง · เปิดดู</Link>
      )}
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="เกมที่เชื่อมต่อ" value={`${o.games.filter((g) => g.status === "active").length} / ${o.games.length}`} />
          <Stat label="Event ที่รับแล้ว" value={accepted.toLocaleString()} />
          <Stat label="Event ที่ถูกปฏิเสธ" value={<span className={rejected ? "text-bad" : ""}>{rejected}</span>} hint="ดูเหตุผลใน log ด้านล่าง" />
          <Stat label="ผู้ใช้ทั้งหมด" value={o.users.reduce((s, u) => s + u.n, 0)}
            hint={o.users.map((u) => `${ROLE[u.role as keyof typeof ROLE] ?? u.role} ${u.n}`).join(" · ")} />
        </div>

        <Card title="เกมและการเชื่อมต่อ" sub="เกมใหม่เพิ่มได้ด้วยการตั้งค่าเกณฑ์และออก API key โดยไม่ต้องแก้โค้ด">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {o.games.map((g) => {
              const st = STATUS[g.status as keyof typeof STATUS] ?? STATUS.disabled;
              return (
                <div key={g.id} className="rounded-lg border border-line p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">{g.name}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
                  </div>
                  <p className="text-xs text-muted">{g.description}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-2 text-xs">
                    <dt className="text-muted">หัวข้อในเกณฑ์</dt><dd className="text-right tabular">{g.topics}</dd>
                    <dt className="text-muted">attempt</dt><dd className="text-right tabular">{g.attempts}</dd>
                    <dt className="text-muted">event</dt><dd className="text-right tabular">{g.events.toLocaleString()}</dd>
                    <dt className="text-muted">ล่าสุด</dt><dd className="text-right">{fmtDateTime(g.last_event)}</dd>
                    <dt className="text-muted">API key</dt><dd className="text-right font-mono">{g.api_key_hint ? `••••${g.api_key_hint}` : "–"}</dd>
                  </dl>
                  {g.latest_attempt && (
                    <Link href={`/attempts/${g.latest_attempt}`} className="mt-2 block text-xs text-accent hover:underline">
                      ดูรอบล่าสุด: JSON → คะแนน → ทักษะ
                    </Link>
                  )}
                  <IssueKey gameId={g.id} hasKey={!!g.api_key_hint} canIssue={g.topics > 0} />
                  {g.api_key_hint && (
                    // two steps before revoking (R6-12): open, read what happens, then confirm
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer rounded-md px-2 py-1 text-bad hover:bg-[#f8e0de]">เพิกถอน key…</summary>
                      <form action={revokeKey} className="mt-1 rounded-md border border-bad/40 p-2">
                        <p>เกมจะส่งข้อมูลไม่ได้ทันทีจนกว่าจะออก key ใหม่ และทีมเกมต้องเปลี่ยน key ที่ server ของเกม</p>
                        <input type="hidden" name="game_id" value={g.id} />
                        <button className="mt-1.5 w-full rounded-md bg-bad px-2 py-1 font-medium text-white hover:opacity-90">ยืนยันเพิกถอน key ของ {g.name}</button>
                      </form>
                    </details>
                  )}
                  {g.id === "spot_the_scam" && g.topics > 0 && (
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer rounded-md px-2 py-1 text-muted hover:bg-bg hover:text-bad">รีเซ็ตเกมนี้เพื่อเดโมเพิ่มเกมสด…</summary>
                      <form action={resetDemoGame} className="mt-1 rounded-md border border-bad/40 p-2">
                        <p>ลบเกณฑ์ ประวัติการแก้เกณฑ์ LO ที่ยืนยันไว้ คีย์ รอบเล่น และ log การรับข้อมูลของ Spot the Scam เท่านั้น (คงรายวิชาและรายชื่อ นศ. ไว้) เพื่อเดโมการเพิ่มเกมจาก JSON ใหม่ · ไม่กระทบ Anest Sim</p>
                        <input type="hidden" name="game_id" value={g.id} />
                        <button className="mt-1.5 w-full rounded-md bg-bad px-2 py-1 font-medium text-white hover:opacity-90">ยืนยันลบเกณฑ์ Spot the Scam (โหมดเดโม)</button>
                      </form>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3" title="จำนวน event ต่อวัน" sub="รวมทุกเกม (เวลาไทย)">
            <EventsPerDay data={o.perDay} />
          </Card>
          <Card className="lg:col-span-2" title="ผู้สอนและผู้ดูแลระบบ" sub="เพิ่มผู้สอน กำหนดรายวิชาและสิทธิ์ได้ที่เมนูรายวิชาและผู้สอน">
            <ul className="grid gap-2 text-sm">
              {o.staff.map((s) => (
                <li key={s.id} className="rounded-lg border border-line p-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{s.display_name}</span>
                    <span className="text-xs text-muted">{ROLE[s.role as keyof typeof ROLE]}</span>
                  </div>
                  <div className="text-xs text-muted">{s.cmu_account}</div>
                  {s.courses && <div className="text-xs">สอน: {s.courses}</div>}
                  {s.can_edit_framework && <div className="text-xs text-accent">แก้เกณฑ์คะแนนได้</div>}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <Card title={`บัญชีที่ login แล้วแต่ยังไม่ผูกวิชา (${o.unlinked.length})`} sub="เพิ่มเข้า section ได้ที่เมนูรายชื่อ">
          {o.unlinked.length === 0 ? (
            <p className="text-sm text-muted">ไม่มี</p>
          ) : (
            <ul className="flex flex-wrap gap-2 text-sm">
              {o.unlinked.map((u) => (
                <li key={u.id} className="rounded-md border border-line bg-bg px-2.5 py-1 font-mono text-xs">
                  {u.student_code ?? u.cmu_account}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <section id="log" className="min-w-0 scroll-mt-20">
          <Card title="Log การรับข้อมูล" sub={`${log.length} รายการ${log.length === 50 ? " (แสดงสูงสุด 50)" : ""} · ที่ถูกปฏิเสธขึ้นก่อน แล้วตามด้วยล่าสุด · log ไม่เก็บรหัสนักศึกษา`}>
            <form action="/admin#log" className="no-print mb-3 flex flex-wrap items-end gap-2 text-sm">
              <label className="grid gap-0.5"><span className="text-xs text-muted">เกม</span>
                <select name="lg" defaultValue={sp.lg ?? ""} className={select}>
                  <option value="">ทุกเกม</option>
                  {o.games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  <option value="none">ไม่ทราบเกม (API key ผิด)</option>
                </select>
              </label>
              <label className="grid gap-0.5"><span className="text-xs text-muted">สถานะ</span>
                <select name="ls" defaultValue={sp.ls ?? ""} className={select}>
                  <option value="">ทั้งหมด</option><option value="rejected">ปฏิเสธ</option><option value="accepted">รับแล้ว</option>
                </select>
              </label>
              <label className="grid gap-0.5"><span className="text-xs text-muted">ช่วงเวลา</span>
                <select name="ld" defaultValue={days ? String(days) : ""} className={select}>
                  {PERIODS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
              <button className="rounded-lg bg-accent px-3 py-1.5 font-medium text-white hover:opacity-90">กรอง</button>
              {filtered && <Link href="/admin#log" className="px-1 py-1.5 text-accent hover:underline">ล้างตัวกรอง</Link>}
            </form>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th scope="col" className="py-1 font-medium">เวลา</th><th scope="col" className="font-medium">เกม</th><th scope="col" className="font-medium">ชนิด</th>
                    <th scope="col" className="font-medium">สถานะ</th><th scope="col" className="font-medium">เหตุผล</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((l) => (
                    <tr key={l.id} className="border-t border-line align-top">
                      <td className="whitespace-nowrap py-1.5 pr-2">{fmtDateTime(l.received_at)}</td>
                      <td className="pr-2">{l.game_id ?? "–"}</td>
                      <td className="pr-2 font-mono text-xs">{l.event_type ?? "–"}</td>
                      <td className="pr-2">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${l.status === "accepted" ? "bg-[#e3f1e4] text-good" : "bg-[#f8e0de] text-bad"}`}>
                          {l.status === "accepted" ? "รับแล้ว" : "ปฏิเสธ"}
                        </span>
                      </td>
                      <td className="text-xs text-muted">{l.reason ?? ""}</td>
                    </tr>
                  ))}
                  {log.length === 0 && <tr><td colSpan={5} className="py-3 text-sm text-muted">ไม่มีรายการตามตัวกรองนี้</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        <section id="import" className="min-w-0 scroll-mt-20">
          <Card title="เพิ่มเกมใหม่จาก template" sub="วาง JSON ตามตัวอย่าง แล้วกด “ตรวจก่อน” ระบบตรวจทั้งไฟล์ ถ้ามีจุดผิดจะไม่บันทึกอะไรเลย">
            <ImportGame example={example} scamExample={scamExample} />
          </Card>
        </section>

        <Card title="Event API สำหรับทีมเกม">
          <p className="text-sm">
            <code className="rounded bg-bg px-1.5 py-0.5 font-mono">POST /api/v1/events</code> พร้อม header
            <code className="ml-1 rounded bg-bg px-1.5 py-0.5 font-mono">x-api-key</code> ของเกม
            ส่งได้ทีละ event หรือเป็น array
          </p>
          <Link href="/docs/event-api" className="mt-2 inline-block rounded-lg border border-accent px-3 py-1.5 text-sm text-accent hover:bg-accent-soft">
            เปิดหน้าเอกสารสำหรับทีมเกม (ดาวน์โหลดส่งต่อได้)
          </Link>
        </Card>
      </div>
    </Shell>
  );
}
