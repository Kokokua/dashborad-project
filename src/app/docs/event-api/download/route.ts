import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { DOC_FILES, readDoc, type DocKey } from "../files";

// GET /docs/event-api/download?file=spec|standard|spot-the-scam|template  -> the file as an attachment (any logged-in role)
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new NextResponse("login required", { status: 401 });
  const key = new URL(req.url).searchParams.get("file") ?? "";
  if (!Object.hasOwn(DOC_FILES, key)) return new NextResponse("not found", { status: 404 });
  const name = DOC_FILES[key as DocKey];
  return new NextResponse(await readDoc(key as DocKey, user.role === "admin"), {
    headers: {
      "content-type": `${name.endsWith(".json") ? "application/json" : "text/markdown"}; charset=utf-8`,
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store", // the admin copy holds working demo keys
    },
  });
}
