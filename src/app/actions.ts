"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_AUTH, one } from "@/lib/db";
import { DEMO_PIN, SESSION_COOKIE, homeFor, safeNext, type Role } from "@/lib/auth";

export async function loginAs(formData: FormData) {
  if (!DEMO_AUTH) redirect("/");
  const id = Number(formData.get("user_id"));
  const u = Number.isInteger(id) ? await one<{ id: number; role: Role }>("select id, role from app_user where id = $1", [id]) : undefined;
  if (!u) redirect("/?error=1");
  (await cookies()).set(SESSION_COOKIE, String(u.id), { httpOnly: true, sameSite: "lax", path: "/" });
  redirect(homeFor(u));
}

/** Mock "CMU Account" login (R-30): student code or CMU e-mail + the shared demo PIN. No register page. */
export async function loginWithCmu(formData: FormData) {
  if (!DEMO_AUTH) redirect("/");
  const account = String(formData.get("account") ?? "").trim().toLowerCase();
  const pin = String(formData.get("pin") ?? "");
  const next = safeNext(formData.get("next"));
  let u = account
    ? await one<{ id: number; role: Role }>(
        "select id, role from app_user where student_code = $1 or cmu_account = $1 order by (student_code = $1) desc nulls last, id limit 1", [account])
    : undefined;
  // ponytail: mock only; real system = Entra ID login + admin-linked roster (F1, F5, F6, F23).
  // Any new 67999xxxx code with the demo PIN signs in as an unlinked student (no participant row) to demo slide 13 ask 3.
  if (!u && pin === DEMO_PIN && /^67999\d{4}$/.test(account)) {
    u = await one<{ id: number; role: Role }>(
      `insert into app_user (cmu_account, student_code, display_name, role, can_edit_framework)
       values ($1, $2, $3, 'student', false)
       on conflict (student_code) do nothing
       returning id, role`,
      [`${account}@mock.cmu.ac.th`, account, `นศพ. ${account}`],
    ) ?? await one<{ id: number; role: Role }>("select id, role from app_user where student_code = $1", [account]);
  }
  if (!u || pin !== DEMO_PIN) redirect(`/?error=login${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  (await cookies()).set(SESSION_COOKIE, String(u.id), { httpOnly: true, sameSite: "lax", path: "/" });
  redirect(next ?? homeFor(u));
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}
