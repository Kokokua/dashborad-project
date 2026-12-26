"use client";
import Link from "next/link";

/** Shown when a page or a form fails unexpectedly. Writes are transactions, so nothing is half saved. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold">เปิดหน้านี้ไม่ได้</h1>
      <p className="mt-2 text-muted">เกิดข้อผิดพลาดในระบบ ถ้ากำลังส่งฟอร์มอยู่ ข้อมูลยังไม่ถูกบันทึก · ถ้าแนบไฟล์ ลองใช้ไฟล์ที่เล็กกว่า 1 MB</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button onClick={reset} className="rounded-lg bg-accent px-4 py-2 font-medium text-white hover:opacity-90">ลองอีกครั้ง</button>
        <Link href="/" className="rounded-lg border border-accent px-4 py-2 text-accent hover:bg-accent-soft">กลับหน้าแรก</Link>
      </div>
    </main>
  );
}
