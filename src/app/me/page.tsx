import { requireRole } from "@/lib/auth";
import { commentsFor } from "@/lib/comments";
import { getDb } from "@/lib/db";
import { participantCourses, participantForUser, pickCourse } from "@/lib/queries";
import { Card, PageTitle, Shell } from "@/components/ui";
import { Comments } from "@/components/comments";
import { CourseSwitcher, StudentReport } from "@/components/student-report";
import { PrintButton } from "@/components/print-button";

export default async function MePage({ searchParams }: { searchParams: Promise<{ course?: string; game?: string }> }) {
  const user = await requireRole("student");
  const q = await searchParams;
  const p = await participantForUser(user.id);
  // one student can be enrolled in several games (D-48, P-38): ?course= or ?game= picks one, e.g. the game's "my results" button
  const courses = p ? await participantCourses(p.id) : [];
  const course = pickCourse(courses, q);
  const comments = p && course ? await commentsFor(await getDb(), p.id, course.course_id) : [];

  return (
    <Shell user={user} nav={[{ href: "/me", label: "ทักษะของฉัน" }]}>
      <PageTitle title="ทักษะของฉัน" game={course?.game_name}
        sub={course ? `${course.code} ${course.name} · sec ${course.section} · ภาค ${course.term}` : undefined}
        right={<PrintButton />} />
      {course && <CourseSwitcher courses={courses} current={course.course_id} path="/me" />}
      <Comments list={comments} viewerId={user.id} />
      {p && course
        ? <StudentReport participantId={p.id} courseId={course.course_id} viewer="student" />
        : (
          <Card title="เข้าสู่ระบบด้วยบัญชี มช. แล้ว แต่ยังไม่อยู่ในรายชื่อวิชา">
            <p className="text-sm">ระบบรู้ว่าคุณเป็นใคร แต่ยังไม่รู้ว่าคุณลงวิชาไหน เจ้าหน้าที่หรืออาจารย์ต้องนำเข้ารายชื่อก่อน ตอนนี้ยังไม่เห็นข้อมูลของใคร ติดต่ออาจารย์ผู้สอนหรือเจ้าหน้าที่ DITC</p>
            <p className="mt-2 text-xs text-muted">ต้นแบบ: หน้าผูกวิชาและนำเข้ารายชื่ออยู่ในแผนหลัง 22 ธ.ค.</p>
          </Card>
        )}
    </Shell>
  );
}
