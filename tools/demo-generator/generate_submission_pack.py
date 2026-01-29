#!/usr/bin/env python3
"""
Generate a DEMO tender submission pack from a structured JSON "library" file.

- Produces: DOCX, PDF, XLSX, CSV + a structured ZIP folder pack
- Designed for app testing (no real company claims; everything is stamped DEMO)

Usage:
  python generate_submission_pack.py --input demo_tender_library.json --outdir ./out --zip ./Submission_Pack.zip

Notes:
- This script intentionally uses only local generation (no web calls).
- If you want logo images, add brand.logo_path in the JSON and put that file on disk.
"""
import argparse
import csv
import datetime
import json
import os
import shutil
import zipfile
from pathlib import Path

# DOCX
from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn

# PDF + layout
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

# XLSX
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side


def _today_str():
    return datetime.date.today().strftime("%d %b %Y")


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


# ---------------- DOCX helpers ----------------
def set_doc_defaults(doc: Document):
    style = doc.styles["Normal"]
    font = style.font
    font.name = "Calibri"
    font.size = Pt(11)
    style._element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")


def add_wordmark_header(section, wordmark: str, subtitle: str):
    header = section.header
    p = header.paragraphs[0]
    p.text = f"{wordmark}  |  {subtitle}"
    if p.runs:
        p.runs[0].font.bold = True
        p.runs[0].font.size = Pt(10)
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT


def add_cover_page_docx(doc: Document, brand: dict, tender: dict):
    p = doc.add_paragraph(brand.get("wordmark", brand.get("name", "COMPANY")).upper())
    p.runs[0].font.size = Pt(28)
    p.runs[0].font.bold = True

    p2 = doc.add_paragraph("Tender Response (DEMO)")
    p2.runs[0].font.size = Pt(18)
    p2.runs[0].font.bold = True

    doc.add_paragraph("")
    doc.add_paragraph(tender.get("rfp_title", "Request for Proposals"))
    doc.add_paragraph(f"Project: {tender.get('tender_title','')}")
    doc.add_paragraph(f"RFP date: {tender.get('rfp_date','')}")
    doc.add_paragraph(f"Location: {tender.get('location','')}")

    doc.add_paragraph("")
    doc.add_paragraph(f"Submission version: v0.1 (demo)  |  Generated: {_today_str()}")

    warn = doc.add_paragraph(brand.get("disclaimer", "DEMO CONTENT - for testing only."))
    warn.runs[0].font.color.rgb = RGBColor(180, 0, 0)
    warn.runs[0].font.bold = True

    doc.add_page_break()


def add_billboard_divider_docx(doc: Document, title: str, subtitle: str, chips: list, numbers: list):
    p = doc.add_paragraph(title.upper())
    r = p.runs[0]
    r.font.size = Pt(22)
    r.font.bold = True

    if subtitle:
        p2 = doc.add_paragraph(subtitle)
        p2.runs[0].font.size = Pt(12)
        p2.runs[0].font.italic = True

    if chips:
        chip_line = "  •  ".join(chips)
        p3 = doc.add_paragraph(chip_line)
        p3.runs[0].font.size = Pt(10)

    if numbers:
        table = doc.add_table(rows=2, cols=len(numbers))
        table.style = "Table Grid"
        for i, (k, v) in enumerate(numbers):
            cell = table.cell(0, i)
            cell.text = str(k)
            cell.paragraphs[0].runs[0].font.bold = True
            cell.paragraphs[0].runs[0].font.size = Pt(9)
            cell2 = table.cell(1, i)
            cell2.text = str(v)
            cell2.paragraphs[0].runs[0].font.size = Pt(11)

    doc.add_page_break()


def add_section_heading(doc: Document, heading: str, intro: str | None = None):
    doc.add_heading(heading, level=1)
    if intro:
        doc.add_paragraph(intro)


def add_bullets_docx(doc: Document, items: list[str]):
    for it in items:
        doc.add_paragraph(str(it), style="List Bullet")


def add_table_kv_docx(doc: Document, rows: list[tuple[str, str]]):
    t = doc.add_table(rows=0, cols=2)
    t.style = "Light Shading Accent 1"
    for k, v in rows:
        row = t.add_row().cells
        row[0].text = str(k)
        row[1].text = str(v)


# ---------------- PDF helpers ----------------
def pdf_styles(brand: dict):
    styles = getSampleStyleSheet()
    neutral = brand.get("neutral_hex", "#111827")
    styles.add(ParagraphStyle(
        name="TitleBig", parent=styles["Title"], fontName="Helvetica-Bold",
        fontSize=26, leading=30, textColor=colors.HexColor(neutral)
    ))
    styles.add(ParagraphStyle(name="H1", parent=styles["Heading1"], fontName="Helvetica-Bold",
                              fontSize=18, leading=22, spaceAfter=8))
    styles.add(ParagraphStyle(name="Small", parent=styles["BodyText"], fontSize=9, leading=12,
                              textColor=colors.HexColor("#374151")))
    styles.add(ParagraphStyle(name="Chip", parent=styles["BodyText"], fontSize=9, leading=11,
                              textColor=colors.white))
    styles.add(ParagraphStyle(name="BillboardSub", parent=styles["BodyText"], fontSize=11, leading=14,
                              textColor=colors.HexColor("#374151"), spaceAfter=10))
    return styles


