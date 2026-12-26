# Skill Dashboard — prototype v0.1

Dashboard วิเคราะห์ทักษะผู้เรียนจากเกมจำลองทางการแพทย์ (DITC × คณะแพทยศาสตร์)
เวอร์ชันนี้รองรับเกม **Anest Sim** และเกมตัวอย่าง **Spot the Scam** (`mock-game/`) และเพิ่มเกมอื่นได้โดยไม่ต้องแก้โค้ด
**ทุกคนและทุกคะแนนในระบบเป็นข้อมูลสมมติ**

## วิธีทำงาน (AI-native SDLC)

ทุกขั้นมีไฟล์ markdown ใน git และคนเป็นผู้อนุมัติแต่ละขั้น:

| ขั้น | ไฟล์ |
|---|---|
| วางแผน: ทำไม เพื่อใคร ตัดสินใจอะไรแล้ว | [`docs/intent.md`](docs/intent.md) |
| ออกแบบ: requirement R-xx และวิธีตรวจ | [`docs/spec.md`](docs/spec.md) |
| เขียนโค้ด: งาน P-xx ที่จะทำต่อ | [`docs/plan.md`](docs/plan.md) |
| กติกาสำหรับ Claude และเพื่อนร่วมทีม | [`CLAUDE.md`](CLAUDE.md) |

## เริ่มใช้งาน

ต้องมี Node.js 22.9 ขึ้นไป (`pnpm game` และ `pnpm demo` ใช้ `--env-file-if-exists`) และ pnpm

```bash
pnpm install
pnpm dev            # http://localhost:3000  (โหมดพัฒนา)
# หรือ
pnpm build && pnpm start   # โหมด production เร็วกว่าตอนเดโม
```

ครั้งแรกที่เปิดหน้าเว็บ ระบบสร้างฐานข้อมูลในหน่วยความจำและข้อมูลสมมติ ใช้เวลาประมาณ 5–10 วินาที
ปิดเซิร์ฟเวอร์แล้วข้อมูลจะกลับเป็นค่าเริ่มต้น

## บัญชีเดโม

**เข้าสู่ระบบด้วย CMU Account (จำลอง)** ที่หน้าแรก: รหัสนักศึกษาหรืออีเมล CMU สมมติ + PIN `1234` (เปลี่ยนได้ด้วย `DEMO_PIN` ใน `.env.local`)
บัญชีสำหรับผู้ฟังทดลองเล่นเกม Spot the Scam: `679990101` ถึง `679990110`

หรือเลือกบทบาทจากทางลัดในหน้าแรก หรือใช้ลิงก์ตรง:

| บทบาท | ลิงก์ |
|---|---|
| ผู้เรียน 679990003 (Anest Sim) | `/demo-login?user=6` |
| ผู้สอน อาจารย์ ก. (Anest Sim sec 1–2 + Spot the Scam ทุก section, แก้เกณฑ์ได้) | `/demo-login?user=2` |
| ผู้สอน อาจารย์ ข. (sec 2, ดูเกณฑ์อย่างเดียว) | `/demo-login?user=3` |
| ผู้ดูแลระบบ DITC | `/demo-login?user=1` |

## เกม mock Spot the Scam (นำเสนอ 22 ธ.ค.)

```bash
pnpm build   # ครั้งแรก
pnpm demo    # dashboard http://localhost:3000 + เกม http://localhost:3001
```

เล่นเกมด้วยบัญชี `679990101`–`679990110` (PIN `1234`) เปิดลิ้นชัก JSON ด้านขวาได้จากปุ่มมุมขวาบนหรือ `?devtools=1` เพื่อดู JSON ที่ส่งเข้า dashboard
จบเกมแล้วกด "ดูผลของฉันใน dashboard" · รายละเอียดใน [`mock-game/README.md`](mock-game/README.md)
ทดสอบอัตโนมัติ: `pnpm play:game` (เล่นครบ 1 รอบใน Edge แล้วตรวจว่า event ถูกรับครบ, `--offline` ทดสอบเน็ตหลุด) · `pnpm smoke` ตรวจผ่าน HTTP 45 กรณี (หน้าแต่ละบทบาท, login, Event API, สิทธิ์หน้า trace, CSV, นักศึกษาหลายเกม)
วิดีโอเดโม: `pnpm play:game --video docs/demo --slow 650 --student 679990104` (ต้องมี ffmpeg) ได้ mp4 + `docs/demo/narration.md` บทพากย์ตามวินาที

## จำลองเกมส่งข้อมูล (สำหรับเดโมสด)

```bash
pnpm simulate --student 679990007 --skill 0.9   # เปิดเซิร์ฟเวอร์ไว้ก่อน
```

