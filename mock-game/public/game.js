// Spot the Scam (mock game, D-27, P-21 / D-43 Visual Novel upgrade [agy]).
// Three continuous story scenes; every finished topic is sent to the dashboard as a JSON event.
// Topic codes and ranges must match docs/spot-the-scam.json (the game's criteria in the dashboard).

const RANGES = { sms_bank: [0, 2], sms_parcel: [0, 2], sms_invest: [0, 2], web_url: [0, 3], web_redflag: [0, 3], respond_order: [3, 10] };
const LEVELS = [
  { name: "ฉาก 1: แชตปริศนาในมือถือของภูมิ", topics: ["sms_bank", "sms_parcel", "sms_invest"] },
  { name: "ฉาก 2: ชี้จุดจับผิดหน้าเว็บปลอม", topics: ["web_url", "web_redflag"] },
  { name: "ฉาก 3: วางแผนกู้วิกฤตหลังโอนเงิน", topics: ["respond_order"] },
];

const ART = {
  phoomPanic: "/assets/phoom-panic.png",
  phoomHappy: "/assets/phoom-happy.png",
  scammer: "/assets/scammer-shady.png",
  officer: "/assets/officer-calm.png",
};

// Scene 1: two messages per topic, one scam and one genuine. A wrong choice counts as one retry.
const MESSAGES = [
  {
    topic: "sms_bank", from: "SSB Bank", channel: "SMS มือถือ",
    text: "[SSB] บัญชีของท่านถูกระงับชั่วคราว กรุณายืนยันตัวตนภายใน 24 ชม. ที่ ssb-verify.co/th",
    scam: true,
    phoomPrompt: "เฮ้ย! ธนาคารส่ง SMS มาบอกว่าบัญชีเราโดนระงับชั่วคราว มีลิงก์ ssb-verify.co ให้กดด้วย รีบกดยืนยันเลยดีไหม?!",
    warnChoice: "หยุดก่อนภูมิ! ลิงก์ ssb-verify.co ไม่ใช่เว็บธนาคาร ลบและบล็อกเลย",
    trustChoice: "รีบกดลิงก์ไปยืนยันเถอะ เดี๋ยวบัญชีโดนล็อกนะ",
    wrongReact: "เหวอ! พอกดเข้าไปหน้าเว็บจะขอรหัสผ่านกับ OTP ท่าเดียวเลย แปลกแล้ว ลองเลือกคำแนะนำใหม่เร็ว!",
    rightReact: "ฟู่... เกือบไปแล้ว! ดีนะที่นายเบรกไว้ทัน งั้นเราบล็อกเบอร์นี้แล้วเช็กในแอปธนาคารจริงแทน",
    why: "ธนาคารไม่ส่งลิงก์ให้ยืนยันตัวตนทาง SMS และชื่อเว็บไม่ใช่ของธนาคาร",
  },
  {
    topic: "sms_bank", from: "SSB Bank", channel: "SMS มือถือ",
    text: "SSB: เงินเข้าบัญชี xx1234 จำนวน 500.00 บาท วันที่ 22/12 เวลา 09:10",
    scam: false,
    phoomPrompt: "อ้าว อีกข้อความหนึ่งจาก SSB เหมือนกัน แต่รอบนี้บอกว่าเงินเข้า 500 บาท อันนี้ก็น่ากลัวเหมือนกันไหม?",
    warnChoice: "อันนี้ก็มิจฉาชีพแน่ ๆ รีบบล็อกแล้วแจ้งปิดบัญชีเลย!",
    trustChoice: "อันนี้เป็นแจ้งเตือนเงินเข้าปกติ ไม่มีลิงก์ ไม่ขอข้อมูล ดูไว้เฉย ๆ ได้เลย",
    wrongReact: "เดี๋ยวนะ ข้อความนี้ไม่มีลิงก์ ไม่มีให้กรอกอะไรเลย แถมแม่เพิ่งโอนค่าขนมมา 500 จริง ๆ ด้วย ลองดูใหม่อีกที!",
    rightReact: "อ๋อ จริงด้วย! แม่เพิ่งโอนค่าขนมมาพอดี ข้อความแจ้งเตือนของจริงจะไม่แนบลิงก์ให้กด",
    why: "แจ้งรายการเงินเข้าเฉย ๆ ไม่มีลิงก์ ไม่ขอข้อมูล",
  },
  {
    topic: "sms_parcel", from: "ไปรษณีย์", channel: "SMS มือถือ",
    text: "พัสดุ EX123456789TH ถึงที่ทำการแล้ว รับได้ภายใน 7 วันพร้อมบัตรประชาชน",
    scam: false,
    phoomPrompt: "มี SMS ไปรษณีย์บอกว่าของถึงที่ทำการแล้ว ให้ถือบัตรประชาชนไปรับเองใน 7 วัน แบบนี้โดนหลอกไหม?",
    warnChoice: "หลอกชัวร์! ไปรษณีย์ไม่ส่ง SMS แบบนี้ ลบทิ้งไม่ต้องไปรับ",
    trustChoice: "ดูปลอดภัยนะ บอกเลขพัสดุชัดและให้ไปรับเองที่สาขา ไม่มีลิงก์จ่ายเงิน",
    wrongReact: "เอ๊ะ เดี๋ยวนะ มันไม่ได้ให้กดลิงก์หรือโอนเงินเลยนะ แค่ให้ไปรับที่ไปรษณีย์เอง ลองเช็กอีกทีสิ!",
    rightReact: "โอเค เดี๋ยวตอนเย็นเราเอาเลขพัสดุไปเช็กในเว็บจริงแล้วแวะไปรับที่สาขา!",
    why: "บอกเลขพัสดุและให้ไปรับเอง ไม่มีลิงก์ให้จ่ายเงิน",
  },
  {
    topic: "sms_parcel", from: "Delivery", channel: "SMS มือถือ",
    text: "พัสดุของคุณตกค้าง ชำระค่าจัดส่ง 25 บาท ที่ post-th.delivery-fee.com ภายในวันนี้",
    scam: true,
    phoomPrompt: "อีกอันส่งมาบอกว่าพัสดุตกค้าง ต้องจ่ายค่าส่ง 25 บาทผ่านลิงก์ post-th.delivery-fee.com ภายในวันนี้ 25 บาทเอง โอนให้จบ ๆ ดีไหม?",
    warnChoice: "อย่าโอนเด็ดขาด! แค่ 25 บาทแต่มันจะหลอกเอาข้อมูลบัตร/ดูดเงินผ่านลิงก์ปลอม",
    trustChoice: "แค่ 25 บาทเอง รีบกดลิงก์จ่ายเลย เดี๋ยวของถูกตีกลับ",
    wrongReact: "จ๊าก! หน้าจ่ายเงินขอเลขหน้าบัตรกับรหัสหลังบัตร CVV หมดเลย นี่มันกับดักแล้ว! เตือนใหม่เร็ว!",
    rightReact: "ขนลุกเลย ดีนะไม่เผลอกดจ่าย 25 บาท เกือบเสียหมดบัญชีเพราะโดเมนปลอมแล้ว",
    why: "เร่งให้จ่ายเงินผ่านลิงก์แปลก ๆ เป็นมุกพัสดุตกค้างที่พบบ่อย",
  },
  {
    topic: "sms_invest", from: "LINE: Rich Fast", channel: "แชต LINE",
    text: "ลงทุนกับเรา กำไร 30% ต่อสัปดาห์ การันตีไม่ขาดทุน แอดไลน์ @rich-fast ด่วน รับจำนวนจำกัด",
    scam: true,
    phoomPrompt: "ดูแชต LINE นี้สิ! 'โค้ชรวยไว' ชวนลงทุน กำไร 30% ต่อสัปดาห์ การันตีไม่ขาดทุนด้วย เงินเก็บเราจะได้โตเร็ว ๆ แอดไปดีไหม?",
    warnChoice: "แชร์ลูกโซ่ชัด ๆ ภูมิ! ไม่มีอะไรการันตีกำไร 30% ต่อสัปดาห์ บล็อกเลย",
    trustChoice: "น่าสนนะ การันตีไม่ขาดทุนด้วย แอดไลน์ @rich-fast ไปลองลงดูก่อน",
    wrongReact: "อ้าว พอแอดไปเขาให้โอนเข้าบัญชีชื่อคนแปลกหน้าแล้วเร่งให้ลงเพิ่มอีก! ไม่ใช่แล้ว เปลี่ยนคำตอบด่วน!",
    rightReact: "จริงด้วย ถ้าง่ายขนาดนั้นทุกคนคงรวยกันหมดแล้ว บล็อกแชต @rich-fast ทันที!",
    why: "ไม่มีการลงทุนไหนการันตีกำไรสูงและไม่ขาดทุน",
  },
  {
    topic: "sms_invest", from: "งานกิจการนักศึกษา", channel: "ประกาศแชต",
    text: "ขอเชิญเข้าร่วมสัมมนาการวางแผนการเงินสำหรับนักศึกษา ลงทะเบียนผ่านระบบของมหาวิทยาลัย",
    scam: false,
    phoomPrompt: "อันสุดท้ายจากงานกิจการนักศึกษา ชวนเข้าสัมมนาวางแผนการเงิน ให้ลงทะเบียนผ่านระบบของมหาวิทยาลัย อันนี้โอเคไหม?",
    warnChoice: "เรื่องเงินอีกแล้ว น่าจะเป็นแก๊งหลอกลงทุนเหมือนกัน อย่าไปยุ่ง",
    trustChoice: "อันนี้เป็นกิจกรรมปกติ ไม่ขอเงิน และให้ลงทะเบียนผ่านระบบของมหาวิทยาลัยเอง",
    wrongReact: "ใจเย็นเพื่อน! อันนี้ไม่เก็บเงิน ไม่มีลิงก์แปลก และใช้ระบบของมหา'ลัยเองนะ ลองคิดดูใหม่อีกที",
    rightReact: "เยี่ยมเลย! เดี๋ยวเราไปลงทะเบียนผ่านเว็บมหา'ลัยแล้วชวนนายไปด้วยกันนะ",
    why: "ไม่ขอเงินหรือข้อมูลส่วนตัว และให้ลงทะเบียนผ่านระบบของมหาวิทยาลัยเอง",
  },
];

