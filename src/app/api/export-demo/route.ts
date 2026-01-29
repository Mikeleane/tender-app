import path from "path";
import { promises as fs } from "fs";
import { spawn } from "child_process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function existsSyncSafe(p: string) {
  try {
    require("fs").accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function getVenvPython(toolDir: string) {
  // Windows venv path
  const win = path.join(toolDir, ".venv", "Scripts", "python.exe");
  // macOS/Linux venv path
  const nix = path.join(toolDir, ".venv", "bin", "python");

  if (existsSyncSafe(win)) return win;
  if (existsSyncSafe(nix)) return nix;

  // Fallback: hope python exists on PATH
  return "python";
}

async function stripUtf8BomIfPresent(filePath: string) {
  const buf = await fs.readFile(filePath);
  // UTF-8 BOM: EF BB BF
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    const next = buf.subarray(3);
    await fs.writeFile(filePath, next);
  }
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

export async function POST() {
  const repoRoot = process.cwd();
  const toolDir = path.join(repoRoot, "tools", "demo-generator");

  const inputJson = path.join(toolDir, "demo_tender_library.json");
  const generator = path.join(toolDir, "generate_submission_pack.py");

  // Keep exports inside repo (ignored by git)
  const exportsDir = path.join(repoRoot, "exports");
  const outDir = path.join(exportsDir, "demo-out-ui");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const zipPath = path.join(exportsDir, `Imaginieur_Demo_Submission_Pack_${stamp}.zip`);

  // Basic sanity checks
  if (!existsSyncSafe(inputJson)) {
    return new Response(`Missing demo JSON: ${inputJson}`, { status: 500 });
  }
  if (!existsSyncSafe(generator)) {
    return new Response(`Missing generator script: ${generator}`, { status: 500 });
  }

  await fs.mkdir(exportsDir, { recursive: true });
  await fs.mkdir(outDir, { recursive: true });

  // Prevent the BOM crash forever
  await stripUtf8BomIfPresent(inputJson);

  const py = getVenvPython(toolDir);

  // If venv isn't present, tell you what to run
  const venvWin = path.join(toolDir, ".venv", "Scripts", "python.exe");
  const venvNix = path.join(toolDir, ".venv", "bin", "python");
  if (py === "python" && !existsSyncSafe(venvWin) && !existsSyncSafe(venvNix)) {
    return new Response(
      "Python venv not found in tools/demo-generator/.venv. Run: .\\scripts\\export-demo.ps1 once to create venv + install deps.",
      { status: 500 }
    );
  }

  const args = [generator, "--input", inputJson, "--outdir", outDir, "--zip", zipPath];

  const { code, stdout, stderr } = await runProcess(py, args, toolDir);

  if (code !== 0) {
    const msg = [
      "Generator failed.",
      `Command: ${py} ${args.join(" ")}`,
      "",
      "--- STDOUT ---",
      stdout || "(none)",
      "",
      "--- STDERR ---",
      stderr || "(none)",
    ].join("\n");
    return new Response(msg, { status: 500 });
  }

  // Read ZIP and send to browser
  const zipBuf = await fs.readFile(zipPath);
  const fileName = path.basename(zipPath);

  return new Response(zipBuf, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
