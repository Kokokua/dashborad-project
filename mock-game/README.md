# Spot the Scam (เกม mock สาธิต)

เกมสั้น 3 ด่าน ฝึกรู้ทันมิจฉาชีพออนไลน์ จำลองว่าใช้ในวิชา GE-DL101 ความฉลาดรู้ทางดิจิทัล (สมมติ)
ทำขึ้นเพื่อ **สาธิตว่าเกมใด ๆ ต่อกับ Skill Dashboard ได้อย่างไร** (D-25, D-27, D-29) ข้อมูลทั้งหมดเป็นข้อมูลสมมติ

## ทำอะไรเหมือนเกมจริง

| ส่วน | ไฟล์ | ทำอะไร |
|---|---|---|
| หน้าเกม | `public/index.html`, `game.js`, `style.css` | login ด้วย CMU Account (จำลอง), 3 ด่าน, หน้าสรุปผล, แผง "JSON ที่เกมส่งไป dashboard" |
| server ของเกม | `server.mjs` (Node ไม่มี dependency) | รู้ว่าใคร login อยู่ · **เก็บ API key ไว้ฝั่ง server** · ส่งต่อ event ไป `POST /api/v1/events` ของ dashboard |

- server ใส่ `participant.student_code` จาก session เอง เบราว์เซอร์จึงส่งผลแทนคนอื่นไม่ได้
- ทุก event มี `event_id` (`start`, `topic-<รหัสหัวข้อ>`, `end`) ส่งซ้ำได้โดย dashboard ไม่บันทึกซ้ำ
- **เน็ตหลุด:** event ที่ส่งไม่ได้รอในคิวของเครื่อง (localStorage แยกตามผู้เล่น) แล้วส่งทีละไม่เกิน 50 รายการตามลำดับเมื่อกลับมาออนไลน์ หรือทุก 15 วินาที · เก็บไว้ต่อเมื่อ server ของเกมหรือ dashboard ตอบ 401/5xx · event ที่ dashboard ปฏิเสธเพราะข้อมูลผิดจะไม่เก็บไว้ส่งซ้ำ (ดูเหตุผลในลิ้นชัก JSON จากปุ่มมุมขวาบนหรือ `?devtools=1`) · สวิตช์ "จำลองเน็ตหลุด" ในลิ้นชัก JSON ใช้สาธิต
- รหัสหัวข้อและช่วงคะแนนตรงกับเกณฑ์ใน `../docs/spot-the-scam.json`

| ด่าน | หัวข้อ (topic) | นับแบบ |
|---|---|---|
| 1 มือถือของภูมิ: SMS และแชตหลอก (6 เหตุการณ์) | `sms_bank`, `sms_parcel`, `sms_invest` | เตือนผิดกี่ครั้ง (0–2) |
| 2 หน้าเว็บธนาคารปลอม (คลิกชี้จุดน่าสงสัย 2 รอบ) | `web_url`, `web_redflag` | ชี้ผิดกี่ครั้ง (0–3) |
| 3 พี่ฟ้า 1441: วางแผนรับมือฉุกเฉิน (เรียงการ์ด 4 ขั้น) | `respond_order` | เลื่อนกี่ครั้ง (3–10) |

## วิธีเปิด

```bash
pnpm build      # ครั้งแรกครั้งเดียว (ของ dashboard)
pnpm demo       # dashboard http://localhost:3000 + เกม http://localhost:3001
```

บัญชีทดลอง: `679990101` ถึง `679990110` · PIN `1234` · เกมรับเฉพาะรหัสนักศึกษา (dashboard รับอีเมล CMU ได้ด้วย) · ต้องใช้ Node 22.9 ขึ้นไป
รหัสนักศึกษาในวิชา GE-DL101 (`679990111`–`679990140`) ก็เล่นได้ · รหัสที่ไม่มีใน dashboard จะถูกปฏิเสธ และลิ้นชัก JSON (ปุ่มมุมขวาบนหรือ `?devtools=1`) บอกเหตุผล
ช่วงคะแนนในหน้าสรุปผลของเกม (`RANGES` ใน `game.js`) เขียนไว้ตรงกับเกณฑ์ตั้งต้น ถ้าแก้เกณฑ์ Spot the Scam ใน dashboard คะแนนท้ายเกมจะไม่ตรงกับ dashboard
ทั้งสองแอปเปิดเฉพาะบนเครื่องนี้ (127.0.0.1) ตาม D-35

ตั้งค่าได้ใน `.env.local` ที่ root (ใช้ร่วมกับ dashboard เช่น `DEMO_PIN`) หรือ `mock-game/.env.local` (ไม่ต้องมีก็ได้):

| ตัวแปร | ค่าเริ่มต้น |
|---|---|
| `GAME_PORT` | `3001` |
| `DASHBOARD_URL` | `http://localhost:3000` |
| `GAME_API_KEY` | `demo-spot-the-scam-key-0001` (key สมมติที่ dashboard สร้างไว้ตอน seed ใช้ได้เฉพาะตอนเปิด dashboard ด้วย `pnpm demo` หรือ `pnpm dev`) |
| `DEMO_PIN` | `1234` |

## ทดสอบอัตโนมัติ

```bash
pnpm play:game                          # เล่นครบ 1 รอบใน Edge แล้วตรวจว่า event ทั้ง 8 ถูกรับ
pnpm play:game --shots docs/demo/shots  # เก็บภาพทุกหน้าจอ
pnpm play:game --offline --student 679990107  # เล่นแบบเน็ตหลุด → กลับมาออนไลน์ → ส่งซ้ำ แล้วตรวจว่า dashboard มีรอบเดียว
pnpm play:game --video docs/demo --slow 650 --student 679990104   # วิดีโอ mp4 ~77 วินาที (เกม → dashboard → หน้าที่มา) + docs/demo/narration.md บทพากย์ตามวินาที · ต้องมี ffmpeg ใน PATH
```