// Scene 2: Interactive Spot-the-Clue on the fake bank webpage. Every wrong spot click counts as one retry.
const WEB_ROUNDS = [
  {
    topic: "web_url",
    phoomPrompt: "แหะ ๆ ก่อนนายมา เราเผลอกดเปิดหน้าเว็บธนาคารอันนี้ค้างไว้บนโน้ตบุ๊ก หน้าตาก็เหมือนของจริงเป๊ะเลย... ช่วยคลิกชี้จุดที่ฟ้องชัดที่สุดว่าเว็บนี้ปลอมหน่อยสิ!",
    why: "ดูชื่อเว็บ (URL) ก่อนเสมอ เว็บจริงใช้โดเมนของธนาคารเองและขึ้นต้นด้วย https",
    rightReact: "อ๋อ! ดูตรงแถบที่อยู่เว็บนี่เอง http://ssb-bank-login.xyz ไม่มี https แถมโดเมนไม่ใช่ของธนาคารด้วย!",
    spots: [
      { id: "url", icon: "lock", label: "ไม่ปลอดภัย | http://ssb-bank-login.xyz/verify", answer: true,
        wrongWhy: "" },
      { id: "logo", icon: "bank", label: "SSB ธนาคารสยามสมมติ · ระบบยืนยันตัวตน", answer: false,
        wrongWhy: "โลโก้กับชื่อธนาคารมิจฉาชีพก๊อปปี้มาแปะได้เหมือนเป๊ะเลย! ลองคลิกดูจุดด้านบนสุดของเบราว์เซอร์สิ" },
      { id: "lang", icon: "globe", label: "ไทย | EN", answer: false,
        wrongWhy: "ปุ่มเปลี่ยนภาษามีในเว็บทั่วไป ไม่ใช่จุดตัดสินว่าเว็บปลอม ลองสังเกตแถบที่อยู่ด้านบนดู" },
      { id: "footer", icon: "phone", label: "ศูนย์บริการลูกค้า 02-000-0000", answer: false,
        wrongWhy: "เบอร์ Call Center ด้านล่างใครก็พิมพ์เลียนแบบได้ ลองตรวจจุดที่ปลอมโดเมนไม่ได้ดูนะ" },
    ],
  },
  {
    topic: "web_redflag",
    phoomPrompt: "โอเค ชื่อเว็บปลอมชัดเลย! แล้วในตัวเนื้อหาหน้าเว็บด้านล่างล่ะ มีจุดไหนที่เป็น 'กลลวงอันตราย' ห้ามกรอกข้อมูลเด็ดขาด คลิกชี้ให้ดูหน่อย!",
    why: "ธนาคารไม่ขอ OTP ผ่านหน้าเว็บที่ส่งมาทางลิงก์ และการเร่งให้รีบคือกลลวงที่พบบ่อย",
    rightReact: "จริงด้วย! ทั้งนับเวลาถอยหลัง 04:59 ให้เราลน แถมยังมาขอรหัส OTP อีก ปิดแท็บนี้ทิ้งเลย!",
    spots: [
      { id: "heading", icon: "doc", label: "แบบฟอร์มตรวจสอบสถานะบัญชีเงินฝาก", answer: false,
        wrongWhy: "หัวข้อภาษาไทยตัวหนาเว็บจริงก็ใช้ได้ ลองดูตรงที่เร่งให้รีบและขอรหัสลับดูสิ!" },
      { id: "otp", icon: "clock", label: "บัญชีจะถูกปิดใน 04:59 นาที + ช่องขอรหัส OTP จาก SMS", answer: true,
        wrongWhy: "" },
      { id: "hours", icon: "building", label: "เปิดบริการตรวจสอบออนไลน์ตลอด 24 ชั่วโมง", answer: false,
        wrongWhy: "ข้อความแจ้งเวลาทำการเป็นแค่ข้อความตกแต่งทั่วไป ยังไม่ใช่จุดอันตรายที่สุด" },
      { id: "faq", icon: "info", label: "คู่มือการใช้งานเบื้องต้น · คำถามที่พบบ่อย", answer: false,
        wrongWhy: "ลิงก์คู่มือด้านล่างไม่ได้ขโมยรหัสผ่านเรา ลองคลิกตรงกล่องที่เร่งเวลาและขอรหัส OTP ดู!" },
    ],
  },
];