def build_pdf(path: Path, story, brand: dict, title: str):
    PRIMARY = colors.HexColor(brand.get("primary_color_hex", "#0B3B47"))

    def on_page(c, doc):
        width, height = A4
        # header bar
        c.setFillColor(PRIMARY)
        c.rect(0, height - 18 * mm, width, 18 * mm, fill=1, stroke=0)
        c.setFillColor(colors.white)
        c.setFont("Helvetica-Bold", 10)
        c.drawString(15 * mm, height - 12 * mm, brand.get("wordmark", brand.get("name", "COMPANY")).upper())
        c.setFont("Helvetica", 9)
        c.drawRightString(width - 15 * mm, height - 12 * mm, title)
        # footer
        c.setFillColor(colors.HexColor("#6B7280"))
        c.setFont("Helvetica", 8)
        c.drawString(15 * mm, 10 * mm, brand.get("disclaimer", "DEMO CONTENT - for testing only."))
        c.drawRightString(width - 15 * mm, 10 * mm, f"Page {c.getPageNumber()}")

    doc = SimpleDocTemplate(str(path), pagesize=A4,
                            leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=25 * mm, bottomMargin=18 * mm)
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)


def billboard_page_pdf(styles, brand: dict, title: str, subtitle: str, chips: list, numbers: list):
    story = []
    PRIMARY = colors.HexColor(brand.get("primary_color_hex", "#0B3B47"))

    story.append(Spacer(1, 10 * mm))
    story.append(Paragraph(title.upper(), styles["TitleBig"]))
    story.append(Paragraph(subtitle or "", styles["BillboardSub"]))

    if chips:
        chip_cells = [Paragraph(str(ch), styles["Chip"]) for ch in chips]
        t = Table([chip_cells])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), PRIMARY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.white),
            ("BOX", (0, 0), (-1, -1), 0.25, colors.white),
        ]))
        story.append(t)
        story.append(Spacer(1, 8 * mm))

    if numbers:
        data = [
            [Paragraph(f"<b>{k}</b>", styles["Small"]) for k, _ in numbers],
            [Paragraph(str(v), styles["BodyText"]) for _, v in numbers],
        ]
        colw = (A4[0] - 36 * mm) / max(1, len(numbers))
        t2 = Table(data, colWidths=[colw] * len(numbers))
        t2.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F3F4F6")),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#D1D5DB")),
            ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#D1D5DB")),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(t2)

    story.append(PageBreak())
    return story


# ---------------- Generators ----------------
def gen_cover_letter(brand: dict, tender: dict, out_dir: Path):
    # DOCX
    doc = Document()
    set_doc_defaults(doc)
    add_wordmark_header(doc.sections[0], brand.get("wordmark","IMAGINIEUR"), "Cover Letter (DEMO)")
    add_cover_page_docx(doc, brand, tender)

    add_section_heading(doc, "Cover Letter")
    doc.add_paragraph("To: Procurement Team (Client / Representative)")
    p = doc.add_paragraph("Subject: Response – Golf Course Irrigation Design Consultancy Services (DEMO)")
    if p.runs: p.runs[0].bold = True

    doc.add_paragraph("")
    doc.add_paragraph(
        "Please find enclosed our demonstration submission pack for the above-mentioned Request for Proposals. "
        "This pack is generated as test content for a tender-management application and is not intended for actual submission."
    )
    doc.add_paragraph(
        "Our approach is designed for the stated local constraints (arid climate, salinity considerations, and limited water resources) "
        "and places emphasis on water efficiency and system resilience as described in the Services Brief."
    )
    doc.add_paragraph("")
    doc.add_paragraph("Yours faithfully,")
    sig = doc.add_paragraph("Imaginieur (Demo)\nTender Response Team\ncontact@imaginieur-demo.example")
    if sig.runs: sig.runs[0].bold = True

    docx_path = out_dir / "01_Cover_Letter_DEMO.docx"
    doc.save(docx_path)

    # PDF (simple)
    styles = pdf_styles(brand)
    story = []
    story += billboard_page_pdf(styles, brand, "Cover Letter", "Demonstration pack (not for submission)", 
                                ["DEMO", "For testing", "Replace with real content"], 
                                [("Generated", _today_str()), ("Project", tender.get("tender_title","")), ("Location", tender.get("location",""))])
    story.append(Paragraph("Cover Letter (DEMO)", styles["H1"]))
    story.append(Paragraph("To: Procurement Team (Client / Representative)", styles["BodyText"]))
    story.append(Paragraph("Subject: Response – Golf Course Irrigation Design Consultancy Services (DEMO)", styles["BodyText"]))
    story.append(Spacer(1, 4*mm))
    story.append(Paragraph(
        "Please find enclosed our demonstration submission pack for the above-mentioned Request for Proposals. "
        "This pack is generated as test content for a tender-management application and is not intended for actual submission.",
        styles["BodyText"]
    ))
    story.append(Spacer(1, 2*mm))
    story.append(Paragraph(
        "Our approach is designed for the stated local constraints (arid climate, salinity considerations, and limited water resources) "
        "and places emphasis on water efficiency and system resilience as described in the Services Brief.",
        styles["BodyText"]
    ))
    story.append(Spacer(1, 6*mm))
    story.append(Paragraph("Yours faithfully,", styles["BodyText"]))
    story.append(Paragraph("<b>Imaginieur (Demo)</b><br/>Tender Response Team<br/>contact@imaginieur-demo.example", styles["BodyText"]))
    story.append(Spacer(1, 6*mm))
    story.append(Paragraph("<font color='#B00000'><b>DEMO NOTE:</b> Not an actual tender submission.</font>", styles["BodyText"]))

    pdf_path = out_dir / "01_Cover_Letter_DEMO.pdf"
    build_pdf(pdf_path, story, brand, "Cover Letter (DEMO)")
    return docx_path, pdf_path


