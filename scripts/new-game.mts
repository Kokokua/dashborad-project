// A third game, connected the way a real one would be: a template file and an API key, no change to the code of the pages.
// Staff import docs/framework-template.json, issue a key, open a section and give the instructor the right to edit;
// the instructor adds students; the "game" (this script) sends three rounds; then every page is opened by its role.
// Start the dashboard first (`pnpm demo`), then:  pnpm new:game [--dashboard http://localhost:3000]
// Runs in the installed Microsoft Edge. It changes the data once: restart the server before running it again.
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const i = process.argv.indexOf("--dashboard");
const BASE = (i > -1 ? process.argv[i + 1] : "http://localhost:3000").replace(/\/$/, "");
const GAME = "Circulatory Shock", COURSE = "MED-TEST", PIN = process.env.DEMO_PIN || "1234";
const TOPICS = ["cs_vital_signs", "cs_perfusion", "cs_shock_type", "cs_fluid", "cs_vasopressor", "cs_monitoring"];
const ROUNDS = [{ student: "679990401", values: [0, 0, 0, 0, 0, 4], total: 100 }, { student: "679990402", values: [1, 0, 2, 1, 1, 7] }, { student: "679990403", values: [3, 3, 4, 3, 3, 10], total: 0 }];

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
const must = (ok: boolean, what: string) => { if (!ok) throw new Error(what); };
const login = (user: number, next: string) => page.goto(`${BASE}/demo-login?user=${user}&next=${encodeURIComponent(next)}`);
const see = (text: string | RegExp) => page.getByText(text).first().waitFor();

