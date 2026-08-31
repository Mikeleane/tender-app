import path from "path";
import { promises as fs } from "fs";
import { spawn } from "child_process";
import { getSubmission } from "@/lib/submissionStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function existsSyncSafe(p: string) {
  try { require("fs").accessSync(p); return true; } catch { return false; }
}

function getVenvPython(toolDir: string) {
  const win = path.join(toolDir, ".venv", "Scripts", "python.exe");
  const nix = path.join(toolDir, ".venv", "bin", "python");
  if (existsSyncSafe(win)) return win;
  if (existsSyncSafe(nix)) return nix;
  return "python";
}

function runProcess(cmd: string, args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, shell: false });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => resolve({ code: code ?? 0, stdout, stderr }));
  });
}

async function copyEvidenceIntoPack(repoRoot: string, submissionId: string, packRoot: string) {
  const srcDir = path.join(repoRoot, "data", "submissions", submissionId, "evidence");
  if (!existsSyncSafe(srcDir)) return { copied: 0 };

  const destDir = path.join(packRoot, "Evidence");
  await fs.mkdir(destDir, { recursive: true });

  const entries = await fs.readdir(srcDir).catch(() => []);
  let copied = 0;

  for (const name of entries) {
    const src = path.join(srcDir, name);
    const st = await fs.stat(src).catch(() => null);
    if (!st || !st.isFile()) continue;
    await fs.copyFile(src, path.join(destDir, name));
    copied++;
  }
  return { copied };
}

function normalizeSpace(s: any) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

