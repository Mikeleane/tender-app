import DOMMatrix from "@thednp/dommatrix";

// Some PDF tooling expects DOMMatrix even on the server.
(globalThis as any).DOMMatrix = DOMMatrix;

export async function extractPdfText(buf: Buffer): Promise<string> {
  // Dynamic import so globals are set before the module evaluates.
  const mod: any = await import("pdf-parse");
  const pdfParse = mod?.default ?? mod;

  const parsed = await pdfParse(buf);
  return String(parsed?.text ?? "");
}