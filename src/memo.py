"""NHAI-style DPR review memorandum (Word): the appraisal document an officer files, not just a letter.

Sections
  1. Particulars       project, review date, reviewer, library edition, documents reviewed with SHA-256 fingerprints
  2. Summary           observations by severity; what the engine checked, passed and could not validate
  3. Observations      one numbered table, grouped by severity: document/page reference, observation, requirement
                       (code and clause), compliance action, and blank columns for the consultant's reply and the
                       reviewing officer's decision - the format compliance statements are returned in
  4. Not validated     checks that could not run on this submission and why
  5. Certification     machine-generated findings, for officer review

Usage (from the web app): GET /api/memo.docx?scope=true|all
"""
from __future__ import annotations

import io
import json
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

import clauses
from project import out, project

SEV_COLOUR = {"Critical": "B3261E", "Major": "D9731A", "Minor": "B89400", "Advisory": "2B6CB0"}


def _shade(cell, hex_colour: str) -> None:
    tc = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"), shd.set(qn("w:color"), "auto"), shd.set(qn("w:fill"), hex_colour)
    tc.append(shd)


def _table(doc, header: list[str], rows: list[list[str]], widths_cm: list[float], head_fill="1F3A5F"):
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for c, h in zip(t.rows[0].cells, header):
        c.text = ""
        run = c.paragraphs[0].add_run(h)
        run.bold, run.font.size, run.font.color.rgb = True, Pt(9), RGBColor(0xFF, 0xFF, 0xFF)
        _shade(c, head_fill)
    for r in rows:
        cells = t.add_row().cells
        for c, v in zip(cells, r):
            c.text = ""
            c.paragraphs[0].add_run(str(v)).font.size = Pt(8.5)
    for row in t.rows:
        for c, w in zip(row.cells, widths_cm):
            c.width = Cm(w)
    return t


def _load(name: str, default):
    p = out(name)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def build(content: dict, reviewer: str) -> bytes:
    """content = web.letter_content(scope): the observations grouped by severity."""
    register = _load("docs/register.json", [])
    coverage = _load("findings/coverage.json", [])
    manual, edition = clauses.manual_and_edition()

    doc = Document()
    sec = doc.sections[0]
    sec.orientation, sec.page_width, sec.page_height = WD_ORIENT.LANDSCAPE, sec.page_height, sec.page_width
    for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
        setattr(sec, side, Cm(1.6))
    doc.styles["Normal"].font.name, doc.styles["Normal"].font.size = "Calibri", Pt(10)

    doc.add_heading("DPR Review Memorandum", 0)
    doc.add_paragraph("Technical scrutiny of the Detailed Project Report – machine-assisted review (MargSutra)")

    doc.add_heading("1. Particulars", 1)
    _table(doc, ["Item", "Particulars"], [
        ["Project", project()["name"]],
        ["Date of review", f"{date.today():%d %B %Y}"],
        ["Reviewing officer", reviewer or "—"],
        ["Governing manual applied", f"{manual}-{edition} (clause library {clauses.library()['library_version']})"],
        ["Scope of this memorandum", "Observations confirmed by the reviewing officer" if content["scope"] == "true"
         else "All machine-generated observations (not yet confirmed by the officer)"],
    ], [6, 20])

    doc.add_paragraph()
    doc.add_paragraph("Documents reviewed (the SHA-256 fingerprint identifies the exact file version reviewed):")
    _table(doc, ["Code", "Document", "File", "Pages / sheets", "SHA-256 (first 16)"],
           [[r["code"], r["name"], r["file"],
             (f"{r['pages']} p, {r['digital_pct']}% text" if "pages" in r else f"{r.get('sheets', '')} sheets") if r["exists"] else "NOT SUBMITTED",
             r.get("sha256", "")[:16]] for r in register], [1.6, 7, 8, 3.6, 4.5])

    doc.add_heading("2. Summary", 1)
    counts = {g["severity"]: len(g["items"]) for g in content["groups"]}
    outcomes = {o: sum(1 for c in coverage if c["outcome"] == o) for o in ("FAIL", "PASS", "UNABLE TO VALIDATE")}
    doc.add_paragraph(
        f"{content['count']} observation(s): " + ", ".join(f"{counts.get(s, 0)} {s}" for s in SEV_COLOUR) + ". "
        f"Of {len(coverage)} automated checks, {outcomes['FAIL']} raised observations, {outcomes['PASS']} passed and "
        f"{outcomes['UNABLE TO VALIDATE']} could not be validated on this submission (Section 4).")
    doc.add_paragraph("Severity: Critical – affects approval, safety or cost; Major – inconsistency or omission to be "
                      "resolved before approval; Minor – documentation or arithmetic slip; Advisory – for attention.")

    doc.add_heading("3. Observations", 1)
    rows = []
    for g in content["groups"]:
        for it in g["items"]:
            rows.append([str(it["no"]), it["finding_id"], g["severity"], it["reference"], f"{it['title']}. {it['text']}",
                         it["requirement"], it["action"], "", ""])
    if rows:
        t = _table(doc, ["No.", "Obs. ID", "Severity", "Document / page", "Observation", "Requirement (code, clause)",
                         "Compliance action required", "Consultant's reply", "Officer's decision"],
                   rows, [0.9, 1.3, 1.6, 3.6, 7.2, 4.2, 3.6, 2.4, 2.2])
        for r in t.rows[1:]:
            sev = r.cells[2].text
            if sev in SEV_COLOUR:
                _shade(r.cells[2], SEV_COLOUR[sev])
                r.cells[2].paragraphs[0].runs[0].font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    else:
        doc.add_paragraph("No observations in scope. Confirm findings in the review screen, or export all findings.")

    doc.add_heading("4. Checks not validated on this submission", 1)
    unable = [c for c in coverage if c["outcome"] == "UNABLE TO VALIDATE"]
    if unable:
        _table(doc, ["Check", "What it verifies", "Reason"], [[c["check"], c["scope"], c["reason"]] for c in unable],
               [6, 11, 10])
    else:
        doc.add_paragraph("Every automated check ran on this submission.")

    doc.add_heading("5. Certification", 1)
    doc.add_paragraph(
        "The observations above were generated by deterministic rules from the documents listed in Section 1; each "
        "cites the document and page (or sheet and row) it rests on and the requirement applied. They are machine-"
        "generated and marked for review: they assist, and do not replace, the judgement of the reviewing officer, "
        "the Principal/Domain Experts and the Appraisal Committee.")
    doc.add_paragraph("\n\nReviewing officer: ____________________        Date: ____________")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
