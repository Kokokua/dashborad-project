import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { courseOverview, courseRounds, getCompetencies, instructorCourses } from "@/lib/queries";

// GET /instructor/export?course=<id>             -> one row per student: latest, best and average total (instructors, own courses only)
// GET /instructor/export?course=<id>&rounds=all  -> one row per completed round (R6-7)
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user || user.role !== "instructor") return new NextResponse("forbidden", { status: 403 });
  const params = new URL(req.url).searchParams;
  const courseId = Number(params.get("course"));
  const course = (await instructorCourses(user.id)).find((c) => c.id === courseId);
  if (!course) return new NextResponse("not found", { status: 404 });
  const allRounds = params.get("rounds") === "all";

  const comps = await getCompetencies(course.game_id);
  const cell = (v: unknown) => {
    let s = v == null ? "" : typeof v === "number" ? String(Math.round(v)) : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // a skill name from an imported framework must not run as an Excel formula
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // the day in Thailand, as on the pages: a round played at 01:00 would otherwise carry the date of the day before
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" }) : null);
  const skillCols = comps.map((c) => c.name_en ?? c.name);

  let header: string[];
  let lines: unknown[][];
  if (allRounds) {
    const { list, skills } = await courseRounds(course.id);
    const score = new Map(skills.map((s) => [`${s.attempt_id}:${s.competency_id}`, s.score]));
    header = ["student_code", "round_no", "completed_at", "total", "result", ...skillCols];
    lines = list.map((a) => [a.student_code, a.no, day(a.completed_at), a.total, a.grade, ...comps.map((c) => score.get(`${a.attempt_id}:${c.id}`))]);
  } else {
    const o = await courseOverview(course.id);
    const heat = new Map(o.heat.map((h) => [`${h.participant_id}:${h.competency_id}`, h.score]));
    header = ["student_code", "attempts", "latest_total", "result", "previous_total", "best_total", "average_total", "last_played", ...skillCols];
    lines = o.students.map((s) => [
      s.student_code, s.attempts, s.latest, s.grade, s.previous, s.best, s.average?.toFixed(1), day(s.last_played),
      ...comps.map((c) => heat.get(`${s.participant_id}:${c.id}`)),
    ]);
  }

  // BOM so Excel opens Thai/UTF-8 correctly
  const csv = "﻿" + [header.map(cell).join(","), ...lines.map((l) => l.map(cell).join(","))].join("\r\n") + "\r\n";
  const kind = allRounds ? "rounds" : "skills";
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      // header values must be Latin-1: ASCII fallback name, plus the real (Thai) section name as RFC 5987 filename*
      "content-disposition": `attachment; filename="${kind}-${course.code}-c${course.id}.csv"; filename*=UTF-8''${encodeURIComponent(`${kind}-${course.code}-sec${course.section}.csv`)}`,
    },
  });
}
