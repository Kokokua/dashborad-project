# Event API spec v0.1 (ข้อเสนอสำหรับทีมเกม)

เอกสารนี้กำหนดรูปแบบข้อมูลที่เกมส่งเข้าระบบ Skill Dashboard ทุกเกมใช้รูปแบบเดียวกัน
ส่วนที่ต่างกันระหว่างเกมอยู่ใน `payload` เท่านั้น
เกมออกแบบหน้าจอ วิธีเล่น และหน้าสรุปผลเองได้ทั้งหมด dashboard ไม่บังคับรูปแบบเกม ขอแค่ส่ง event ตามเอกสารนี้

> สถานะ: **ข้อเสนอ** ทีมเกมยังไม่ได้ตอบรับ ใน prototype มีสคริปต์ `pnpm simulate` จำลองการส่งแทนเกม

## Endpoint

```
POST /api/v1/events
Content-Type: application/json
x-api-key: <API key ของเกม>
```

- ส่งได้ทีละ 1 event หรือเป็น array สูงสุด 500 event ต่อครั้ง และ body ไม่เกิน 512 KB
- ระบบตรวจ API key ก่อนอ่าน body: key ผิดตอบ 401 ทันที
- ระบบประมวลผลตามลำดับใน array
- API key ออกให้แต่ละเกมโดย admin ของ DITC ระบบเก็บไว้แค่ค่า hash (sha256)
- **prototype ใช้ key `demo-anest-sim-key-0001`** (ใช้ได้เฉพาะตอนเปิดด้วย `pnpm demo` หรือ `pnpm dev`) ห้ามใช้ key นี้ในระบบจริง
- **เกมบนมือถือหรือเครื่องผู้เล่นที่ไม่มี server ของตัวเอง:** อย่าใส่ key ในแอป เพราะแกะออกมาได้ ให้ทำ server เล็ก ๆ รับผลจากแอปแล้วส่งต่อ (ตัวอย่างใน `mock-game/server.mjs`) หรือให้เกมออกไฟล์ CSV แล้วผู้สอนนำเข้าในหน้าเว็บ
- API ไม่ส่งคะแนนกลับ ตรวจว่ารอบเข้าแล้วได้ที่หน้าเจ้าหน้าที่: การ์ดของเกม → "ดูรอบล่าสุด" หรือให้เจ้าหน้าที่ดูใน log

## รูปแบบ event

| field | ชนิด | ความหมาย |
|---|---|---|
| `participant.student_code` | string | รหัสนักศึกษา ระบบใช้หา pseudonym แล้วทิ้ง ไม่เก็บรหัสนี้คู่กับข้อมูลการเล่น |
| `activity` | string | รหัสกิจกรรมหรือเคสในเกม เช่น `anest_sim:case1` |
| `attempt` | UUID | รหัสการเล่นหนึ่งรอบ เกมสร้างเองตอนเริ่มเล่น และใช้ค่าเดิมทุก event ในรอบนั้น |
| `event` | enum | `attempt_started` / `topic_completed` / `attempt_completed` |
| `event_id` | string (**บังคับ**, ยาวไม่เกิน 100 ตัวอักษร) | รหัสของ event นี้ที่เกมสร้างเอง ไม่ซ้ำกันภายในรอบเดียว เช่น `start`, `topic-<code>`, `end` · ถ้าเกมส่งซ้ำ (เช่นเน็ตหลุดแล้ว retry) ด้วย `event_id` เดิมใน attempt เดิม ระบบจะตอบรับแต่ไม่บันทึกซ้ำ |
| `occurred_at` | ISO 8601 พร้อม timezone | เวลาที่เกิดในเกม เช่น `2026-12-11T09:15:00+07:00` · ส่งย้อนหลังได้ แต่ห้ามเกินเวลาปัจจุบันไปมากกว่า 1 วัน (กันนาฬิกาเครื่องผิดหรือข้อมูลปลอม) |
| `payload` | object | ข้อมูลเฉพาะของ event (ดูด้านล่าง) |

### ชนิด event

| event | เมื่อไร | payload |
|---|---|---|
| `attempt_started` | เริ่มเล่นรอบใหม่ | `{}` |
| `topic_completed` | จบหัวข้อย่อยหนึ่งหัวข้อ | `{ "topic": "<code>", "value": <จำนวน> }` |
| `attempt_completed` | จบรอบ | `{}` หรือ `{ "duration_sec": 1820 }` |

ระบบเก็บเฉพาะ field ในตารางนี้ field อื่นใน `payload` รับได้แต่ไม่ถูกบันทึก **อย่าใส่ชื่อ รหัสนักศึกษา หรืออีเมล** ใน `payload`, `event_id` หรือ `activity`

