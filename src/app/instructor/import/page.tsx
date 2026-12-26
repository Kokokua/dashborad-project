// Import of results from a CSV file, for a game that cannot send events yet (proposal Feature 8).
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { criteriaTopics } from "@/lib/criteria";
import { getDb } from "@/lib/db";
import { MAX_ROUNDS } from "@/lib/import-results";
import { instructorCourses } from "@/lib/queries";
import { ImportResults } from "@/components/import-results";
import { Card, PageTitle, Shell } from "@/components/ui";
import { INSTRUCTOR_NAV } from "../nav";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const user = await requireRole("instructor");
  const { course: id } = await searchParams;
  const course = (await instructorCourses(user.id)).find((c) => String(c.id) === id);
  if (!course) redirect("/instructor");
  const topics = await criteriaTopics(await getDb(), course.game_id), leaves = topics.filter((t) => t.metric);
  const nameOf = (id: number | null) => topics.find((t) => t.id === id)?.name;
  const template = `student_code,completed_at,${leaves.map((t) => t.code).join(",")}\n67999xxxx,2026-12-27 14:30,${leaves.map(() => "0").join(",")}\n`;

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <Link href={`/instructor?course=${course.id}`} className="text-sm text-accent hover:underline">← กลับไปภาพรวม sec {course.section}</Link>
      <PageTitle title="นำเข้าผลจาก CSV" game={course.game_name} sub={`${course.code} ${course.name} · sec ${course.section} · ใช้เมื่อเกมยังส่งผลเข้าระบบเองไม่ได้`} />
      <div className="grid gap-4">
        <Card title="ไฟล์ผลการเล่น" sub={`1 บรรทัดต่อ 1 รอบที่เล่นจบ ครั้งละไม่เกิน ${MAX_ROUNDS} รอบ · ผิดบรรทัดเดียวจะไม่บันทึกเลย · นำเข้าไฟล์เดิมซ้ำจะไม่เพิ่มรอบ`}>
          <ImportResults key={course.id} courseId={course.id} template={template} fileName={`${course.game_id}-results.csv`} />
        </Card>
        <Card title="คอลัมน์ในไฟล์">
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[14rem_minmax(0,1fr)]">
            <dt className="font-mono text-xs">student_code</dt><dd className="text-muted">รหัสนักศึกษา ต้องอยู่ในรายชื่อของ section นี้</dd>
            <dt className="font-mono text-xs">completed_at</dt><dd className="text-muted">วันเวลาที่เล่นจบ เวลาไทย เช่น 2026-12-27 14:30</dd>
            {leaves.map((t) => (
              <div key={t.id} className="contents"><dt className="break-all font-mono text-xs">{t.code}</dt>
                <dd className="text-muted">{t.parent_id != null && `${nameOf(t.parent_id)} › `}{t.name} · จำนวนครั้งที่{t.metric === "move" ? "ย้าย" : "ผิด"}</dd></div>
            ))}
          </dl>
        </Card>
      </div>
    </Shell>
  );
}
