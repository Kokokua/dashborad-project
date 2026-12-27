"use client";
// Add a game from a JSON template (R6-9): fill in or download the example, check first (writes nothing), then add.
import { useActionState, useState } from "react";
import { importGame, type ImportState } from "@/app/admin/key-actions";

export function ImportGame({ example, scamExample }: { example: string; scamExample?: string }) {
  const [text, setText] = useState(""); // controlled, so the text stays after "check" (React resets uncontrolled fields)
  const [state, action, pending] = useActionState<ImportState, FormData>(async (prev, form) => {
    const next = await importGame(prev, form);
    if (next?.result.ok && !next.result.dryRun) setText(""); // after adding, clear the box so a second click can't re-submit it
    return next;
  }, null);
  const r = state?.result;

  return (
    <div className="grid gap-3">
      {r?.ok && (
        <div role="status" className="rounded-md bg-[#e3f1e4] px-3 py-2 text-sm text-good">
          <p className="font-medium">
            {r.dryRun ? `ตรวจแล้ว ไม่พบจุดผิด (ยังไม่ได้บันทึก) · เกม ${r.gameId}` : `เพิ่มเกณฑ์ของเกม ${r.gameId} แล้ว`}
          </p>
          <p>
            {r.summary.phases} ช่วงในเกม · {r.summary.topics} หัวข้อ ({r.summary.leaves} หัวข้อย่อยที่มีเกณฑ์) · {r.summary.skills} ทักษะ ·
            ผูกหัวข้อเข้าทักษะ {r.summary.links} คู่ · เสนอ learning outcome {r.summary.outcomes} ข้อ
          </p>
          {r.summary.warnings.map((w) => <p key={w} className="font-medium text-warn">ตรวจดูอีกครั้ง: {w}</p>)}
          <p className="text-xs">
            {r.dryRun ? "ถ้าถูกต้องแล้ว กด \"เพิ่มเกม\" เพื่อบันทึกจริง"
              : "ขั้นต่อไป: ออก API key ให้ทีมเกมในตารางเกมด้านบน แล้วผู้สอนเลือกเกมนี้ในหน้าเกณฑ์เพื่อปรับได้"}
          </p>
        </div>
      )}
      {r && !r.ok && (
        <div role="alert" className="rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">
          <p className="font-medium">ยังไม่ได้เพิ่ม เพราะ template มีจุดที่ต้องแก้:</p>
          <ul className="ml-4 list-disc">{r.errors.slice(0, 10).map((e, i) => <li key={i}>{e}</li>)}</ul>
        </div>
      )}
      <form action={action} className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor="template" className="text-sm font-medium">JSON template</label>
          {(example || scamExample) && (
            <span className="flex flex-wrap gap-3 text-xs">
              {example && <button type="button" onClick={() => setText(example)} className="text-accent underline">ใส่ตัวอย่างลงในช่อง</button>}
              {scamExample && <button type="button" onClick={() => setText(scamExample)} className="text-accent underline">ใส่ตัวอย่าง Spot the Scam</button>}
              {example && <a download="framework-template.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(example)}`}
                className="text-accent underline">ดาวน์โหลดตัวอย่าง (.json)</a>}
            </span>
          )}
        </div>
        <textarea id="template" name="template" rows={8} required spellCheck={false} value={text} onChange={(e) => setText(e.target.value)}
          placeholder='{ "game": { "id": "...", "name": "..." }, "activities": [...], "phases": [...], "competencies": [...], "mapping": {...} }'
          className="w-full rounded-lg border border-field bg-bg p-2 font-mono text-xs" />
        <div className="flex flex-wrap gap-2">
          <button name="mode" value="check" disabled={pending}
            className="rounded-lg border border-accent px-4 py-2 text-sm font-medium text-accent hover:bg-accent-soft disabled:opacity-50">
            ตรวจก่อน (ยังไม่บันทึก)
          </button>
          <button name="mode" value="import" disabled={pending}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
            {pending ? "กำลังทำ…" : "เพิ่มเกม"}
          </button>
        </div>
      </form>
    </div>
  );
}
