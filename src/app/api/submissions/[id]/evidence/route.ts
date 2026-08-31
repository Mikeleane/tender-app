import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { getSubmission, saveSubmission } from "@/lib/submissionStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeFileName(name: string) {
  const base = path.basename(String(name || "evidence.bin"));
  const cleaned = base
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "")
    .slice(0, 120);
  return cleaned || "evidence.bin";
}

function splitExt(name: string) {
  const base = String(name || "");
  const i = base.lastIndexOf(".");
  if (i <= 0) return { stem: base, ext: "" };
  return { stem: base.slice(0, i), ext: base.slice(i) };
}

async function chooseNonClobberPath(dir: string, desiredName: string) {
  const desiredSafe = safeFileName(desiredName);
  const { stem, ext } = splitExt(desiredSafe);

  // If doesn't exist, use it
  const first = path.join(dir, desiredSafe);
  try { await fs.access(first); } catch { return { full: first, name: desiredSafe }; }

  // Otherwise suffix _2, _3...
  for (let n = 2; n <= 50; n++) {
    const candidate = `${stem}_${n}${ext}`;
    const full = path.join(dir, candidate);
    try { await fs.access(full); } catch { return { full, name: candidate }; }
  }

  // Worst-case fallback
  const fallback = path.join(dir, `${stem}_${Date.now()}${ext}`);
  return { full: fallback, name: path.basename(fallback) };
}

export async function POST(req: Request, ctx: any) {
  const { id } = await ctx.params;

  const form = await req.formData();
  const itemId = String(form.get("itemId") ?? "");
  const file = form.get("file") as any;

  if (!itemId) return NextResponse.json({ error: "Missing itemId" }, { status: 400 });
  if (!file || typeof file.arrayBuffer !== "function") {
    return NextResponse.json({ error: "Missing file (field name: file)" }, { status: 400 });
  }

  const sub = await getSubmission(id);
  const item = (sub.checklist || []).find((c: any) => c.id === itemId);

  // If the checklist has a suggestedEvidenceFile like "Evidence/Org_Chart.pdf",
  // we use its basename as the stored filename: "Org_Chart.pdf".
  const suggested = String(item?.suggestedEvidenceFile || "").trim();
  const suggestedBase = suggested ? path.basename(suggested) : "";

  const originalName = safeFileName(file.name || "evidence.bin");
  const desiredName = suggestedBase ? safeFileName(suggestedBase) : originalName;

  const evidenceDir = path.join(process.cwd(), "data", "submissions", id, "evidence");
  await fs.mkdir(evidenceDir, { recursive: true });

  const chosen = await chooseNonClobberPath(evidenceDir, desiredName);

  const bytes = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(chosen.full, bytes);

  const nextChecklist = (sub.checklist || []).map((c: any) =>
    c.id === itemId ? { ...c, evidenceFile: chosen.name } : c
  );

  const saved = await saveSubmission({ ...(sub as any), checklist: nextChecklist } as any);

  return NextResponse.json({
    ok: true,
    storedAs: chosen.name,
    desiredName,
    originalName,
    submission: saved,
  });
}

export async function GET() {
  return NextResponse.json({ ok: true, note: "POST formData fields: itemId, file" });
}