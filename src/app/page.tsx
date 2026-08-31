"use client";

import { useEffect, useMemo, useState } from "react";

type SubmissionListItem = { id: string; title: string; client?: string; updatedAt: string };
type ChecklistItem = {
  id: string;
  category: string;
  item: string;
  required: boolean;
  status: "todo" | "draft" | "done" | "na";
  owner?: string;
  evidenceFile?: string;
  suggestedEvidenceFile?: string;
  evidenceType?: string;
  notes?: string;
};

type Submission = {
  id: string;
  title: string;
  client?: string;
  createdAt: string;
  updatedAt: string;
  checklist: ChecklistItem[];
  library: any;
};

type FixSuggestion = {
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  checklistId?: string;
  action: any;
};

function pctDone(items: ChecklistItem[]) {
  const relevant = items.filter((x) => x.required && x.status !== "na");
  if (!relevant.length) return 0;
  const done = relevant.filter((x) => x.status === "done").length;
  return Math.round((done / relevant.length) * 100);
}

function pill(sev: "high" | "medium" | "low") {
  if (sev === "high") return "bg-red-100 text-red-800 border-red-200";
  if (sev === "medium") return "bg-amber-100 text-amber-800 border-amber-200";
  return "bg-gray-100 text-gray-800 border-gray-200";
}

async function fetchJson(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) {
    const msg = (data && (data.error || data.details)) ? `${data.error || "Error"}: ${data.details || ""}` : (text?.trim() ? text : `HTTP ${res.status} from ${url}`);
    throw new Error(msg);
  }
  if (!data) throw new Error(`Empty response from ${url} (HTTP ${res.status})`);
  return data;
}