function csvEscape(s: any) {
  const v = String(s ?? "");
  if (v.includes('"') || v.includes(",") || v.includes("\n") || v.includes("\r")) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function buildStatusSummary(sub: any) {
  const title = normalizeSpace(sub?.title || "Submission");
  const client = normalizeSpace(sub?.client || "");
  const now = new Date().toISOString();

  const items = Array.isArray(sub?.checklist) ? sub.checklist : [];

  const required = items.filter((x: any) => !!x.required && x.status !== "na");
  const requiredDone = required.filter((x: any) => x.status === "done");
  const reqMissing = required.filter((x: any) => x.status !== "done");

  const evSuggested = items.filter((x: any) => normalizeSpace(x?.suggestedEvidenceFile) || normalizeSpace(x?.evidenceType));
  const evMissing = evSuggested.filter((x: any) => x.status !== "na" && !normalizeSpace(x?.evidenceFile));
  const evMissingRequired = evMissing.filter((x: any) => !!x.required);

  const lines: string[] = [];
  lines.push("SUBMISSION STATUS SUMMARY");
  lines.push("=".repeat(28));
  lines.push("");
  lines.push(`Title:  ${title}`);
  if (client) lines.push(`Client: ${client}`);
  lines.push(`Generated: ${now}`);
  lines.push("");
  lines.push("CHECKLIST PROGRESS");
  lines.push("-".repeat(18));
  lines.push(`Required items: ${requiredDone.length}/${required.length} done`);
  lines.push(`Required items NOT done: ${reqMissing.length}${reqMissing.length ? "" : " ✅"}`);
  lines.push("");
  lines.push("EVIDENCE");
  lines.push("-".repeat(8));
  lines.push(`Items with evidence suggestions: ${evSuggested.length}`);
  lines.push(`Missing evidence (required): ${evMissingRequired.length}`);
  lines.push(`Missing evidence (all): ${evMissing.length}`);
  lines.push("");
  lines.push("IN THIS EXPORT");
  lines.push("-".repeat(14));
  lines.push("• 00_Submission_Status_Summary.txt (this)");
  lines.push("• 01_Responsiveness_Matrix.csv");
  lines.push("• 01_Responsiveness_Matrix.md");
  lines.push("• Evidence/ (uploaded evidence files)");
  lines.push("");
  lines.push("NOTES");
  lines.push("-".repeat(5));
  lines.push("• Responsiveness Matrix is a requirement-by-requirement map to speed up checking.");
  lines.push("• Evidence filenames should match 'Suggested filename' where possible.");
  lines.push("");

  return {
    text: lines.join("\n"),
    stats: {
      requiredTotal: required.length,
      requiredDone: requiredDone.length,
      requiredMissing: reqMissing.length,
      evidenceSuggested: evSuggested.length,
      evidenceMissingRequired: evMissingRequired.length,
      evidenceMissingAll: evMissing.length,
    }
  };
}

async function writeSummaryAndMatrixIntoPack(toolDir: string, py: string, packRoot: string, sub: any) {
  const summary = buildStatusSummary(sub);

  const txtName = "00_Submission_Status_Summary.txt";
  await fs.writeFile(path.join(packRoot, txtName), summary.text, "utf8");

  const items = Array.isArray(sub?.checklist) ? sub.checklist : [];

  // CSV matrix
  const csvLines: string[] = [];
  csvLines.push([
    "ID","Category","Requirement","Required","Status","Owner","EvidenceFile","SuggestedEvidenceFile","EvidenceType","Notes"
  ].join(","));

  for (const c of items) {
    csvLines.push([
      csvEscape(c.id),
      csvEscape(c.category || "General"),
      csvEscape(normalizeSpace(c.item)),
      csvEscape(!!c.required ? "yes" : "no"),
      csvEscape(c.status || "todo"),
      csvEscape(c.owner || ""),
      csvEscape(c.evidenceFile || ""),
      csvEscape(c.suggestedEvidenceFile || ""),
      csvEscape(c.evidenceType || ""),
      csvEscape(c.notes || ""),
    ].join(","));
  }

  await fs.writeFile(path.join(packRoot, "01_Responsiveness_Matrix.csv"), csvLines.join("\n"), "utf8");

  // Markdown matrix (nice to read)
  const md: string[] = [];
  md.push("# Responsiveness Matrix");
  md.push("");
  md.push(`**Title:** ${normalizeSpace(sub?.title || "")}`);
  if (normalizeSpace(sub?.client || "")) md.push(`**Client:** ${normalizeSpace(sub?.client || "")}`);
  md.push(`**Generated:** ${new Date().toISOString()}`);
  md.push("");
  md.push("| ID | Category | Requirement | Status | Required | Evidence | Suggested |");
  md.push("|---:|---|---|---|---|---|---|");
  for (const c of items) {
    const ev = normalizeSpace(c.evidenceFile || "");
    const sug = normalizeSpace(c.suggestedEvidenceFile || "");
    md.push(`| ${String(c.id)} | ${normalizeSpace(c.category || "General")} | ${normalizeSpace(c.item)} | ${String(c.status || "todo")} | ${c.required ? "Yes" : "No"} | ${ev || "—"} | ${sug || "—"} |`);
  }
  md.push("");
  await fs.writeFile(path.join(packRoot, "01_Responsiveness_Matrix.md"), md.join("\n"), "utf8");

  // Optional PDF summary if reportlab exists (keep your previous behavior)
  const pdfPath = path.join(packRoot, "00_Submission_Status_Summary.pdf");
  const pyPdfCode =
`import sys, textwrap
txt_path = sys.argv[1]
pdf_path = sys.argv[2]
text = open(txt_path, "r", encoding="utf-8").read()
try:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    from reportlab.lib.units import mm
except Exception:
    print("NO_REPORTLAB")
    sys.exit(0)
w, h = A4
c = canvas.Canvas(pdf_path, pagesize=A4)
y = h - 20*mm
c.setFont("Helvetica-Bold", 16)
c.drawString(20*mm, y, "Submission Status Summary")
y -= 10*mm
c.setFont("Helvetica", 10)
wrap_width = 110
for raw_line in text.splitlines():
    line = raw_line.rstrip("\\n")
    if not line:
        y -= 4*mm
        if y < 20*mm:
            c.showPage(); y = h - 20*mm; c.setFont("Helvetica", 10)
        continue
    for chunk in textwrap.wrap(line, width=wrap_width) or [""]:
        c.drawString(20*mm, y, chunk)
        y -= 4*mm
        if y < 20*mm:
            c.showPage(); y = h - 20*mm; c.setFont("Helvetica", 10)
c.save()
print("OK_PDF")`;

  const txtPath = path.join(packRoot, txtName);
  const run = await runProcess(py, ["-c", pyPdfCode, txtPath, pdfPath], toolDir);
  return { summary, pdfAttempt: run.code === 0 ? run.stdout.trim() : (run.stderr || "").trim() };
}

export async function POST(_: Request, ctx: any) {
  const { id } = await ctx.params;

  const repoRoot = process.cwd();
  const toolDir = path.join(repoRoot, "tools", "demo-generator");
  const generator = path.join(toolDir, "generate_submission_pack.py");

  if (!existsSyncSafe(generator)) return new Response(`Missing generator script: ${generator}`, { status: 500 });

  const venvWin = path.join(toolDir, ".venv", "Scripts", "python.exe");
  const venvNix = path.join(toolDir, ".venv", "bin", "python");
  if (!existsSyncSafe(venvWin) && !existsSyncSafe(venvNix)) {
    return new Response("Python venv not found in tools/demo-generator/.venv. Run: .\\scripts\\export-demo.ps1 once.", { status: 500 });
  }

  const sub = await getSubmission(id);

  const tmpDir = path.join(toolDir, "tmp-submissions");
  await fs.mkdir(tmpDir, { recursive: true });
  const inputJson = path.join(tmpDir, `${sub.id}.json`);
  await fs.writeFile(inputJson, JSON.stringify(sub.library, null, 2), "utf8");

  const exportsDir = path.join(repoRoot, "exports");
  const outDir = path.join(exportsDir, `sub-${sub.id}`);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const zipPath = path.join(exportsDir, `Submission_${sub.id}_${stamp}.zip`);

  await fs.mkdir(exportsDir, { recursive: true });
  await fs.mkdir(outDir, { recursive: true });

  const py = getVenvPython(toolDir);

  const args = [generator, "--input", inputJson, "--outdir", outDir, "--zip", zipPath];
  const run1 = await runProcess(py, args, toolDir);
  if (run1.code !== 0) {
    return new Response(
      ["Generator failed.", `Command: ${py} ${args.join(" ")}`, "", "--- STDOUT ---", run1.stdout || "(none)", "", "--- STDERR ---", run1.stderr || "(none)"].join("\n"),
      { status: 500 }
    );
  }

  const packRoot = path.join(outDir, "DEMO_Submission_Pack");

  const ev = await copyEvidenceIntoPack(repoRoot, sub.id, packRoot);
  const sum = await writeSummaryAndMatrixIntoPack(toolDir, py, packRoot, sub);

  const pyZipCode =
`import sys, zipfile
from pathlib import Path
root = Path(sys.argv[1])
zip_path = Path(sys.argv[2])
if zip_path.exists(): zip_path.unlink()
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for p in root.rglob("*"):
        if p.is_file():
            z.write(p, p.relative_to(root).as_posix())
print("OK_ZIP")`;

  const run2 = await runProcess(py, ["-c", pyZipCode, packRoot, zipPath], toolDir);
  if (run2.code !== 0) {
    return new Response(
      ["Re-zip failed.", `Command: ${py} -c <zip_code> ${packRoot} ${zipPath}`, "", "--- STDOUT ---", run2.stdout || "(none)", "", "--- STDERR ---", run2.stderr || "(none)"].join("\n"),
      { status: 500 }
    );
  }

  const zipBuf = await fs.readFile(zipPath);
  const fileName = path.basename(zipPath);

  return new Response(zipBuf, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Evidence-Copied": String(ev.copied),
      "X-Required-Missing": String(sum.summary.stats.requiredMissing),
      "X-Evidence-Missing-Required": String(sum.summary.stats.evidenceMissingRequired),
      "X-Summary-PDF": String(sum.pdfAttempt || ""),
    },
  });
}