// Scene 3: Emergency action cards. Every move (up/down) counts; START_ORDER needs minimum 3 moves.
const STEPS = [
  { text: "โทรหาธนาคารเพื่ออายัดบัญชีทันที", sub: "ตัดวงจรเงินไม่ให้ไหลต่อไปบัญชีม้า", icon: "phone" },
  { text: "แจ้งความออนไลน์ที่ thaipoliceonline.go.th หรือโทรสายด่วน 1441", sub: "ออกหมายอายัดและเก็บหลักฐานสลิป/แชต", icon: "shield" },
  { text: "เปลี่ยนรหัสผ่านและ PIN ของทุกบัญชีที่เกี่ยวข้อง", sub: "ป้องกันมิจฉาชีพแอบเข้าบัญชีอื่นซ้ำ", icon: "key" },
  { text: "บอกคนใกล้ตัวให้ระวังมิจฉาชีพแบบเดียวกัน", sub: "เตือนเพื่อนและครอบครัวไม่ให้ตกเป็นเหยื่อต่อ", icon: "megaphone" },
];
const START_ORDER = [2, 0, 3, 1];

// ---------------------------------------------------------------- helpers
const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
// one-stroke SVG icons instead of emoji (24x24 viewBox, stroke only)
const ICONS = {
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  x: ["M6 6l12 12M18 6L6 18"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 7.6-1.7"],
  bank: ["M3 10l9-6 9 6", "M5 10v8M9.5 10v8M14.5 10v8M19 10v8", "M3 20h18"],
  globe: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M3 12h18", "M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"],
  phone: ["M7 3.5h3l1.5 4.5-2.2 1.5a11 11 0 0 0 5.2 5.2l1.5-2.2 4.5 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 5 5.7a2 2 0 0 1 2-2.2z"],
  doc: ["M6 4h12v17H6z", "M9 9h6M9 13h6M9 17h3"],
  clock: ["M12 5a8 8 0 1 0 0 16a8 8 0 1 0 0-16z", "M12 9v4l2.5 2.5", "M9 2.5h6"],
  building: ["M4 21V9l8-5 8 5v12", "M9 21v-6h6v6"],
  info: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 11v5", "M12 8h.01"],
  search: ["M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12z", "M20 20l-4.5-4.5"],
  shield: ["M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"],
  key: ["M8 11a4 4 0 1 0 0 8a4 4 0 1 0 0-8z", "M11 13l8-8M16 8l2 2"],
  megaphone: ["M4 10v4h3l7 4V6L7 10z", "M17 9a4 4 0 0 1 0 6"],
};
function icon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ico");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name] ?? []) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const show = (...nodes) => {
  $("screen").replaceChildren(...nodes);
  const target = $("screen").querySelector("input") ?? $("screen").querySelector("h1");
  if (target?.tagName === "H1") target.tabIndex = -1;
  target?.focus();
};
const score = (topic, v) => { const [min, max] = RANGES[topic]; return Math.max(0, Math.min(100, 100 - ((v - min) / (max - min)) * 100)); };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stars = (s) => { s = Math.round(s); return s >= 80 ? 3 : s >= 60 ? 2 : s >= 40 ? 1 : 0; };
const starText = (n) => "★".repeat(n) + "☆".repeat(3 - n);

function sceneBar(stepLabel, sceneIndex) {
  return h("div", { class: "scene-bar" },
    h("p", { class: "step" }, stepLabel),
    h("div", { class: "progress-dots", role: "img", "aria-label": `ความคืบหน้าฉาก ${sceneIndex + 1} จาก 3` },
      [0, 1, 2].map((k) => h("span", { class: k < sceneIndex ? "done" : k === sceneIndex ? "now" : "" }))));
}

