import { NextResponse } from "next/server";
import { DEMO_AUTH, one } from "@/lib/db";
import { SESSION_COOKIE, homeFor, safeNext, type Role } from "@/lib/auth";
import { formId } from "@/lib/form";

// Demo-only deep link: /demo-login?user=2&next=/instructor  (handy for presenting and screenshots).
// ponytail: remove together with the cookie login when CMU OAuth lands.
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!DEMO_AUTH) return NextResponse.redirect(new URL("/", url));
  const u = await one<{ id: number; role: Role }>("select id, role from app_user where id = $1", [formId(url.searchParams.get("user"))]);
  if (!u) return NextResponse.redirect(new URL("/?error=1", url));
  const target = safeNext(url.searchParams.get("next")) ?? homeFor(u);
  const res = NextResponse.redirect(new URL(target, url));
  res.cookies.set(SESSION_COOKIE, String(u.id), { httpOnly: true, sameSite: "lax", path: "/" });
  return res;
}