นักศึกษา 679990007 ยังไม่เคยเล่น หลังรันคำสั่ง ให้รีเฟรชหน้า `/demo-login?user=10` จะเห็นผลทันที
ถ้าเซิร์ฟเวอร์ไม่ได้อยู่ที่พอร์ต 3000 ให้เติม `--url http://localhost:3100`

## ตรวจสอบ

```bash
pnpm test         # สูตรคะแนนเทียบตัวอย่างใน Anest score.xlsx
pnpm check:seed   # สร้างฐานข้อมูล + ตรวจว่าไม่มีรหัสนักศึกษาใน event, event ที่ถูกปฏิเสธไม่ค้าง, แก้เกณฑ์แล้วคะแนนเปลี่ยน,
                  # เกณฑ์ Excel ครบ, และเพิ่มเกมใหม่จาก docs/framework-template.json ได้
pnpm lint
pnpm smoke --url http://localhost:3100   # server ที่เปิดอยู่: หน้าแต่ละบทบาท, login, Event API, สิทธิ์หน้า trace, CSV, นักศึกษาหลายเกม (45 กรณี)
pnpm play:game --game http://localhost:3101 [--offline]   # เล่นเกมครบรอบใน Edge แล้วตรวจว่า dashboard รับครบ
```

## โครงสร้าง

| path | หน้าที่ |
|---|---|
| `supabase/migrations/0001_schema.sql` | schema กลาง (ใช้กับ Supabase/Postgres ได้ตรง ๆ) |
| `supabase/migrations/0003_competency_per_game.sql` | ทักษะแยกตามเกม (แต่ละเกมมีชุดทักษะของตัวเอง) |
| `supabase/migrations/0002_rls.sql` | Row Level Security สำหรับ Supabase (prototype ตรวจสิทธิ์ในโค้ดแทน) |
| `src/lib/scoring.ts` | สูตรคะแนน (pure function + test) |
| `src/lib/framework-anest.ts` | เกณฑ์ Anest Sim จาก Excel และ mapping หัวข้อ → ทักษะ 7 ด้าน |
| `src/lib/ingest.ts` | รับ event → แปลงเป็นรหัสแฝง → เก็บ → คิดคะแนน |
| `src/lib/seed.ts` | ข้อมูลสมมติ Anest Sim 48 คน ส่งผ่าน ingest เดียวกับเกมจริง |
| `src/lib/seed-scam.ts` + `docs/spot-the-scam.json` | เกม mock Spot the Scam: เกณฑ์ 3 ด่าน 3 ทักษะ, วิชา GE 2 section 30 คน, บัญชีผู้ฟัง 679990101–110 |
| `src/app/api/v1/events` | Event API สำหรับทีมเกม (`docs/event-api-spec.md`) |
| `src/app/me`, `instructor`, `admin` | หน้าผู้เรียน ผู้สอน ผู้ดูแลระบบ |
| `src/app/attempts/[id]` | หน้าที่มาของคะแนนรายรอบ: JSON → คะแนนหัวข้อ → ทักษะ |
| `mock-game/` | เกม Spot the Scam (server ของเกม + หน้าเกม, คิวออฟไลน์) |
| `scripts/` | `demo.mjs` (เปิด 2 แอป), `play-game.mts` (e2e + วิดีโอ), `smoke.mts`, `screenshots.mts`, `simulate.mts`, `check-seed.mts` |
| `docs/` | เอกสารออกแบบ, ER, wireframe, screenshot · นำเสนอ 22 ธ.ค.: `skill-dashboard-22dec.pptx`, `demo-script.md`, `demo/` (วิดีโอ + บทพากย์), `game-integration-standard.md` |

## เพิ่มเกมใหม่

ไม่ต้องแก้โค้ด: เขียนเกณฑ์ของเกมเป็น JSON ตามตัวอย่าง `docs/framework-template.json`
(phase → หัวข้อ/หัวข้อย่อย → metric, min, max · `competencies` ทักษะของเกมนั้น · mapping หัวข้อ → รหัสทักษะ)
แล้ววางในหน้า Monitoring ของ admin หัวข้อ "เพิ่มเกมใหม่จาก template" ระบบตรวจทั้งไฟล์ก่อนบันทึก
เกณฑ์ของ Anest Sim ก็ถูกนำเข้าผ่านฟังก์ชันเดียวกันนี้ (`src/lib/import-framework.ts`)

## ย้ายไป Supabase (S1)

1. สร้าง project แล้วรัน `0001_schema.sql`, `0003_competency_per_game.sql` และ `0002_rls.sql` ตามลำดับ
2. เปลี่ยน `src/lib/db.ts` ให้ใช้ connection string ของ Supabase แทน PGlite (ฟังก์ชัน `rows`/`one` ใช้เหมือนเดิม)
3. นำเข้าเกณฑ์ด้วย `seedFramework` อย่างเดียว ไม่ต้องใช้ข้อมูลสมมติ
4. เปลี่ยน demo login เป็น CMU Account ผ่าน Supabase Auth
