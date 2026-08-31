import { z } from "zod";

export const ChecklistItemSchema = z.object({
  id: z.string(),
  category: z.string(),
  item: z.string(),
  required: z.boolean().default(true),
  status: z.enum(["todo", "draft", "done", "na"]).default("todo"),
  owner: z.string().optional().default(""),
  evidenceFile: z.string().optional().default(""),

  // Helpful metadata (kept, not stripped):
  suggestedEvidenceFile: z.string().optional().default(""), // e.g. "Evidence/Org_Chart.pdf"
  evidenceType: z.string().optional().default(""),          // e.g. "Org chart", "Method statement"
  notes: z.string().optional().default(""),
}).passthrough();

export const SubmissionSchema = z.object({
  id: z.string(),
  title: z.string(),
  client: z.string().optional().default(""),
  createdAt: z.string(),
  updatedAt: z.string(),

  // Generator input structure
  library: z.any(),

  checklist: z.array(ChecklistItemSchema).default([]),
}).passthrough();

export type Submission = z.infer<typeof SubmissionSchema>;
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;