`value` ของ `topic_completed` คือ:
- หัวข้อที่นับแบบ **retry**: จำนวนครั้งที่ผู้เล่นตอบผิดก่อนจะผ่าน (ไม่นับครั้งที่ถูก)
- หัวข้อที่นับแบบ **move**: จำนวนครั้งที่ผู้เล่นย้ายหรือจัดเรียง (เช่น WHO checklist)
- ต้องเป็นตัวเลข JSON ตั้งแต่ 0 ขึ้นไป (`2` ได้, `"2"`, `true`, `null` ถูกปฏิเสธ) และ `topic` ต้องเป็นข้อความ
- **ส่งค่าจริงที่นับได้เสมอ** `min` กับ `max` ในตารางหัวข้อเป็นเกณฑ์คิดคะแนน ไม่ใช่ขอบเขตที่ห้ามเกิน: ค่าไม่เกิน `min` ได้ 100, ค่าตั้งแต่ `max` ขึ้นไปได้ 0, ระหว่างนั้นลดตามสัดส่วน · ค่าที่เกิน `max` รับไว้และตอบ `"warning"` มาด้วย ถ้าเจอทุกครั้ง แปลว่าเกมอาจส่งคะแนนแทนจำนวนครั้ง

ถ้าหัวข้อเดียวกันถูกส่งซ้ำในรอบเดียว (คนละ `event_id`) ระบบใช้ค่าล่าสุด
ถ้าส่ง event เดิมซ้ำด้วย `event_id` เดิม รายการนั้นใน `results` จะเป็น `{ "ok": true, "duplicate": true }` และไม่บันทึกซ้ำ จึง retry ได้อย่างปลอดภัย
ระบบคำนวณคะแนนเมื่อได้รับ `attempt_completed` รอบที่ยังไม่จบไม่มีคะแนนและไม่แสดงใน dashboard · หัวข้อย่อยที่ไม่ได้ส่งในรอบนั้นนับเป็น 0 (ถ้าไม่ได้ส่งเลยสักหัวข้อ รอบนั้นไม่มีคะแนน)
เกมที่ให้ผู้เล่นออกกลางคันแล้วกลับมาเล่นต่อได้ ให้ส่ง event ต่อด้วย `attempt` id เดิม รอบนั้นจะได้คะแนนเมื่อส่ง `attempt_completed`
`attempt` id ที่เป็นของเกมอื่นถูกปฏิเสธ · ควรส่ง `attempt_completed` เป็นตัวสุดท้าย แต่ถ้ามี event มาถึงช้าเพราะเน็ตหลุด ระบบยังรับและคิดคะแนนรอบนั้นใหม่ ตราบใดที่ `occurred_at` ไม่เกินเวลาจบรอบ ผลจึงเหมือนส่งมาเรียงลำดับ · event ที่เกิดหลังเวลาจบรอบถูกปฏิเสธ

### ตัวอย่าง

```json
[
  { "participant": { "student_code": "679990007" }, "activity": "anest_sim:case1",
    "attempt": "3f6c1f0e-8a8b-4d7b-9d0a-2b1d7c5e9a11", "event": "attempt_started", "event_id": "start",
    "occurred_at": "2026-12-11T09:00:00+07:00", "payload": {} },
  { "participant": { "student_code": "679990007" }, "activity": "anest_sim:case1",
    "attempt": "3f6c1f0e-8a8b-4d7b-9d0a-2b1d7c5e9a11", "event": "topic_completed", "event_id": "topic-ht_personal",
    "occurred_at": "2026-12-11T09:03:10+07:00", "payload": { "topic": "ht_personal", "value": 2 } },
  { "participant": { "student_code": "679990007" }, "activity": "anest_sim:case1",
    "attempt": "3f6c1f0e-8a8b-4d7b-9d0a-2b1d7c5e9a11", "event": "attempt_completed", "event_id": "end",
    "occurred_at": "2026-12-11T09:31:40+07:00", "payload": { "duration_sec": 1900 } }
]
```

## Response

| HTTP | ความหมาย |
|---|---|
| 200 | รับครบทุก event |
| 207 | รับบางส่วน ดู `results[i].reason` ของ event ที่ถูกปฏิเสธ |
| 400 | body ไม่ใช่ JSON หรือจำนวน event เกินกำหนด |
| 401 | API key ไม่ถูกต้อง หรือเกมยังไม่เปิดใช้งาน |
| 413 | body ใหญ่เกิน 512 KB |
| 422 | ปฏิเสธทุก event |
| 429 | ส่งเกิน 600 ครั้งหรือ 3,000 event ต่อนาทีต่อ 1 key · เก็บ event ไว้ แล้วส่งใหม่หลังรอตามจำนวนวินาทีใน header `retry-after` |
| 500 | ข้อผิดพลาดภายใน ส่งชุดเดิมซ้ำได้ (event ที่บันทึกแล้วตอบเป็น duplicate) |

