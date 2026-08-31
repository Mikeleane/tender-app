import path from "path";
import { promises as fs } from "fs";
import crypto from "crypto";
import { SubmissionSchema, type Submission } from "./submissionSchema";

const DATA_DIR = path.join(process.cwd(), "data", "submissions");

function nowIso() {
  return new Date().toISOString();
}

function stripBom(s: string) {
  return s.replace(/^\uFEFF/, "");
}

async function ensureDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export function newId() {
  return crypto.randomBytes(8).toString("hex");
}

export function submissionPath(id: string) {
  return path.join(DATA_DIR, `${id}.json`);
}

export async function listSubmissions(): Promise<Array<Pick<Submission, "id" | "title" | "client" | "updatedAt">>> {
  await ensureDir();
  const files = await fs.readdir(DATA_DIR);
  const out: Array<Pick<Submission, "id" | "title" | "client" | "updatedAt">> = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const full = path.join(DATA_DIR, f);
    const raw = stripBom(await fs.readFile(full, "utf8"));
    try {
      const parsed = SubmissionSchema.parse(JSON.parse(raw));
      out.push({ id: parsed.id, title: parsed.title, client: parsed.client, updatedAt: parsed.updatedAt });
    } catch {
      // skip invalid
    }
  }
  out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return out;
}

export async function getSubmission(id: string): Promise<Submission> {
  await ensureDir();
  const raw = stripBom(await fs.readFile(submissionPath(id), "utf8"));
  return SubmissionSchema.parse(JSON.parse(raw));
}

export async function saveSubmission(sub: Submission): Promise<Submission> {
  await ensureDir();
  const next: Submission = { ...sub, updatedAt: nowIso() };
  const validated = SubmissionSchema.parse(next);
  await fs.writeFile(submissionPath(validated.id), JSON.stringify(validated, null, 2), "utf8");
  return validated;
}

export async function createFromLibrary(library: any, title = "New Submission (Demo Template)", client = ""): Promise<Submission> {
  const id = newId();
  const createdAt = nowIso();

  const baseChecklist = Array.isArray(library?.checklist_template)
    ? library.checklist_template.map((x: any, idx: number) => ({
        id: String(x.id ?? (idx + 1)),
        category: String(x.category ?? "General"),
        item: String(x.item ?? "Checklist item"),
        required: x.required !== undefined ? !!x.required : true,
        status: "todo",
        owner: "",
        evidenceFile: "",
        suggestedEvidenceFile: String(x.suggestedEvidenceFile ?? x.suggested_evidence_file ?? ""),
        evidenceType: String(x.evidenceType ?? x.evidence_type ?? ""),
        notes: String(x.notes ?? ""),
      }))
    : [];

  const sub: Submission = {
    id,
    title,
    client,
    createdAt,
    updatedAt: createdAt,
    library,
    checklist: baseChecklist,
  };

  return saveSubmission(sub);
}

export async function duplicateSubmission(id: string): Promise<Submission> {
  const src = await getSubmission(id);
  const copy: Submission = {
    ...src,
    id: newId(),
    title: `${src.title} (Copy)`,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  return saveSubmission(copy);
}