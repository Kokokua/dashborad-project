// End-to-end check of the course version in the installed Microsoft Edge (playwright-core):
// template with proposed outcomes -> instructor confirms, edits and copies -> comment -> what the student sees.
// Start the dashboard first (`pnpm demo`), then:  pnpm course:demo [--dashboard http://localhost:3000] [--video docs/demo]
// With --video every step is also saved as a captioned frame and joined into docs/demo/course-demo.mp4 (needs ffmpeg).
// It writes one outcome set and one comment in GE-DL101 section 2; restart the server to get the clean data back.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator } from "playwright-core";

const arg = (name: string, fallback = "") => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : fallback; };
const BASE = arg("dashboard", "http://localhost:3000").replace(/\/$/, "");
const VIDEO = arg("video");
const STUDENT = { user: 77, code: "679990126" }; // section 2, has played
const NOTE = "ตรวจเว็บไซต์ปลอมได้ครบแล้ว ลองฝึกเรื่อง SMS ธนาคารปลอมอีกครั้งก่อนเรียนสัปดาห์หน้า";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const dir = VIDEO ? mkdtempSync(join(tmpdir(), "course-demo-")) : "";
const frames: { file: string; secs: number }[] = [];

/** Caption + optional highlighted element. Without --video it only waits for the element. */
async function show(caption: string, target?: Locator) {
  if (target) await target.first().waitFor();
  if (!VIDEO) return;
  await target?.first().evaluate((el) => {
    el.scrollIntoView({ block: "center" });
    (el as HTMLElement).style.outline = "4px solid #d9480f"; (el as HTMLElement).style.outlineOffset = "3px";
  });
  await page.evaluate((text) => {
    const bar = document.createElement("div");
    bar.id = "demo-caption"; bar.textContent = text;
    bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:99;background:#14232aee;color:#fff;font-size:24px;line-height:1.5;padding:14px 32px;text-align:center";
    document.body.append(bar);
  }, caption);
  const file = join(dir, `${String(frames.length).padStart(3, "0")}.png`).replace(/\\/g, "/");
  await page.screenshot({ path: file });
  frames.push({ file, secs: Math.max(3.5, caption.length * 0.085) });
  await page.evaluate(() => document.getElementById("demo-caption")?.remove());
  await target?.first().evaluate((el) => { (el as HTMLElement).style.outline = ""; });
}
const login = (user: number, next: string) => page.goto(`${BASE}/demo-login?user=${user}&next=${encodeURIComponent(next)}`);
const must = (ok: boolean, what: string) => { if (!ok) throw new Error(what); };

