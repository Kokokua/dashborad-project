import { dataViewers } from "@/lib/queries";
import { MIN_COHORT } from "@/lib/scoring";
import { Card } from "./ui";

/** What the system keeps about a student and who can see it. States what the code does; it is not the official privacy notice of the university. */
export async function DataNotice({ participantId, gameId }: { participantId: string; gameId: string }) {
  const names = await dataViewers(participantId, gameId);
  return (
    <Card className="no-print mt-4">
      <details>
        <summary className="cursor-pointer font-medium">ข้อมูลของคุณ: เก็บอะไร ใครเห็นบ้าง</summary>
        <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="font-medium">เก็บอะไร</dt>
          <dd>ชื่อ รหัส และบัญชีในรายชื่อวิชา · ข้อมูลที่เกมส่งมา เช่น จำนวนครั้งที่ผิดในแต่ละหัวข้อและเวลาที่เล่น · คะแนนที่คำนวณได้ · ความเห็นจากผู้สอนและเวลาที่คุณกดอ่าน ผลการเล่นเก็บแยกไว้กับรหัสแฝง ไม่ได้เก็บคู่กับชื่อหรือรหัส</dd>
          <dt className="font-medium">ผู้สอนที่เห็นตอนนี้</dt>
          <dd>{names.length ? names.join(", ") : "ยังไม่มี"} · เห็นชื่อ รหัส คะแนน และทุกรอบที่คุณเล่นเกมนี้ ดาวน์โหลดเป็นไฟล์ได้ และเห็นว่าคุณอ่านความเห็นเมื่อไร</dd>
          <dt className="font-medium">เจ้าหน้าที่</dt>
          <dd>เห็นชื่อและรหัสของคุณในรายชื่อวิชา ส่วนข้อมูลการเล่นเปิดดูได้แต่เห็นเป็นรหัสแฝง</dd>
          <dt className="font-medium">เพื่อนในรุ่น</dt>
          <dd>ไม่มีหน้าที่แสดงผลของคุณให้เพื่อน เห็นแค่ค่าเฉลี่ยเมื่อมีคนเล่นแล้วอย่างน้อย {MIN_COHORT} คน</dd>
          <dt className="font-medium">ใช้ทำอะไร</dt>
          <dd>บอกว่าควรฝึกหัวข้อไหนต่อ และช่วยให้ผู้สอนรู้ว่าใครต้องการความช่วยเหลือ ระบบไม่ได้ตัดเกรดวิชา</dd>
          <dt className="font-medium">เก็บนานแค่ไหน</dt>
          <dd>ยังไม่กำหนด เดโมนี้ล็อกอินจำลอง ใครก็เลือกเข้าเป็นผู้ใช้คนไหนก็ได้ จึงใช้ข้อมูลสมมติเท่านั้น ก่อนใช้ข้อมูลจริงต้องตกลงระยะเวลาเก็บ วิธีขอลบ และช่องทางติดต่อ</dd>
        </dl>
      </details>
    </Card>
  );
}
