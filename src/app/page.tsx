import { loginAs, loginWithCmu } from "./actions";
import { DEMO_AUTH } from "@/lib/db";
import { DEMO_PIN, DEMO_PIN_IS_DEFAULT, safeNext } from "@/lib/auth";
import { MockBadge, More } from "@/components/ui";
import { loginChoices } from "@/lib/queries";

const ROLE_TEXT: Record<string, { title: string; desc: string }> = {
  admin: { title: "ผู้ดูแลระบบ DITC", desc: "ดูสถานะการรับข้อมูลจากเกม ผู้ใช้ และ API key" },
  instructor: { title: "ผู้สอน", desc: "ดูภาพรวมทั้งรุ่น รายชื่อที่ควรติดตาม และแก้เกณฑ์คะแนน" },
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next: nextParam } = await searchParams;
  if (!DEMO_AUTH) return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-semibold">Skill Dashboard</h1>
      <p className="mt-1 text-muted">ยังไม่เปิดให้เข้าสู่ระบบ</p>
    </main>
  );
  const next = safeNext(nextParam);
  const users = await loginChoices();
  const staff = users.filter((u) => u.role !== "student");
  const students = users.filter((u) => u.role === "student");

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="mb-8">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium tracking-widest text-accent">PROTOTYPE v0.1 · ANEST SIM + SPOT THE SCAM</span>
          <MockBadge />
        </div>
        <h1 className="text-3xl font-semibold">Skill Dashboard</h1>
        <p className="mt-1 max-w-2xl text-muted">วิเคราะห์ทักษะผู้เรียนจากการเล่นเกม · ทุกคนและทุกคะแนนเป็นข้อมูลสมมติ</p>
        {error && (
          <p role="alert" id="login-error" className="mt-3 rounded-md bg-[#f8e0de] px-3 py-2 text-sm text-bad">
            {error === "login" ? "รหัสนักศึกษา/อีเมล หรือ PIN ไม่ถูกต้อง ลองใหม่อีกครั้ง" : "ไม่พบผู้ใช้ที่เลือก ลองใหม่อีกครั้ง"}
          </p>
        )}
      </div>

      <section className="mb-8 rounded-xl border-2 border-accent bg-surface p-6 shadow-sm" aria-labelledby="cmu-login">
        <h2 id="cmu-login" className="text-xl font-semibold">เข้าสู่ระบบด้วย CMU Account (จำลอง)</h2>
        <p className="text-sm text-muted">บัญชีเดียวใช้ได้ทั้งเกม Spot the Scam และ dashboard</p>
        <More className="mb-3 text-sm">
          ระบบจริงจะส่งไปหน้า login ของมหาวิทยาลัย · เดโมนี้ใช้รหัสนักศึกษาหรืออีเมล CMU สมมติ + PIN เดียวกันทุกบัญชี ไม่มีหน้าสมัคร
        </More>
        <form action={loginWithCmu} className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          {next && <input type="hidden" name="next" value={next} />}
          <label className="grid gap-1 text-sm">
            <span>รหัสนักศึกษา หรืออีเมล CMU</span>
            <input name="account" required autoComplete="username" inputMode="text" placeholder="เช่น 679990101" autoFocus={error === "login"}
              aria-describedby={error === "login" ? "login-error" : undefined}
              className="w-full min-w-0 rounded-lg border border-field bg-surface px-3 py-2" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>PIN</span>
            <input name="pin" type="password" required autoComplete="current-password" inputMode="numeric"
              className="w-full min-w-0 rounded-lg border border-field bg-surface px-3 py-2" />
          </label>
          <button className="rounded-lg bg-accent px-5 py-2 font-medium text-white hover:opacity-90">เข้าสู่ระบบ</button>
        </form>
        <p className="mt-2 text-xs text-muted">
          บัญชีสำหรับผู้ฟังทดลองเล่น: 679990101 ถึง 679990110 · {DEMO_PIN_IS_DEFAULT ? `PIN ${DEMO_PIN}` : "PIN ตามที่ผู้นำเสนอแจ้ง"} (ข้อมูลสมมติ)
        </p>
        <p className="mt-1 text-xs text-muted">
          ทดลอง: พิมพ์รหัสใหม่ขึ้นต้น 67999 (เช่น 679990199) เข้าได้ แต่จะยังไม่เห็นรายวิชา (เหมือน login มช. จริงที่ระบบยังไม่ผูกวิชา)
        </p>
      </section>

      <h2 className="mb-2 border-t border-line pt-5 text-sm font-medium text-muted">ทางลัดสำหรับผู้นำเสนอ (เลือกบทบาทโดยไม่ต้องกรอกรหัส)</h2>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-line bg-surface/60 p-4">
          <h3 className="mb-3 text-base font-semibold">ผู้สอนและผู้ดูแลระบบ</h3>
          <div className="grid gap-2">
            {staff.map((u) => (
              <form key={u.id} action={loginAs}>
                <input type="hidden" name="user_id" value={u.id} />
                <button className="w-full rounded-lg border border-line px-4 py-3 text-left hover:border-accent hover:bg-accent-soft">
                  <span className="block font-medium">{u.display_name}</span>
                  <span className="block text-sm text-muted">{ROLE_TEXT[u.role]?.desc}</span>
                </button>
              </form>
            ))}
          </div>
          <More summary="อาจารย์แต่ละคนเห็นอะไร" className="mt-3 text-xs">
            อาจารย์ ก. สอนวิสัญญีวิทยา (Anest Sim) sec 1–2 และ GE-DL101 (Spot the Scam) ทุก section และแก้เกณฑ์ได้ · อาจารย์ ข. สอนวิสัญญีวิทยา sec 2 และดูเกณฑ์ได้อย่างเดียว
          </More>
        </section>

        <section className="rounded-xl border border-line bg-surface/60 p-4">
          <h3 className="mb-1 text-base font-semibold">ผู้เรียน (นักศึกษาสมมติ)</h3>
          <p className="mb-3 text-sm text-muted">{students.length} คน รหัสนักศึกษาสมมติ ตัวเลขในวงเล็บคือจำนวนรอบที่เล่นจบ</p>
          <form action={loginAs} className="flex gap-2">
            <label htmlFor="student" className="sr-only">เลือกนักศึกษา</label>
            <select id="student" name="user_id" className="min-w-0 flex-1 rounded-lg border border-field bg-surface px-3 py-2" defaultValue={students[0]?.id}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.student_code} ({s.attempts} รอบ)</option>
              ))}
            </select>
            <button className="rounded-lg bg-accent px-4 py-2 font-medium text-white hover:opacity-90">เข้าสู่ระบบ</button>
          </form>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {[...new Map([students[0], students.find((s) => s.attempts >= 3 && s.id !== students[0]?.id), students.find((s) => s.attempts === 0)]
              .filter((s) => s != null).map((s) => [s.id, s] as const)).values()].map((s) => (
              <form key={s.id} action={loginAs}>
                <input type="hidden" name="user_id" value={s.id} />
                <button className="w-full rounded-md border border-line px-3 py-2 text-left hover:border-accent">
                  {s.student_code}
                  <span className="block text-xs text-muted">{s.attempts === 0 ? "ยังไม่เคยเล่น" : `เล่นแล้ว ${s.attempts} รอบ`}</span>
                </button>
              </form>
            ))}
          </div>
        </section>
      </div>

      <More summary="ข้อมูลในเดโมมาจากไหน" className="mt-8 text-xs">
        ข้อมูลอยู่ในหน่วยความจำ (PGlite) และสร้างใหม่ทุกครั้งที่เปิดเซิร์ฟเวอร์ ยกเว้นเปิดด้วย --keep · เกณฑ์ Anest Sim จากไฟล์ Anest score.xlsx ของคณะแพทยศาสตร์ · เกณฑ์ Spot the Scam จาก docs/spot-the-scam.json
      </More>
    </main>
  );
}
