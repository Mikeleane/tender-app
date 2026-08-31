import { NextResponse } from "next/server";
import { getSubmission, saveSubmission, duplicateSubmission } from "@/lib/submissionStore";
import { SubmissionSchema } from "@/lib/submissionSchema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(msg: string, err: any, status = 500) {
  return NextResponse.json({ error: msg, details: String(err?.message ?? err) }, { status });
}

export async function GET(_: Request, ctx: any) {
  const { id } = await ctx.params;
  try {
    const sub = await getSubmission(id);
    return NextResponse.json({ submission: sub });
  } catch (e: any) {
    if (e?.code === "ENOENT") return NextResponse.json({ error: "Submission not found", id }, { status: 404 });
    return jsonError("Failed to load submission", e, 500);
  }
}

export async function PUT(req: Request, ctx: any) {
  const { id } = await ctx.params;
  try {
    const current = await getSubmission(id);
    const patch = await req.json().catch(() => ({}));

    const next = SubmissionSchema.parse({
      ...current,
      title: patch.title ?? current.title,
      client: patch.client ?? current.client,
      checklist: patch.checklist ?? current.checklist,
      library: patch.library ?? current.library,
    });

    const saved = await saveSubmission(next as any);
    return NextResponse.json({ submission: saved });
  } catch (e: any) {
    return jsonError("Failed to save submission", e, 500);
  }
}

// POST /api/submissions/[id]?action=duplicate
export async function POST(req: Request, ctx: any) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const action = url.searchParams.get("action");
  try {
    if (action === "duplicate") {
      const copy = await duplicateSubmission(id);
      return NextResponse.json({ submission: copy });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    return jsonError("Failed action", e, 500);
  }
}