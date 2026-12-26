// Plays one round (8 events: start, 6 topics, end) of the mock game "Spot the Scam" in the installed Microsoft Edge (playwright-core, no browser
// download) and checks every event reached the dashboard. Also used to record the demo video (P-19).
// Start the apps first (`pnpm demo`), then:  pnpm play:game [--game http://localhost:3001] [--student 679990102]
//   [--shots docs/demo/shots] [--video docs/demo] [--slow 600] [--headed] [--dashboard http://localhost:3000] [--offline]
// --offline (R-35): plays with "จำลองเน็ตหลุด" on, checks all 8 events wait in the queue, switches it off, checks they are
// accepted, sends the same 8 again after a reload (a lost reply) and checks the dashboard still shows exactly one round.
// With --video it also opens the dashboard as the player (results, stars, trace), saves docs/demo/spot-the-scam-demo.mp4
// and writes docs/demo/narration.md: what is on screen at each second, for the voice-over (R-36).
// Video = Chromium screencast frames joined by the system ffmpeg (on PATH), so no Playwright ffmpeg download; mp4 plays in PowerPoint.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`--${name} needs a value`);
  return v;
};
const GAME = arg("game", "http://localhost:3001")!;
const STUDENT = arg("student", "679990102")!;
const SHOTS = arg("shots");
const VIDEO = arg("video");
const SLOW = Number(arg("slow", "0"));
const DASHBOARD = arg("dashboard", "http://localhost:3000")!;
const pause = (ms = SLOW) => new Promise((r) => setTimeout(r, ms));
const READ = SLOW * 4; // time to read a new screen in the video (0 when not recording slowly)
const OFFLINE = process.argv.includes("--offline");
if (OFFLINE && VIDEO) throw new Error("--offline and --video are separate runs");

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
if (VIDEO) {
  // fail now, not after a 70 s run
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { throw new Error("--video needs ffmpeg on PATH (e.g. winget install Gyan.FFmpeg)"); }
  mkdirSync(VIDEO, { recursive: true });
}
if (!VIDEO && !SHOTS) {
  // P-45b: non-mutating checks for the runtime API key config endpoint (masking, Origin, Content-Type, min length)
  const cfg = await fetch(`${GAME}/api/config`);
  const cfgJson = (await cfg.json()) as { ok?: boolean; has_key?: boolean; api_key_hint?: string | null; api_key?: string };
  if (cfg.status !== 200 || !cfgJson.ok || "api_key" in cfgJson || (cfgJson.has_key && cfgJson.api_key_hint?.length !== 4)) {
    throw new Error(`GET /api/config invalid: ${cfg.status} ${JSON.stringify(cfgJson)}`);
  }
  const badCt = await fetch(`${GAME}/api/config`, { method: "POST", headers: { "content-type": "text/plain" }, body: '{"api_key":"valid_demo_key_123"}' });
  const badOrigin = await fetch(`${GAME}/api/config`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ api_key: "valid_demo_key_123" }) });
  const shortKey = await fetch(`${GAME}/api/config`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: "abc" }) });
  const spaceKey = await fetch(`${GAME}/api/config`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: "bad key 12345" }) });
  if (badCt.status !== 415 || badOrigin.status !== 403 || shortKey.status !== 400 || spaceKey.status !== 400) {
    throw new Error(`POST /api/config guards failed: ct=${badCt.status} origin=${badOrigin.status} short=${shortKey.status} space=${spaceKey.status}`);
  }
  console.log("ok: /api/config masks full key and enforces Content-Type (415), Origin (403), length>=8 & no spaces (400)");
}
const browser = await chromium.launch({ channel: "msedge", headless: !process.argv.includes("--headed") });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const frames: { file: string; t: number }[] = [];
const frameDir = VIDEO ? mkdtempSync(join(tmpdir(), "scam-frames-")) : "";
const cdp = VIDEO ? await context.newCDPSession(page) : null;
if (cdp) {
  cdp.on("Page.screencastFrame", (f) => {
    const file = join(frameDir, `${String(frames.length).padStart(5, "0")}.jpg`).replace(/\\/g, "/");
    writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 1280, maxHeight: 720 });
}
// cue times are absolute; the video's time zero is its first frame (see the narration writer below)
const cues: { t: number; screen: string; say: string }[] = [];
const cue = async (screen: string, say: string, hold = 1) => {
  cues.push({ t: Date.now() / 1000, screen, say });
  // a slot must be long enough to read the line aloud (about 9 Thai characters per second) when recording a video
  await pause(READ ? Math.max(READ * hold, say.length * 110) : 0);
};
const type = (label: string | RegExp, text: string) => page.getByLabel(label, { exact: typeof label === "string" }).pressSequentially(text, { delay: VIDEO ? 70 : 0 });
let shot = 0;
const snap = async (name: string) => {
  if (!SHOTS) return;
  if (!SLOW && name.startsWith("sms-")) await pause(950); // let Scene 1 SMS typing animation settle into message text
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/${String(++shot).padStart(2, "0")}-${name}.png` });
};
const click = async (p: Page, name: string | RegExp) => { await p.getByRole("button", { name }).first().click(); await pause(); };

await page.goto(new URL("/?devtools=1", GAME).href); // presenter view: the JSON drawer starts open
await cue("หน้า login ของเกม", "นี่คือเกมตัวอย่างชื่อ Spot the Scam ผู้เล่นเข้าด้วยรหัสนักศึกษากับ PIN (ระบบจำลอง)");
await type("รหัสนักศึกษา", STUDENT);
await type("PIN", "1234");
await snap("login");
await click(page, /เข้าสู่ระบบ/);
await page.getByRole("button", { name: "เริ่มเล่น" }).waitFor();
if (OFFLINE) await page.getByLabel(/จำลองเน็ตหลุด/).check();
await snap("intro");
await cue("หน้าเริ่มเกม 3 ฉาก", "เกมมี 3 ฉาก ทุกครั้งที่ผู้เล่นจบหนึ่งหัวข้อ เกมจะส่งผลไปที่เว็บสรุปผลทันที ดูได้จากแผงด้านขวา");
await click(page, "เริ่มเล่น");

// Scene 1: dialogue + phone messages for six situations; one deliberate mistake on the second message
const scam = [true, false, false, true, true, false];
for (const [i, isScam] of scam.entries()) {
  await page.getByText(`เหตุการณ์ ${i + 1}/6`).waitFor();
  // the next button must stay hidden until the right answer, or a player could skip and send a perfect score
  if (await page.getByRole("button", { name: /เหตุการณ์ถัดไป|ไปฉากที่ 2/ }).isVisible()) throw new Error("next button is visible before answering");
  if (i === 0) await cue("ฉาก 1 เหตุการณ์ที่ 1", "ฉากแรก ข้อความหลอกเด้งเข้ามือถือของรูมเมท ผู้เล่นต้องเลือกคำเตือนที่ถูกต้อง");
  else if (i < 3) await pause(READ / 2);
  if (i === 1) {
    await page.locator('button[data-choice="scam"]').click(); // wrong on purpose: counts as one retry
    await pause();
    await cue("เลือกพลาด 1 ครั้ง", "ข้อนี้เลือกพลาดหนึ่งครั้ง เกมนับจำนวนครั้งที่พลาดไว้ แล้วส่งตัวเลขนี้ไปให้ระบบ");
  }
  await page.locator(`button[data-choice="${isScam ? "scam" : "real"}"]`).click();
  await pause();
  if (i === 0 || i === 1) await snap(`sms-${i + 1}`);
  await click(page, i === scam.length - 1 ? /ไปฉากที่ 2/ : /เหตุการณ์ถัดไป/);
  if (i === 1) await cue("แผงข้อมูลที่เกมส่ง", "แผงด้านขวาแสดงข้อมูลที่เกมเพิ่งส่ง และคำว่า 200 รับแล้ว แปลว่าระบบได้รับเรียบร้อย");
}

// Scene 2: interactive Spot-the-Clue on the fake bank webpage, two rounds
await page.getByText("จุดที่ 1/2").waitFor();
await snap("web");
await cue("ฉาก 2 ชี้จุดจับผิดเว็บปลอม", "ฉากที่สอง เว็บธนาคารปลอม ผู้เล่นต้องชี้จุดที่ผิดปกติ เช่น ชื่อเว็บที่ไม่มี https");
await page.locator('button[data-clue="url"]').click();
await pause();
await click(page, /ชี้จุดถัดไป/);
await page.getByText("จุดที่ 2/2").waitFor();
await page.locator('button[data-clue="otp"]').click();
await pause();
await click(page, /ไปฉากที่ 3/);

// Scene 3: emergency action cards, optimal 3 moves
await page.getByText("จัดลำดับแผนรับมือฉุกเฉิน 4 ขั้น").waitFor();
await snap("order-start");
await cue("ฉาก 3 วางแผนกู้วิกฤต", "ฉากสุดท้าย ผู้เล่นเรียงลำดับสิ่งที่ต้องทำหลังโดนหลอก เกมนับจำนวนครั้งที่สลับการ์ด");
await click(page, /เลื่อนขึ้น: โทรหาธนาคาร/);
await click(page, /เลื่อนขึ้น: แจ้งความออนไลน์/);
await click(page, /เลื่อนขึ้น: แจ้งความออนไลน์/);
await snap("order-done");
await click(page, "ยืนยันแผนรับมือ");

await page.getByText("คะแนนรวม").waitFor();
await pause(Math.max(SLOW, 300));
await snap("result");
await cue("หน้าจบเกม", "จบเกม เกมส่งผลครบ 8 รายการ คือเริ่มรอบ หกหัวข้อ และจบรอบ", 2);

const log = page.locator(".log .meta span:last-child");
const statuses = await log.allInnerTexts();
let ok = statuses.length === 8 && statuses.every((s) => s.startsWith(OFFLINE ? "รอส่ง" : "200 รับแล้ว"));

if (OFFLINE && ok) {
  const saved = await page.evaluate(() => localStorage.getItem("spot-the-scam-queue"));
  await page.getByLabel(/จำลองเน็ตหลุด/).uncheck(); // back online: the queue goes out in one batch
  await page.waitForFunction(() => document.querySelectorAll(".log .meta").length >= 16);
  const sent = (await log.allInnerTexts()).slice(0, 8);
  // the game server restarted and lost the session (401): the queue must stay, not vanish
  await page.route("**/api/send", (r) => r.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, reason: "ยังไม่ได้เข้าสู่ระบบ" }) }));
  await page.evaluate((q) => localStorage.setItem("spot-the-scam-queue", q ?? "[]"), saved);
  await page.reload();
  await page.waitForTimeout(1500);
  const kept = await page.evaluate(() => (JSON.parse(localStorage.getItem("spot-the-scam-queue") ?? "[]") as unknown[]).length);
  await page.unroute("**/api/send");
  // a reply that never arrived: the same 8 events are still queued after a reload and go out again
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll(".log .meta").length >= 8);
  const again = await log.allInnerTexts();
  await page.goto(`${DASHBOARD}/?next=/me`);
  await page.getByLabel(/รหัสนักศึกษา หรืออีเมล/).fill(STUDENT);
  await page.getByLabel("PIN", { exact: true }).fill("1234");
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).first().click();
  await page.getByText("ประวัติการเล่น").waitFor();
  // history rows only ("ที่มาของคะแนนรอบ 1"); the latest-round card's "ดูที่มาของคะแนนรอบนี้" link is not a round (P-26)
  const rounds = await page.getByRole("link", { name: /ที่มาของคะแนนรอบ \d/ }).count();
  ok = sent.every((s) => s.startsWith("200 รับแล้ว")) && kept === 8 && again.length === 8 && again.every((s) => s.includes("ซ้ำ")) && rounds === 1;
  console.log(`offline: 8 queued → back online ${sent.filter((s) => s.startsWith("200 รับแล้ว")).length}/8 accepted → game server 401 kept ${kept}/8 queued → resent ${again.filter((s) => s.includes("ซ้ำ")).length}/8 duplicates → ${rounds} round on the dashboard`);
  statuses.splice(0, statuses.length, ...sent);
}

if (VIDEO && ok) {
  // the same player opens the dashboard: the round is already there
  await page.goto(`${DASHBOARD}/?next=/me`);
  await cue("เปิดเว็บสรุปผล (dashboard)", "ต่อไป ผู้เล่นคนเดิมเปิดเว็บสรุปผลด้วยบัญชีเดียวกัน");
  await type(/รหัสนักศึกษา หรืออีเมล/, STUDENT);
  await type("PIN", "1234");
  await click(page, "เข้าสู่ระบบ");
  await page.getByRole("heading", { name: /แผนภาพทักษะ/ }).waitFor(); // heading only: the "all targets met" note also says แผนภาพทักษะ
  await cue("หน้าทักษะของฉัน", "ผลของรอบที่เพิ่งเล่นขึ้นทันที บอกว่าถึงเป้ากี่ทักษะ และถ้ายังไม่ถึง จะบอกว่าควรฝึกหัวข้อไหน", 1.5);
  await page.locator(".recharts-polar-angle-axis text", { hasText: "ตรวจจับ" }).first().click();
  await page.getByText(/หัวข้อในเกม \d+ รายการ/).scrollIntoViewIfNeeded(); // the list sits below the chart
  await cue("กดทักษะบนกราฟใยแมงมุม", "กดที่ทักษะบนกราฟ จะเห็นว่าทักษะนี้มาจากหัวข้อไหนในเกม เรียงจากหัวข้อที่ได้คะแนนน้อยไปมาก", 1.5);
  await page.getByRole("link", { name: "ดาว", exact: true }).click();
  await page.getByText("80 ขึ้นไป").first().waitFor();
  await cue("แสดงผลแบบดาว", "สลับดูเป็นดาวได้ สามดาวคือ 80 คะแนนขึ้นไป อยากถามอาจารย์ว่าแบบดาวหรือแบบตัวเลขอ่านง่ายกว่า", 2);
  await page.mouse.wheel(0, -2000);
  await page.getByRole("link", { name: /ดูที่มาของคะแนนรอบนี้/ }).click(); // P-26: from the latest-round card
  await page.getByText(/ที่มาของคะแนน รอบที่ \d+ จาก \d+/).waitFor();
  await cue("หน้าที่มาของคะแนน", "กดดูที่มาของคะแนนจากการ์ดรอบล่าสุด หน้านี้บอกว่าเป็นรอบที่เท่าไร และคะแนนมาจากรอบนี้รอบเดียว ไม่ใช่ค่าเฉลี่ย", 1.5);
  // D-49: students see a plain timeline (time + what happened), no JSON
  await page.getByText(/เกมบันทึกอะไรไว้/).first().scrollIntoViewIfNeeded();
  await cue("เส้นเวลาของรอบนี้", "ด้านซ้ายคือเส้นเวลา บอกว่าเกมบันทึกอะไรไว้ตอนไหน เช่น จบหัวข้อไหน พลาดกี่ครั้ง", 1.5);
  await page.getByText("3. ทักษะ").first().scrollIntoViewIfNeeded();
  await cue("คะแนนรายหัวข้อและทักษะ", "ถัดมาคือคะแนนของแต่ละหัวข้อ พร้อมสูตรคำนวณ พลาดน้อยก็ได้คะแนนมาก แล้วนำมารวมเป็นทักษะ", 1.5);
}

const endAt = Date.now() / 1000;
if (cdp) await cdp.send("Page.stopScreencast");
await context.close();
await browser.close();
if (!ok) {
  if (frameDir) rmSync(frameDir, { recursive: true, force: true });
  throw new Error(`events not all accepted: ${JSON.stringify(statuses)}`);
}
console.log(`ok: ${STUDENT} played one round, ${statuses.length} events accepted by the dashboard`);

if (VIDEO) try {
  if (!frames.length) throw new Error("no screencast frames captured");
  const start = frames[0].t; // video time zero
  // each frame stays on screen until the next one arrives (the screencast only sends a frame when the page repaints)
  const list = frames.flatMap((f, i) => [`file '${f.file}'`, `duration ${Math.max(0, (frames[i + 1]?.t ?? endAt) - f.t).toFixed(3)}`]);
  list.push(`file '${frames.at(-1)!.file}'`); // the concat demuxer needs the last file again
  writeFileSync(join(frameDir, "list.txt"), list.join("\n"));
  const out = `${VIDEO}/spot-the-scam-demo.mp4`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(frameDir, "list.txt"),
    "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p",
    "-r", "30", "-c:v", "libx264", "-movflags", "+faststart", out]);
  let videoSecs = endAt - start;
  try {
    const probed = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", out], { encoding: "utf8" }).trim());
    if (Number.isFinite(probed) && probed > 0) videoSecs = probed;
  } catch { /* fall back to wall-clock elapsed */ }
  const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  writeFileSync(`${VIDEO}/narration.md`, [
    "# บทพากย์วิดีโอ Spot the Scam",
    "",
    `สร้างอัตโนมัติโดย \`pnpm play:game --video ${VIDEO} --slow ${SLOW} --student ${STUDENT}\` · ไฟล์ \`spot-the-scam-demo.mp4\` ยาวประมาณ ${mmss(videoSecs)} นาที (ไม่มีเสียง พากย์สดหรืออัดเสียงทับ)`,
    "เวลาเป็นจุดที่ภาพนั้นเริ่มขึ้น พูดได้จนถึงเวลาของแถวถัดไป · ข้อมูลทั้งหมดเป็นข้อมูลสมมติ",
    "",
    "| เวลา | บนจอ | บทพูด |",
    "|---|---|---|",
    ...cues.map((c) => `| ${mmss(Math.max(0, c.t - start))} | ${c.screen} | ${c.say} |`),
    "",
  ].join("\n"));
  console.log(`saved ${out} (${(endAt - start).toFixed(0)} s, ${frames.length} frames) and ${VIDEO}/narration.md`);
} finally {
  rmSync(frameDir, { recursive: true, force: true });
}
