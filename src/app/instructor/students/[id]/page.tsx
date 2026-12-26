import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { one } from "@/lib/db";
import { instructorCoursesFor, pickCourse } from "@/lib/queries";
import { PageTitle, Shell } from "@/components/ui";
import { CourseSwitcher, StudentReport } from "@/components/student-report";
import { PrintButton } from "@/components/print-button";
import { INSTRUCTOR_NAV } from "../../nav";

export default async function StudentDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; course?: string; game?: string }>;
}) {
  const user = await requireRole("instructor");
  const { id } = await params;
  const q = await searchParams;
  const view = q.view === "stars" ? "stars" : "numbers";
  // Only students enrolled in a course this instructor teaches, and only those courses (a student may play several games,
  // D-48 P-38); otherwise behave as if it does not exist.
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const courses = await instructorCoursesFor(user.id, id);
  const course = pickCourse(courses, q);
  if (!course) notFound();

  const who = await one<{ student_code: string; display_name: string }>(
    "select u.student_code, u.display_name from participant p join app_user u on u.id = p.user_id where p.id = $1", [id]);

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <Link href={`/instructor?course=${course.course_id}`} className="no-print text-sm text-accent hover:underline">← กลับไปภาพรวม sec {course.section}</Link>
      <PageTitle title={who?.display_name ?? "นักศึกษา"} game={course.game_name}
        sub={`รหัส ${who?.student_code} · ${course.code} ${course.name} sec ${course.section}`} right={<PrintButton />} />
      <CourseSwitcher courses={courses} current={course.course_id} path={`/instructor/students/${id}`} view={view} />
      <StudentReport participantId={id} courseId={course.course_id} viewer="instructor" path={`/instructor/students/${id}`} view={view} />
    </Shell>
  );
}
