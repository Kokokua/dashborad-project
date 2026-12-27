// HTTP smoke test of a running dashboard (P-05): pages per role, CMU login, trace access, Event API, CSV.
// Start the dashboard first (`pnpm demo`; with `pnpm start` it checks that nobody can sign in), then:  pnpm smoke [--url http://localhost:3000]
// Writes one round for 679990110 (an audience account) and 2 rejected rows in the admin ingest log;
// run it before the audience plays, or restart the server afterwards to reset the data.
const i = process.argv.indexOf("--url");
const URL = (i > -1 ? process.argv[i + 1] : "http://localhost:3000").replace(/\/$/, "");
const KEY = process.env.GAME_API_KEY || "demo-spot-the-scam-key-0001"; // the mock key the seed creates
const PIN = process.env.DEMO_PIN || "1234";

const failures: string[] = [];
let passed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) passed++;
  else failures.push(`${name}${detail ? ` (${detail})` : ""}`);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
};
const get = (path: string, cookie = "") => fetch(URL + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
const cookieOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
/** demo-login cookie for a seeded user id: 1 admin, 2 อาจารย์ ก., 3 อาจารย์ ข., 6 = 679990003, 62 = 679990111 */
const as = async (user: number) => cookieOf(await get(`/demo-login?user=${user}`));

// ---------------------------------------------------------------- a server without DEMO_AUTH=1 (any host): the demo sign-in is closed
const front = await (await get("/")).text();
if (front.includes("ยังไม่เปิดให้เข้าสู่ระบบ")) {
  check("no PIN and no shortcut on the front page", !front.includes("PIN") && !front.includes("<form"));
  check("/demo-login gives no session", cookieOf(await get("/demo-login?user=1")) === "");
  for (const path of ["/admin", "/admin/courses", "/instructor", "/instructor/export", "/roster", "/requests", "/me"]) {
    const statuses = await Promise.all([1, 2, 6].map(async (u) => (await get(path, `demo_user=${u}`)).status));
    check(`${path} with a typed cookie is refused`, statuses.every((s) => [303, 307, 401, 403].includes(s)), statuses.join());
  }
  for (const key of [KEY, "demo-anest-sim-key-0001"]) {
    const r = await fetch(`${URL}/api/v1/events`, { method: "POST", headers: { "x-api-key": key }, body: "{}" });
    check(`the known key ${key} is refused`, r.status === 401, String(r.status));
  }
  console.log(`
closed server: ${passed} passed, ${failures.length} failed · sign-in is off here, so the role pages were NOT tested (use pnpm demo)`);
  process.exit(failures.length ? 1 : 0);
}

// ---------------------------------------------------------------- pages per role
check("GET / 200", (await get("/")).status === 200);
check("/me without login redirects", [303, 307].includes((await get("/me")).status));
const admin = await as(1), insA = await as(2), insB = await as(3), stuAnest = await as(6), stuScam = await as(62);
for (const [who, cookie, path] of [
  ["admin", admin, "/admin"], ["อาจารย์ ก.", insA, "/instructor?game=anest_sim"], ["อาจารย์ ก.", insA, "/instructor?game=spot_the_scam"],
  ["อาจารย์ ก.", insA, "/instructor/framework?game=spot_the_scam"], ["อาจารย์ ข.", insB, "/instructor"], ["679990003", stuAnest, "/me"],
] as const) check(`${who} ${path} 200`, (await get(path, cookie)).status === 200);
const SCAM_SKILL = "ตรวจจับสัญญาณหลอกลวง"; // only on pages of Spot the Scam
const scamMe = await (await get("/me", stuScam)).text();
check("Spot the Scam student sees scores, not stars", scamMe.includes(SCAM_SKILL) && !scamMe.includes("จาก 3 ดาว"));
// P-31: the header says who is logged in, so a presenter switching profiles can tell
const adminHome = await (await get("/admin", admin)).text();
const insHome = await (await get("/instructor", insA)).text();
check("header says who you are", scamMe.includes("ตอนนี้คุณคือผู้เรียน") && insHome.includes("ตอนนี้คุณคือผู้สอน") && adminHome.includes("ตอนนี้คุณคือผู้ดูแลระบบ"));
const anestMe = await get("/me", stuAnest);
const anestHtml = await anestMe.text();
check("679990003 /me opens Anest Sim first", anestMe.status === 200 && anestHtml.includes("แผนภาพทักษะ") && !anestHtml.includes(SCAM_SKILL));
// P-38 (D-48): 679990003 is in Anest Sim and Spot the Scam; tabs switch, ?game= picks one, instructors see only their courses
check("679990003 has a game switcher with both games", anestHtml.includes('aria-label="เลือกเกม/รายวิชา"') && anestHtml.includes("Spot the Scam"));
check("/me?game=spot_the_scam opens the Spot the Scam course", (await (await get("/me?game=spot_the_scam", stuAnest)).text()).includes(SCAM_SKILL));
const scamSec1 = await (await get("/instructor?game=spot_the_scam", insA)).text();
const multiPid = scamSec1.match(/\/instructor\/students\/([0-9a-f-]{36})\?course=\d+"[^>]*>679990003</)?.[1] ?? "";
const aMulti = await get(`/instructor/students/${multiPid}?game=spot_the_scam`, insA);
const aMultiHtml = await aMulti.text();
check("อาจารย์ ก. sees both of 679990003's courses", Boolean(multiPid) && aMulti.status === 200
  && aMultiHtml.includes('aria-label="เลือกเกม/รายวิชา"') && aMultiHtml.includes(SCAM_SKILL), `pid ${multiPid || "not found"}`);
const bMulti = await get(`/instructor/students/${multiPid}?game=spot_the_scam`, insB);
const bMultiHtml = await bMulti.text();
check("อาจารย์ ข. never sees 679990003's Spot the Scam course", Boolean(multiPid)
  && (bMulti.status === 404 || (!bMultiHtml.includes(SCAM_SKILL) && !bMultiHtml.includes('aria-label="เลือกเกม/รายวิชา"'))), `status ${bMulti.status}`);
// course version: learning outcomes and comments
const outA = await (await get("/instructor/outcomes", insA)).text(), outB = await (await get("/instructor/outcomes", insB)).text();
check("อาจารย์ ก. can confirm drafts of the game team", outA.includes("ร่างจากทีมเกม รอตรวจ 2 ข้อ") && outA.includes("ยืนยัน LO นี้"));
check("อาจารย์ ข. sees outcomes read-only", outB.includes("ดู LO ได้อย่างเดียว") && !outB.includes("ยืนยัน LO นี้") && !outB.includes("GE-DL101"));
check("student cannot open the outcomes page", [303, 307].includes((await get("/instructor/outcomes", stuAnest)).status));
check("student sees confirmed outcomes only", anestHtml.includes("ผลตาม Learning outcome") && !anestHtml.includes("วินิจฉัยและจัดการเหตุการณ์ระหว่างผ่าตัดได้"));
const outClean = outA.replaceAll("<!-- -->", "");
check("outcome page: pass count, coverage table, students to help", /ผ่าน \d+ จาก \d+ คน/.test(outClean) && outClean.includes("ตารางความครอบคลุม") && outClean.includes("ดูคนที่ยังไม่ผ่าน"));
check("student can read what is stored and who sees it; an instructor page does not show that card", /ใครเห็นบ้าง[\s\S]*อาจารย์[\s\S]*เห็นชื่อ รหัส คะแนน/.test(anestHtml) && !aMultiHtml.includes("ใครเห็นบ้าง"));
check("student sees passed or not for each outcome", /ผ่านแล้ว|ยังไม่ผ่าน/.test(anestHtml));
const NOTE = "ลองทบทวน WHO checklist";
check("a comment reaches its student and nobody else", anestHtml.includes(NOTE) && !anestHtml.includes("ส่งความเห็น") && !scamMe.includes(NOTE));
check("a comment stays in its course", !(await (await get("/me?game=spot_the_scam", stuAnest)).text()).includes(NOTE) && !aMultiHtml.includes(NOTE) && aMultiHtml.includes("ส่งความเห็น"));
// the forms are hidden from other accounts, but anyone can post them: replay อาจารย์ ก.'s own forms with other cookies
const trialId = outA.replaceAll("<!-- -->", "").match(/outcomes\?course=(\d+)"[^>]*>GE-DL101 sec ทดลองเล่น/)?.[1];
const trialPath = `/instructor/outcomes?course=${trialId}`;
check("the trial section is found", Boolean(trialId));
const trial = await (await get(trialPath, insA)).text();
const formOf = (html: string, mark: string) => {
  const form = html.split("<form").find((x) => x.includes(mark)) ?? "";
  const fields = new FormData();
  for (const m of form.split("</form>")[0].matchAll(/<input[^>]*>/g)) {
    const at = (n: string) => m[0].match(new RegExp(`${n}="([^"]*)"`))?.[1];
    if (at("name") && (at("type") !== "checkbox" || m[0].includes("checked"))) fields.append(at("name")!, at("value") ?? "");
  }
  return fields;
};
const post303 = async (path: string, cookie: string, fields: FormData) => (await fetch(URL + path, { method: "POST", redirect: "manual", headers: { cookie }, body: fields })).headers.get("location") ?? "";
const confirmForm = formOf(trial, "ยืนยัน LO นี้"); confirmForm.set("name", "LO จากคนที่ไม่มีสิทธิ์");
const byB = await post303(trialPath, insB, confirmForm), byStudent = await post303(trialPath, stuAnest, confirmForm);
check("another instructor cannot confirm by posting the form", byB.includes("error=") && !byB.includes("saved=1"), byB);
check("a student cannot confirm by posting the form", byStudent.endsWith("/me"), byStudent);
const noteForm = formOf(aMultiHtml, "ส่งความเห็น"); noteForm.set("body", "ความเห็นจากคนที่ไม่มีสิทธิ์");
const noteByB = await post303(`/instructor/students/${multiPid}`, insB, noteForm), noteByStudent = await post303(`/instructor/students/${multiPid}`, stuScam, noteForm);
check("another instructor cannot comment by posting the form", noteByB.includes("error="), noteByB);
check("a student cannot comment by posting the form", noteByStudent.endsWith("/me"), noteByStudent);
const readForm = formOf(anestHtml, "อ่านแล้ว"); // the seeded comment of 679990003, posted by another student
await post303("/me", stuScam, readForm);
check("a new comment is marked, and only its reader can clear the mark", anestHtml.includes(">ใหม่</span>") && (await (await get("/me", stuAnest)).text()).includes(">ใหม่</span>") && Boolean(readForm.get("comment")));
await post303("/me", stuAnest, readForm);
check("after the student presses read, the mark is gone", !(await (await get("/me", stuAnest)).text()).includes(">ใหม่</span>"));
const huge = formOf(aMultiHtml, "ส่งความเห็น"); huge.set("body", "x"); huge.set("course", "1e21");
check("a course id out of range is not a server error", (await fetch(`${URL}/instructor/students/${multiPid}`, { method: "POST", redirect: "manual", headers: { cookie: insA }, body: huge })).status < 500);
const trialAfter = await (await get(trialPath, insA)).text(), noteAfter = await (await get(`/instructor/students/${multiPid}?game=spot_the_scam`, insA)).text();
check("nothing was written by the refused posts", trialAfter.includes("รอตรวจ 3 ข้อ") && !trialAfter.includes("LO จากคนที่ไม่มีสิทธิ์") && !noteAfter.includes("ความเห็นจากคนที่ไม่มีสิทธิ์"));
// result format of a section (GE-DL101 sec 2 is seeded as S/U)
const ge2 = outClean.match(/outcomes\?course=(\d+)"[^>]*>GE-DL101 sec 2</)?.[1];
const suPage = async () => (await (await get(`/instructor?course=${ge2}`, insA)).text()).replaceAll("<!-- -->", "");
const su = await suPage(), suStudent = await (await get("/me?game=spot_the_scam", await as(77))).text();
check("a section can show S/U: instructor and student", /aria-label="ผล [SU]"/.test(su) && !/aria-label="ผล [A-F]"/.test(su) && /aria-label="ผล [SU]"/.test(suStudent) && !/aria-label="ผล [A-F]"/.test(suStudent));
const suCsv = (await (await get(`/instructor/export?course=${ge2}`, insA)).text()).split("\r\n");
check("CSV follows the format of the section", suCsv[0].includes("latest_total,result,") && suCsv.slice(1).some((l) => /^\d+,\d+,\d+,[SU],/.test(l)) && !suCsv.some((l) => /^\d+,\d+,\d+,[A-F],/.test(l)));
const formatForm = formOf(su, "บันทึกรูปแบบผล"); formatForm.set("format", "score");
const formatByB = await post303("/instructor", insB, formatForm), formatByStudent = await post303("/instructor", stuAnest, formatForm);
check("the format cannot be changed by another instructor or a student", formatByB.includes("error=") && formatByStudent.endsWith("/me") && /aria-label="ผล [SU]"/.test(await suPage()), `${formatByB} ${formatByStudent}`);
// criteria: staff may edit with a reason, others cannot by posting the form
const critPath = "/instructor/framework?game=spot_the_scam";
const critStaff = await (await get(critPath, admin)).text(), critB = await (await get("/instructor/framework", insB)).text();
check("staff can edit criteria, with a reason and a history", critStaff.includes("เหตุผลที่แก้") && critStaff.includes("ประวัติการแก้เกณฑ์") && critStaff.includes("บันทึกและคำนวณใหม่"));
check("an instructor without the right only reads criteria", critB.includes("ดูเกณฑ์ได้อย่างเดียว") && !critB.includes("บันทึกและคำนวณใหม่"));
const critForm = formOf(critStaff, "บันทึกและคำนวณใหม่"); critForm.set("reason", "ส่งฟอร์มตรงโดยไม่มีสิทธิ์");
const critByB = await post303(critPath, insB, critForm), critByStudent = await post303(critPath, stuAnest, critForm);
critForm.set("reason", " ");
const critNoReason = await post303(critPath, admin, critForm);
check("criteria cannot be saved without the right or without a reason", critByB.includes("error=") && critByStudent.endsWith("/me") && critNoReason.includes("error=")
  && !(await (await get(critPath, admin)).text()).includes("ส่งฟอร์มตรงโดยไม่มีสิทธิ์"), `${critByB} ${critByStudent} ${critNoReason}`);
// sections and rosters
const coursesHtml = (await (await get("/admin/courses", admin)).text()).replaceAll("<!-- -->", "");
check("staff see all sections and instructors", coursesHtml.includes("section ทั้งหมด 5") && coursesHtml.includes("สร้าง section ใหม่") && coursesHtml.includes("เปิดสิทธิ์"));
check("instructors and students cannot open the course page", (await get("/admin/courses", insA)).headers.get("location") === "/instructor" && (await get("/admin/courses", stuAnest)).headers.get("location") === "/me");
const rosterB = (await (await get("/roster", insB)).text()).replaceAll("<!-- -->", ""), rosterStaff = (await (await get("/roster", admin)).text()).replaceAll("<!-- -->", "");
check("an instructor sees the roster of own sections only, staff see all, nobody sees scores there", rosterB.includes("ANES-MOCK sec 2") && !rosterB.includes("ANES-MOCK sec 1") && rosterStaff.includes("GE-DL101 sec 1")
  && !rosterStaff.includes("คะแนน") && (await get("/roster", stuAnest)).headers.get("location") === "/me");
const addForm = formOf(rosterStaff, "เพิ่มเข้า section นี้"); addForm.delete("file"); addForm.set("students", "679990388"); // section 1 of Anest
const addByB = await post303("/roster", insB, addForm), addByStudent = await post303("/roster", stuAnest, addForm);
const outForm = formOf(rosterStaff, "ยืนยันถอน 679990003"), outByB = await post303("/roster", insB, outForm);
const rosterAfter = await (await get("/roster", admin)).text();
check("a roster cannot be changed by posting the form of another section", addByB.includes("error=") && addByStudent.endsWith("/me") && outByB.includes("error=") && !rosterAfter.includes("679990388") && rosterAfter.includes("679990003"), `${addByB} ${outByB}`);
addForm.set("students", "679990388\n662119999");
check("a real-looking student code is refused and nothing is saved", (await post303("/roster", admin, addForm)).includes("error=") && !(await (await get("/roster", admin)).text()).includes("679990388"));
addForm.set("students", "679990388, นักศึกษาเพิ่มใหม่");
check("staff add a student, who then finds the section", (await post303("/roster", admin, addForm)).includes("added=1") && (await (await get("/roster", admin)).text()).includes("นักศึกษาเพิ่มใหม่"));
const courseFormB = formOf(coursesHtml, "สร้าง section</button>"); for (const [k, v] of [["code", "X1"], ["name", "x"], ["section", "1"], ["term", "2/2569"], ["game", "anest_sim"]]) courseFormB.set(k, v);
check("a section cannot be created by posting the form without being staff", (await post303("/admin/courses", insA, courseFormB)).endsWith("/instructor") && !(await (await get("/admin/courses", admin)).text()).includes("X1 sec 1"));
// requests to staff
const reqStaff = await (await get("/requests", admin)).text(), reqA = await (await get("/requests", insA)).text(), reqB = await (await get("/requests", insB)).text();
const SAMPLE = "ขอเปิด section 3";
check("a request is seen by staff and its writer only", reqStaff.includes(SAMPLE) && reqA.includes(SAMPLE) && !reqB.includes(SAMPLE) && (await get("/requests", stuAnest)).headers.get("location") === "/me");
const answerForm = formOf(reqStaff, 'name="request"'); answerForm.set("status", "done"); answerForm.set("answer", "ตอบแทนเจ้าหน้าที่");
check("an instructor cannot answer by posting the form", (await post303("/requests", insA, answerForm)).endsWith("/instructor") && !(await (await get("/requests", insA)).text()).includes("ตอบแทนเจ้าหน้าที่"));
// CSV import page
check("import page: own section only, lists the topic codes", (await (await get(`/instructor/import?course=${ge2}`, insA)).text()).includes("respond_order")
  && (await get(`/instructor/import?course=${ge2}`, insB)).headers.get("location") === "/instructor" && (await get(`/instructor/import?course=${ge2}`, stuAnest)).headers.get("location") === "/me");
// request limit: use the key of the other sample game, so the rest of the checks can still send
let limited = 0, sentOk = 0;
for (let i = 0; i < 40 && !limited; i++) {
  const batch = await Promise.all(Array.from({ length: 25 }, () => fetch(`${URL}/api/v1/events`, { method: "POST", headers: { "x-api-key": "demo-anest-sim-key-0001" }, body: "not json" })));
  sentOk += batch.filter((r) => r.status === 400).length;
  const stop = batch.find((r) => r.status === 429);
  if (stop) limited = Number(stop.headers.get("retry-after"));
}
check("Event API stops a key after 600 requests a minute, with a time to wait", sentOk <= 600 && limited > 0 && limited <= 60, `${sentOk} ${limited}`);
check("another key is not affected", (await fetch(`${URL}/api/v1/events`, { method: "POST", headers: { "x-api-key": KEY }, body: "not json" })).status === 400);
check("staff cannot match a student code to a pseudonym on the roster page", !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(rosterStaff.split("<main")[1]));
check("a badly formed round id is not a server error", (await get(`/attempts/${"-".repeat(36)}`, admin)).status === 404);
const nextEvil = (await get("/demo-login?user=2&next=//evil.example")).headers.get("location") ?? "";
check("demo-login ignores an off-site next", !nextEvil.includes("evil.example"), nextEvil);

// ---------------------------------------------------------------- CMU login (server action, as the browser posts it)
const home = await (await get("/")).text();
const actionId = home.match(/name="\$ACTION_ID_([0-9a-f]+)"/)?.[1]; // the first form on the page is the CMU login
const login = async (account: string, pin: string) => {
  const form = new FormData();
  form.set(`$ACTION_ID_${actionId}`, "");
  form.set("account", account);
  form.set("pin", pin);
  return fetch(URL + "/", { method: "POST", body: form, redirect: "manual" });
};
check("login form found", Boolean(actionId));
if (actionId) {
  const good = await login("679990101", PIN);
  check("login with the demo PIN sets the session", good.status === 303 && cookieOf(good).includes("demo_user="), `status ${good.status}`);
  const bad = await login("679990101", "0000");
  check("wrong PIN: no session, back to the login error", bad.status === 303 && !cookieOf(bad).includes("demo_user=")
    && (bad.headers.get("location") ?? "").includes("error=login"), `status ${bad.status}`);
  // P-44: new 67999xxxx code + demo PIN creates an unlinked student (demonstrates slide 13 ask 3)
  const newStu = await login("679990199", PIN);
  const newCookie = cookieOf(newStu);
  const [newMe, adminAfter] = await Promise.all([get("/me", newCookie), get("/admin", admin)]);
  const [newMeHtml, adminAfterHtml] = await Promise.all([newMe.text(), adminAfter.text()]);
  check("new 67999xxxx login shows unlinked page and appears in admin", newStu.status === 303 && newCookie.includes("demo_user=")
    && newMe.status === 200 && newMeHtml.includes("ยังไม่อยู่ในรายชื่อวิชา")
    && adminAfter.status === 200 && adminAfterHtml.includes("บัญชีที่ login แล้วแต่ยังไม่ผูกวิชา") && adminAfterHtml.includes("679990199"),
    `status ${newStu.status}/${newMe.status}/${adminAfter.status}`);
  const nonMock = await login("609999999", PIN);
  check("non-67999 unknown code rejected", nonMock.status === 303 && !cookieOf(nonMock).includes("demo_user=")
    && (nonMock.headers.get("location") ?? "").includes("error=login"), `status ${nonMock.status}`);
  const newBadPin = await login("679990198", "0000");
  check("new 67999xxxx with wrong PIN rejected", newBadPin.status === 303 && !cookieOf(newBadPin).includes("demo_user=")
    && (newBadPin.headers.get("location") ?? "").includes("error=login"), `status ${newBadPin.status}`);
}

// ---------------------------------------------------------------- Event API
const post = (body: unknown, key = KEY) =>
  fetch(URL + "/api/v1/events", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) }, body: JSON.stringify(body) });
const attempt = crypto.randomUUID();
const ev = (event: string, event_id: string, payload: object) =>
  ({ participant: { student_code: "679990110" }, activity: "spot_the_scam:main", attempt, event, event_id, occurred_at: new Date().toISOString(), payload });
check("Event API without key 401", (await post(ev("attempt_started", "start", {}), "")).status === 401);
// the key is checked before the body is read: a wrong key with a non-JSON body is still 401, not 400
const junk = await fetch(URL + "/api/v1/events", { method: "POST", headers: { "content-type": "application/json", "x-api-key": "wrong" }, body: "not json" });
check("Event API wrong key with junk body 401", junk.status === 401, `status ${junk.status}`);
// P-25: body over 512 KB and a batch over 500 events are refused before any event is processed
const big = await post([ev("attempt_started", "big", { pad: "x".repeat(600 * 1024) })]);
check("Event API body over 512 KB 413", big.status === 413, `status ${big.status}`);
const many = await post(Array.from({ length: 501 }, (_, k) => ev("attempt_started", `many-${k}`, {})));
check("Event API batch of 501 events 400", many.status === 400, `status ${many.status}`);
check("Event API unknown topic 422", (await post(ev("topic_completed", "x", { topic: "nope", value: 1 }))).status === 422);
const round = [ev("attempt_started", "start", { device: "smoke" }),
  ...["sms_bank", "sms_parcel", "sms_invest", "web_url", "web_redflag"].map((t) => ev("topic_completed", `topic-${t}`, { topic: t, value: 0 })),
  ev("topic_completed", "topic-respond_order", { topic: "respond_order", value: 3 }), ev("attempt_completed", "end", {})];
const first = await post(round);
const firstBody = await first.json();
check("Event API full round 200, 8 accepted", first.status === 200 && firstBody.accepted === 8, `status ${first.status} ${JSON.stringify(firstBody).slice(0, 120)}`);
const again = await (await post(round)).json();
check("resent round is acknowledged as duplicates", again.results?.every((r: { ok: boolean; duplicate?: boolean }) => r.ok && r.duplicate) === true);

// P-28: the admin log filter; the wrong-key requests above are logged without a game
const [noGameRes, scamRes, twoGames] = await Promise.all([get("/admin?lg=none&ls=rejected", admin), get("/admin?lg=spot_the_scam", admin),
  get("/admin?lg=none&lg=spot_the_scam", admin)]); // a repeated parameter must not break the page
const noGame = await noGameRes.text(), scamLog = await scamRes.text();
check("admin log filter by game", noGameRes.status === 200 && scamRes.status === 200 && twoGames.status === 200
  && noGame.includes("API key ไม่ถูกต้อง") && !scamLog.includes("API key ไม่ถูกต้อง"), `status ${noGameRes.status}/${scamRes.status}/${twoGames.status}`);

// P-29: Event API docs for game teams: any logged-in role, the seed's working demo key shown to admin only
const [docsStudent, docsAdmin, docsAnon] = await Promise.all([get("/docs/event-api", stuScam), get("/docs/event-api", admin), get("/docs/event-api")]);
const docsStudentHtml = await docsStudent.text(), docsAdminHtml = await docsAdmin.text();
check("Event API docs page: any role, demo key only for admin", docsStudent.status === 200 && docsStudentHtml.includes("attempt_completed")
  && docsStudentHtml.includes("<table") && !docsStudentHtml.includes("demo-anest-sim-key") && docsAdminHtml.includes("demo-anest-sim-key")
  && [303, 307].includes(docsAnon.status), `status ${docsStudent.status}/${docsAdmin.status}/${docsAnon.status}`);
const [dl, dlAdmin, dlJson, dlAnon, ...dlBad] = await Promise.all([get("/docs/event-api/download?file=spec", insA),
  get("/docs/event-api/download?file=spec", admin), get("/docs/event-api/download?file=template", insA), get("/docs/event-api/download?file=spec"),
  ...["constructor", "__proto__", ""].map((f) => get(`/docs/event-api/download?file=${f}`, insA))]);
const dlText = await dl.text();
check("Event API docs download: masked for non-admin, JSON type, 401/404", dl.status === 200
  && (dl.headers.get("content-disposition") ?? "").includes("event-api-spec.md") && dlText.startsWith("# Event API") && !dlText.includes("demo-anest-sim-key")
  && (await dlAdmin.text()).includes("demo-anest-sim-key") && (dlJson.headers.get("content-type") ?? "").startsWith("application/json")
  && dlAnon.status === 401 && dlBad.every((r) => r.status === 404)
  // the standard doc's relative link to event-api-spec.md becomes a download link (one more than the button row)
  && docsStudentHtml.split("/docs/event-api/download?file=spec").length - 1 >= 2,
  `status ${dl.status}/${dlAdmin.status}/${dlJson.status}/${dlAnon.status}/${dlBad.map((r) => r.status).join(",")}`);

// ---------------------------------------------------------------- trace page access (R-32)
const traceId = scamMe.match(/\/attempts\/([0-9a-f-]{36})/)?.[1];
check("student history links to a trace", Boolean(traceId));
if (traceId) {
  const t = `/attempts/${traceId}`;
  const own = await get(t, stuScam);
  const ownHtml = await own.text();
  check("trace: own student 200", own.status === 200);
  // R6-5: the page says which round it is (รอบที่ N จาก M) and folds the JSON
  check("trace: round header", /รอบที่ \d+ จาก \d+/.test(ownHtml));
  // D-49: a student sees a plain timeline, never the JSON; the instructor and DITC still can open it
  const insHtml = await (await get(t, insA)).text();
  check("trace: student sees no JSON, instructor still does", !ownHtml.includes("&quot;event&quot;") && !ownHtml.includes("<pre")
    && ownHtml.includes("เกมบันทึกอะไรไว้") && insHtml.includes("&quot;event&quot;") && insHtml.includes("<pre"));
  check("trace: other student 404", (await get(t, stuAnest)).status === 404);
  check("trace: teaching instructor 200", (await get(t, insA)).status === 200);
  check("trace: instructor not teaching it 404", (await get(t, insB)).status === 404);
  const adminTrace = await get(t, admin);
  check("trace: admin 200 without the student code", adminTrace.status === 200 && !(await adminTrace.text()).includes("679990111"));
  check("trace: no login redirects", [303, 307].includes((await get(t)).status));
}
check("trace: bad id 404", (await get("/attempts/not-a-uuid", admin)).status === 404);

// ---------------------------------------------------------------- CSV export, including the Thai-named section
const instructorHtml = await (await get("/instructor?game=spot_the_scam", insA)).text();
const courses = [...new Set([...instructorHtml.matchAll(/\/instructor\?course=(\d+)/g)].map((m) => m[1]))];
check("instructor sees the 3 Spot the Scam sections", courses.length === 3, `found ${courses.length}`);
for (const c of courses) {
  const r = await get(`/instructor/export?course=${c}`, insA);
  check(`CSV export course ${c} 200`, r.status === 200 && (r.headers.get("content-disposition") ?? "").includes("attachment"), `status ${r.status}`);
}
// P-27: best/average columns, a second CSV with one row per round, and the heatmap search box
const perStudent = await (await get(`/instructor/export?course=${courses[0]}`, insA)).text();
check("CSV has best and average columns", /^\uFEFF?student_code,.*best_total,average_total/.test(perStudent), perStudent.slice(0, 120));
const allRounds = await get(`/instructor/export?course=${courses[0]}&rounds=all`, insA);
const allText = await allRounds.text();
check("CSV all rounds: one row per round", allRounds.status === 200 && /^\uFEFF?student_code,round_no,/.test(allText) && allText.trim().split("\r\n").length > 1,
  `status ${allRounds.status} ${allText.slice(0, 80)}`);
// a round played at 01:30 in Thailand belongs to that day, not to the day before (UTC)
const night = { participant: { student_code: "679990109" }, activity: "spot_the_scam:main", attempt: crypto.randomUUID() };
await post([{ ...night, event: "topic_completed", event_id: "t", occurred_at: "2026-12-14T01:00:00+07:00", payload: { topic: "sms_bank", value: 0 } }, { ...night, event: "attempt_completed", event_id: "end", occurred_at: "2026-12-14T01:30:00+07:00", payload: {} }]);
check("CSV shows the day in Thai time", (await (await get(`/instructor/export?course=${trialId}&rounds=all`, insA)).text()).split("\r\n").some((l) => l.startsWith("679990109,") && l.includes(",2026-12-14,")));
check("instructor heatmap has code search", instructorHtml.includes('type="search"'));

// P-45a: non-destructive check that the admin page exposes the demo reset and Spot the Scam quick-fill controls
const adminHtml45 = await (await get("/admin", admin)).text();
check("admin exposes Spot the Scam demo reset and quick-fill",
  adminHtml45.includes("รีเซ็ตเกมนี้เพื่อเดโมเพิ่มเกมสด") && adminHtml45.includes("ใส่ตัวอย่าง Spot the Scam"));

// what Postgres would refuse in an address or a cookie must not become a 500
const oddOnes = await Promise.all([get("/admin?lg=a%00", admin), get("/instructor?course=99999999999999999999", insA), get("/instructor/students/a%00", insA),
  get("/admin", "demo_user=99999999999999999999"), get("/demo-login?user=99999999999999999999")]);
check("odd values in an address or a cookie never give a 500", oddOnes.every((r) => r.status < 500), oddOnes.map((r) => r.status).join());

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