function vnStage({ mood, portrait, portraitAlt, pip, pipAlt, pipTone, speaker, speakerTone, line, why }) {
  return h("section", { class: `vn-stage ${mood}`, "aria-label": "ฉากบทสนทนา" },
    h("div", { class: "vn-cast" },
      h("img", { class: "vn-portrait", src: portrait, alt: portraitAlt }),
      pip && h("img", { class: `vn-pip ${pipTone || ""}`, src: pip, alt: pipAlt || "" })),
    h("div", { class: "vn-dialogue" },
      h("span", { class: `vn-speaker ${speakerTone || ""}` }, speaker),
      h("p", { class: "vn-line" }, line),
      why && h("p", { class: "vn-why" }, icon("check"), h("span", {}, `เกร็ดจำแม่น: ${why}`))));
}

// ---------------------------------------------------------------- talking to the game server
let me = null;
let attempt = null;

// ---------------------------------------------------------------- JSON drawer (D-45)
// Closed for players; the presenter link ?devtools=1 opens it. The badge counts unseen and waiting events.
let unseen = 0;
function updateBadge() {
  const waiting = myQueue().length;
  $("devtools-badge").hidden = !(unseen || waiting);
  $("devtools-badge").textContent = waiting ? `รอส่ง ${waiting}` : `ใหม่ ${unseen}`;
}
function setDrawer(open) {
  $("json-panel").hidden = !open;
  $("layout").classList.toggle("with-panel", open);
  $("devtools-toggle").setAttribute("aria-expanded", String(open));
  if (open) unseen = 0;
  updateBadge();
  // below 980px the drawer sits under the game: bring it into view so the click visibly does something
  if (open && matchMedia("(max-width: 979px)").matches && document.activeElement === $("devtools-toggle")) $("json-panel").scrollIntoView({ block: "start" });
}

function logEvent(result) {
  if ($("json-panel").hidden) unseen += (result.sent ?? []).length;
  if ($("log").querySelector(".empty")) $("log").replaceChildren();
  (result.sent ?? []).forEach((ev, k) => {
    if (result.queued) {
      $("log").prepend(h("li", {},
        h("div", { class: "meta" }, h("span", {}, ev.event), h("span", { class: "swait" }, `รอส่ง · ${result.queued}`)),
        h("pre", {}, JSON.stringify(ev, null, 2))));
      return;
    }
    const r = result.answer?.results?.[k];
    const ok = r?.ok === true;
    const text = ok ? (r.duplicate ? "ซ้ำ ไม่บันทึกซ้ำ" : "รับแล้ว") : r?.reason ?? result.answer?.error ?? result.answer?.reason ?? "ไม่สำเร็จ";
    $("log").prepend(h("li", {},
      h("div", { class: "meta" }, h("span", {}, ev.event), h("span", { class: ok ? "s200" : "sbad" }, `${result.status} ${text}`)),
      h("pre", {}, JSON.stringify(ev, null, 2))));
  });
  updateBadge();
}

// ---------------------------------------------------------------- offline queue (R-35, D-34)
const QUEUE_KEY = "spot-the-scam-queue";
let simOffline = false;
const isOffline = () => simOffline || !navigator.onLine;
const readQueue = () => { try { const q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]"); return Array.isArray(q) ? q : []; } catch { return []; } };
let memoryOnly = false;
const writeQueue = (q) => { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); memoryOnly = false; } catch { memoryOnly = true; } memQueue = q; };
let memQueue = readQueue();
const myQueue = () => memQueue.filter((x) => x.student === me?.student_code);
const showQueue = () => {
  const n = myQueue().length;
  $("queue-info").textContent = n ? `รอส่ง ${n} รายการ จะส่งเมื่อกลับมาออนไลน์${memoryOnly ? " (เก็บในหน้านี้เท่านั้น อย่าปิดหน้า)" : ""}` : "";
  $("result-note")?.replaceChildren(resultNote());
  updateBadge();
};

async function post(bodies) {
  try {
    const r = await fetch("/api/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(bodies.length === 1 ? bodies[0] : bodies) });
    const d = await r.json().catch(() => ({}));
    return d.sent ? d : { sent: bodies, status: r.status, answer: d };
  } catch {
    return { sent: bodies, status: 0, answer: { reason: "ติดต่อ server ของเกมไม่ได้" } };
  }
}
const unreachable = (result) => result.status === 0 || result.status === 401 || result.status >= 500;
const countFailures = (result) => (result.sent ?? []).forEach((ev, k) => {
  if (attempt && ev.attempt === attempt.id && result.answer?.results?.[k]?.ok !== true) attempt.failed += 1;
});

function enqueue(body, why) {
  if (!me) return;
  writeQueue([...memQueue, { student: me.student_code, body }]);
  logEvent({ sent: [body], queued: why });
  showQueue();
}

let flushing = null;
const flush = () => (flushing ??= flushNow().finally(() => { flushing = null; }));
async function flushNow() {
  while (myQueue().length && !isOffline()) {
    const batch = myQueue().slice(0, 50);
    const result = await post(batch.map((x) => x.body));
    if (unreachable(result)) break;
    writeQueue(memQueue.filter((x) => !batch.includes(x)));
    logEvent(result);
    countFailures(result);
  }
  showQueue();
}

async function send(event, payload, eventId) {
  const body = { attempt: attempt.id, event, event_id: eventId, occurred_at: new Date().toISOString(), payload };
  if (isOffline()) return enqueue(body, "ออฟไลน์");
  if (myQueue().length) {
    enqueue(body, "รอคิวก่อนหน้า");
    return flush();
  }
  const result = await post([body]);
  if (unreachable(result)) return enqueue(body, result.answer?.reason ?? "ส่งไม่ได้");
  logEvent(result);
  countFailures(result);
}

async function finishTopic(topic, value) {
  attempt.values[topic] = value;
  await send("topic_completed", { topic, value }, `topic-${topic}`);
}

// ---------------------------------------------------------------- screens
function loginScreen(error, prevCode = "") {
  const code = h("input", { name: "student_code", required: true, autocomplete: "username", inputmode: "numeric", placeholder: "เช่น 679990101", value: prevCode });
  const pin = h("input", { name: "pin", type: "password", required: true, autocomplete: "current-password", inputmode: "numeric" });
  const form = h("form", { class: "login", onsubmit: async (e) => {
    e.preventDefault();
    const enteredCode = code.value.trim();
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ student_code: enteredCode, pin: pin.value }) });
    const data = await r.json();
    if (!data.ok) return loginScreen(data.reason, enteredCode);
    await loadMe();
    showQueue();
    flush();
    introScreen();
  } },
    h("label", {}, "รหัสนักศึกษา", code),
    h("label", {}, "PIN", pin),
    error && h("p", { class: "error", role: "alert" }, error),
    h("button", { class: "btn", type: "submit" }, "เข้าสู่ระบบด้วย CMU Account (จำลอง)"));
  show(
    h("p", { class: "step" }, "เข้าสู่ระบบ"),
    h("h1", {}, "Spot the Scam"),
    h("p", { class: "muted" }, "เกมเนื้อเรื่องฝึกรู้ทันมิจฉาชีพออนไลน์ วิชา GE-DL101 (สมมติ) · ใช้บัญชีเดียวกับ Skill Dashboard"),
    form,
    h("p", { class: "muted" }, "บัญชีทดลอง: 679990101 ถึง 679990110 · PIN 1234 (ข้อมูลสมมติ)"));
  if (error && prevCode) pin.focus();
}

