import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { commentsFor, markRead, unreadComments } from "@/lib/comments";
import { getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { participantCourses, participantForUser, pickCourse } from "@/lib/queries";
import { Card, PageTitle, Shell } from "@/components/ui";
import { Comments } from "@/components/comments";
import { DataNotice } from "@/components/data-notice";
import { CourseSwitcher, StudentReport } from "@/components/student-report";
import { PrintButton } from "@/components/print-button";

async function read(form: FormData) {
  "use server";
  const user = await requireRole("student");
  await markRead(await getDb(), { userId: user.id, commentId: formId(form.get("comment")) });
  revalidatePath("/", "layout");
}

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
      {course && <CourseSwitcher courses={courses} current={course.course_id} path="/me" unread={p && await unreadComments(await getDb(), p.id)} />}
      <Comments list={comments} viewerId={user.id} read={read} />
      {p && course
        ? <><StudentReport participantId={p.id} courseId={course.course_id} viewer="student" /><DataNotice participantId={p.id} gameId={course.game_id} /></>
        : (
          <Card title="เข้าสู่ระบบด้วยบัญชี มช. แล้ว แต่ยังไม่อยู่ในรายชื่อวิชา">
            <p className="text-sm">ระบบรู้ว่าคุณเป็นใคร แต่ยังไม่รู้ว่าคุณลงวิชาไหน เจ้าหน้าที่หรืออาจารย์ต้องเพิ่มรหัสของคุณในรายชื่อก่อน ตอนนี้ยังไม่เห็นข้อมูลของใคร ติดต่ออาจารย์ผู้สอนหรือเจ้าหน้าที่ DITC</p>
          </Card>
        )}
    </Shell>
  );
}
