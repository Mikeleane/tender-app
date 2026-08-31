import path from "path";
import { promises as fs } from "fs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeFileName(name: string) {
  const base = path.basename(String(name || ""));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 120);
  return cleaned;
}

function contentTypeFor(file: string) {
  const ext = file.toLowerCase().split(".").pop() || "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === "csv") return "text/csv; charset=utf-8";
  if (ext === "txt") return "text/plain; charset=utf-8";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return "application/octet-stream";
}

export async function GET(_: Request, ctx: any) {
  const { id, name } = await ctx.params;

  const safe = safeFileName(name);
  if (!safe) return new Response("Invalid filename", { status: 400 });

  const full = path.join(process.cwd(), "data", "submissions", id, "evidence", safe);
  let buf: Buffer;
  try {
    buf = await fs.readFile(full);
  } catch {
    return new Response("Evidence file not found", { status: 404 });
  }

  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": contentTypeFor(safe),
      "Content-Disposition": `inline; filename="${safe}"`,
      "Cache-Control": "no-store",
    },
  });
}