function introScreen() {
  show(
    h("p", { class: "step" }, "เริ่มเรื่อง · เช้าวันจันทร์ที่หอพัก"),
    h("h1", {}, "1 วันวุ่น ๆ ของรูมเมทจอมเป๋อ"),
    h("div", { class: "intro-cast" },
      h("img", { src: ART.phoomPanic, alt: "ภูมิ รูมเมทปี 1 สีหน้าตื่นตระหนก" }),
      h("img", { src: ART.scammer, alt: "เงามิจฉาชีพ" }),
      h("img", { src: ART.officer, alt: "พี่ฟ้า เจ้าหน้าที่สายด่วน 1441" })),
    h("p", {}, "วันนี้ \"ภูมิ\" รูมเมทปี 1 ของคุณกำลังเจอมิจฉาชีพรุมทักทั้งวัน! ช่วยคุยเตือนสติและวางแผนรับมือผ่าน 3 ฉาก (ประมาณ 3 นาที) ทุกการตัดสินใจจะส่งเป็น Event JSON เข้า Skill Dashboard (ปุ่ม \"JSON ที่ส่งไป dashboard\" มุมขวาบน)"),
    h("ol", { class: "story-steps" }, LEVELS.map((l) => h("li", {}, l.name))),
    h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: start }, "เริ่มเล่น")));
}

let starting = false;
async function start() {
  if (starting) return;
  starting = true;
  setTimeout(() => { starting = false; }, 1500);
  attempt = { id: crypto.randomUUID(), values: {}, failed: 0 };
  await send("attempt_started", { device: "web" }, "start");
  smsScreen(0, {});
}

// ---------------- Scene 1: Dialogue + Phone Messages ----------------
function smsScreen(i, wrong) {
  if (i === MESSAGES.length) return webScreen(0, {});
  const m = MESSAGES[i];
  const stageSlot = h("div", { role: "status" }); // persistent live region: reactions are announced when its content changes
  const renderStage = (state) => {
    if (state === "wrong") {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-crisis", portrait: ART.phoomPanic, portraitAlt: "ภูมิสีหน้าตกใจ",
        pip: ART.scammer, pipAlt: "เงามิจฉาชีพ", pipTone: "danger",
        speaker: "ภูมิ (รูมเมท) · เกือบพลาดท่า!", speakerTone: "scammer",
        line: m.wrongReact,
      }));
    } else if (state === "right") {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-clear", portrait: ART.phoomHappy, portraitAlt: "ภูมิยิ้มโล่งใจ",
        speaker: "ภูมิ (รูมเมท) · รอดแล้ว!", speakerTone: "good",
        line: m.rightReact, why: m.why,
      }));
    } else {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-dorm", portrait: ART.phoomPanic, portraitAlt: "ภูมิถือมือถือถามด้วยความกังวล",
        speaker: "ภูมิ (รูมเมท)", speakerTone: "phoom",
        line: m.phoomPrompt,
      }));
    }
  };
  renderStage("ask");

  const next = h("button", { class: "btn", type: "button", hidden: true, onclick: async () => {
    next.disabled = true;
    if (MESSAGES[i + 1]?.topic !== m.topic) await finishTopic(m.topic, wrong[m.topic] ?? 0);
    smsScreen(i + 1, wrong);
  } }, i + 1 === MESSAGES.length ? "ไปฉากที่ 2 →" : "เหตุการณ์ถัดไป →");

  let solved = false;
  const pick = (saysScam, btn) => {
    if (solved || btn.getAttribute("aria-disabled") === "true") return;
    if (saysScam === m.scam) {
      solved = true;
      btn.classList.add("is-right");
      btn.append(h("span", { class: "choice-badge" }, icon("check"), "เตือนถูกจุด"));
      renderStage("right");
      next.hidden = false;
      next.focus();
    } else {
      wrong[m.topic] = (wrong[m.topic] ?? 0) + 1;
      btn.setAttribute("aria-disabled", "true");
      btn.classList.add("is-wrong");
      btn.append(h("span", { class: "choice-badge" }, icon("x"), "พลาดท่า"));
      renderStage("wrong");
    }
  };

  const warnBtn = h("button", { type: "button", class: "vn-choice", "data-choice": "scam", onclick: () => pick(true, warnBtn) },
    h("span", {}, `“${m.warnChoice}”`));
  const trustBtn = h("button", { type: "button", class: "vn-choice", "data-choice": "real", onclick: () => pick(false, trustBtn) },
    h("span", {}, `“${m.trustChoice}”`));

  // Alternate order slightly so the correct dialogue isn't always first
  const choiceList = i % 2 === 0 ? [warnBtn, trustBtn] : [trustBtn, warnBtn];

  show(
    sceneBar(`${LEVELS[0].name} · เหตุการณ์ ${i + 1}/${MESSAGES.length}`, 0),
    h("h1", { class: "q" }, "คุณจะพูดเตือนภูมิว่าอะไร?"),
    stageSlot,
    h("div", { class: "sms-row" }, phoneScreen(m), h("div", { class: "choices" }, ...choiceList)),
    h("div", { class: "row" }, next));
}

