"use client";
import Link from "next/link";
import { useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, PolarAngleAxis, PolarGrid,
  PolarRadiusAxis, Radar, RadarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { BaseTickContentProps } from "recharts/types/util/types";
import { starsFor } from "@/lib/scoring";

const C = { accent: "#0d6f66", cohort: "#9a6b1f", grid: "#d9e2e3", muted: "#5a6b72", good: "#2f7d32", warn: "#b26a00", bad: "#b3261e" };
const tick = { fill: C.muted, fontSize: 12 };
const round = (v: unknown) => (typeof v === "number" ? v.toFixed(0) : String(v ?? "–"));

export interface RadarAxis { label: string; you?: number | null; cohort?: number | null; target?: number | null }

function SkillRadar({ data, youLabel, showCohort, onPick }: { data: RadarAxis[]; youLabel: string; showCohort: boolean; onPick?: (axisIndex: number) => void }) {
  const hasTarget = data.some((d) => d.target != null);
  return (
    <ResponsiveContainer width="100%" height={380}>
      <RadarChart data={data} outerRadius="76%" margin={{ top: 16, right: 24, bottom: 8, left: 24 }}
        onClick={onPick ? (e) => { if (e?.activeIndex != null) onPick(Number(e.activeIndex)); } : undefined}
        style={onPick ? { cursor: "pointer" } : undefined}>
        <PolarGrid stroke={C.grid} />
        <PolarAngleAxis dataKey="label" tick={onPick ? (p: BaseTickContentProps) => (
          // own click on each label; stopPropagation so the chart-level click (which reads the pointer angle) doesn't override it
          <text x={p.x} y={p.y} dy={4} textAnchor={p.textAnchor} fill={C.muted} fontSize={12} style={{ cursor: "pointer" }}
            onClick={(e) => { e.stopPropagation(); onPick(data.findIndex((d) => d.label === String(p.payload.value))); }}>
            {String(p.payload.value)}
          </text>
        ) : tick} />
        {/* rings are 0/20/…/100; labels hidden because they collide with the top axis label */}
        <PolarRadiusAxis domain={[0, 100]} tickCount={6} tick={false} axisLine={false} />
        {hasTarget && (
          <Radar name="เป้าหมาย" dataKey="target" stroke={C.muted} fill="none" strokeDasharray="2 4" strokeWidth={1.5} />
        )}
        {showCohort && (
          <Radar name="ค่าเฉลี่ยรุ่น" dataKey="cohort" stroke={C.cohort} fill={C.cohort} fillOpacity={0.08} strokeDasharray="5 4" strokeWidth={2} />
        )}
        <Radar name={youLabel} dataKey="you" stroke={C.accent} fill={C.accent} fillOpacity={0.25} strokeWidth={2} dot={{ r: 3, fill: C.accent }} />
        <Tooltip formatter={round} />
        <Legend wrapperStyle={{ fontSize: 13 }} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

/** Spider chart with a toggle between the game's skills and its phases (counts come from the game). */
export function SkillRadarSwitch({ skills, phases, youLabel = "ผลล่าสุด", showCohort = true, note }: {
  skills: RadarAxis[]; phases: RadarAxis[]; youLabel?: string; showCohort?: boolean; note?: string;
}) {
  const [view, setView] = useState<"skills" | "phases">("skills");
  return (
    <div>
      <div className="mb-2 inline-flex rounded-lg border border-line p-0.5 text-sm" role="group" aria-label="มุมมอง">
        {(["skills", "phases"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
            className={`rounded-md px-3 py-1 ${view === v ? "bg-accent text-white" : "text-muted hover:text-accent"}`}>
            {v === "skills" ? `ทักษะ ${skills.length} ด้าน` : `ขั้นตอนในเกม ${phases.length} ช่วง`}
          </button>
        ))}
      </div>
      <SkillRadar data={view === "skills" ? skills : phases} youLabel={youLabel} showCohort={showCohort} />
      <p className="text-xs text-muted">วงนอกสุด = 100 คะแนน แต่ละวงห่างกัน 20 คะแนน{note ? ` · ${note}` : ""}</p>
    </div>
  );
}

export function TrendChart({ points }: { points: { label: string; total: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={points} margin={{ top: 10, right: 16, bottom: 0, left: -16 }}>
        <CartesianGrid stroke={C.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={tick} />
        <YAxis domain={[0, 100]} ticks={[0, 50, 60, 70, 80, 100]} tick={tick} />
        <ReferenceLine y={80} stroke={C.good} strokeDasharray="4 4" label={{ value: "A", fill: C.good, fontSize: 11, position: "right" }} />
        <ReferenceLine y={60} stroke={C.warn} strokeDasharray="4 4" label={{ value: "C", fill: C.warn, fontSize: 11, position: "right" }} />
        <Tooltip formatter={round} />
        <Line type="monotone" dataKey="total" name="คะแนนรวม" stroke={C.accent} strokeWidth={2.5} dot={{ r: 4, fill: C.accent }} activeDot={{ r: 6 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

const GRADE_COLOR: Record<string, string> = { A: C.good, B: C.good, C: C.warn, D: C.bad, F: C.bad };

type GradeStudent = { id: string; code: string; total: number | null };

/** grade distribution; a bar or the button under it lists who is in that grade (R6-6) */
export function GradeBars({ data, courseId }: { data: { grade: string; n: number; students: GradeStudent[] }[]; courseId: number }) {
  const [sel, setSel] = useState<string | null>(null);
  const picked = data.find((d) => d.grade === sel);
  return (
    <div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: -24 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="grade" tick={tick} />
          <YAxis allowDecimals={false} tick={tick} />
          <Tooltip formatter={(v) => [`${v} คน (กดเพื่อดูรายชื่อ)`, "จำนวน"]} />
          <Bar dataKey="n" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(_, i) => setSel(data[i]?.grade ?? null)}>
            {data.map((d) => <Cell key={d.grade} fill={GRADE_COLOR[d.grade] ?? C.muted} fillOpacity={sel && sel !== d.grade ? 0.35 : 1} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="no-print mt-2 flex flex-wrap gap-1.5" role="group" aria-label="ดูรายชื่อตามระดับ">
        {data.map((d) => (
          <button key={d.grade} type="button" aria-pressed={sel === d.grade} disabled={d.n === 0}
            onClick={() => setSel(sel === d.grade ? null : d.grade)}
            className={`rounded-md border px-2.5 py-1 text-sm tabular disabled:opacity-40 ${sel === d.grade ? "border-accent bg-accent text-white" : "border-line hover:border-accent"}`}>
            {d.grade} · {d.n} คน
          </button>
        ))}
      </div>
      {picked && (
        <div className="mt-2 rounded-lg border border-line p-2" aria-live="polite">
          <p className="mb-1 text-xs text-muted">ระดับ {picked.grade} ({picked.n} คน) · กดรหัสเพื่อดูรายคน</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {picked.students.map((s) => (
              <li key={s.id}><Link href={`/instructor/students/${s.id}?course=${courseId}`} className="text-accent tabular hover:underline">{s.code}</Link>
                <span className="text-xs text-muted tabular"> {round(s.total)}</span></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function EventsPerDay({ data }: { data: { day: string; accepted: number; rejected: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: -10 }}>
        <CartesianGrid stroke={C.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="day" tick={tick} tickFormatter={(d: string) => d.slice(5)} minTickGap={12} />
        <YAxis tick={tick} />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <Bar dataKey="accepted" name="รับแล้ว" stackId="a" fill={C.accent} />
        <Bar dataKey="rejected" name="ถูกปฏิเสธ" stackId="a" fill={C.bad} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export interface ExplorerTopic { id: number; label: string; phaseId: number; score: number | null; raw: number | null; metric: string | null }

const chip = (on: boolean) =>
  `rounded-full border px-3 py-0.5 ${on ? "border-accent bg-accent text-white" : "border-field bg-surface text-muted hover:border-accent hover:text-accent"}`;

/**
 * Student spider chart you can click (D-33, R-34): a skill or phase on the chart, or the buttons under it
 * (the keyboard way), filters the list of game topics behind the scores.
 */
export function SkillExplorer({ skills, phases, skillTopics, topics, showCohort, note, stars, initialSkill }: {
  skills: (RadarAxis & { id: number })[]; phases: (RadarAxis & { id: number })[]; skillTopics: Record<number, number[]>;
  topics: ExplorerTopic[]; showCohort: boolean; note?: string; stars: boolean; initialSkill?: number;
}) {
  const [view, setView] = useState<"skills" | "phases">("skills");
  const [skill, setSkill] = useState<number | null>(initialSkill ?? null);
  const [phase, setPhase] = useState<number | null>(null);
  // one filter at a time (skill or phase), so the list never ends up empty by surprise
  const chooseSkill = (id: number | null) => { setSkill(id); setPhase(null); };
  const choosePhase = (id: number | null) => { setPhase(id); setSkill(null); };
  const pick = (i: number) => {
    const axis = (view === "skills" ? skills : phases)[i];
    if (axis) (view === "skills" ? chooseSkill : choosePhase)(axis.id);
  };
  const shown = topics
    .filter((t) => (skill == null || skillTopics[skill]?.includes(t.id)) && (phase == null || t.phaseId === phase))
    .sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  const filterRow = (name: string, axes: { id: number; label: string }[], value: number | null, set: (v: number | null) => void) => (
    <div className="no-print flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label={`กรองหัวข้อตาม${name}`}>
      <span className="w-12 text-xs text-muted">{name}</span>
      <button type="button" aria-pressed={value == null} onClick={() => set(null)} className={chip(value == null)}>ทั้งหมด</button>
      {axes.map((a) => (
        <button key={a.id} type="button" aria-pressed={value === a.id} onClick={() => set(value === a.id ? null : a.id)} className={chip(value === a.id)}>{a.label}</button>
      ))}
    </div>
  );

  return (
    <div>
      <div className="mb-2 inline-flex rounded-lg border border-line p-0.5 text-sm" role="group" aria-label="มุมมอง">
        {(["skills", "phases"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
            className={`rounded-md px-3 py-1 ${view === v ? "bg-accent text-white" : "text-muted hover:text-accent"}`}>
            {v === "skills" ? `ทักษะ ${skills.length} ด้าน` : `ขั้นตอนในเกม ${phases.length} ช่วง`}
          </button>
        ))}
      </div>
      <SkillRadar data={view === "skills" ? skills : phases} youLabel="ผลล่าสุด" showCohort={showCohort} onPick={pick} />
      <p className="text-xs text-muted">วงนอกสุด = 100 คะแนน แต่ละวงห่างกัน 20 คะแนน<span className="no-print"> · กดที่{view === "skills" ? "ทักษะ" : "ช่วง"}บนกราฟหรือปุ่มด้านล่างเพื่อดูหัวข้อ</span>{note ? ` · ${note}` : ""}</p>

      <div className="mt-3 grid gap-2 border-t border-line pt-3">
        {filterRow("ทักษะ", skills, skill, chooseSkill)}
        {filterRow("ช่วง", phases, phase, choosePhase)}
        <p className="text-xs text-muted" aria-live="polite">หัวข้อในเกม {shown.length} รายการ เรียงจากคะแนนต่ำไปสูง</p>
        <ul className="grid max-h-72 gap-1 overflow-y-auto pr-1 text-sm print:max-h-none print:overflow-visible">
          {shown.map((t) => {
            const n = starsFor(t.score);
            return (
              <li key={t.id} className="flex justify-between gap-3 border-b border-line/70 py-1">
                <span className="min-w-0 break-words">{t.label}</span>
                {t.score == null ? <span className="shrink-0 text-muted">ยังไม่มีข้อมูล</span> : <span className="shrink-0 text-muted tabular">
                  {t.raw == null ? "ไม่ได้เล่น" : `${t.metric === "move" ? "ย้าย" : "ผิด"} ${t.raw} ครั้ง`} ·{" "}
                  {stars && n != null
                    ? <span role="img" aria-label={`${n} จาก 3 ดาว`} className="text-star">{"★".repeat(n)}{"☆".repeat(3 - n)}</span>
                    : <span className="font-medium text-ink">{round(t.score)}</span>}
                </span>}
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-2 text-muted">ไม่มีหัวข้อที่ตรงกับตัวกรองนี้</li>}
        </ul>
      </div>
    </div>
  );
}