def gen_technical_proposal(brand: dict, tender: dict, team: list, case_studies: list, value_add: list, out_dir: Path):
    # DOCX
    doc = Document()
    set_doc_defaults(doc)
    add_wordmark_header(doc.sections[0], brand.get("wordmark","IMAGINIEUR"), "Technical Proposal (DEMO)")
    add_cover_page_docx(doc, brand, tender)

    stats = tender.get("key_stats", {})
    programme = tender.get("programme", {})
    stage123 = (programme.get("stage_1_concept_weeks", 0) +
                programme.get("stage_2_detailed_weeks", 0) +
                programme.get("stage_3_tender_ifc_weeks", 0))

    add_billboard_divider_docx(
        doc,
        "Executive Summary",
        "Project-specific highlights for rapid review",
        chips=["Arid desert", "Salinity/TDS focus", "Water efficiency + resilience"],
        numbers=[
            ("Golf course area (m²)", stats.get("golf_course_area_m2","")),
            ("Peak irrigation demand (m³/day)", stats.get("peak_irrigation_demand_m3_per_day","")),
            ("Stage 1–3 design duration (weeks)", stage123),
        ],
    )

    add_section_heading(doc, "Executive Summary",
                        "Concise summary aligned to the Services Brief and evaluation criteria.")
    add_bullets_docx(doc, [
        "Design philosophy tailored to arid climate conditions with explicit salinity/TDS considerations.",
        "Efficiency-first zoning and scheduling approach supported by monitoring recommendations (soil moisture, weather, flow).",
        "Deliverables produced in editable Word + PDF and AutoCAD 2025 formats with document control discipline (Procore-ready).",
        "Clear programme and site visit plan aligned to the stated expectation of five site visits.",
    ])

    add_billboard_divider_docx(
        doc,
        "Understanding the project",
        "What matters at this site (as stated in the brief)",
        chips=["New-build 18-hole course", "Doha, Qatar", "Limited water resources"],
        numbers=[
            ("Total plot area (m²)", stats.get("total_plot_area_m2","")),
            ("Turf area (m²)", stats.get("turf_grass_area_m2","")),
            ("Course length (m)", stats.get("golf_course_length_m","")),
        ],
    )

    add_section_heading(doc, "Understanding of the Project & Local Conditions")
    add_bullets_docx(doc, [
        f"Local constraints highlighted: {tender.get('climate','')}.",
        "Irrigation strategy must support playability, aesthetics, sustainability and long-term maintainability, with emphasis on water efficiency and resilience.",
        "Design coordination required with the Golf Course Architect and Agronomist (TBA) to align irrigation strategy with turf requirements and maintenance philosophy.",
    ])

    add_billboard_divider_docx(
        doc,
        "Methodology",
        "From concept to IFC, commissioning and grow-in support",
        chips=["Concept → Detailed → Tender/IFC", "Commissioning + training", "QA/QC gates"],
        numbers=[
            ("Stage 1 (weeks)", programme.get("stage_1_concept_weeks","")),
            ("Stage 2 (weeks)", programme.get("stage_2_detailed_weeks","")),
            ("Stage 4 (months)", programme.get("stage_4_construction_growin_months","")),
        ],
    )

    add_section_heading(doc, "Methodology & Technical Approach")
    doc.add_paragraph("Design Stage Support (Concept + Detailed):")
    add_bullets_docx(doc, [
        "Coordinate with architect/agronomy to confirm turf and maintenance intent.",
        "Assess water sources and water quality (incl. salinity/TDS) to inform system design, filtration and materials.",
        "Develop coverage and zoning for greens, tees, fairways, rough, practice facilities and landscape areas.",
        "Specify system components: sprinklers, controls/software, pumps/filtration/boosters, central control and remote monitoring.",
    ])
    doc.add_paragraph("Construction Phase Support:")
    add_bullets_docx(doc, [
        "Review contractor submittals and installation methodologies.",
        "Undertake periodic inspections and respond to RFIs/clarifications.",
        "Support coordination with shaping/earthworks and turf establishment sequencing.",
    ])
    doc.add_paragraph("Commissioning & Grow-In Support:")
    add_bullets_docx(doc, [
        "Oversee testing, flushing and commissioning; assist with programming/calibration of controls.",
        "Align scheduling with grow-in programme in coordination with agronomy.",
        "Provide training and operational guidance for maintenance staff.",
    ])

    visits = tender.get("site_visits", {})
    add_billboard_divider_docx(
        doc,
        "Programme & site visits",
        "Cadence + presence on site",
        chips=[f"{visits.get('included_visits',5)} included visits", f"Min {visits.get('min_days_each',2)} days/visit", "Client review excluded"],
        numbers=[
            ("Stage 1 (weeks)", programme.get("stage_1_concept_weeks","")),
            ("Stage 2 (weeks)", programme.get("stage_2_detailed_weeks","")),
            ("Stage 3 (weeks)", programme.get("stage_3_tender_ifc_weeks","")),
        ],
    )

    add_section_heading(doc, "Programme of Services (incl. Site Visits)")
    add_table_kv_docx(doc, [
        ("Stage 1", f"Concept Design Information and Report(s) ({programme.get('stage_1_concept_weeks','')} weeks)"),
        ("Stage 2", f"Detailed Design Information and Report ({programme.get('stage_2_detailed_weeks','')} weeks)"),
        ("Stage 3", f"Tender and Issue for Construction (IFC) documents ({programme.get('stage_3_tender_ifc_weeks','')} week)"),
        ("Stage 4", f"Construction, Grow-in, Commissioning and Handover documentation ({programme.get('stage_4_construction_growin_months','')} months, tentative)"),
    ])
    doc.add_paragraph("")
    doc.add_paragraph("Indicative Site Visit Schedule (included in fee):")
    add_bullets_docx(doc, visits.get("indicative", []))

    add_billboard_divider_docx(
        doc,
        "Deliverables & compliance",
        "Clear, checkable outputs and file formats",
        chips=["QA/QC statement", "Deliverable compliance statement", "Word+PDF + AutoCAD 2025 DWG"],
        numbers=[
            ("Min brands specified", 3),
            ("Included site visits", visits.get("included_visits",5)),
            ("Deliverables listed", len(tender.get("deliverables",[]))),
        ],
    )

    add_section_heading(doc, "Deliverables Matrix (Summary)")
    for d in tender.get("deliverables", []):
        doc.add_paragraph(str(d), style="List Number")

    doc.add_paragraph("")
    add_section_heading(doc, "General Requirements (Demo compliance wording)")
    add_bullets_docx(doc, tender.get("general_requirements", []))

    add_billboard_divider_docx(
        doc,
        "Value add",
        "You didn’t ask, but it reduces your risk",
        chips=["Included at no cost (demo)", "Risk register", "Procore-ready packaging"],
        numbers=[
            ("Value-add items", len(value_add)),
            ("Risks tracked", 8),
            ("Doc pack folders", 6),
        ],
    )
    add_section_heading(doc, "Additional Value We Include (Demo)")
    for card in value_add:
        p = doc.add_paragraph(card.get("title",""))
        if p.runs: p.runs[0].bold = True
        doc.add_paragraph(card.get("why",""))
        add_bullets_docx(doc, card.get("what", []))
        doc.add_paragraph("")

    note = doc.add_paragraph("DEMO NOTE: Generated for application testing. Replace demo content with real records before use.")
    if note.runs:
        note.runs[0].font.color.rgb = RGBColor(180,0,0)
        note.runs[0].bold = True

    docx_path = out_dir / "02_Technical_Proposal_DEMO.docx"
    doc.save(docx_path)

    # PDF (mirrors the docx content at a high level)
    styles = pdf_styles(brand)
    story = []
    story += billboard_page_pdf(styles, brand, "Technical Proposal", "Project-specific billboards + narrative (demo)",
                                ["DEMO", "RFP-aligned structure", "Replace with real content"],
                                [("Project", tender.get("tender_title","")), ("Generated", _today_str()), ("Sections", 6)])

    story.append(Paragraph("Executive Summary (DEMO)", styles["H1"]))
    for b in [
        "Design philosophy tailored to arid climate conditions with explicit salinity/TDS considerations.",
        "Efficiency-first zoning and scheduling approach supported by monitoring recommendations (soil moisture, weather, flow).",
        "Deliverables produced in editable Word + PDF and AutoCAD 2025 formats with document control discipline (Procore-ready).",
        "Clear programme and site visit plan aligned to the stated expectation of five site visits.",
    ]:
        story.append(Paragraph(f"• {b}", styles["BodyText"]))
    story.append(PageBreak())

    story += billboard_page_pdf(styles, brand, "Understanding the project", "Local conditions + implications (demo)",
                                ["Arid desert", "Salinity/TDS", "Limited water resources"],
                                [("Plot area (m²)", stats.get("total_plot_area_m2","")),
                                 ("Course area (m²)", stats.get("golf_course_area_m2","")),
                                 ("Peak demand (m³/day)", stats.get("peak_irrigation_demand_m3_per_day",""))])

    story.append(Paragraph("Methodology & Technical Approach (DEMO)", styles["H1"]))
    for b in [
        "Coordinate with architect/agronomy to confirm turf and maintenance intent.",
        "Assess water sources and water quality (incl. salinity/TDS) to inform system design, filtration and materials.",
        "Develop coverage and zoning across all course and landscape areas; optimise for efficiency and playability.",
        "Support construction phase RFIs, inspections, and commissioning/handover documentation.",
    ]:
        story.append(Paragraph(f"• {b}", styles["BodyText"]))
    story.append(PageBreak())

    story += billboard_page_pdf(styles, brand, "Programme & Site Visits", "Cadence + presence on site (demo)",
                                [f"{visits.get('included_visits',5)} included visits", f"Min {visits.get('min_days_each',2)} days/visit", "Client review excluded"],
                                [("Stage 1 (w)", programme.get("stage_1_concept_weeks","")),
                                 ("Stage 2 (w)", programme.get("stage_2_detailed_weeks","")),
                                 ("Stage 3 (w)", programme.get("stage_3_tender_ifc_weeks",""))])

    story.append(Paragraph("Deliverables & Compliance (DEMO)", styles["H1"]))
    for d in tender.get("deliverables", []):
        story.append(Paragraph(f"• {d}", styles["BodyText"]))
    story.append(PageBreak())

    story += billboard_page_pdf(styles, brand, "Value Add", "You didn’t ask, but it reduces your risk (demo)",
                                ["Risk register", "Procore-ready packaging", "Decision-friendly summaries"],
                                [("Value-add items", len(value_add)), ("Evidence links", "Demo"), ("Ready-to-submit", "Checklist driven")])
    story.append(Paragraph("Additional Value We Include (DEMO)", styles["H1"]))
    for card in value_add:
        story.append(Paragraph(f"<b>{card.get('title','')}</b>", styles["BodyText"]))
        story.append(Paragraph(card.get("why",""), styles["BodyText"]))
        for w in card.get("what", []):
            story.append(Paragraph(f"• {w}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
    story.append(Paragraph("<font color='#B00000'><b>DEMO NOTE:</b> Replace with real Imaginieur content.</font>", styles["BodyText"]))

    pdf_path = out_dir / "02_Technical_Proposal_DEMO.pdf"
    build_pdf(pdf_path, story, brand, "Technical Proposal (DEMO)")
    return docx_path, pdf_path


def gen_cvs(brand: dict, team: list, out_dir: Path):
    paths = []
    styles = pdf_styles(brand)

    for person in team:
        # DOCX
        doc = Document()
        set_doc_defaults(doc)
        add_wordmark_header(doc.sections[0], brand.get("wordmark","IMAGINIEUR"), "Curriculum Vitae (DEMO)")
        p = doc.add_paragraph(person.get("name",""))
        p.runs[0].font.size = Pt(20); p.runs[0].bold = True
        doc.add_paragraph(person.get("role","")).runs[0].bold = True
        doc.add_paragraph(f"Location: {person.get('location','')}  |  Experience: {person.get('experience_years','')} years  |  Availability: {person.get('availability','')}")
        doc.add_paragraph("")
        doc.add_heading("Profile", level=2)
        doc.add_paragraph("Demo profile text. Replace with real CV content and verified credentials.")
        doc.add_heading("Key Highlights", level=2)
        add_bullets_docx(doc, person.get("highlights", []))
        doc.add_heading("Certifications (Demo)", level=2)
        add_bullets_docx(doc, person.get("certs", []))
        warn = doc.add_paragraph("DEMO CONTENT - not a real CV.")
        warn.runs[0].font.color.rgb = RGBColor(180,0,0); warn.runs[0].bold = True

        docx_path = out_dir / f"CV_{person.get('name','').replace(' ','_')}_DEMO.docx"
        doc.save(docx_path)

        # PDF
        story = []
        story += billboard_page_pdf(styles, brand, "Curriculum Vitae", person.get("name",""), 
                                    [person.get("role",""), "DEMO", "Replace with real CV"], 
                                    [("Experience (yrs)", person.get("experience_years","")),
                                     ("Location", person.get("location","")),
                                     ("Availability", person.get("availability",""))])
        story.append(Paragraph(f"{person.get('name','')} – {person.get('role','')}", styles["H1"]))
        story.append(Paragraph("Demo CV summary. Replace with real information before use.", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph("<b>Key Highlights</b>", styles["BodyText"]))
        for h in person.get("highlights", []):
            story.append(Paragraph(f"• {h}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph("<font color='#B00000'><b>DEMO NOTE:</b> Not a real CV.</font>", styles["BodyText"]))

        pdf_path = out_dir / f"CV_{person.get('name','').replace(' ','_')}_DEMO.pdf"
        build_pdf(pdf_path, story, brand, "CV (DEMO)")
        paths.append((docx_path, pdf_path))
    return paths


def gen_case_studies(brand: dict, case_studies: list, out_dir: Path):
    styles = pdf_styles(brand)
    paths = []
    for i, cs in enumerate(case_studies, start=1):
        story = []
        story += billboard_page_pdf(styles, brand, "Case Study", cs.get("title",""), 
                                    ["Golf irrigation", "Demo project", "Evidence-led claims"], 
                                    [("Region", cs.get("where","")),
                                     ("Period", cs.get("when","")),
                                     ("Scope", "Design + support")])
        story.append(Paragraph(cs.get("title",""), styles["H1"]))
        story.append(Paragraph(f"<b>Location/Context:</b> {cs.get('where','')} | <b>Period:</b> {cs.get('when','')}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph(f"<b>Scope provided:</b> {cs.get('scope','')}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph("<b>Key constraints:</b>", styles["BodyText"]))
        for b in cs.get("constraints", []):
            story.append(Paragraph(f"• {b}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph("<b>What we did (solutions):</b>", styles["BodyText"]))
        for b in cs.get("solutions", []):
            story.append(Paragraph(f"• {b}", styles["BodyText"]))
        story.append(Spacer(1, 3*mm))
        story.append(Paragraph("<b>Outcomes (evidence-led):</b>", styles["BodyText"]))
        for b in cs.get("outcomes", []):
            story.append(Paragraph(f"• {b}", styles["BodyText"]))
        story.append(Spacer(1, 4*mm))
        story.append(Paragraph(f"<b>Reference:</b> {cs.get('reference','')}", styles["BodyText"]))
        story.append(Spacer(1, 6*mm))
        story.append(Paragraph("<font color='#B00000'><b>DEMO NOTE:</b> Replace with real, verifiable project records before use.</font>", styles["BodyText"]))

        pdf_path = out_dir / f"CaseStudy_{i:02d}_DEMO.pdf"
        build_pdf(pdf_path, story, brand, f"Case Study {i} (DEMO)")
        paths.append(pdf_path)
    return paths


def gen_qaqc_and_deliverable_statements(brand: dict, out_dir: Path):
    styles = pdf_styles(brand)

    # QA/QC
    qaqc_story = []
    qaqc_story += billboard_page_pdf(styles, brand, "QA/QC Compliance Statement",
                                     "Statement to accompany each stage submission (demo)",
                                     ["Quality gates", "Internal review", "Traceable revisions"],
                                     [("Applies to", "All stage submissions"), ("Review levels", "Lead + QA"), ("Tracking", "Procore-ready")])
    qaqc_story.append(Paragraph("QA/QC Compliance Statement (DEMO)", styles["H1"]))
    qaqc_story.append(Paragraph(
        "This statement is provided as demo content for application testing. Replace with Imaginieur’s real quality procedures before use.",
        styles["BodyText"]
    ))
    for bullet in [
        "Stage gate reviews at Concept, Detailed Design, Tender/IFC, and Commissioning/Handover milestones.",
        "Independent check of design assumptions and key parameters (where applicable).",
        "Drawing package review for completeness, consistency, and compliance with Employer standards.",
        "Revision control: unique document numbers, revision history, and approval status per issue.",
        "Comments log maintained and closed out prior to re-issue."
    ]:
        qaqc_story.append(Paragraph(f"• {bullet}", styles["BodyText"]))
    qaqc_story.append(Spacer(1, 6*mm))
    qaqc_story.append(Paragraph("Signed (demo): ____________________   Date: ____________", styles["BodyText"]))

    qaqc_pdf = out_dir / "03_QAQC_Compliance_Statement_DEMO.pdf"
    build_pdf(qaqc_pdf, qaqc_story, brand, "QA/QC Statement (DEMO)")

    # Deliverable compliance
    deliv_story = []
    deliv_story += billboard_page_pdf(styles, brand, "Deliverable Compliance Statement",
                                      "Formats, completeness, and issue discipline (demo)",
                                      ["Word + PDF", "AutoCAD 2025 DWG", "Bound Xrefs"],
                                      [("Language", "English"), ("Units", "Metric (SI)"), ("CAD format", "AutoCAD 2025")])
    deliv_story.append(Paragraph("Deliverable Compliance Statement (DEMO)", styles["H1"]))
    for bullet in [
        "All written documents issued in editable Word and PDF format.",
        "All drawings issued as AutoCAD 2025 DWG with Xrefs bound prior to issuance, plus plot/PDF as required.",
        "Each stage submission includes a transmittal, revision history, and an itemised deliverables list.",
        "Submission packages are structured for upload and tracking in Procore (document numbers and revision tags)."
    ]:
        deliv_story.append(Paragraph(f"• {bullet}", styles["BodyText"]))
    deliv_story.append(Spacer(1, 6*mm))
    deliv_story.append(Paragraph("Signed (demo): ____________________   Date: ____________", styles["BodyText"]))

    deliv_pdf = out_dir / "04_Deliverable_Compliance_Statement_DEMO.pdf"
    build_pdf(deliv_pdf, deliv_story, brand, "Deliverable Compliance (DEMO)")

    return qaqc_pdf, deliv_pdf


def gen_org_chart_pdf(brand: dict, team: list, out_dir: Path):
    # Lightweight org chart: 1 page PDF using ReportLab Canvas
    from reportlab.pdfgen import canvas
    PRIMARY = colors.HexColor(brand.get("primary_color_hex", "#0B3B47"))
    ACCENT = colors.HexColor(brand.get("accent_color_hex", "#C7A04A"))

    pdf_path = out_dir / "Org_Chart_DEMO.pdf"
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    w, h = A4

    c.setFillColor(PRIMARY)
    c.rect(0, h - 18 * mm, w, 18 * mm, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(15 * mm, h - 12 * mm, brand.get("wordmark", brand.get("name","")).upper())
    c.setFont("Helvetica", 9)
    c.drawRightString(w - 15 * mm, h - 12 * mm, "Org Chart (DEMO)")

    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 18)
    c.drawString(18 * mm, h - 35 * mm, "Project Delivery Organisation (DEMO)")
    c.setFont("Helvetica", 10)
    c.setFillColor(colors.HexColor("#374151"))
    c.drawString(18 * mm, h - 42 * mm, "Generated from team roles in the demo library; replace with real team data.")

    def node(x, y, title, name):
        bw, bh = 72 * mm, 18 * mm
        c.setFillColor(colors.HexColor("#F3F4F6"))
        c.setStrokeColor(colors.HexColor("#D1D5DB"))
        c.roundRect(x, y, bw, bh, 6, fill=1, stroke=1)
        c.setFillColor(colors.HexColor("#111827"))
        c.setFont("Helvetica-Bold", 9)
        c.drawString(x + 6 * mm, y + 11 * mm, title)
        c.setFont("Helvetica", 9)
        c.drawString(x + 6 * mm, y + 5 * mm, name)
        return (x, y, bw, bh)

    def connect(parent, child):
        px, py, pw, ph = parent
        cx, cy, cw, ch = child
        c.setStrokeColor(colors.HexColor("#6B7280"))
        c.setLineWidth(1)
        c.line(px + pw / 2, py, px + pw / 2, py - 6 * mm)
        c.line(px + pw / 2, py - 6 * mm, cx + cw / 2, cy + ch + 6 * mm)
        c.line(cx + cw / 2, cy + ch + 6 * mm, cx + cw / 2, cy + ch)

    # pick top 3 roles if possible
    top = team[0] if team else {"name":"TBD"}
    left = team[1] if len(team) > 1 else {"name":"TBD"}
    right = team[2] if len(team) > 2 else {"name":"TBD"}

    top_box = node((w - 72 * mm) / 2, h - 75 * mm, "Project Director / Lead", top.get("name","TBD"))
    left_box = node(18 * mm, h - 112 * mm, "Designer / Delivery", left.get("name","TBD"))
    right_box = node(w - 18 * mm - 72 * mm, h - 112 * mm, "CAD / Deliverables", right.get("name","TBD"))

    connect(top_box, left_box)
    connect(top_box, right_box)

    c.setFillColor(ACCENT)
    c.roundRect(18 * mm, 32 * mm, w - 36 * mm, 16 * mm, 6, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(22 * mm, 41 * mm, "Quality Gates (Demo): Concept → Detailed → Tender/IFC → Commissioning/Handover")

    c.setFillColor(colors.HexColor("#6B7280"))
    c.setFont("Helvetica", 8)
    c.drawString(15 * mm, 10 * mm, brand.get("disclaimer", "DEMO CONTENT - for testing only."))
    c.drawRightString(w - 15 * mm, 10 * mm, "Page 1")

    c.showPage()
    c.save()
    return pdf_path


def gen_research_report_pdf(brand: dict, tender: dict, out_dir: Path):
    styles = pdf_styles(brand)
    story = []
    story += billboard_page_pdf(styles, brand, "Research Report",
                                "Structured briefing for proposal writing (demo)",
                                ["RFP facts", "Data gaps", "Client questions"],
                                [("Project", "Simaisma Master Plan"), ("Focus", "Irrigation + water quality"), ("Output", "Briefing + RFI list")])

    story.append(Paragraph("1. Extracted Facts (from RFP)", styles["H1"]))
    stats = tender.get("key_stats", {})
    programme = tender.get("programme", {})
    visits = tender.get("site_visits", {})

    facts = [
        f"Project type: {tender.get('project_type','')}.",
        f"Location: {tender.get('location','')}.",
        f"Local constraints highlighted: {tender.get('climate','')}.",
        "Emphasis: water efficiency and system resilience.",
        f"Key stats: golf course area {stats.get('golf_course_area_m2','')} m²; peak irrigation demand {stats.get('peak_irrigation_demand_m3_per_day','')} m³/day (rough estimate).",
        f"Programme: Stage 1 {programme.get('stage_1_concept_weeks','')} weeks; Stage 2 {programme.get('stage_2_detailed_weeks','')} weeks; Stage 3 {programme.get('stage_3_tender_ifc_weeks','')} week; Stage 4 {programme.get('stage_4_construction_growin_months','')} months (tentative).",
        f"Site visits: {visits.get('included_visits','')} included visits, min {visits.get('min_days_each','')} days each."
    ]
    for f in facts:
        story.append(Paragraph(f"• {f}", styles["BodyText"]))
    story.append(Spacer(1, 4*mm))

    story.append(Paragraph("2. Design Implications (Demo synthesis)", styles["H1"]))
    for b in [
        "Water source and water quality parameters (salinity/TDS) will influence filtration, materials, component selection, and flushing strategy.",
        "Monitoring (soil moisture, weather stations, flow monitoring) supports water efficiency and resilience.",
        "Commissioning and grow-in support should include training materials and operational guidance for maintenance staff.",
    ]:
        story.append(Paragraph(f"• {b}", styles["BodyText"]))
    story.append(Spacer(1, 4*mm))

    story.append(Paragraph("3. Data Gaps & Questions for Client (RFI-ready)", styles["H1"]))
    for q in [
        "Confirm available water sources (TSE, desalinated, groundwater) and any seasonal constraints.",
        "Provide water quality test results (TDS, EC, chlorides, SAR, pH, turbidity) and expected variability.",
        "Confirm authority/utility standards for irrigation networks, pump houses, and discharge/flush management.",
        "Confirm construction sequencing milestones and any blackout periods for commissioning activities.",
        "Confirm required Procore document numbering conventions and submission workflows.",
    ]:
        story.append(Paragraph(f"• {q}", styles["BodyText"]))
    story.append(Spacer(1, 6*mm))
    story.append(Paragraph("<font color='#B00000'><b>DEMO NOTE:</b> In the real app, this section can be enriched via web/API research with citations.</font>", styles["BodyText"]))

    pdf_path = out_dir / "Research_Report_DEMO.pdf"
    build_pdf(pdf_path, story, brand, "Research Report (DEMO)")
    return pdf_path


def gen_manifest_pdf(brand: dict, files_list: list[tuple[str, str]], out_dir: Path):
    styles = pdf_styles(brand)
    story = []
    story += billboard_page_pdf(styles, brand, "Submission Manifest",
                                "One-page index of included files (demo)",
                                ["Procore-ready", "Versioned", "ZIP structured"],
                                [("Submission", "v0.1 demo"), ("Generated", datetime.date.today().isoformat()), ("Files", len(files_list))])

    story.append(Paragraph("Submission Manifest (DEMO)", styles["H1"]))
    story.append(Paragraph("This page is intended to be exported with the submission ZIP. It lists included documents and their formats.",
                           styles["BodyText"]))
    story.append(Spacer(1, 4 * mm))

    PRIMARY = colors.HexColor(brand.get("primary_color_hex", "#0B3B47"))
    table = Table([["Item", "Format"]] + [[a, b] for a, b in files_list], colWidths=[90 * mm, 60 * mm])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), PRIMARY),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#D1D5DB")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(table)
    story.append(Spacer(1, 6 * mm))
    story.append(Paragraph("DEMO CONTENT - for application testing only.", styles["BodyText"]))

    pdf_path = out_dir / "00_Submission_Manifest_DEMO.pdf"
    build_pdf(pdf_path, story, brand, "Submission Manifest (DEMO)")
    return pdf_path


def gen_fee_schedule_xlsx(brand: dict, out_dir: Path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Fee Schedule (DEMO)"
    ws.append(["Stage", "Deliverables", "Fee (QAR)"])

    rows = [
        ("Stage 1", "Concept Design Information and Report(s) (incl. preliminary calculations)", 0),
        ("Stage 2", "Detailed Design Information and Report", 0),
        ("Stage 3", "Tender and Issue for Construction (IFC) documents", 0),
        ("Stage 4", "Construction, Grow-in, Commissioning and Handover documentation (incl. included site visits)", 0),
        ("Optional", "Rate for additional site visit (QAR / visit)", 0),
    ]
    for r in rows:
        ws.append(list(r))
    ws.append(["", "Total Amount (QAR)", "=SUM(C2:C5)"])

    bold = Font(bold=True, color="FFFFFF")
    fill = PatternFill("solid", fgColor=brand.get("primary_color_hex", "#0B3B47").replace("#", ""))
    for cell in ws[1]:
        cell.font = bold
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    thin = Side(style="thin", color="D1D5DB")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for row in ws.iter_rows(min_row=1, max_row=ws.max_row, min_col=1, max_col=3):
        for cell in row:
            cell.border = border
            cell.alignment = Alignment(vertical="top", wrap_text=True)

    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 70
    ws.column_dimensions["C"].width = 14

    xlsx_path = out_dir / "Fee_Schedule_DEMO.xlsx"
    wb.save(xlsx_path)
    return xlsx_path


def gen_checklist_csv(template: list[dict], out_dir: Path):
    rows = []
    for item in template:
        rows.append({
            "Category": item.get("category",""),
            "Item": item.get("item",""),
            "Required": "YES" if item.get("required", False) else "NO",
            "Status": "Draft",
            "Owner": "",
            "EvidenceFile": ""
        })
    csv_path = out_dir / "Checklist_DEMO.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return csv_path


def zip_folder(root: Path, zip_path: Path):
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for p in root.rglob("*"):
            if p.is_file():
                z.write(p, arcname=str(p.relative_to(root)))


def ensure_dir(p: Path) -> Path:
    p.mkdir(parents=True, exist_ok=True)
    return p


def build_pack(data: dict, out_dir: Path) -> tuple[Path, Path]:
    brand = data.get("brand", {})
    tender = data.get("tender", {})
    team = data.get("team", [])
    case_studies = data.get("case_studies", [])
    value_add = data.get("value_add", [])
    checklist_template = data.get("checklist_template", [])

    out_dir.mkdir(parents=True, exist_ok=True)

    # Generate docs
    cover_docx, cover_pdf = gen_cover_letter(brand, tender, out_dir)
    tech_docx, tech_pdf = gen_technical_proposal(brand, tender, team, case_studies, value_add, out_dir)
    cv_pairs = gen_cvs(brand, team[:2] if len(team) > 2 else team, out_dir)  # keep it small by default
    cs_pdfs = gen_case_studies(brand, case_studies, out_dir)
    qaqc_pdf, deliv_pdf = gen_qaqc_and_deliverable_statements(brand, out_dir)
    org_pdf = gen_org_chart_pdf(brand, team, out_dir)
    research_pdf = gen_research_report_pdf(brand, tender, out_dir)
    fee_xlsx = gen_fee_schedule_xlsx(brand, out_dir)
    checklist_csv = gen_checklist_csv(checklist_template, out_dir)

    # Manifest
    files_list = [
        ("01_Cover_Letter_DEMO", "DOCX + PDF"),
        ("02_Technical_Proposal_DEMO", "DOCX + PDF"),
        ("CVs (Demo)", "DOCX + PDF"),
        ("QA/QC Compliance Statement", "PDF"),
        ("Deliverable Compliance Statement", "PDF"),
        ("Case Studies (Demo)", "PDF"),
        ("Research Report (Demo)", "PDF"),
        ("Fee Schedule (Demo)", "XLSX"),
        ("Checklist (Demo)", "CSV"),
    ]
    manifest_pdf = gen_manifest_pdf(brand, files_list, out_dir)

    # Folder structure for ZIP
    pack_root = out_dir / "DEMO_Submission_Pack"
    if pack_root.exists():
        shutil.rmtree(pack_root)
    pack_root.mkdir(parents=True)

    folders = {
        "00_Admin": ensure_dir(pack_root / "00_Admin"),
        "01_Technical": ensure_dir(pack_root / "01_Technical"),
        "02_Team": ensure_dir(pack_root / "02_Team"),
        "03_Experience": ensure_dir(pack_root / "03_Experience"),
        "04_Commercial": ensure_dir(pack_root / "04_Commercial"),
        "05_Compliance": ensure_dir(pack_root / "05_Compliance"),
        "06_Research": ensure_dir(pack_root / "06_Research"),
        "99_Seed_Data": ensure_dir(pack_root / "99_Seed_Data"),
    }

    def cp(src: Path, dest: Path):
        shutil.copy2(src, dest / src.name)

    # Admin
    cp(manifest_pdf, folders["00_Admin"])
    cp(cover_docx, folders["00_Admin"])
    cp(cover_pdf, folders["00_Admin"])
    cp(checklist_csv, folders["00_Admin"])

    # Technical
    cp(tech_docx, folders["01_Technical"])
    cp(tech_pdf, folders["01_Technical"])
    cp(org_pdf, folders["01_Technical"])

    # Team
    for docx, pdf in cv_pairs:
        cp(docx, folders["02_Team"])
        cp(pdf, folders["02_Team"])

    # Experience
    for p in cs_pdfs:
        cp(p, folders["03_Experience"])

    # Commercial
    cp(fee_xlsx, folders["04_Commercial"])

    # Compliance
    cp(qaqc_pdf, folders["05_Compliance"])
    cp(deliv_pdf, folders["05_Compliance"])

    # Research
    cp(research_pdf, folders["06_Research"])

    # Seed data snapshot
    seed_path = out_dir / "demo_tender_library.json"
    seed_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    cp(seed_path, folders["99_Seed_Data"])

    return pack_root, manifest_pdf


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="Path to demo_tender_library.json")
    ap.add_argument("--outdir", required=True, help="Output directory")
    ap.add_argument("--zip", required=True, help="Output zip file path")
    args = ap.parse_args()

    data = load_json(Path(args.input))
    out_dir = Path(args.outdir)
    pack_root, _ = build_pack(data, out_dir)
    zip_folder(pack_root, Path(args.zip))
    print(f"OK: wrote pack folder: {pack_root}")
    print(f"OK: wrote zip: {args.zip}")


if __name__ == "__main__":
    main()
