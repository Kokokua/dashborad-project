import type { Outcome, OutcomeTopic } from "@/lib/outcomes";
import type { Phase } from "@/lib/queries";
import { Card } from "./ui";

/** Topics against outcomes: which topics are not used yet, and which outcomes rest on a single topic. */
export function OutcomeCoverage({ outcomes, topics, phases }: { outcomes: Outcome[]; topics: OutcomeTopic[]; phases: Phase[] }) {
  if (!outcomes.length) return null;
  const used = (id: number) => outcomes.some((o) => o.topic_ids.includes(id));
  const unused = topics.filter((t) => !used(t.id)).length;
  const thin = outcomes.flatMap((o, i) => (o.topic_ids.length === 1 ? [`LO ${i + 1}`] : []));
  return (
    <Card title="ตารางความครอบคลุม" sub="แถวคือหัวข้อในเกม คอลัมน์คือ LO ที่ยืนยันแล้ว · ใช้ดูว่าเกมวัดครบทุก LO ไหม">
      <ul className="mb-3 grid gap-2 text-sm sm:grid-cols-2">
        <li className={`rounded-lg px-3 py-2 ${unused ? "bg-[#fbeed6] text-warn" : "bg-[#e3f1e4] text-good"}`}>
          {unused ? `${unused} จาก ${topics.length} หัวข้อยังไม่อยู่ใน LO ข้อไหน` : "ทุกหัวข้ออยู่ใน LO อย่างน้อย 1 ข้อ"}
        </li>
        <li className={`rounded-lg px-3 py-2 ${thin.length ? "bg-[#fbeed6] text-warn" : "bg-[#e3f1e4] text-good"}`}>
          {thin.length ? `${thin.join(", ")} วัดจากหัวข้อเดียว ผลจึงเชื่อได้น้อยกว่าข้ออื่น` : "ทุก LO วัดจากอย่างน้อย 2 หัวข้อ"}
        </li>
      </ul>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-muted">
              <th scope="col" className="py-1 pr-2 text-left font-medium">หัวข้อในเกม</th>
              {outcomes.map((o, i) => <th scope="col" key={o.id} title={o.name} className="min-w-12 px-2 py-1 text-center font-medium">LO {i + 1}</th>)}
            </tr>
          </thead>
          {phases.filter((p) => topics.some((t) => t.phase_id === p.id)).map((p) => (
            <tbody key={p.id}>
              <tr><th scope="rowgroup" colSpan={outcomes.length + 1} className="pt-2 text-left text-xs font-semibold text-muted">{p.name}</th></tr>
              {topics.filter((t) => t.phase_id === p.id).map((t) => (
                <tr key={t.id} className="border-b border-line">
                  <th scope="row" className="py-1 pr-2 text-left font-normal">{t.name}{!used(t.id) && <span className="ml-2 whitespace-nowrap rounded-full bg-[#fbeed6] px-2 py-0.5 text-xs text-warn">ยังไม่ใช้</span>}</th>
                  {outcomes.map((o) => (
                    <td key={o.id} className="px-2 text-center font-semibold text-accent">
                      {o.topic_ids.includes(t.id) && <><span aria-hidden="true">✓</span><span className="sr-only">ใช้</span></>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}
