"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formId } from "@/lib/form";
import { importResults, type ImportOutcome } from "@/lib/import-results";
import { clearFrameworkCache } from "@/lib/ingest";

/** Checks the file (mode=check, writes nothing) or imports it. */
export async function runImport(_prev: ImportOutcome | null, form: FormData): Promise<ImportOutcome> {
  const user = await requireRole("instructor");
  const dryRun = form.get("mode") !== "import";
  try {
    const r = await (await getDb()).transaction((tx) =>
      importResults(tx, { user, courseId: formId(form.get("course")), text: String(form.get("results") ?? ""), dryRun }));
    if (r.ok && !dryRun) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    clearFrameworkCache();
    console.error("[import] failed", e);
    return { ok: false, errors: ["เกิดข้อผิดพลาดภายใน ยังไม่ได้บันทึกอะไร"] };
  }
}
