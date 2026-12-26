import type { Comment } from "@/lib/comments";
import { MAX_COMMENT } from "@/lib/comments";
import { Card, fmtDateTime } from "./ui";

/** Comments from the instructors of one course to one learner. With `add` the viewer is an instructor and gets the form. */
export function Comments({ list, viewerId, hidden, add, remove, error }: {
  list: Comment[]; viewerId: number; hidden?: Record<string, string | number>; error?: string;
  add?: (form: FormData) => Promise<void>; remove?: (form: FormData) => Promise<void>;
}) {
  if (!add && list.length === 0) return null;
  const fields = Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <div id="comments" className="mb-4 scroll-mt-24">
      <Card title={add ? "ความเห็นถึงนักศึกษา" : "ความเห็นจากอาจารย์"}
        sub={add ? "นักศึกษาคนนี้และอาจารย์ผู้สอนของรายวิชานี้เท่านั้นที่เห็น · นักศึกษาอ่านได้อย่างเดียว" : "เห็นเฉพาะคุณกับอาจารย์ผู้สอนของรายวิชานี้"}>
        {error && <p role="alert" className="mb-3 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">ไม่ได้ส่ง: {error}</p>}
        {add && (
          <form action={add} className="mb-4 grid gap-2">
            {fields}
            <label htmlFor="comment-body" className="text-sm font-medium">เขียนความเห็น</label>
            <textarea id="comment-body" name="body" rows={3} required maxLength={MAX_COMMENT}
              placeholder="เช่น รอบนี้พลาดเรื่องไหน และควรฝึกอะไรก่อนเรียนครั้งหน้า"
              className="w-full rounded-lg border border-field bg-surface p-2 text-sm" />
            <button className="justify-self-start rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90">ส่งความเห็น</button>
          </form>
        )}
        {list.length === 0 ? <p className="text-sm text-muted">ยังไม่มีความเห็น</p> : (
          <ul className="grid gap-2">
            {list.map((c) => (
              <li key={c.id} className="rounded-lg border-l-4 border-accent bg-accent-soft/50 px-3 py-2">
                <p className="whitespace-pre-wrap break-words text-sm">{c.body}</p>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted">
                  <span>{c.author} · {fmtDateTime(c.created_at)}</span>
                  {remove && c.author_id === viewerId && (
                    <details>
                      <summary className="cursor-pointer text-bad" aria-label={`ลบความเห็นวันที่ ${fmtDateTime(c.created_at)}`}>ลบ…</summary>
                      <form action={remove} className="mt-1">
                        {fields}<input type="hidden" name="comment" value={c.id} />
                        <button className="rounded border border-bad px-2 py-1 font-medium text-bad hover:bg-[#f8e0de]">ยืนยันลบความเห็นนี้</button>
                      </form>
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
