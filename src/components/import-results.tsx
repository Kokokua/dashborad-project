"use client";
// Results from a CSV file: pick a file or paste, check first (writes nothing), then import.
import { useActionState, useState } from "react";
import { runImport } from "@/app/instructor/import/actions";
import type { ImportOutcome } from "@/lib/import-results";

export function ImportResults({ courseId, template, fileName }: { courseId: number; template: string; fileName: string }) {
  const [text, setText] = useState(""); // controlled, so the text stays after "check"
  const [r, action, pending] = useActionState<ImportOutcome | null, FormData>(async (prev, form) => {
    if (String(form.get("results") ?? "").length > 300_000) return { ok: false, errors: ["ไฟล์ใหญ่เกินไป แบ่งเป็นหลายไฟล์"] };
    const next = await runImport(prev, form).catch((): ImportOutcome => ({ ok: false, errors: ["ติดต่อระบบไม่ได้ ยังไม่ได้บันทึกอะไร ลองอีกครั้ง"] }));
    if (next.ok && !next.dryRun) setText("");
    return next;
  }, null);

  return (
    <div className="grid gap-3">
      {r?.ok && (
        <div role="status" className="rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">
          <p className="font-medium">{r.dryRun ? "ตรวจแล้ว ไม่พบจุดผิด (ยังไม่ได้บันทึก)" : "นำเข้าแล้ว และคิดคะแนนด้วยเกณฑ์ปัจจุบัน"}</p>
          <p>{r.rounds} รอบ ของนักศึกษา {r.students} คน{r.already > 0 && ` · ข้าม ${r.already} รอบที่เคยนำเข้าแล้ว`}</p>
          {r.missing > 0 && <p>มีช่องว่าง {r.missing} ช่อง ระบบนับหัวข้อนั้นเป็น 0 คะแนน</p>}
        </div>
      )}
      {r && !r.ok && (
        <div role="alert" className="rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">
          <p className="font-medium">ยังไม่ได้บันทึก มีจุดที่ต้องแก้ {r.errors.length} จุด:</p>
          <ul className="ml-4 list-disc">{r.errors.slice(0, 10).map((e, i) => <li key={i} className="break-words">{e}</li>)}</ul>
        </div>
      )}
      <form action={action} className="grid gap-3">
        <input type="hidden" name="course" value={courseId} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex flex-wrap items-center gap-2">เลือกไฟล์ CSV
            <input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }}
              className="min-w-0 max-w-full text-sm file:mr-3 file:rounded file:border file:border-line file:bg-bg file:px-3 file:py-1" />
          </label>
          <a download={fileName} href={`data:text/csv;charset=utf-8,${encodeURIComponent("﻿" + template)}`} className="text-accent underline">ดาวน์โหลดไฟล์ตัวอย่างของเกมนี้</a>
        </div>
        <label className="grid gap-1 text-sm">หรือวางข้อมูลจาก Excel ที่นี่
          <textarea name="results" rows={8} required spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder={template}
            className="w-full rounded-lg border border-field bg-bg p-2 font-mono text-xs" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button name="mode" value="check" disabled={pending} className="rounded-lg border border-accent px-4 py-2 text-sm font-medium text-accent hover:bg-accent-soft disabled:opacity-50">ตรวจก่อน (ยังไม่บันทึก)</button>
          <button name="mode" value="import" disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{pending ? "กำลังทำ…" : "นำเข้า"}</button>
        </div>
      </form>
    </div>
  );
}