try {
  // staff: criteria, key, section, instructor
  await login(1, "/admin");
  await page.getByRole("button", { name: "ใส่ตัวอย่างลงในช่อง" }).click();
  await page.getByRole("button", { name: "เพิ่มเกม", exact: true }).click();
  await see("เพิ่มเกณฑ์ของเกม circulatory_shock แล้ว");
  const card = page.locator("div.rounded-lg", { has: page.getByText(GAME, { exact: true }) }).last();
  await card.getByRole("button", { name: "ออก API key" }).click();
  const key = (await card.locator("code").innerText()).trim();
  await page.goto(`${BASE}/admin/courses`);
  const form = page.getByRole("form", { name: "สร้าง section ใหม่" });
  await form.getByLabel("รหัสวิชา").fill(COURSE); await form.getByLabel("ชื่อวิชา").fill("วิชาทดสอบเกมที่ 3 (สมมติ)"); await form.getByLabel("section").fill("1");
  await form.getByLabel("เกม").selectOption({ label: GAME }); await form.getByLabel(/อาจารย์ ข\./).check();
  await form.getByRole("button", { name: "สร้าง section" }).click(); await see("บันทึกแล้ว");
  await page.getByRole("button", { name: /เปิดสิทธิ์แก้เกณฑ์ของ อาจารย์ ข\./ }).click(); await page.getByRole("button", { name: /ปิดสิทธิ์แก้เกณฑ์ของ อาจารย์ ข\./ }).waitFor();

  // instructor: students
  await login(3, "/roster"); await page.getByRole("link", { name: `${COURSE} sec 1` }).click(); await see("ยังไม่มีนักศึกษา");
  await page.getByLabel("รหัสนักศึกษา").fill(ROUNDS.map((r) => r.student).join("\n")); await page.getByRole("button", { name: "เพิ่มเข้า section นี้" }).click(); await see("เพิ่มแล้ว 3 คน");

  // the game: three rounds with the new key
  for (const [n, r] of ROUNDS.entries()) {
    const attempt = randomUUID(), at = (min: number) => new Date(Date.now() - 3600_000 + (n * 20 + min) * 60_000).toISOString();
    const event = (event_: string, id: string, min: number, payload = {}) => ({ event: event_, event_id: id, attempt, activity: "circulatory_shock:case1", participant: { student_code: r.student }, occurred_at: at(min), payload });
    const res = await fetch(`${BASE}/api/v1/events`, { method: "POST", headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify([event("attempt_started", "start", 0), ...TOPICS.map((topic, k) => event("topic_completed", topic, k + 1, { topic, value: r.values[k] })), event("attempt_completed", "end", 9)]) });
    must(res.status === 200, `round of ${r.student}: ${res.status} ${await res.text()}`);
  }

  // every instructor page shows the game
  await login(3, "/instructor?game=circulatory_shock"); await see("ภาพรวมรุ่น");
  const overview = await page.locator("main").innerText();
  must(overview.includes(GAME) && overview.includes("เล่นจบแล้ว 3 คน") && overview.includes("จัดการภาวะช็อก") && ROUNDS.every((r) => overview.includes(r.student)), "class overview");
  const csv = await page.evaluate(async (href) => (await fetch(href!)).text(), await page.getByRole("link", { name: "ดาวน์โหลด CSV คะแนนรายคน" }).getAttribute("href"));
  must(csv.includes("679990401,1,100,A") && csv.includes("679990403,1,0,F"), `CSV export: ${csv.slice(0, 300)}`);
  await page.getByRole("link", { name: "นำเข้าผลจาก CSV" }).click(); await see("cs_monitoring");
  await page.goto(`${BASE}/instructor/framework?game=circulatory_shock`); await see("ประวัติการแก้เกณฑ์"); await see("Resuscitation");
  await page.goto(`${BASE}/instructor/outcomes`); await page.getByRole("link", { name: `${COURSE} sec 1` }).click(); await see("ร่างจากทีมเกม รอตรวจ 2 ข้อ");
  await page.getByRole("button", { name: /^ยืนยัน LO นี้/ }).first().click(); await see(/ผ่าน 2 จาก 3 คน/);
  await page.goto(`${BASE}/instructor?game=circulatory_shock`); await page.getByRole("link", { name: /679990402/ }).first().click(); await see("แผนภาพทักษะ (spider chart)"); await see("ผลตาม Learning outcome (LO) ของรายวิชา");

  // new criteria: the class page says who and why, the student's page only that the scores were calculated again
  await page.goto(`${BASE}/instructor/framework?game=circulatory_shock`);
  await page.getByLabel(/^max /).first().fill("2"); await page.getByLabel(/เหตุผลที่แก้/).fill("ทดสอบแจ้งเกณฑ์ใหม่"); await page.getByRole("button", { name: "บันทึกและคำนวณใหม่" }).click(); await see("บันทึกแล้ว และคำนวณ");
  await page.goto(`${BASE}/instructor?game=circulatory_shock`); await see(/เกณฑ์ของเกมนี้แก้เมื่อ .*อาจารย์ ข\..*ทดสอบแจ้งเกณฑ์ใหม่/);

  // the student: own page and score trace
  await page.goto(BASE); await page.getByRole("button", { name: "เปลี่ยนผู้ใช้" }).click().catch(() => {}); await page.goto(BASE);
  await page.getByLabel("รหัสนักศึกษา หรืออีเมล CMU").fill("679990401"); await page.getByLabel("PIN").fill(PIN); await page.getByRole("button", { name: "เข้าสู่ระบบ" }).first().click();
  await see("ทักษะของฉัน"); await see("ทุกทักษะถึงเป้าหมายแล้ว"); await see("(ตัวอย่าง) ประเมินผู้ป่วยช็อกเบื้องต้นได้");
  must((await page.locator("main").innerText()).includes(GAME), "the student's page names the game");
  must(/คะแนนของรอบก่อนหน้านั้นคิดใหม่ตามเกณฑ์ใหม่แล้ว/.test(await page.locator("main").innerText()) && !(await page.locator("main").innerText()).includes("ทดสอบแจ้งเกณฑ์ใหม่"), "the student is told about new criteria, without the reason");
  await page.getByRole("link", { name: /ดูที่มาของคะแนนรอบนี้/ }).click(); await see(/จบหัวข้อ .*จำแนกชนิดช็อก/);

  must(errors.length === 0, `page errors: ${errors.join(" | ")}`);
  console.log(`ok: ${GAME} connected with a template and a key only; section, roster, 3 rounds, class, CSV, criteria, outcomes, student page and trace all work`);
} catch (e) {
  await page.screenshot({ path: "new-game-failed.png", fullPage: true });
  throw e;
} finally {
  await browser.close();
}
