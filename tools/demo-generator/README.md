# Imaginieur Demo Tender Pack Generator

This folder contains a **single Python script** that generates a full **DEMO** tender submission pack from a structured JSON file.

It exists so you can test your app end-to-end **before** you have real Imaginieur documents.

## What it generates
- Cover letter: DOCX + PDF
- Technical proposal: DOCX + PDF (includes billboard-style section separators)
- CVs: DOCX + PDF
- Case studies: PDF one-pagers
- QA/QC compliance statement: PDF
- Deliverable compliance statement: PDF
- Org chart: PDF
- Research report: PDF
- Fee schedule: XLSX
- Checklist: CSV
- Submission manifest: PDF
- A ZIP pack with a folder structure suitable for upload workflows

Everything is stamped **DEMO** to prevent accidental real-world use.

## Run it

```bash
python generate_submission_pack.py --input demo_tender_library.json --outdir ./out --zip ./Imaginieur_Demo_Submission_Pack.zip
```

## Install dependencies

```bash
pip install python-docx reportlab openpyxl pypdf
```

> If `pypdf` isn't needed in your flow, you can omit it. (This generator does not rely on docx->pdf conversion.)

## Integrating into a web app (simple approach)
- Store the JSON (or the equivalent DB record) for a Submission
- When user clicks **Export ZIP**, call this script (or re-implement the same logic in your backend)
- Return the generated ZIP file for download

## Safety
These are demo documents with placeholder people, placeholder projects, and generic claims.
Replace demo content with real, verifiable records before actual submission.
