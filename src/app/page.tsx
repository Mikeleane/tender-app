"use client";

import { useState } from "react";

export default function Home() {
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function exportDemo() {
    setBusy(true);
    setStatus("Generating…");

    try {
      const res = await fetch("/api/export-demo", { method: "POST" });

      if (!res.ok) {
        const text = await res.text();
        setStatus("Export failed. See details below.");
        console.error(text);
        alert(text);
        return;
      }

      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const filename = match?.[1] || "Imaginieur_Demo_Submission_Pack.zip";

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      setStatus("Done — ZIP downloaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ padding: 24, maxWidth: 900, margin: "0 auto" }}>
      <h1 style={{ fontSize: 28, fontWeight: 700 }}>Tender App</h1>
      <p style={{ marginTop: 8, color: "#4b5563" }}>
        Demo export pipeline: click → server generates docs → downloads a submission ZIP.
      </p>

      <div style={{ marginTop: 20, padding: 16, border: "1px solid #e5e7eb", borderRadius: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 650 }}>Demo Submission Pack</h2>
        <p style={{ marginTop: 8, color: "#4b5563" }}>
          Uses tools/demo-generator + demo_tender_library.json. Everything is stamped DEMO.
        </p>

        <button
          onClick={exportDemo}
          disabled={busy}
          style={{
            marginTop: 12,
            padding: "10px 14px",
            borderRadius: 10,
            border: "1px solid #111827",
            background: busy ? "#e5e7eb" : "#111827",
            color: busy ? "#111827" : "white",
            cursor: busy ? "not-allowed" : "pointer",
            fontWeight: 600,
          }}
        >
          {busy ? "Generating…" : "Export Demo Pack (ZIP)"}
        </button>

        {status && <div style={{ marginTop: 10, color: "#374151" }}>{status}</div>}

        <div style={{ marginTop: 12, fontSize: 12, color: "#6b7280" }}>
          If you get “venv not found”, run <code>.\scripts\export-demo.ps1</code> once to create the venv and install deps.
        </div>
      </div>
    </main>
  );
}