```json
{ "accepted": 2, "rejected": 1,
  "results": [ { "ok": true }, { "ok": true },
               { "ok": false, "reason": "ไม่พบหัวข้อ \"x\" (ต้องเป็นหัวข้อย่อยที่มีเกณฑ์)" } ] }
```

event ที่ถูกปฏิเสธจะแสดงในหน้า Monitoring ของ admin พร้อมเหตุผล log นี้ไม่เก็บรหัสนักศึกษา

## รหัสหัวข้อของ Anest Sim (topic code)

| phase | code | หัวข้อ | นับ | min | max |
|---|---|---|---|---|---|
| Preanesthetic evaluation | `ht_personal` | History taking · ประวัติส่วนตัว | retry | 1 | 4 |
| | `ht_meds` | History taking · ยาที่ใช้ปัจจุบัน | retry | 1 | 4 |
| | `ht_general` | History taking · สุขภาพและลักษณะทั่วไป | retry | 1 | 4 |
| | `pe_physical` | ตรวจร่างกาย · Physical examination | retry | 0 | 1 |
| | `pe_lab` | ตรวจร่างกาย · Lab and investigation | retry | 0 | 1 |
| | `pe_airway` | ตรวจร่างกาย · Airway evaluation | retry | 0 | 5 |
| | `pre_summary` | Preanesthetic evaluation summary | retry | 0 | 4 |
| | `anxiolytic` | Anxiolytic prescription | retry | 1 | 4 |
| | `consent` | Information consent | move | 1 | 6 |
| | `npo` | NPO time | retry | 0 | 3 |
| Preoperative | `who_checklist` | WHO Surgical safety checklist | move | 3 | 12 |
| | `monitor_preop` | Monitoring for preoperative | retry | 0 | 4 |
| | `airway_equipment` | Intubation · Airway equipment | retry | 0 | 3 |
| | `laryngoscope_blade` | Intubation · Laryngoscopic blade | retry | 0 | 3 |
| | `induction_agent` | Induction · Anesthetic for induction | retry | 0 | 4 |
| | `muscle_relaxant` | Induction · Muscle relaxant | retry | 0 | 4 |
| | `volatile` | Volatile anesthetic | retry | 0 | 4 |
| | `fluid_periop` | Perioperative fluid management | retry | 0 | 4 |
| Perioperative | `event1_dx`, `event2_dx`, `event3_dx` | (3 หัวข้อแยกกัน) Intraoperative event 1–3 · Provisional diagnosis | retry | 0 | 4 |
| | `event1_mx`, `event2_mx`, `event3_mx` | Intraoperative event 1–3 · Proper management | retry | 0 | 4 |
| | `reversal` | Reversal agent | retry | 0 | 3 |
| Postoperative | `monitor_postop` | Monitoring for postoperative | retry | 0 | 3 |
| | `o2_postop` | Postoperative oxygen supplementation | retry | 0 | 3 |
| | `fluid_postop` | Postoperative fluid management | retry | 0 | 4 |
| | `pacu_admit_order` | PACU admission · จัดเรียง Recovery score | move | 8 | 15 |
| | `pacu_admit_assess` | PACU admission · คำนวณคะแนน และตัดสินว่าย้ายออกได้ไหม (นับครั้งที่ผิดรวมกัน 1 ค่า) | retry | 0 | 4 |
| | `pacu_discharge` | PACU discharge · คำนวณคะแนน และตัดสินว่าย้ายออกได้ไหม (นับครั้งที่ผิดรวมกัน 1 ค่า) | retry | 0 | 4 |
| | `analgesic` | Postoperative care · Analgesic | retry | 0 | 3 |
| | `antiemetic` | Postoperative care · Antiemetic | retry | 0 | 3 |
| | `antidote` | Postoperative care · Antidote | retry | 0 | 1 |

ค่า min/max มาจาก `Anest score.xlsx` และอาจารย์แก้ได้ในหน้า "เกณฑ์และ mapping ทักษะ" โดยไม่ต้องแก้เกม

## คำถามสำหรับทีมเกม

1. เกมเก็บจำนวนครั้งที่ผิดและจำนวนครั้งที่ย้ายต่อหัวข้อไว้อยู่แล้วหรือไม่
2. เกมรู้รหัสนักศึกษาจากไหน (login ในเกม, กรอกเอง หรือ QR) และใช้ CMU Account ได้หรือไม่
3. ถ้าเล่นตอนออฟไลน์ เกมเก็บ event ไว้ส่งทีหลังได้หรือไม่ (ระบบรับ event ย้อนหลังได้ เพราะใช้ `occurred_at` ของเกม)
4. Intraoperative event 1–3 สุ่มเหตุการณ์ต่างกันในแต่ละรอบหรือไม่ ถ้าใช่ บอกเราก่อน เราจะเพิ่ม field ให้ เพราะตอนนี้ระบบเก็บเฉพาะ `topic`, `value` และ `duration_sec`