export default function Home() {
  const [list, setList] = useState<SubmissionListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sub, setSub] = useState<Submission | null>(null);
  const [busy, setBusy] = useState<string>("");

  // Fix Suggestions panel
  const [fixes, setFixes] = useState<FixSuggestion[]>([]);
  const [fixCounts, setFixCounts] = useState<{ high: number; medium: number; low: number } | null>(null);
  const [fixBusy, setFixBusy] = useState<string>("");
  const [defaultOwner, setDefaultOwner] = useState<string>("Unassigned");

  async function refreshList(selectId?: string) {
    const data = await fetchJson("/api/submissions");
    const items = data.submissions as SubmissionListItem[];
    setList(items);
    if (selectId) setSelectedId(selectId);
    else if (!selectedId && items[0]) setSelectedId(items[0].id);
  }

  async function load(id: string) {
    const data = await fetchJson(`/api/submissions/${id}`);
    setSub(data.submission as Submission);
  }

  useEffect(() => { refreshList(); }, []);
  useEffect(() => { if (selectedId) load(selectedId); }, [selectedId]);

  const progress = useMemo(() => (sub ? pctDone(sub.checklist) : 0), [sub]);

  async function createNew() {
    setBusy("Creating…");
    try {
      const data = await fetchJson("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Submission", client: "" }),
      });
      const created = data.submission as Submission;
      await refreshList(created.id);
      await load(created.id);
      setFixes([]); setFixCounts(null);
    } finally {
      setBusy("");
    }
  }

  async function duplicate() {
    if (!selectedId) return;
    setBusy("Duplicating…");
    try {
      const data = await fetchJson(`/api/submissions/${selectedId}?action=duplicate`, { method: "POST" });
      const created = data.submission as Submission;
      await refreshList(created.id);
      await load(created.id);
      setFixes([]); setFixCounts(null);
    } finally {
      setBusy("");
    }
  }

  async function savePatch(patch: Partial<Submission>) {
    if (!selectedId || !sub) return;
    setBusy("Saving…");
    try {
      const data = await fetchJson(`/api/submissions/${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      setSub(data.submission as Submission);
      await refreshList(selectedId);
    } finally {
      setBusy("");
    }
  }

  async function exportZip() {
    if (!selectedId) return;
    setBusy("Exporting ZIP…");
    try {
      const res = await fetch(`/api/submissions/${selectedId}/export`, { method: "POST" });
      if (!res.ok) {
        const t = await res.text();
        console.error(t);
        alert(t);
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const m = cd.match(/filename="([^"]+)"/);
      const filename = m?.[1] || `Submission_${selectedId}.zip`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } finally {
      setBusy("");
    }
  }

  async function refreshFixes() {
    if (!selectedId) return;
    setFixBusy("Loading fixes…");
    try {
      const data = await fetchJson(`/api/submissions/${selectedId}/radar?mode=fixes`);
      setFixes((data.fixes || []) as FixSuggestion[]);
      setFixCounts(data.fixCounts || null);
    } catch (e: any) {
      alert(e?.message || String(e));
    } finally {
      setFixBusy("");
    }
  }

  async function applyFix(fix: FixSuggestion) {
    if (!selectedId) return;
    setFixBusy("Applying…");
    try {
      const action = { ...(fix.action || {}) };

      // Provide defaults / tiny UX helpers
      if (action.type === "assign_owner") {
        action.owner = defaultOwner || "Unassigned";
      }

      if (action.type === "fill_metadata") {
        const field = action.field || "title";
        const current = (sub as any)?.[field] || "";
        const v = window.prompt(`Set ${field}:`, current);
        if (!v) return;
        action.value = v;
      }

      const data = await fetchJson(`/api/submissions/${selectedId}/fixes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      // Update UI state from saved submission
      setSub(data.submission as Submission);
      await refreshList(selectedId);
      await refreshFixes();
    } catch (e: any) {
      alert(e?.message || String(e));
    } finally {
      setFixBusy("");
    }
  }

  async function autoLinkEvidence() {
    if (!selectedId) return;
    setFixBusy("Auto-linking evidence…");
    try {
      const data = await fetchJson(`/api/submissions/${selectedId}/fixes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: { type: "auto_link_evidence" } }),
      });
      setSub(data.submission as Submission);
      await refreshList(selectedId);
      await refreshFixes();
    } catch (e: any) {
      alert(e?.message || String(e));
    } finally {
      setFixBusy("");
    }
  }

  return (
    <main className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-4">
          <div className="h-9 w-9 rounded-lg bg-gray-900 text-white grid place-items-center font-bold">T</div>
          <div className="flex-1">
            <div className="text-xl font-semibold">Tender App</div>
            <div className="text-sm text-gray-500">Submissions • duplication • checklist • export ZIP • fixes</div>
          </div>
          <div className="text-sm text-gray-600">{busy ? busy : ""}</div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-12 gap-4 px-6 py-6">
        <aside className="col-span-12 md:col-span-4">
          <div className="rounded-xl border bg-white p-4">
            <div className="flex items-center justify-between">
              <div className="font-semibold">Submissions</div>
              <button onClick={createNew} className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-black">
                New
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {list.map((x) => (
                <button
                  key={x.id}
                  onClick={() => { setSelectedId(x.id); setFixes([]); setFixCounts(null); }}
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-left",
                    selectedId === x.id ? "border-gray-900 bg-gray-50" : "border-gray-200 hover:bg-gray-50",
                  ].join(" ")}
                >
                  <div className="font-medium">{x.title}</div>
                  <div className="text-xs text-gray-500">{x.client || "—"} • {new Date(x.updatedAt).toLocaleString()}</div>
                </button>
              ))}
              {!list.length && <div className="text-sm text-gray-500">No submissions yet. Click New.</div>}
            </div>

            <div className="mt-4 flex gap-2">
              <button
                onClick={duplicate}
                disabled={!selectedId}
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-40"
              >
                Duplicate
              </button>
              <button
                onClick={exportZip}
                disabled={!selectedId}
                className="flex-1 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-40"
              >
                Export ZIP
              </button>
            </div>

            <div className="mt-3 text-xs text-gray-500">
              Export uses the Python generator under <code>tools/demo-generator</code>.
              If venv is missing, run <code>.\scripts\export-demo.ps1</code> once.
            </div>
          </div>
        </aside>

        <section className="col-span-12 md:col-span-8">
          <div className="rounded-xl border bg-white p-5">
            {!sub && <div className="text-gray-500">Select a submission…</div>}

            {sub && (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="text-lg font-semibold">Submission Details</div>
                    <div className="text-sm text-gray-500">ID: {sub.id}</div>
                  </div>
                  <div className="rounded-full bg-gray-100 px-3 py-1 text-sm font-semibold text-gray-800">
                    Checklist {progress}%
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <label className="text-sm">
                    <div className="mb-1 font-medium text-gray-700">Title</div>
                    <input
                      value={sub.title}
                      onChange={(e) => setSub({ ...sub, title: e.target.value })}
                      onBlur={() => savePatch({ title: sub.title })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-gray-900"
                    />
                  </label>

                  <label className="text-sm">
                    <div className="mb-1 font-medium text-gray-700">Client</div>
                    <input
                      value={sub.client || ""}
                      onChange={(e) => setSub({ ...sub, client: e.target.value })}
                      onBlur={() => savePatch({ client: sub.client || "" })}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-gray-900"
                    />
                  </label>
                </div>

                <div className="mt-6">
                  <div className="text-lg font-semibold">Checklist</div>
                  <div className="text-sm text-gray-500">Required items drive progress. Mark N/A only if genuinely not applicable.</div>

                  <div className="mt-3 space-y-2">
                    {sub.checklist.map((c) => (
                      <div key={c.id} className="flex items-start gap-3 rounded-lg border border-gray-200 p-3">
                        <select
                          value={c.status}
                          onChange={(e) => {
                            const next = sub.checklist.map((x) => (x.id === c.id ? { ...x, status: e.target.value as any } : x));
                            setSub({ ...sub, checklist: next });
                            savePatch({ checklist: next });
                          }}
                          className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
                        >
                          <option value="todo">To do</option>
                          <option value="draft">Draft</option>
                          <option value="done">Done</option>
                          <option value="na">N/A</option>
                        </select>

                        <div className="flex-1">
                          <div className="text-sm font-semibold">{c.item}</div>
                          <div className="text-xs text-gray-500">
                            {c.category} • {c.required ? "Required" : "Optional"}
                            {c.evidenceType ? ` • ${c.evidenceType}` : ""}
                            {c.suggestedEvidenceFile ? ` • Suggested: ${c.suggestedEvidenceFile}` : ""}
                            {c.evidenceFile ? ` • Evidence: ${c.evidenceFile}` : ""}
                          </div>
                        </div>
                      </div>
                    ))}

                    {!sub.checklist.length && (
                      <div className="text-sm text-gray-500">No checklist items in this library yet.</div>
                    )}
                  </div>
                </div>

                {/* Fix Suggestions */}
                <div className="mt-8 rounded-xl border border-gray-200 bg-gray-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-lg font-semibold">Fix Suggestions</div>
                      <div className="text-sm text-gray-600">Ranked next steps. Apply safely one by one.</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={autoLinkEvidence}
                        disabled={!selectedId || !!fixBusy}
                        className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-40"
                      >
                        Auto-link evidence
                      </button>
                      <button
                        onClick={refreshFixes}
                        disabled={!selectedId || !!fixBusy}
                        className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-40"
                      >
                        {fixBusy ? fixBusy : "Refresh fixes"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="text-sm">
                      <div className="mb-1 font-medium text-gray-700">Default owner for “Assign owner” fixes</div>
                      <input
                        value={defaultOwner}
                        onChange={(e) => setDefaultOwner(e.target.value)}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 outline-none focus:border-gray-900 bg-white"
                      />
                    </label>

                    <div className="text-sm">
                      <div className="mb-1 font-medium text-gray-700">Counts</div>
                      <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-gray-700">
                        {fixCounts
                          ? `High: ${fixCounts.high} • Medium: ${fixCounts.medium} • Low: ${fixCounts.low}`
                          : "—"}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    {!fixes.length && <div className="text-sm text-gray-600">No fixes loaded yet. Click “Refresh fixes”.</div>}

                    {fixes.slice(0, 25).map((f, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className={["inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold", pill(f.severity)].join(" ")}>
                              {f.severity.toUpperCase()}
                            </span>
                            <div className="text-sm font-semibold">{f.title}</div>
                          </div>
                          <div className="mt-1 text-sm text-gray-700">{f.detail}</div>
                        </div>

                        <button
                          onClick={() => applyFix(f)}
                          disabled={!!fixBusy}
                          className="shrink-0 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-40"
                        >
                          Apply
                        </button>
                      </div>
                    ))}

                    {fixes.length > 25 && (
                      <div className="text-xs text-gray-600">Showing first 25 fixes.</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}