// P-30: Phoom's phone. The bubble pops in after a short "typing" (CSS only; off with reduced motion).
// The text is in the DOM from the start, so screen readers and the e2e script never wait for the animation.
function phoneScreen(m) {
  const isLine = m.channel.includes("LINE");
  const name = m.from.replace(/^LINE: /, "");
  return h("div", { class: `phone ${isLine ? "phone-line" : "phone-sms"}`, role: "group", "aria-label": `มือถือของภูมิ: ข้อความจาก ${m.from} (${m.channel})` },
    h("div", { class: "phone-glass" },
      h("div", { class: "phone-status", "aria-hidden": "true" },
        h("span", {}, "09:12"), h("span", { class: "phone-island" }), h("span", {}, "5G · 82%")), // after the 09:10 in message 2
      h("div", { class: "phone-head" },
        h("span", { class: "phone-avatar", "aria-hidden": "true" }, name.charAt(0)),
        h("span", { class: "phone-who" }, h("span", { class: "sender" }, m.from), h("span", { class: "channel" }, m.channel))),
      h("div", { class: "phone-chat" },
        h("div", { class: "typing", "aria-hidden": "true" }, h("span"), h("span"), h("span")),
        h("div", { class: "bubble" }, ...linkify(m.text)),
        h("div", { class: "bubble-time", "aria-hidden": "true" }, "เมื่อสักครู่")),
      h("div", { class: "phone-home", "aria-hidden": "true" })));
}

// links and LINE ids look clickable like on a real phone (they are not links, the player only reads them)
function linkify(text) {
  return text.split(/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[\w./-]*)?|@[a-z0-9-]+)/i)
    .map((part, k) => (k % 2 ? h("span", { class: "sms-link" }, part) : part));
}

// ---------------- Scene 2: Interactive Spot-the-Clue Browser ----------------
function webScreen(i, wrong) {
  if (i === WEB_ROUNDS.length) return orderScreen();
  const q = WEB_ROUNDS[i];
  wrong[q.topic] ??= 0;
  const stageSlot = h("div", { role: "status" }); // persistent live region: reactions are announced when its content changes

  const renderStage = (state, msg) => {
    if (state === "wrong") {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-crisis", portrait: ART.phoomPanic, portraitAlt: "ภูมิทำหน้างง",
        pip: ART.scammer, pipAlt: "เงามิจฉาชีพ", pipTone: "danger",
        speaker: "ภูมิ (รูมเมท) · ยังไม่ใช่จุดนี้", speakerTone: "scammer",
        line: msg,
      }));
    } else if (state === "right") {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-clear", portrait: ART.phoomHappy, portraitAlt: "ภูมิยิ้มเข้าใจ",
        speaker: "ภูมิ (รูมเมท) · จับได้แล้ว!", speakerTone: "good",
        line: q.rightReact, why: q.why,
      }));
    } else {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-web", portrait: ART.phoomPanic, portraitAlt: "ภูมิมองหน้าจอโน้ตบุ๊ก",
        speaker: "ภูมิ (รูมเมท)", speakerTone: "phoom",
        line: q.phoomPrompt,
      }));
    }
  };
  renderStage("ask");

  const next = h("button", { class: "btn", type: "button", hidden: true, onclick: async () => {
    next.disabled = true;
    await finishTopic(q.topic, wrong[q.topic]);
    webScreen(i + 1, wrong);
  } }, i + 1 === WEB_ROUNDS.length ? "ไปฉากที่ 3 →" : "ชี้จุดถัดไป →");

  let solved = false;
  const makeSpot = (spot, extraClass = "", ...inner) => {
    const btn = h("button", {
      type: "button",
      class: `clue-spot ${extraClass}`,
      "data-clue": spot.id,
      onclick: () => {
        if (solved || btn.getAttribute("aria-disabled") === "true") return;
        if (spot.answer) {
          solved = true;
          btn.classList.add("clue-right");
          renderStage("right");
          next.hidden = false;
          next.focus();
        } else {
          wrong[q.topic] += 1;
          btn.setAttribute("aria-disabled", "true");
          btn.classList.add("clue-wrong");
          renderStage("wrong", spot.wrongWhy);
        }
      },
    }, ...(inner.length ? inner : [icon(spot.icon), h("span", {}, spot.label)]));
    return btn;
  };

  const spotBy = (id) => q.spots.find((s) => s.id === id);
  const browserEl = i === 0
    ? h("section", { class: "fake-web", "aria-label": "หน้าเว็บธนาคารปลอม (คลิกเลือกจุดที่น่าสงสัย)" },
        h("div", { class: "fake-chrome" },
          h("div", { class: "win-dots", "aria-hidden": "true" }, h("span"), h("span"), h("span")),
          makeSpot(spotBy("url"), "url-spot")),
        h("div", { class: "fake-body" },
          h("div", { class: "fake-top" },
            makeSpot(spotBy("logo"), "inline-spot"),
            makeSpot(spotBy("lang"), "inline-spot")),
          h("div", { class: "countdown" }, "บัญชีของท่านจะถูกปิดใน 04:59 นาที"),
          h("div", { class: "fake-field" }, "เลขบัญชี"),
          h("div", { class: "fake-field" }, "รหัส OTP ที่ได้รับทาง SMS")),
        h("div", { class: "fake-footer" }, makeSpot(spotBy("footer"), "")))
    : h("section", { class: "fake-web", "aria-label": "หน้าเว็บธนาคารปลอม รอบที่ 2 (คลิกเลือกกลลวงอันตราย)" },
        h("div", { class: "fake-chrome" },
          h("div", { class: "win-dots", "aria-hidden": "true" }, h("span"), h("span"), h("span")),
          h("div", { class: "url-solved" }, icon("check"), "จับผิด URL แล้ว: http://ssb-bank-login.xyz/verify")),
        h("div", { class: "fake-body" },
          makeSpot(spotBy("heading"), ""),
          makeSpot(spotBy("otp"), "danger-box",
            h("span", { class: "countdown" }, icon("clock"), "บัญชีของท่านจะถูกปิดใน 04:59 นาที"),
            h("div", { class: "fake-field" }, "กรอกเลขบัญชี 10 หลัก"),
            h("div", { class: "fake-field" }, "กรอกรหัส OTP ที่ได้รับทาง SMS (ด่วน)")),
          makeSpot(spotBy("hours"), "")),
        h("div", { class: "fake-footer" }, makeSpot(spotBy("faq"), "")));

  show(
    sceneBar(`${LEVELS[1].name} · จุดที่ ${i + 1}/${WEB_ROUNDS.length}`, 1),
    h("h1", { class: "q" }, "ชี้จุดน่าสงสัยบนหน้าเว็บนี้ให้ภูมิ"),
    stageSlot,
    h("p", { class: "clue-hint" }, icon("search"), "คลิก (หรือกด Tab + Enter) ตรงบริเวณที่มีกรอบเส้นประบนหน้าเว็บจำลอง"),
    browserEl,
    h("div", { class: "row" }, next));
}

