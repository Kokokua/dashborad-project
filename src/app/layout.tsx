import type { Metadata } from "next";
import { Anuphan, IBM_Plex_Sans_Thai } from "next/font/google";
import "./globals.css";

const body = IBM_Plex_Sans_Thai({
  variable: "--font-body",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600"],
});

const head = Anuphan({
  variable: "--font-head",
  subsets: ["thai", "latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Skill Dashboard",
  description: "Prototype v0.1: วิเคราะห์ทักษะผู้เรียนจากเกมเพื่อการเรียนรู้ (ข้อมูลสมมติ)",
};

// Everything reads live from the in-memory DB and the session cookie.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th">
      <body className={`${body.variable} ${head.variable} antialiased`}>{children}</body>
    </html>
  );
}
