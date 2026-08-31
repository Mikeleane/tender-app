import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { getSubmission } from "@/lib/submissionStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Severity = "high" | "medium" | "low";

type RedFlag = {
  severity: Severity;
  code: string;
  title: string;
  detail: string;
  checklistId?: string;
};

type FixSuggestion = {
  severity: Severity;
  title: string;
  detail: string;
  checklistId?: string;
  action: {
    type:
      | "complete_item"
      | "assign_owner"
      | "upload_evidence"
      | "replace_placeholder"
      | "fill_metadata"
      | "review_na";
    checklistId?: string;
    suggestedFileName?: string;
    suggestedValue?: string;
  };
};

function normalizeSpace(s: any) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

async function listEvidenceFiles(repoRoot: string, submissionId: string): Promise<string[]> {
  const dir = path.join(repoRoot, "data", "submissions", submissionId, "evidence");
  try {
    const entries = await fs.readdir(dir);
    return entries.filter((x) => !!x);
  } catch {
    return [];
  }
}

function computeRedFlags(sub: any, evidenceFiles: string[]): RedFlag[] {
  const flags: RedFlag[] = [];
  const items = Array.isArray(sub?.checklist) ? sub.checklist : [];

  const required = items.filter((x: any) => !!x.required && x.status !== "na");
  const reqNotDone = required.filter((x: any) => x.status !== "done");

  const suggestedEv = items.filter((x: any) => normalizeSpace(x?.suggestedEvidenceFile) || normalizeSpace(x?.evidenceType));
  const evMissing = suggestedEv.filter((x: any) => x.status !== "na" && !normalizeSpace(x?.evidenceFile));
  const evMissingRequired = evMissing.filter((x: any) => !!x.required);

  if (reqNotDone.length) {
    flags.push({
      severity: "high",
      code: "REQ_NOT_DONE",
      title: "Required checklist items not done",
      detail: `${reqNotDone.length} required item(s) are not marked Done.`,
    });

    for (const c of reqNotDone.slice(0, 10)) {
      flags.push({
        severity: "high",
        code: "REQ_ITEM",
        title: "Required item incomplete",
        detail: `[${normalizeSpace(c.category || "General")}] ${normalizeSpace(c.item)} (status: ${c.status || "todo"})`,
        checklistId: String(c.id ?? ""),
      });
    }
  }

  if (evMissingRequired.length) {
    flags.push({
      severity: "high",
      code: "EVIDENCE_MISSING_REQUIRED",
      title: "Missing required evidence",
      detail: `${evMissingRequired.length} required evidence item(s) have no uploaded file.`,
    });

    for (const c of evMissingRequired.slice(0, 10)) {
      const sug = normalizeSpace(c.suggestedEvidenceFile);
      const typ = normalizeSpace(c.evidenceType);
      const hint = [typ ? `type: ${typ}` : "", sug ? `suggested: ${sug}` : ""].filter(Boolean).join(" | ");
      flags.push({
        severity: "high",
        code: "EVIDENCE_ITEM",
        title: "Required evidence missing",
        detail: `[${normalizeSpace(c.category || "General")}] ${normalizeSpace(c.item)}${hint ? ` (${hint})` : ""}`,
        checklistId: String(c.id ?? ""),
      });
    }
  }

  const placeholders = evidenceFiles.filter((f) => f.toLowerCase().endsWith(".placeholder.txt"));
  if (placeholders.length) {
    flags.push({
      severity: "medium",
      code: "EVIDENCE_PLACEHOLDERS",
      title: "Evidence placeholders still present",
      detail: `${placeholders.length} placeholder(s) exist in the evidence folder (replace with real files).`,
    });
  }

  const noOwner = reqNotDone.filter((x: any) => !normalizeSpace(x.owner));
  if (noOwner.length) {
    flags.push({
      severity: "medium",
      code: "REQ_NO_OWNER",
      title: "Incomplete required items have no owner assigned",
      detail: `${noOwner.length} incomplete required item(s) have no owner assigned.`,
    });
  }

  const reqNa = items.filter((x: any) => !!x.required && x.status === "na");
  if (reqNa.length >= 3) {
    flags.push({
      severity: "low",
      code: "REQ_TOO_MANY_NA",
      title: "Many required items marked N/A",
      detail: `${reqNa.length} required item(s) are marked N/A. Double-check this is defensible.`,
    });
  }

  if (!normalizeSpace(sub?.title)) {
    flags.push({ severity: "low", code: "META_NO_TITLE", title: "Submission has no title", detail: "Add a specific submission title." });
  }
  if (!normalizeSpace(sub?.client)) {
    flags.push({ severity: "low", code: "META_NO_CLIENT", title: "Submission has no client name", detail: "Add the client/procuring entity name." });
  }

  const seen = new Set<string>();
  return flags.filter((f) => {
    const k = `${f.severity}|${f.code}|${f.detail}|${f.checklistId || ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function toBaseNameMaybe(p: string) {
  const s = normalizeSpace(p);
  if (!s) return "";
  try {
    return path.basename(s);
  } catch {
    return s;
  }
}

function computeFixSuggestions(sub: any, evidenceFiles: string[]): FixSuggestion[] {
  const items = Array.isArray(sub?.checklist) ? sub.checklist : [];
  const fixes: FixSuggestion[] = [];

  const required = items.filter((x: any) => !!x.required && x.status !== "na");
  const reqNotDone = required.filter((x: any) => x.status !== "done");

  // Complete required items
  for (const c of reqNotDone.slice(0, 12)) {
    fixes.push({
      severity: "high",
      title: "Complete required item",
      detail: `[${normalizeSpace(c.category || "General")}] ${normalizeSpace(c.item)} (status: ${c.status || "todo"})`,
      checklistId: String(c.id ?? ""),
      action: { type: "complete_item", checklistId: String(c.id ?? "") },
    });
  }

  // Assign owners (only for incomplete required)
  const noOwner = reqNotDone.filter((x: any) => !normalizeSpace(x.owner));
  for (const c of noOwner.slice(0, 12)) {
    fixes.push({
      severity: "medium",
      title: "Assign an owner",
      detail: `[${normalizeSpace(c.category || "General")}] ${normalizeSpace(c.item)} (no owner assigned)`,
      checklistId: String(c.id ?? ""),
      action: { type: "assign_owner", checklistId: String(c.id ?? ""), suggestedValue: "TBD" },
    });
  }

  // Upload missing required evidence
  const suggestedEv = items.filter((x: any) => normalizeSpace(x?.suggestedEvidenceFile) || normalizeSpace(x?.evidenceType));
  const evMissingRequired = suggestedEv.filter((x: any) => !!x.required && x.status !== "na" && !normalizeSpace(x?.evidenceFile));
  for (const c of evMissingRequired.slice(0, 15)) {
    const sug = normalizeSpace(c.suggestedEvidenceFile);
    const typ = normalizeSpace(c.evidenceType);
    const base = toBaseNameMaybe(sug);
    const hint = [typ ? `type: ${typ}` : "", base ? `suggested filename: ${base}` : ""].filter(Boolean).join(" | ");

    fixes.push({
      severity: "high",
      title: "Upload required evidence",
      detail: `[${normalizeSpace(c.category || "General")}] ${normalizeSpace(c.item)}${hint ? ` (${hint})` : ""}`,
      checklistId: String(c.id ?? ""),
      action: { type: "upload_evidence", checklistId: String(c.id ?? ""), suggestedFileName: base || "" },
    });
  }

  // Replace placeholders
  const placeholders = evidenceFiles.filter((f) => f.toLowerCase().endsWith(".placeholder.txt"));
  for (const p of placeholders.slice(0, 10)) {
    fixes.push({
      severity: "medium",
      title: "Replace placeholder evidence",
      detail: `Replace ${p} with the real file (or delete it if not needed).`,
      action: { type: "replace_placeholder", suggestedFileName: p },
    });
  }

  // Review N/A on required items
  const reqNa = items.filter((x: any) => !!x.required && x.status === "na");
  if (reqNa.length >= 1) {
    fixes.push({
      severity: "low",
      title: "Review required items marked N/A",
      detail: `${reqNa.length} required item(s) are marked N/A. Confirm this is acceptable and defensible.`,
      action: { type: "review_na" },
    });
  }

  // Fill metadata
  if (!normalizeSpace(sub?.title)) {
    fixes.push({ severity: "low", title: "Add submission title", detail: "Add a specific title (project + client).", action: { type: "fill_metadata", suggestedValue: "Title" } });
  }
  if (!normalizeSpace(sub?.client)) {
    fixes.push({ severity: "low", title: "Add client name", detail: "Add the client/procuring entity name.", action: { type: "fill_metadata", suggestedValue: "Client" } });
  }

  // De-dupe
  const seen = new Set<string>();
  const out = fixes.filter((f) => {
    const k = `${f.severity}|${f.title}|${f.detail}|${f.checklistId || ""}|${f.action.type}|${f.action.suggestedFileName || ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Sort: high → medium → low
  const rank = { high: 0, medium: 1, low: 2 } as const;
  out.sort((a, b) => rank[a.severity] - rank[b.severity]);

  return out;
}

export async function GET(req: Request, ctx: any) {
  const { id } = await ctx.params;
  const repoRoot = process.cwd();
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") || "";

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

  const flags = computeRedFlags(sub, evidenceFiles);
  const counts = {
    high: flags.filter((f) => f.severity === "high").length,
    medium: flags.filter((f) => f.severity === "medium").length,
    low: flags.filter((f) => f.severity === "low").length,
  };

  const fixes = computeFixSuggestions(sub, evidenceFiles);
  const fixCounts = {
    high: fixes.filter((f) => f.severity === "high").length,
    medium: fixes.filter((f) => f.severity === "medium").length,
    low: fixes.filter((f) => f.severity === "low").length,
  };

  // mode=fixes just returns the key stuff (handy for UI)
  if (mode === "fixes") {
    return NextResponse.json({ ok: true, id, fixCounts, fixes, evidenceFiles });
  }

  return NextResponse.json({ ok: true, id, counts, flags, fixCounts, fixes, evidenceFiles });
}