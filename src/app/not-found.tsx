import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold">ไม่พบหน้านี้</h1>
      <p className="mt-2 text-muted">ลิงก์อาจผิด หรือบัญชีนี้ไม่มีสิทธิ์ดูข้อมูลนี้</p>
      <Link href="/" className="mt-5 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-white hover:opacity-90">กลับหน้าแรก</Link>
    </main>
  );
}
