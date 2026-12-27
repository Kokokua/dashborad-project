import Link from "next/link";
import { recentRescore } from "@/lib/criteria";
import { getDb } from "@/lib/db";
import { fmtDateTime } from "./ui";

/** Criteria are shared by every section of a game, so a change made elsewhere moves the scores on this page. Says so for 14 days.
 *  A learner is not told who changed them or why. */
export async function CriteriaNote({ gameId, of, id, viewer }: {
  gameId: string; of: Parameters<typeof recentRescore>[2]; id: string | number; viewer: "student" | "staff";
}) {
  const c = await recentRescore(await getDb(), gameId, of, id);
  if (!c) return null;
  return (
    <p role="note" className="mb-4 break-words rounded-md bg-[#fbeed6] px-3 py-2 text-sm text-warn">
      เกณฑ์ของเกมนี้แก้เมื่อ {fmtDateTime(c.changed_at)}{" "}
      {viewer === "student"
        ? "คะแนนของรอบก่อนหน้านั้นคิดใหม่ตามเกณฑ์ใหม่แล้ว บางค่าจึงอาจไม่เท่าที่เคยเห็น"
        : <>โดย {c.who} · เหตุผล: {c.reason} · คะแนนของรอบก่อนหน้านั้นคิดใหม่แล้ว{" "}
          <Link href={`/instructor/framework?game=${gameId}`} className="no-print font-medium underline">ดูว่าเปลี่ยนอะไร</Link></>}
    </p>
  );
}
