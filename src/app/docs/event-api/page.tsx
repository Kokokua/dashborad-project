// Event API docs for game teams (P-29, R6-10): any logged-in role can read it and download the files to pass on.
import { requireRole } from "@/lib/auth";
import { Markdown } from "@/lib/markdown";
import { Card, PageTitle, Shell } from "@/components/ui";
import { ADMIN_NAV } from "../../admin/nav";
import { INSTRUCTOR_NAV } from "../../instructor/nav";
import { docLink, readDoc } from "./files";

const DOWNLOADS = [
  ["spec", "Event API spec (.md)"],
  ["standard", "แนวทางการเชื่อมเกม 10 ข้อ (ร่าง, .md)"],
  ["template", "ตัวอย่าง template เกณฑ์ (.json)"],
  ["spot-the-scam", "template ของ Spot the Scam (.json)"],
] as const;

export default async function EventApiDocs() {
  const user = await requireRole("student", "instructor", "admin");
  const isAdmin = user.role === "admin";
  const [spec, standard] = await Promise.all([readDoc("spec", isAdmin), readDoc("standard", isAdmin)]);
  const nav = user.role === "instructor" ? INSTRUCTOR_NAV
    : isAdmin ? ADMIN_NAV : [{ href: "/me", label: "ทักษะของฉัน" }];

  return (
    <Shell user={user} nav={nav}>
      <PageTitle title="เอกสารสำหรับทีมเกม: Event API" sub="วิธีส่งผลการเล่นเข้า Skill Dashboard · ส่งลิงก์หน้านี้หรือไฟล์ที่ดาวน์โหลดให้ทีมเกมได้เลย" />
      <div className="grid gap-4">
        <nav aria-label="ดาวน์โหลดเอกสาร" className="no-print flex flex-wrap gap-2 text-sm">
          {DOWNLOADS.map(([key, label]) => (
            <a key={key} href={`/docs/event-api/download?file=${key}`} className="rounded-lg border border-accent bg-surface px-3 py-1.5 text-accent hover:bg-accent-soft">
              ดาวน์โหลด {label}
            </a>
          ))}
        </nav>

        <Card title="สรุปสั้นสำหรับทีมเกม">
          <ul className="ml-5 grid list-disc gap-1 text-sm">
            <li>เกมออกแบบหน้าจอและวิธีเล่นเองได้ทั้งหมด dashboard ขอแค่ข้อมูล 3 ชนิด: เริ่มรอบ, จบหัวข้อ (จำนวนครั้งที่ผิดหรือย้าย), จบรอบ</li>
            <li>คะแนนคิดเมื่อได้ <code className="font-mono">attempt_completed</code> รอบที่ยังไม่จบไม่นับและไม่แสดงใน dashboard · event ที่เกิดก่อนจบรอบแต่มาถึงช้า ระบบคิดคะแนนรอบนั้นใหม่ให้</li>
            <li>ผู้เล่นออกกลางคันแล้วกลับมาเล่นต่อได้ โดยเกมส่ง event ต่อด้วย <code className="font-mono">attempt</code> id เดิม</li>
            <li>ทุก event ต้องมี <code className="font-mono">event_id</code> (ไม่ซ้ำในรอบเดียว) · เน็ตหลุดแล้วส่งซ้ำด้วย <code className="font-mono">event_id</code> เดิมได้ปลอดภัย ระบบไม่บันทึกซ้ำ</li>
            <li>ส่งย้อนหลังได้ แต่ <code className="font-mono">occurred_at</code> ห้ามเกินเวลาปัจจุบันไปมากกว่า 1 วัน</li>
            <li>API key ขอจาก DITC และเก็บไว้บน server ของเกมเท่านั้น ไม่ใส่ในแอปบนเครื่องผู้เล่น</li>
          </ul>
        </Card>

        <section id="spec" className="scroll-mt-20"><Card><Markdown source={spec} link={docLink} idPrefix="spec" /></Card></section>
        <section id="standard" className="scroll-mt-20"><Card><Markdown source={standard} link={docLink} idPrefix="std" /></Card></section>
      </div>
    </Shell>
  );
}
