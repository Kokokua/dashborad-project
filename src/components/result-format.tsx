import type { ResultRule } from "@/lib/scoring";
import { Submit } from "./submit";

const CHOICES = [
  { id: "grade", name: "A–F", note: "ระดับตามคะแนนรวมของรอบ" },
  { id: "su", name: "S/U", note: "S = ถึงเส้นผ่าน, U = ยังไม่ถึง · นักศึกษายังเห็นคะแนนด้วย" },
  { id: "score", name: "คะแนนอย่างเดียว", note: "ไม่แสดงระดับ" },
] as const;

/** The format of this section, with the form to change it folded away. */
export function ResultFormatForm({ courseId, rule, action }: { courseId: number; rule: ResultRule; action: (f: FormData) => Promise<void> }) {
  const now = CHOICES.find((c) => c.id === rule.result_format)!;
  return (
    <details className="no-print mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
      <summary className="cursor-pointer">
        รูปแบบผลของ section นี้: <span className="font-semibold">{now.name}{rule.result_format === "su" && ` (S ตั้งแต่ ${rule.pass_mark})`}</span> <span className="text-accent">เปลี่ยน</span>
      </summary>
      <form action={action} className="mt-3 grid gap-3">
        <input type="hidden" name="course" value={courseId} />
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">รูปแบบผล</legend>
          {CHOICES.map((c) => (
            <label key={c.id} className="flex items-start gap-2 rounded-lg border border-line p-3 has-checked:border-accent has-checked:bg-accent-soft">
              <input type="radio" name="format" value={c.id} defaultChecked={c.id === rule.result_format} className="mt-1 accent-accent" />
              <span><span className="block font-medium">{c.name}</span><span className="text-xs text-muted">{c.note}</span></span>
            </label>
          ))}
        </fieldset>
        <label className="flex flex-wrap items-center gap-2">
          เส้นผ่านของ S/U
          <input type="number" name="pass" defaultValue={rule.pass_mark} min={1} max={100} step={1} required
            className="w-20 rounded border border-field bg-surface px-2 py-1 text-right tabular" /> คะแนน
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Submit className="rounded-lg bg-accent px-4 py-1.5 font-medium text-white hover:opacity-90">บันทึกรูปแบบผล</Submit>
          <span className="text-xs text-muted">เปลี่ยนเฉพาะการแสดงผล คะแนนไม่เปลี่ยน</span>
        </div>
      </form>
    </details>
  );
}