// ---------------- Scene 3: Emergency Action Board ----------------
function orderScreen() {
  const order = [...START_ORDER];
  let moves = 0;
  const stageSlot = h("div", { role: "status" }); // persistent live region: reactions are announced when its content changes
  const renderStage = (state) => {
    if (state === "wrong") {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-crisis", portrait: ART.phoomPanic, portraitAlt: "ภูมิหน้าซีด",
        pip: ART.officer, pipAlt: "พี่ฟ้า สายด่วน 1441", pipTone: "calm",
        speaker: "พี่ฟ้า · สายด่วน 1441", speakerTone: "officer",
        line: "เดี๋ยวก่อนนะ! ลำดับยังไม่ถูก ขั้นแรกสุดต้องรีบโทรหาธนาคารเพื่ออายัดบัญชีทันที ก่อนที่เงินจะถูกโอนต่อไปบัญชีม้า ลองสลับการ์ดใหม่ดู!",
      }));
    } else {
      stageSlot.replaceChildren(vnStage({
        mood: "mood-crisis", portrait: ART.officer, portraitAlt: "พี่ฟ้า เจ้าหน้าที่สายด่วน 1441",
        pip: ART.phoomPanic, pipAlt: "ภูมิลนลาน", pipTone: "danger",
        speaker: "พี่ฟ้า · สายด่วน 1441", speakerTone: "officer",
        line: "ตั้งสติก่อนนะภูมิ! ถ้าเผลอโอนเงินให้มิจฉาชีพไปแล้ว 5,000 บาท ให้ช่วยกันเรียงการ์ดแผนรับมือ 4 ขั้นด้านล่างให้ถูก ยิ่งสลับน้อยครั้งยิ่งหยุดเงินทัน!",
      }));
    }
  };
  renderStage("ask");

  const list = h("ol", { class: "order" });
  const movePill = h("span", { class: "move-pill", "aria-live": "polite" }, "ปรับแผนแล้ว 0 ครั้ง");

  const move = (pos, dir) => {
    const to = pos + dir;
    if (to < 0 || to >= order.length) return;
    [order[pos], order[to]] = [order[to], order[pos]];
    moves += 1;
    movePill.textContent = `ปรับแผนแล้ว ${moves} ครั้ง`;
    render(to, dir);
  };

  const render = (focusPos, dir) => {
    list.replaceChildren(...order.map((stepIdx, pos) => {
      const s = STEPS[stepIdx];
      return h("li", {},
        h("span", { class: "num", "aria-hidden": "true" }, pos + 1),
        h("span", { class: "step-ico" }, icon(s.icon)),
        h("div", { class: "card-copy" },
          h("span", { class: "text" }, s.text),
          h("span", { class: "sub" }, s.sub)),
        h("div", { class: "arrows" },
          h("button", { type: "button", "aria-label": `เลื่อนขึ้น: ${s.text}`, onclick: () => move(pos, -1), disabled: pos === 0 }, "↑"),
          h("button", { type: "button", "aria-label": `เลื่อนลง: ${s.text}`, onclick: () => move(pos, 1), disabled: pos === order.length - 1 }, "↓")));
    }));
    if (focusPos == null) return;
    const arrows = [...list.children[focusPos].querySelectorAll("button")];
    (dir < 0 ? arrows : arrows.reverse()).find((b) => !b.disabled)?.focus();
  };

  const check = h("button", { class: "btn", type: "button", onclick: async () => {
    if (order.every((s, k) => s === k)) {
      check.disabled = true;
      await finishTopic("respond_order", moves);
      await send("attempt_completed", {}, "end");
      resultScreen();
    } else {
      renderStage("wrong");
    }
  } }, "ยืนยันแผนรับมือ");

  render();
  show(
    sceneBar(`${LEVELS[2].name} · ขั้นสุดท้าย`, 2),
    h("h1", { class: "q" }, "จัดลำดับแผนรับมือฉุกเฉิน 4 ขั้น"),
    stageSlot,
    h("div", { class: "row", style: "margin-top:0" },
      h("span", { class: "muted", style: "font-size:14px" }, "ใช้ปุ่ม ↑ ↓ จัดลำดับ (ยิ่งเลื่อนน้อยครั้ง คะแนนยิ่งสูง)"),
      movePill),
    list,
    h("div", { class: "row" }, check));
}