try {
  // 1. staff: the template of a new game carries a proposed mapping
  await login(1, "/admin");
  await page.getByRole("button", { name: "ใส่ตัวอย่างลงในช่อง" }).click();
  await page.getByRole("button", { name: /ตรวจก่อน/ }).click();
  await show("1. ทีมเกมส่งไฟล์เกณฑ์มา ในไฟล์มีร่างว่าหัวข้อในเกมตรงกับ learning outcome ไหน", page.getByText(/เสนอ learning outcome 2 ข้อ/));

  // 2. instructor: drafts wait for confirmation
  await login(2, "/instructor/outcomes");
  await page.getByRole("link", { name: "GE-DL101 sec 2" }).click();
  await show("2. อาจารย์เปิดหน้า Learning outcome เห็นร่างจากทีมเกม ยังไม่ถูกใช้คิดคะแนน", page.getByRole("heading", { name: "ร่างจากทีมเกม รอตรวจ 3 ข้อ" }));
  await show("Section นี้ยังไม่มีข้อที่ยืนยัน นักศึกษาจึงยังไม่เห็นอะไร", page.getByRole("heading", { name: "ยืนยันแล้ว 0 ข้อ" }));
  const draft = page.locator("li", { has: page.getByRole("button", { name: /^ยืนยัน LO นี้/ }) }).first();
  await draft.locator("summary").click();
  await draft.getByLabel("ชวนลงทุนผลตอบแทนสูง").uncheck();
  await show("3. ถ้าไม่ตรง อาจารย์แก้ข้อความหรือเอาหัวข้อออกได้ แล้วกดยืนยัน", draft);
  await draft.getByRole("button", { name: /^ยืนยัน LO นี้/ }).click();
  await show("ยืนยันแล้ว ระบบบอกทันทีว่ากี่คนผ่าน และใครยังไม่ผ่าน จากรอบที่เล่นไปแล้ว", page.locator("li", { hasText: /ผ่าน \d+ จาก \d+ คน/ }).first());
  must((await page.getByRole("heading", { name: "ยืนยันแล้ว 1 ข้อ" }).count()) === 1, "one outcome confirmed");
  must((await page.getByRole("heading", { name: "ร่างจากทีมเกม รอตรวจ 2 ข้อ" }).count()) === 1, "one draft fewer");

  // 3. copy the work of another section
  const copy = page.getByRole("button", { name: "sec 1 (2 ข้อ)" });
  await show("4. ข้อที่ section 1 ยืนยันไว้แล้ว คัดลอกมาได้ ไม่ต้องทำซ้ำ", copy);
  await copy.click();
  await show("ข้อที่ซ้ำกันไม่ถูกเพิ่มอีก และข้อที่แก้ไว้ไม่ถูกทับ", page.getByRole("heading", { name: "ยืนยันแล้ว 2 ข้อ" }));

  // 4. comment on one student
  await page.goto(`${BASE}/instructor?game=spot_the_scam`);
  await page.getByRole("link", { name: /sec 2/ }).first().click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: new RegExp(STUDENT.code) }).first().click();
  await page.getByLabel("เขียนความเห็น").fill(NOTE);
  await show("5. อาจารย์เปิดหน้านักศึกษา ดูผล แล้วเขียนความเห็นถึงคนนั้น", page.getByLabel("เขียนความเห็น"));
  await page.getByRole("button", { name: "ส่งความเห็น" }).dblclick(); // a second click must not send it twice
  await show("ความเห็นถูกบันทึก เห็นเฉพาะนักศึกษาคนนี้กับอาจารย์ผู้สอน", page.locator("li", { hasText: NOTE }));
  await page.reload();
  must((await page.locator("li", { hasText: NOTE }).count()) === 1, "the comment is stored once");

  // 5. the student
  await login(STUDENT.user, "/me");
  await show("6. นักศึกษาเข้าสู่ระบบ เห็นความเห็นของอาจารย์ก่อน", page.getByText(NOTE));
  must((await page.getByLabel("เขียนความเห็น").count()) === 0, "a student has no comment form");
  await page.getByRole("button", { name: /^อ่านแล้ว/ }).click();
  await page.getByText("ใหม่", { exact: true }).waitFor({ state: "detached" });
  const outcome = page.locator("li", { hasText: "แยกแยะข้อความและเว็บไซต์หลอกลวงได้" }).last();
  await outcome.locator("summary").click();
  must((await outcome.getByText("ชวนลงทุนผลตอบแทนสูง").count()) === 0, "the topic the instructor removed is not counted");
  await show("7. และเห็นผลตาม learning outcome ที่อาจารย์ยืนยัน กดดูได้ว่ามาจากหัวข้อไหนในเกม", outcome);
  must((await page.getByText("รับมือได้ถูกขั้นตอนเมื่อถูกหลอก").count()) === 0, "a draft is never shown to a student");

  // 6. a game that cannot send results yet, and a new section
  await login(2, "/instructor?game=spot_the_scam");
  await page.getByRole("link", { name: "นำเข้าผลจาก CSV" }).click();
  await show("8. เกมที่ยังส่งผลเองไม่ได้ อาจารย์นำเข้าจากไฟล์ CSV ได้ ใช้เกณฑ์เดียวกัน", page.getByRole("heading", { name: "ไฟล์ผลการเล่น" }));
  await login(1, "/admin/courses");
  await show("9. เจ้าหน้าที่เปิด section ใหม่ เลือกเกม และกำหนดผู้สอนได้เอง โดยไม่ต้องแก้โค้ด", page.getByRole("form", { name: "สร้าง section ใหม่" }));

  console.log("ok: template proposal, confirm with an edit, copy between sections, comment, and the student's view");
  if (VIDEO) {
    mkdirSync(VIDEO, { recursive: true });
    writeFileSync(join(dir, "list.txt"), [...frames.flatMap((f) => [`file '${f.file}'`, `duration ${f.secs.toFixed(2)}`]), `file '${frames.at(-1)!.file}'`].join("\n"));
    const out = join(VIDEO, "course-demo.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"),
      "-vf", "format=yuv420p", "-r", "10", "-c:v", "libx264", "-movflags", "+faststart", out]);
    console.log(`saved ${out} (${frames.reduce((a, f) => a + f.secs, 0).toFixed(0)} s, ${frames.length} steps)`);
  }
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), "course-demo-failed.png"), fullPage: true });
  throw e;
} finally {
  await browser.close();
  if (dir && !process.argv.includes("--keep-frames")) rmSync(dir, { recursive: true, force: true });
  else if (dir) console.log(`frames: ${dir}`);
}
