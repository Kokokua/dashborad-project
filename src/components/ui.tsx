import Link from "next/link";
import { logout } from "@/app/actions";
import type { User } from "@/lib/auth";
import { NavLinks } from "./nav-links";
import { starsFor } from "@/lib/scoring";

export const fmt = (n: number | null | undefined, digits = 0) =>
  n == null || Number.isNaN(n) ? "–" : n.toFixed(digits);

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" }) : "–";

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) : "–";

/** semantic band used everywhere a score is coloured (same cut-offs as the grade scale) */
export function band(score: number | null | undefined) {
  if (score == null) return { text: "text-muted", bg: "bg-line/50", label: "ไม่มีข้อมูล" };
  if (score >= 80) return { text: "text-good", bg: "bg-[#e3f1e4]", label: "ดี" };
  if (score >= 60) return { text: "text-warn", bg: "bg-[#fbeed6]", label: "พอใช้" };
  return { text: "text-bad", bg: "bg-[#f8e0de]", label: "ควรฝึก" };
}

export function GradeBadge({ grade, size = "md" }: { grade: string | null | undefined; size?: "md" | "lg" }) {
  const g = grade ?? "–";
  const tone = g === "A" || g === "B" ? "bg-[#e3f1e4] text-good" : g === "C" ? "bg-[#fbeed6] text-warn" : g === "–" ? "bg-line/60 text-muted" : "bg-[#f8e0de] text-bad";
  const sz = size === "lg" ? "h-12 w-12 text-2xl" : "h-7 w-7 text-sm";
  return <span className={`inline-flex shrink-0 items-center justify-center rounded-md font-semibold ${tone} ${sz}`} role="img" aria-label={`ระดับ ${g}`}>{g}</span>;
}

export function Card({ title, sub, children, className = "" }: { title?: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5 ${className}`}>
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {sub && <p className="mb-3 text-sm text-muted">{sub}</p>}
      {!sub && title && <div className="mb-3" />}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, children }: { label: string; value?: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface p-4">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1 flex items-center gap-2 text-2xl font-semibold tabular">{value}{children}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function ScoreBar({ score }: { score: number | null }) {
  const b = band(score);
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-full min-w-16 overflow-hidden rounded-full bg-line/60" aria-hidden="true">
        <div className={`h-full rounded-full ${score == null ? "" : score >= 80 ? "bg-good" : score >= 60 ? "bg-warn" : "bg-bad"}`} style={{ width: `${score ?? 0}%` }} />
      </div>
      <span className={`w-9 text-right text-sm font-medium tabular ${b.text}`}>{fmt(score)}</span>
    </div>
  );
}

export function Stars({ score }: { score: number | null | undefined }) {
  const n = starsFor(score);
  if (n == null) return <span className="text-muted">–</span>;
  return <span role="img" aria-label={`${n} จาก 3 ดาว`} className="whitespace-nowrap text-star">{"★".repeat(n)}{"☆".repeat(3 - n)}</span>;
}

export function MockBadge() {
  return <span className="rounded-full border border-warn/40 bg-[#fbeed6] px-2 py-0.5 text-xs font-medium text-warn">ข้อมูลสมมติ</span>;
}

const ROLE_LABEL = { student: "ผู้เรียน", instructor: "ผู้สอน", admin: "ผู้ดูแลระบบ" } as const;
// one colour per role, so a presenter switching between browser profiles sees at a glance who is logged in (R6-13)
const ROLE_TONE = {
  student: "border-accent bg-accent-soft text-accent",
  instructor: "border-[#b07a1f] bg-[#fbeed6] text-[#7a5212]",
  admin: "border-[#4a4fb3] bg-[#e7e8f8] text-[#33378c]",
} as const;

/** Short text first, the rest behind "อ่านเพิ่มเติม" (R6-13: long Thai paragraphs) */
export function More({ summary = "อ่านเพิ่มเติม", children, className = "text-sm" }: { summary?: string; children: React.ReactNode; className?: string }) {
  return (
    <details className={className}>
      <summary className="cursor-pointer text-accent">{summary}</summary>
      <div className="mt-1 text-muted">{children}</div>
    </details>
  );
}

export function Shell({ user, children, nav = [] }: { user: User; children: React.ReactNode; nav?: { href: string; label: string }[] }) {
  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link href="/" className="flex items-center gap-2 font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-accent text-sm text-white" aria-hidden="true">SD</span>
            Skill Dashboard
          </Link>
          <MockBadge />
          <nav className="flex flex-wrap gap-1 text-sm" aria-label="เมนู">
            <NavLinks nav={nav} />
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className={`rounded-lg border-2 px-3 py-1 text-right leading-tight ${ROLE_TONE[user.role]}`}>
              <span className="block text-xs">{`ตอนนี้คุณคือ${ROLE_LABEL[user.role]}`}</span>
              <span className="block text-base font-semibold">{user.display_name}</span>
            </span>
            <form action={logout}>
              <button className="rounded-md border border-line px-2.5 py-1 text-muted hover:border-accent hover:text-accent">เปลี่ยนผู้ใช้</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

export function PageTitle({ title, sub, right, game }: { title: string; sub?: React.ReactNode; right?: React.ReactNode; game?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {game && (
          <p className="mb-1">
            <span className="inline-flex rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">เกม {game}</span>
          </p>
        )}
        <h1 className="text-2xl font-semibold">{title}</h1>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
