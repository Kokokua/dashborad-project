import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { addComment, commentsFor, deleteComment } from "@/lib/comments";
import { getDb, one } from "@/lib/db";
import { instructorCoursesFor, pickCourse } from "@/lib/queries";
import { PageTitle, Shell } from "@/components/ui";
import { Comments } from "@/components/comments";
import { CourseSwitcher, StudentReport } from "@/components/student-report";
import { PrintButton } from "@/components/print-button";
import { INSTRUCTOR_NAV } from "../../nav";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Back to the comment box of the same student and course. The ids come from the form, so they are checked before use. */
function back(form: FormData, error: string | null): never {
  const student = String(form.get("student") ?? ""), course = Number(form.get("course"));
  if (!UUID.test(student) || !Number.isInteger(course)) notFound();
  if (!error) revalidatePath("/", "layout");
  redirect(`/instructor/students/${student}?course=${course}${error ? `&error=${encodeURIComponent(error)}` : ""}#comments`);
}

async function add(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const participantId = String(form.get("student") ?? ""), courseId = Number(form.get("course"));
  if (!UUID.test(participantId) || !Number.isInteger(courseId)) notFound();
  back(form, await addComment(await getDb(), { userId: user.id, courseId, participantId, body: String(form.get("body") ?? "") }));
}

async function remove(form: FormData) {
  "use server";
  const user = await requireRole("instructor");
  const commentId = Number(form.get("comment"));
  if (Number.isInteger(commentId)) await deleteComment(await getDb(), { userId: user.id, commentId });
  back(form, null);
}

export default async function StudentDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ course?: string; game?: string; error?: string }>;
}) {
  const user = await requireRole("instructor");
  const { id } = await params;
  const q = await searchParams;
  // Only students enrolled in a course this instructor teaches, and only those courses (a student may play several games,
  // D-48 P-38); otherwise behave as if it does not exist.
  if (!UUID.test(id)) notFound();
  const courses = await instructorCoursesFor(user.id, id);
  const course = pickCourse(courses, q);
  if (!course) notFound();

  const comments = await commentsFor(await getDb(), id, course.course_id);
  const who = await one<{ student_code: string; display_name: string }>(
    "select u.student_code, u.display_name from participant p join app_user u on u.id = p.user_id where p.id = $1", [id]);

  return (
    <Shell user={user} nav={INSTRUCTOR_NAV}>
      <Link href={`/instructor?course=${course.course_id}`} className="no-print text-sm text-accent hover:underline">← กลับไปภาพรวม sec {course.section}</Link>
      <PageTitle title={who?.display_name ?? "นักศึกษา"} game={course.game_name}
        sub={`รหัส ${who?.student_code} · ${course.code} ${course.name} sec ${course.section}`} right={<PrintButton />} />
      <CourseSwitcher courses={courses} current={course.course_id} path={`/instructor/students/${id}`} />
      <Comments list={comments} viewerId={user.id} hidden={{ course: course.course_id, student: id }} add={add} remove={remove} error={q.error} />
      <StudentReport participantId={id} courseId={course.course_id} viewer="instructor" />
    </Shell>
  );
}
