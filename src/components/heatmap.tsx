"use client";
// Instructor heatmap (R6-6): search by student code and sort by any score column. Students who never finished stay at the bottom.
import Link from "next/link";
import { useState } from "react";
import { GradeBadge, band, fmt } from "./ui";
import { sortRows } from "@/lib/sort-rows";

export interface HeatRow {
  id: string; code: string; latest: number | null; grade: string | null; best: number | null; average: number | null;
  attempts: number; lastPlayed: string; skills: (number | null)[];
}
type Key = "code" | "latest" | "best" | "average" | "attempts" | number; // a number = skill column index

export function Heatmap({ rows, skills, courseId }: { rows: HeatRow[]; skills: { name: string; title: string }[]; courseId: number }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "latest", dir: 1 });
  const val = (r: HeatRow, k: Key) => (typeof k === "number" ? r.skills[k] : r[k]);
  const shown = sortRows(rows.filter((r) => r.code.includes(q.trim())), (r) => val(r, sort.key), sort.dir);
  const head = (k: Key, label: string, title?: string, cls = "") => {
    const on = sort.key === k;
    return (
      <th scope="col" className={`sticky top-0 bg-surface px-1 py-1.5 font-medium ${cls || "z-10"}`} title={title} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => setSort({ key: k, dir: on ? (-sort.dir as 1 | -1) : k === "code" ? 1 : -1 })}
          className={`inline-flex items-center gap-0.5 rounded px-1 hover:text-accent ${on ? "text-ink font-semibold" : ""}`}>
          {label}<span aria-hidden="true" className="text-[10px]">{on ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>
        </button>
      </th>
    );
  };

  return (
    <div>
      <div className="no-print mb-2 flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} inputMode="numeric" placeholder="ค้นหารหัสนักศึกษา"
          aria-label="ค้นหารหัสนักศึกษา" className="w-56 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm" />
        <span className="text-xs text-muted" aria-live="polite">แสดง {shown.length} จาก {rows.length} คน</span>
      </div>
      <div className="max-h-[40rem] scroll-pt-12 overflow-auto print:max-h-none print:overflow-visible">
        <table className="w-full min-w-[860px] border-separate border-spacing-0.5 text-sm">
          <thead>
            <tr className="text-xs text-muted">
              {head("code", "รหัส", undefined, "left-0 z-20 text-left")}
              {head("latest", "ล่าสุด", "คะแนนรวมรอบล่าสุด")}
              {head("best", "ดีที่สุด")}
              {head("average", "เฉลี่ย", "เฉลี่ยทุกรอบที่เล่นจบ")}
              {skills.map((s, i) => head(i, s.name, s.title))}
              {head("attempts", "รอบ", undefined, "z-10 text-right")}
              <th scope="col" className="sticky top-0 z-10 bg-surface px-2 py-1.5 text-right font-medium">เล่นล่าสุด</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="sticky left-0 bg-surface px-2 py-1 text-left font-normal">
                  <Link href={`/instructor/students/${r.id}?course=${courseId}`} className="text-accent tabular hover:underline">{r.code}</Link>
                </th>
                <td className="px-1 text-center">
                  {r.attempts === 0 ? <span className="text-xs text-muted">ยังไม่เล่นจบ</span>
                    : <span className="inline-flex items-center gap-1 tabular"><span className="min-w-[3ch] text-right">{fmt(r.latest)}</span><GradeBadge grade={r.grade} /></span>}
                </td>
                <td className="px-1 text-center tabular">{fmt(r.best)}</td>
                <td className="px-1 text-center tabular">{fmt(r.average)}</td>
                {r.skills.map((v, i) => {
                  const b = band(v);
                  return <td key={i} className={`rounded px-1 py-1 text-center tabular ${v == null ? "text-muted" : `${b.bg} ${b.text}`}`}>{fmt(v)}</td>;
                })}
                <td className="px-2 text-right tabular">{r.attempts}</td>
                <td className="px-2 text-right text-xs text-muted tabular">{r.lastPlayed}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={skills.length + 6} className="px-2 py-3 text-sm text-muted">ไม่พบรหัสนี้ในรายวิชา</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
