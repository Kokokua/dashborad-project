"use client";
import { useActionState, useState } from "react";
import { issueKey, type IssueKeyState } from "@/app/admin/key-actions";

export function IssueKey({ gameId, hasKey, canIssue }: { gameId: string; hasKey: boolean; canIssue: boolean }) {
  const [state, action, pending] = useActionState<IssueKeyState, FormData>(issueKey, null);
  const [copied, setCopied] = useState(false);
  const mine = state?.gameId === gameId ? state : null;

  return (
    <div className="mt-2 grid gap-1.5">
      <form action={action}>
        <input type="hidden" name="game_id" value={gameId} />
        <button disabled={!canIssue || pending} title={canIssue ? undefined : "เพิ่มเกณฑ์ของเกมก่อน"}
          // a new key cancels the old one at once, so confirm like revoking (R6-12)
          onClick={(e) => { if (hasKey && !window.confirm("key เดิมจะใช้ไม่ได้ทันที ทีมเกมต้องเปลี่ยน key ที่ server ของเกม ออก key ใหม่ไหม?")) e.preventDefault(); }}
          className="w-full rounded-md border border-line px-2 py-1 text-xs text-muted hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50">
          {pending ? "กำลังออก key…" : hasKey ? "ออก key ใหม่ (ยกเลิก key เดิม)" : "ออก API key"}
        </button>
      </form>
      {mine?.error && <p role="alert" className="text-xs text-bad">{mine.error}</p>}
      {mine?.key && (
        <div role="status" className="rounded-md border border-warn/40 bg-[#fbeed6] p-2 text-xs">
          <p className="font-medium text-warn">คัดลอกเก็บไว้ตอนนี้ ระบบจะไม่แสดง key นี้อีก</p>
          <code className="mt-1 block select-all break-all font-mono text-ink">{mine.key}</code>
          <button type="button" className="mt-1 text-accent underline"
            onClick={() => navigator.clipboard?.writeText(mine.key!).then(() => setCopied(true), () => setCopied(false))}>
            {copied ? "คัดลอกแล้ว" : "คัดลอก"}
          </button>
        </div>
      )}
    </div>
  );
}
