import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { getSubmission, saveSubmission } from "@/lib/submissionStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FixAction =
  | { type: "complete_item"; checklistId: string; status?: "todo" | "draft" | "done" | "na" }
  | { type: "assign_owner"; checklistId: string; owner: string }
  | { type: "set_status_bulk"; checklistIds: string[]; status: "todo" | "draft" | "done" | "na" }
  | { type: "link_evidence"; checklistId: string; fileName: string }
  | { type: "auto_link_evidence" }
  | { type: "delete_placeholder"; fileName: string }
  | { type: "fill_metadata"; field: "title" | "client"; value: string };

function norm(s: any) {
  return String(s ?? "").trim();
}

function baseNameMaybe(p: string) {
  const s = norm(p);
  if (!s) return "";
  try {
    return path.basename(s);
  } catch {
    return s;
  }
}

async function listEvidenceFiles(repoRoot: string, submissionId: string): Promise<string[]> {
  const dir = path.join(repoRoot, "data", "submissions", submissionId, "evidence");
  try {
    const entries = await fs.readdir(dir);
    return entries.filter(Boolean);
  } catch {
    return [];
  }
}

async function deletePlaceholder(repoRoot: string, submissionId: string, fileName: string) {
  const safe = norm(fileName);
  if (!safe.toLowerCase().endsWith(".placeholder.txt")) return { ok: false, reason: "Not a placeholder file" };
  const full = path.join(repoRoot, "data", "submissions", submissionId, "evidence", safe);
  try {
    await fs.unlink(full);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, reason: String(e?.message ?? e) };
  }
}

function applyOne(sub: any, action: FixAction, evidenceFiles: string[]) {
  const out = { applied: false, note: "" };

  const checklist = Array.isArray(sub?.checklist) ? [...sub.checklist] : [];
  const findIdx = (id: string) => checklist.findIndex((x: any) => String(x?.id ?? "") === String(id));

  if (action.type === "complete_item") {
    const idx = findIdx(action.checklistId);
    if (idx < 0) return { applied: false, note: "Checklist item not found" };
    checklist[idx] = { ...checklist[idx], status: action.status ?? "done" };
    return { applied: true, note: `Set status=${action.status ?? "done"} for ${action.checklistId}`, checklist };
  }

  if (action.type === "assign_owner") {
    const idx = findIdx(action.checklistId);
    if (idx < 0) return { applied: false, note: "Checklist item not found" };
    checklist[idx] = { ...checklist[idx], owner: norm(action.owner) };
    return { applied: true, note: `Assigned owner for ${action.checklistId}`, checklist };
  }

  if (action.type === "set_status_bulk") {
    const ids = new Set((action.checklistIds || []).map(String));
    let changed = 0;
    for (let i = 0; i < checklist.length; i++) {
      if (ids.has(String(checklist[i]?.id ?? ""))) {
        checklist[i] = { ...checklist[i], status: action.status };
        changed++;
      }
    }
    return { applied: changed > 0, note: `Bulk set status=${action.status} for ${changed} item(s)`, checklist };
  }

  if (action.type === "link_evidence") {
    const idx = findIdx(action.checklistId);
    if (idx < 0) return { applied: false, note: "Checklist item not found" };
    const name = baseNameMaybe(action.fileName);
    checklist[idx] = { ...checklist[idx], evidenceFile: name };
    return { applied: true, note: `Linked evidence '${name}' to ${action.checklistId}`, checklist };
  }

  if (action.type === "auto_link_evidence") {
    // Match by suggestedEvidenceFile basename -> evidence file list
    let changed = 0;
    const filesLower = evidenceFiles.map((f) => ({ f, l: f.toLowerCase() }));
    for (let i = 0; i < checklist.length; i++) {
      const c: any = checklist[i];
      if (c?.status === "na") continue;
      if (norm(c?.evidenceFile)) continue;

      const sug = baseNameMaybe(c?.suggestedEvidenceFile || "");
      if (!sug) continue;

      const target = sug.toLowerCase();
      const hit = filesLower.find((x) => x.l === target);
      if (hit) {
        checklist[i] = { ...c, evidenceFile: hit.f };
        changed++;
      }
    }
    return { applied: changed > 0, note: `Auto-linked ${changed} evidence file(s)`, checklist };
  }

  if (action.type === "fill_metadata") {
    const v = norm(action.value);
    if (!v) return { applied: false, note: "Empty value" };
    const next = { ...sub, [action.field]: v };
    return { applied: true, note: `Set ${action.field}`, sub: next };
  }

  // delete_placeholder handled outside (needs fs)
  return { applied: false, note: "Unknown action type" };
}

export async function POST(req: Request, ctx: any) {
  const { id } = await ctx.params;
  const repoRoot = process.cwd();

  const body = await req.json().catch(() => ({}));
  const actions: FixAction[] = Array.isArray(body?.actions)
    ? body.actions
    : body?.action
      ? [body.action]
      : [];

  if (!actions.length) {
    return NextResponse.json({ ok: false, error: "No action(s) provided" }, { status: 400 });
  }

  let sub: any;
  try {
    sub = await getSubmission(id);
  } catch (e: any) {
    if (e?.code === "ENOENT") {
      return NextResponse.json({ ok: false, error: "Submission not found", id }, { status: 404 });
    }
    throw e;
  }
const evidenceFiles = await listEvidenceFiles(repoRoot, id);

  let nextSub: any = { ...sub };
  let nextChecklist: any[] = Array.isArray(sub?.checklist) ? [...sub.checklist] : [];
  const appliedNotes: string[] = [];
  let appliedCount = 0;

  for (const a of actions) {
    if (a.type === "delete_placeholder") {
      const r = await deletePlaceholder(repoRoot, id, a.fileName);
      if (r.ok) { appliedCount++; appliedNotes.push(`Deleted placeholder ${a.fileName}`); }
      else appliedNotes.push(`Could not delete placeholder: ${r.reason}`);
      continue;
    }

    const r: any = applyOne({ ...nextSub, checklist: nextChecklist }, a, evidenceFiles);

    if (r.sub) nextSub = r.sub;
    if (r.checklist) nextChecklist = r.checklist;

    if (r.applied) { appliedCount++; appliedNotes.push(r.note || "Applied"); }
    else appliedNotes.push(r.note || "Not applied");
  }

  nextSub = { ...nextSub, checklist: nextChecklist };

  const saved = await saveSubmission(nextSub);

  return NextResponse.json({
    ok: true,
    id,
    appliedCount,
    notes: appliedNotes,
    submission: saved,
  });
}