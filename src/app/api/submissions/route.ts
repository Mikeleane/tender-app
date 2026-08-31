import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { createFromLibrary, listSubmissions } from "@/lib/submissionStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const list = await listSubmissions();
  return NextResponse.json({ submissions: list });
}

export async function POST(req: Request) {
  // Creates a new submission from the demo generator library file
  const body = await req.json().catch(() => ({}));
  const title = String(body?.title ?? "New Submission");
  const client = String(body?.client ?? "");

  const toolDir = path.join(process.cwd(), "tools", "demo-generator");
  const demoPath = path.join(toolDir, "demo_tender_library.json");

  const raw = await fs.readFile(demoPath, "utf8");
  const library = JSON.parse(raw.replace(/^\uFEFF/, ""));

  const created = await createFromLibrary(library, title, client);
  return NextResponse.json({ submission: created });
}
