import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_AUTH, one } from "./db";

// ponytail: demo login via cookie (no password). Real system: CMU Account OAuth via Supabase Auth.

export type Role = "student" | "instructor" | "admin";
export interface User {
  id: number;
  cmu_account: string;
  display_name: string;
  role: Role;
  can_edit_framework: boolean;
  student_code: string | null;
}

export const SESSION_COOKIE = "demo_user";

/** Shared PIN for the mock "CMU Account" login (D-30). Mock only, not a secret; override with DEMO_PIN in .env.local. */
export const DEMO_PIN = process.env.DEMO_PIN || "1234";
/** The login page prints the PIN only while it is the public default, never a value someone set on purpose. */
export const DEMO_PIN_IS_DEFAULT = !process.env.DEMO_PIN;

/**
 * Same-site path only, so a login link can't send the user to another host.
 * Browsers treat "\" like "/" and drop tabs/newlines, so "/\evil.example" would leave the site: reject those first.
 */
export function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || !next.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(next)) return null;
  try {
    return new URL(next, "http://same.site").origin === "http://same.site" ? next : null;
  } catch {
    return null;
  }
}

export async function currentUser(): Promise<User | null> {
  if (!DEMO_AUTH) return null; // the cookie holds only a user number that anyone can type
  const id = Number((await cookies()).get(SESSION_COOKIE)?.value);
  if (!Number.isInteger(id)) return null;
  return (await one<User>(
    "select id, cmu_account, display_name, role, can_edit_framework, student_code from app_user where id = $1", [id])) ?? null;
}

export const homeFor = (u: Pick<User, "role">) =>
  u.role === "student" ? "/me" : u.role === "instructor" ? "/instructor" : "/admin";

/** Server-side guard used by every page: wrong role goes back to its own home. */
export async function requireRole(...roles: Role[]): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/");
  if (!roles.includes(u.role)) redirect(homeFor(u));
  return u;
}
