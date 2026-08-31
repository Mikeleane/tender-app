import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { spawn } from "child_process";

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

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    const hint = String(form.get("hint") ?? "").trim();

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Missing form-data file field 'file'." }, { status: 400 });
    }

    const repoRoot = process.cwd();
    const toolDir = path.join(repoRoot, "tools", "demo-generator");
    const extractor = path.join(repoRoot, "tools", "research", "extract_pdf_text.py");

    if (!existsSyncSafe(extractor)) {
      return NextResponse.json({ error: `Missing extractor: ${extractor}` }, { status: 500 });
    }

    const tmpDir = path.join(repoRoot, "data", "research");
    await fs.mkdir(tmpDir, { recursive: true });

    const safeName = (file.name || "upload.pdf").replace(/[^\w.\-]+/g, "_");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const savedPath = path.join(tmpDir, `${stamp}__${safeName}`);

    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(savedPath, buf);

    const py = getVenvPython(toolDir);
    const { code, stdout, stderr } = await runProcess(py, [extractor, "--in", savedPath], repoRoot);

    if (code !== 0) {
      return NextResponse.json(
        {
          error: "PDF extraction failed",
          code,
          stderr: stderr || "(none)",
          stdout: stdout || "(none)",
        },
        { status: 500 }
      );
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(stdout.trim());
    } catch {
      parsed = { ok: false, error: "Extractor returned non-JSON output", raw: stdout };
    }

    if (!parsed?.ok) {
      return NextResponse.json({ error: "Extractor reported failure", detail: parsed }, { status: 500 });
    }

    const extractedText = String(parsed.text ?? "");
    const dossier = {
      meta: {
        filename: safeName,
        savedAs: path.basename(savedPath),
        hint,
        pages: parsed.pages ?? null,
        extractedChars: extractedText.length,
      },
      client: { name: "Dar Global (as named in call)", confidence: "medium", notes: ["Confirm procurement contact + representative roles."] },
      project: { title: "Simaisma Master Plan, Doha, Qatar — Trump International Golf Club", confidence: "medium", notes: ["Confirm final naming + reporting line."] },
      constraints: {
        water: ["Water source unknown (TSE/desal/blend).", "Water quality risks (salinity/TDS) flagged in call."],
        climate: ["Arid environment; high ET periods; wind/dust likely."],
        logistics: ["Five site visits referenced; check feasibility + access rules."],
      },
      deliverables: {
        workflow: ["Procore submissions/approvals referenced."],
        formats: ["AutoCAD 2025 DWG (xrefs bound) + plot/PDF.", "Editable Word + PDF; metric; English."],
        multiBrand: ["Minimum 3 brands referenced (Rain Bird / Toro / Hunter)."],
      },
      clarifications: [
        "Confirm water source(s), storage, distribution constraints.",
        "Provide water-quality lab results (salinity/TDS, chlorides, SAR, etc.).",
        "Confirm scope boundaries for pump station, filtration, sensors, central control responsibilities.",
        "Confirm Procore workflow, naming conventions, turnaround times.",
        "Confirm access/permits/inductions for site visits.",
      ],
      winThemes: [
        "Operational readiness: commissioning + grow-in support reduces risk.",
        "Water efficiency under arid constraints: monitoring + tuning plan.",
        "Multi-brand neutrality: performance spec + matrices ease procurement.",
      ],
    };

    return NextResponse.json({ ok: true, dossier, extractedText });
  } catch (e: any) {
    return NextResponse.json({ error: "Research parsing failed", detail: String(e?.message ?? e) }, { status: 500 });
  }
}