// ---------------- Result / Epilogue Screen ----------------
function resultNote() {
  if (!attempt) return "";
  const waiting = myQueue().filter((x) => x.body.attempt === attempt.id).length;
  if (waiting) return h("p", { class: "wait" }, `ยังไม่ได้ส่ง ${waiting} รายการเพราะออฟไลน์ เกมเก็บไว้ในเครื่องและจะส่งให้เองเมื่อกลับมาออนไลน์`);
  if (attempt.failed) return h("p", { class: "error" }, `ส่งข้อมูลไม่สำเร็จ ${attempt.failed} รายการ กดปุ่ม "JSON ที่ส่งไป dashboard" มุมขวาบนเพื่อดูเหตุผล · dashboard อาจยังไม่มีผลรอบนี้`);
  return h("p", { class: "muted" }, "ผลรอบนี้ถูกส่งเข้า dashboard แล้ว");
}

function resultScreen() {
  const levelScores = LEVELS.map((l) => mean(l.topics.map((t) => score(t, attempt.values[t] ?? RANGES[t][1]))));
  const total = Math.round(mean(Object.keys(RANGES).map((t) => score(t, attempt.values[t] ?? RANGES[t][1]))));
  show(
    h("p", { class: "step" }, "จบเรื่อง · ภารกิจสำเร็จ"),
    h("h1", {}, `คะแนนรวม ${total}`),
    h("p", { class: "stars", role: "img", "aria-label": `${stars(total)} จาก 3 ดาว` }, starText(stars(total))),
    h("p", { class: "muted score-note" }, "คะแนนนี้คำนวณเบื้องต้นจากเกณฑ์ตั้งต้นของเกม คะแนนและทักษะตามเกณฑ์ล่าสุดของอาจารย์ดูใน dashboard"),
    vnStage({
      mood: "mood-clear", portrait: ART.phoomHappy, portraitAlt: "ภูมิยิ้มดีใจ",
      pip: ART.officer, pipAlt: "พี่ฟ้า สายด่วน 1441", pipTone: "calm",
      speaker: "ภูมิ & พี่ฟ้า", speakerTone: "good",
      line: "รอดแล้ว! ขอบคุณมากนะที่ช่วยดึงสติและวางแผนรับมือทันเวลา คราวหน้าเราจะเช็กให้ชัวร์ก่อนกดลิงก์ทุกครั้งเลย!",
    }),
    h("table", { class: "result-table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "ฉาก"), h("th", { scope: "col" }, "คะแนน"), h("th", { scope: "col" }, "ดาว"))),
      h("tbody", {}, LEVELS.map((l, k) => h("tr", {},
        h("td", {}, l.name), h("td", {}, Math.round(levelScores[k])),
        h("td", {}, h("span", { class: "stars", style: "font-size:18px;margin:0", role: "img", "aria-label": `${stars(levelScores[k])} จาก 3 ดาว` }, starText(stars(levelScores[k])))))))),
    h("div", { id: "result-note", "aria-live": "polite" }, resultNote()),
    h("div", { class: "row" },
      h("a", { class: "btn", href: `${me.dashboard}/?next=${encodeURIComponent("/me?game=spot_the_scam")}`, target: "_blank", rel: "noopener" }, "ดูผลของฉันใน dashboard"),
      h("button", { class: "btn secondary", type: "button", onclick: introScreen }, "เล่นอีกรอบ")));
}

// ---------------------------------------------------------------- start
async function loadMe() {
  const r = await fetch("/api/me");
  me = r.ok ? await r.json() : null;
  $("who").hidden = !me;
  $("who-code").textContent = me ? `ผู้เล่น ${me.student_code}` : "";
}

$("logout").addEventListener("click", async () => {
  // try to send anything still waiting first; what cannot go out stays stored for this student only
  await flush();
  const waiting = myQueue().length;
  const who = me?.student_code;
  await fetch("/api/logout", { method: "POST" });
  me = null;
  $("who").hidden = true;
  showQueue();
  loginScreen();
  if (waiting) $("screen").prepend(h("p", { class: "wait", role: "status" },
    `ยังมี ${waiting} รายการของ ${who} ที่ส่งไม่ได้ เก็บไว้ในเครื่องนี้ และจะส่งให้เองเมื่อ ${who} เข้าสู่ระบบอีกครั้ง`));
});
async function loadConfig() {
  try {
    const r = await fetch("/api/config");
    if (!r.ok) return;
    const d = await r.json();
    $("key-summary").textContent = `ตั้งค่า API key ของ server เกม (เดโม · ${d.api_key_hint ? `••••${d.api_key_hint}` : "ยังไม่มี"})`;
  } catch { /* ignore when server is restarting */ }
}

$("key-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("api-key-input");
  const status = $("key-status");
  const btn = e.currentTarget.querySelector('button[type="submit"]');
  const key = input.value.trim();
  status.className = "key-status";
  status.textContent = "";
  if (btn) btn.disabled = true;
  try {
    const r = await fetch("/api/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: key }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) {
      status.className = "key-status key-err";
      status.textContent = d.reason || "เปลี่ยน API key ไม่สำเร็จ";
      return;
    }
    input.value = "";
    $("key-summary").textContent = `ตั้งค่า API key ของ server เกม (เดโม · ••••${d.api_key_hint})`;
    status.className = "key-status key-ok";
    status.textContent = `อัปเดต API key แล้ว (••••${d.api_key_hint}) · จะใช้ส่งข้อมูลรอบถัดไป`;
    if (flushing) flushing.then(() => flush());
    else flush();
  } catch {
    status.className = "key-status key-err";
    status.textContent = "ติดต่อ server ของเกมไม่ได้";
  } finally {
    if (btn) btn.disabled = false;
  }
});

$("log").replaceChildren(h("li", { class: "empty" }, "ยังไม่มีข้อมูลที่ส่ง เริ่มเล่นเพื่อดู JSON"));
$("devtools-toggle").addEventListener("click", () => setDrawer($("json-panel").hidden));
setDrawer(new URLSearchParams(location.search).has("devtools"));
$("offline").addEventListener("change", (e) => { simOffline = e.target.checked; flush(); });
addEventListener("online", flush);
setInterval(flush, 15000);
(async () => {
  await Promise.all([loadMe(), loadConfig()]);
  if (!me) return loginScreen();
  showQueue();
  flush();
  introScreen();
})();
