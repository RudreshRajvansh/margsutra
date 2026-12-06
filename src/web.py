"""Stage G: web review app (FastAPI backend + a static, no-build frontend in web/).

Run locally:   uvicorn src.web:app --port 8000        then open http://localhost:8000
Deploy:        docker build -t dpr-checker . && docker run -p 8000:8000 dpr-checker

The browser loads all findings once (one JSON request) and filters, sorts and draws the strip map itself, so
every click is instant. The server only:
  - serves the findings, evidence crops and full source pages (rendered on demand, cached)
  - saves officer verdicts to out/findings/verdicts.csv (the same file evaluate.py reads)
  - exports the confirmed findings (Excel) and the observation letter (Word)
  - keeps a baseline run and compares the current findings with it (revision compare)
  - runs the pipeline in the background on request (intake)
  - keeps several projects (one DPR each, in projects/<id>/): create one, add its documents, open it
"""
from __future__ import annotations

import bisect
import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote

import yaml
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent))
import project  # noqa: E402
import db  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
ACTIVE = project.PROJECTS / "active.txt"  # the project open in the app, kept across restarts
RECENT = project.PROJECTS / "recent.json"  # when each project was last opened, for the recent list
VERDICT_LABELS = {"true": "✅ True", "false": "❌ False", "unsure": "❓ Unsure"}  # as evaluate.py reads them
FIELDS = ["finding_id", "verdict", "remarks", "updated", "check", "title"]
PIPELINE = [("Intake and fingerprints", "src/intake.py"), ("Page text and OCR", "src/pagetext.py"), ("Read schedules", "src/reader.py"), ("Build items", "src/items.py"), ("Link", "src/linker.py"),
            ("Run checks", "src/checks.py"), ("Evidence and Excel", "src/report.py")]

app = FastAPI(title="MargSutra DPR Review", docs_url="/api/docs")
_lock = threading.Lock()
_run = {"state": "idle", "step": "", "log": [], "started": None, "finished": None, "project": None}


# Requests about a project the page shows (X-Project header, or ?p= on links and images). If another tab opened a
# different project since, the request is refused instead of acting on the wrong project (a verdict for F005 of one
# DPR must never land on F005 of another); the page then reloads the open project.
FREE = ("/api/project", "/api/hi", "/api/translate")


@app.middleware("http")
async def same_project(request: Request, call_next):
    want, path = request.headers.get("x-project") or request.query_params.get("p"), request.url.path
    free = path in FREE or path.startswith("/api/projects") or (path == "/api/run" and request.method == "GET")
    if want and not free and (path.startswith("/api/") or path.startswith("/crops/")) and want != project.id_of(project.home()):
        return JSONResponse({"detail": "project_changed", "open": project.id_of(project.home())}, status_code=409)
    return await call_next(request)


# On a server: MARGSUTRA_PASSWORD (environment or .env) makes the browser ask for it before anything is served
# (any user name). Unset, as on an officer's own computer, the app opens directly.
@app.middleware("http")
async def password_gate(request: Request, call_next):
    password = os.environ.get("MARGSUTRA_PASSWORD")
    if password:
        import base64
        import secrets
        given = ""
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() == "basic":
            try:
                given = base64.b64decode(token).decode("utf-8").partition(":")[2]
            except ValueError:
                pass
        if not secrets.compare_digest(given.encode(), password.encode()):
            return Response("Password required", status_code=401,
                            headers={"WWW-Authenticate": 'Basic realm="MargSutra", charset="UTF-8"'})
    return await call_next(request)


def _open_saved() -> None:
    try:
        project.activate(ACTIVE.read_text(encoding="utf-8").strip())
    except (OSError, KeyError):
        project.activate(project.SAMPLE)


_open_saved()


# Results of the open project (every request reads the current one, so opening another project needs no restart)
def FINDINGS() -> Path: return project.out("findings", "findings_final.json")
def VERDICTS() -> Path: return project.out("findings", "verdicts.csv")
def BASELINE() -> Path: return project.out("findings", "baseline.json")
def AI_DIR() -> Path: return project.out("ai")


# ------------------------------------------------------------------ data


def findings() -> list[dict]:
    if not FINDINGS().exists():
        return []
    return json.loads(FINDINGS().read_text(encoding="utf-8"))


def key(f: dict) -> str:
    """Stable identity of a finding across runs (finding ids are renumbered every run)."""
    return f"{f['check']}|{f['title']}"


def verdicts() -> dict[str, dict]:
    """Verdicts from the database, keyed by check|title, with the labels the rest of the app expects."""
    return {k: {**r, "verdict": VERDICT_LABELS[r["verdict"]]} for k, r in db.get_verdicts().items()}


def export_csv() -> None:
    """Keep out/findings/verdicts.csv in step with the database (evaluate.py reads the CSV)."""
    current = {key(f): f["finding_id"] for f in findings()}
    with _lock, open(VERDICTS(), "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS)
        w.writeheader()
        for k, r in db.get_verdicts().items():
            w.writerow({"finding_id": current.get(k, r["finding_id"]), "verdict": VERDICT_LABELS[r["verdict"]],
                        "remarks": r["remarks"], "updated": r["updated"], "check": r["check_name"], "title": r["title"]})


def reviewer(request: Request) -> str:
    """Who is reviewing: the name saved in the browser (no password yet)."""
    return unquote(request.cookies.get("reviewer", "")).strip() or "unknown"




def ai_opinions() -> dict[str, dict]:
    path = AI_DIR() / "opinions.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def doc_names() -> dict[str, str]:
    return {d["code"]: d["name"].split(" - ")[0] for d in project.documents()}


# ------------------------------------------------------------------ API

@app.get("/api/project")
def get_project():
    p = project.project()
    return {"id": project.id_of(project.home()), "name": p["name"], "builtin": project.home() == ROOT,
            "stale": project_summary(project.home())["stale"],
            "documents": project.documents(),
            "findings_updated": datetime.fromtimestamp(FINDINGS().stat().st_mtime).isoformat(timespec="minutes")
            if FINDINGS().exists() else None}


@app.get("/api/findings")
def get_findings():
    v, ai = verdicts(), ai_opinions()
    out = []
    for f in findings():
        r = v.get(key(f), {})
        verdict = next((k for k, lab in VERDICT_LABELS.items() if lab == r.get("verdict")), "")
        out.append({**f, "key": key(f), "verdict": verdict, "remarks": r.get("remarks", ""), "ai": ai.get(key(f))})
    return {"findings": out, "docs": doc_names()}


# ------------------------------------------------------------------ map (alignment from the KMZ)

STRUCTURE_KINDS = re.compile(r"bridge|vup|pup|rob\b|flyover|underpass|junction|culvert|toll|bus|truck")


def _stations() -> list[dict]:
    import kmz
    return [{"ch": s["ch"], "label": s["label"], "x": s["x"], "y": s["y"], "lonlat": kmz.lonlat(s["x"], s["y"])}
            for s in kmz.stations()]


def _locate(st: list[dict], ch: float):
    """(lon, lat, x, y) at a design chainage, interpolated between stations; None off the alignment."""
    if not st or ch is None or not st[0]["ch"] - 50 <= ch <= st[-1]["ch"] + 50:
        return None
    i = max(1, min(len(st) - 1, bisect.bisect_left([s["ch"] for s in st], ch)))
    a, b = st[i - 1], st[i]
    t = 0.0 if b["ch"] == a["ch"] else (ch - a["ch"]) / (b["ch"] - a["ch"])
    lerp = lambda p, q: p + t * (q - p)
    return (lerp(a["lonlat"][0], b["lonlat"][0]), lerp(a["lonlat"][1], b["lonlat"][1]), lerp(a["x"], b["x"]), lerp(a["y"], b["y"]))


def _design_items(kind_ok) -> list[dict]:
    p = project.out("items", "items.csv")
    if not p.exists():
        return []
    with open(p, encoding="utf-8") as fh:
        rows = [r for r in csv.DictReader(fh) if r["ch_basis"] == "design" and r["ch_start"] and kind_ok(r["kind"])]
    for r in rows:
        r["attrs"] = json.loads(r["attrs"] or "{}")
    return rows


def _with_ocr(register: list[dict]) -> list[dict]:
    """Add to each document of the register the scanned pages that OCR read, and how sure it was."""
    for r in register:
        f = project.out("text", f"{r.get('code')}.json")
        if f.exists():
            ocr = [p for p in json.loads(f.read_text(encoding="utf-8"))["pages"] if p.get("ocr")]
            r["ocr_pages"] = [{"page": p["page"], "confidence": p["ocr_confidence"]} for p in ocr]
    return register


@app.get("/api/search")
def search_pages(q: str, document: str = ""):
    """Offline full-text search of every page, sheet and slide (BM25; scanned pages through OCR)."""
    import pagetext
    return pagetext.search(q, k=12, document=document)


@app.get("/api/alignment")
def get_alignment():
    """Everything the map and the 3-D corridor draw: centre line, curves, TCS bands, structures."""
    import kmz
    st = _stations()
    if not st:
        return {"stations": [], "arcs": [], "tcs": [], "structures": []}
    tcs = [{"from": float(r["ch_start"]), "to": float(r["ch_end"] or r["ch_start"]), "tcs": r["attrs"].get("tcs", ""),
            "description": r["attrs"].get("description", "")} for r in _design_items(lambda k: k == "tcs_segment")]
    structures = []
    for r in _design_items(lambda k: bool(STRUCTURE_KINDS.search(k))):
        ch = (float(r["ch_start"]) + float(r["ch_end"] or r["ch_start"])) / 2
        if _locate(st, ch):
            structures.append({"ch": ch, "kind": r["kind"], "tag": r["tag"], "doc": r["doc"], "page": r["page"], "attrs": r["attrs"]})
    return {"stations": [{"ch": s["ch"], "label": s["label"], "x": round(s["x"], 2), "y": round(s["y"], 2),
                          "lon": round(s["lonlat"][0], 7), "lat": round(s["lonlat"][1], 7)} for s in st],
            "arcs": [{"from": round(a["ch_start"], 1), "to": round(a["ch_end"], 1), "radius": round(a["radius"], 1)}
                     for a in kmz.arcs() if a["radius"] < 50_000],
            "tcs": tcs, "structures": structures}


STRUCTURE_NEAR_M = 40     # records of one structure in different tables sit within this of each other
FINDING_NEAR_M = 60       # an observation this close to a structure, or citing one of its records, belongs to it


@app.get("/api/structure")
def get_structure(ch: float, kind: str = ""):
    """Everything known about one structure on the map: what each table says about it, the observations on it, and the
    pages of every document that mention its chainage (offline search, scanned pages included)."""
    import pagetext
    names = doc_names()
    records = []
    for r in _design_items(lambda k: bool(STRUCTURE_KINDS.search(k))):
        a, b = float(r["ch_start"]), float(r["ch_end"] or r["ch_start"])
        if a - STRUCTURE_NEAR_M <= ch <= b + STRUCTURE_NEAR_M:
            records.append({"item_id": r["item_id"], "kind": r["kind"], "tag": r["tag"], "ch_start": a, "ch_end": b,
                            "doc": r["doc"], "document": names.get(r["doc"], r["doc"]), "page": r["page"],
                            "section": r["section"], "table": r["table_title"], "attrs": r["attrs"]})
    # the clicked record first, then the others of the same kind, then the rest
    records.sort(key=lambda r: (r["kind"] != kind, abs((r["ch_start"] + r["ch_end"]) / 2 - ch)))
    ids = {r["item_id"] for r in records}
    v = verdicts()
    linked = []
    for f in findings():
        cites = any(e.get("item_id") in ids for e in f.get("evidence", []))
        if cites or (f.get("chainage") is not None and abs(f["chainage"] - ch) <= FINDING_NEAR_M):
            r = v.get(key(f), {})
            linked.append({k: f.get(k) for k in ("finding_id", "severity", "title", "detail", "chainage", "check")}
                          | {"cites": cites, "verdict": next((k for k, lab in VERDICT_LABELS.items() if lab == r.get("verdict")), "")})
    label = f"{int(round(ch)) // 1000}+{int(round(ch)) % 1000:03d}"
    return {"ch": ch, "label": label, "kind": kind or (records[0]["kind"] if records else ""), "records": records,
            "findings": linked, "pages": pagetext.search(label, k=30)}


@app.get("/api/alignment.geojson")
def get_geojson(request: Request):
    """GIS layer: the centre line plus one point per observation with a chainage (opens in QGIS / Google Earth)."""
    st = _stations()
    if not st:
        raise HTTPException(404, "this project has no alignment KMZ")
    feats = [{"type": "Feature", "properties": {"name": project.project()["name"], "layer": "centre line"},
              "geometry": {"type": "LineString", "coordinates": [list(s["lonlat"]) for s in st]}}]
    v = verdicts()
    for f in findings():
        at = _locate(st, f.get("chainage"))
        if at:
            feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [at[0], at[1]]},
                          "properties": {"id": f["finding_id"], "severity": f["severity"], "check": f["check"],
                                         "title": f["title"], "chainage": f["chainage"],
                                         "verdict": v.get(key(f), {}).get("verdict", ""), "machine_generated": True}})
    db.log(reviewer(request), "geojson_exported", f"{len(feats) - 1} observations")
    name = re.sub(r"[^A-Za-z0-9-]+", "_", project.project()["name"]).strip("_") or "project"
    return Response(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False),
                    media_type="application/geo+json",
                    headers={"Content-Disposition": f'attachment; filename="{name}_observations.geojson"'})


class Verdict(BaseModel):
    verdict: str  # true | false | unsure | "" (clear)
    remarks: str = ""


@app.put("/api/verdicts/{finding_id}")
def put_verdict(finding_id: str, body: Verdict, request: Request):
    f = next((f for f in findings() if f["finding_id"] == finding_id), None)
    if f is None:
        raise HTTPException(404, "no such finding")
    if body.verdict not in ("", *VERDICT_LABELS):
        raise HTTPException(422, "verdict must be true, false, unsure or empty")
    db.set_verdict(key(f), finding_id, body.verdict, body.remarks, reviewer(request))
    export_csv()
    return {"ok": True}


@app.get("/crops/{name}")
def crop(name: str):
    p = project.out("crops", Path(name).name)
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, headers={"Cache-Control": "max-age=3600"})


SEV_RGB = {"Critical": (0.78, 0.16, 0.16), "Major": (0.83, 0.37, 0.04), "Minor": (0.6, 0.45, 0.0), "Advisory": (0.12, 0.37, 0.66)}
DRAWING_CODES = {"ppDWG", "rfDWG", "tcsDWG"}  # report.py marks these in the unrotated page space


@app.get("/api/page/{code}/{page}.png")
def source_page(code: str, page: int, mark: str = "", sev: str = "Major"):
    """A whole page of a PDF source, rendered once and cached (the 'open the page' view).

    mark=x0,y0,x1,y1 (the evidence box report.py found): the rest of the page is dimmed and the value is framed in
    the severity colour, so the officer sees at once what the observation is about. The X-Mark header gives the
    frame's centre as fractions of the image, so the viewer can scroll to it."""
    import hashlib
    import pymupdf
    try:
        src = project.path(code)
    except KeyError:
        raise HTTPException(404, "unknown document")
    if src.suffix.lower() != ".pdf" or not src.exists():
        raise HTTPException(404, "not a PDF source")
    box = None
    if mark:
        try:
            box = [float(v) for v in mark.split(",")]
        except ValueError:
            raise HTTPException(422, "mark must be four numbers")
        if len(box) != 4:
            raise HTTPException(422, "mark must be four numbers")
    colour = SEV_RGB.get(sev, SEV_RGB["Major"])
    tag = hashlib.sha1(f"{mark}|{sev}".encode()).hexdigest()[:10] if box else ""
    out = project.out("pages", f"{code}_{page}{'_' + tag if tag else ''}.png")
    centre = out.with_suffix(".txt")
    if not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        with pymupdf.open(src) as doc:
            if not 1 <= page <= doc.page_count:
                raise HTTPException(404, "no such page")
            pg = doc[page - 1]
            rot = 0
            if box and code in DRAWING_CODES:
                rot = pg.rotation
                pg.set_rotation(0)
            zoom = min(2.0, 2400 / max(pg.rect.width, pg.rect.height))
            matrix = pymupdf.Matrix(zoom, zoom).prerotate(rot)
            if box:
                r = pymupdf.Rect(*box)
                pad = max(4.0, 0.15 * max(r.width, r.height, 12))
                r = pymupdf.Rect(r.x0 - pad, r.y0 - pad, r.x1 + pad, r.y1 + pad) & pg.rect
                shade = pg.new_shape()  # one even-odd shape: the page with a hole at the value, no seams
                shade.draw_rect(pg.rect)
                shade.draw_rect(r)
                shade.finish(color=None, fill=(0.05, 0.06, 0.06), fill_opacity=0.38, even_odd=True)
                shade.commit()
                frame = pg.add_rect_annot(r)
                frame.set_colors(stroke=colour)
                frame.set_border(width=max(2.0, 3 / zoom))
                frame.update()
                pix = pg.get_pixmap(matrix=matrix)
                c = ((r.tl + r.br) / 2) * matrix
                ir = pg.rect * matrix
                centre.write_text(f"{(c.x - ir.x0) / ir.width:.4f},{(c.y - ir.y0) / ir.height:.4f}", encoding="utf-8")
            else:
                pix = pg.get_pixmap(matrix=matrix)
            pix.save(out)
    headers = {"Cache-Control": "max-age=86400"}
    if box and centre.exists():
        headers["X-Mark"] = centre.read_text(encoding="utf-8")
    return FileResponse(out, headers=headers)


@app.get("/api/export.xlsx")
def export_xlsx(request: Request, scope: str = "true"):
    """Findings as an Excel observation list: scope=true (confirmed only) or all."""
    db.log(reviewer(request), "excel_exported", details={"scope": scope})
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill
    rows = [f for f in get_findings()["findings"] if scope == "all" or f["verdict"] == "true"]
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Observations"
    head = ["No.", "ID", "Severity", "Chainage", "Observation", "Evidence", "Requirement", "Action", "Verdict", "Remarks"]
    ws.append(head)
    for c in ws[1]:
        c.font, c.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F3A5F")
    for n, f in enumerate(rows, 1):
        ev = "; ".join(f"{doc_names().get(e['doc'], e['doc'])} " + (f"sheet {e['section']} row {e['page']}" if e.get("xlsx")
                       else f"p. {e['page']}") + (f" ({e['value']})" if e.get("value") else "") for e in f["evidence"])
        ws.append([n, f["finding_id"], f["severity"], chainage(f["chainage"]), f"{f['title']}. {f['detail']}", ev,
                   f["rule"], f["suggested_action"], f["verdict"], f["remarks"]])
    for col, width in zip("ABCDEFGHIJ", (5, 7, 10, 11, 70, 45, 45, 40, 9, 30)):
        ws.column_dimensions[col].width = width
    for r in ws.iter_rows(min_row=2):
        for c in r:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="DPR_observations_{scope}.xlsx"'})


LETTER_INTRO = ("The DPR submitted for the above project has been reviewed. The observations below were found by "
                "cross-checking the schedules, drawings, reports, curve data and cost estimate against each other and "
                "against the applicable IRC/MoRTH provisions. The consultant is requested to address each observation "
                "and resubmit, quoting the observation number in the compliance statement.")


def letter_content(scope: str = "true") -> dict:
    """The observation letter as data (used by the preview and the Word file): confirmed findings, or all."""
    rows = [f for f in get_findings()["findings"] if scope == "all" or f["verdict"] == "true"]
    groups, n = [], 0
    for sev in ("Critical", "Major", "Minor", "Advisory"):
        items = []
        for f in (f for f in rows if f["severity"] == sev):
            n += 1
            ai_text = (f.get("ai") or {}).get("letter_text")
            where = "; ".join(f"{doc_names().get(e['doc'], e['doc'])}, " + (f"sheet {e['section']} row {e['page']}"
                              if e.get("xlsx") else f"page {e['page']}") for e in f["evidence"])
            items.append({"no": n, "finding_id": f["finding_id"], "title": f["title"], "text": ai_text or f["detail"],
                          "wording": "AI" if ai_text else "rule", "reference": where, "requirement": f["rule"],
                          "action": f["suggested_action"]})
        if items:
            groups.append({"severity": sev, "items": items})
    return {"title": f"Observations on the Detailed Project Report – {project.project()['name']}",
            "date": f"{date.today():%d %B %Y}", "intro": LETTER_INTRO, "groups": groups, "count": n, "scope": scope}


@app.get("/api/letter")
def letter_preview(scope: str = "true"):
    return letter_content(scope)


@app.get("/api/letter.docx")
def letter(request: Request, scope: str = "true"):
    """Observation letter to the consultant (Word), grouped by severity."""
    db.log(reviewer(request), "letter_downloaded", details={"scope": scope})
    from docx import Document
    from docx.shared import Pt
    c = letter_content(scope)
    doc = Document()
    doc.styles["Normal"].font.name, doc.styles["Normal"].font.size = "Calibri", Pt(10.5)
    doc.add_heading(c["title"], 1)
    doc.add_paragraph(f"Date: {c['date']}")
    doc.add_paragraph(c["intro"])
    for g in c["groups"]:
        doc.add_heading(f"{g['severity']} observations ({len(g['items'])})", 2)
        for it in g["items"]:
            p = doc.add_paragraph(style="List Number")
            p.add_run(f"[{it['finding_id']}] {it['title']}. ").bold = True
            p.add_run(it["text"])
            doc.add_paragraph(f"Reference: {it['reference']}. Requirement: {it['requirement']}. Action: {it['action']}")
    if not c["count"]:
        doc.add_paragraph("No observations have been confirmed yet.")
    doc.add_paragraph("\nReviewing officer")
    buf = io.BytesIO()
    doc.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": 'attachment; filename="DPR_observation_letter.docx"'})


@app.get("/api/memo.docx")
def memo_docx(request: Request, scope: str = "true"):
    """NHAI-style review memorandum (Word, landscape): particulars with file fingerprints, summary, numbered
    observation table with reply/decision columns, checks not validated, certification."""
    import memo
    db.log(reviewer(request), "memo_downloaded", details={"scope": scope})
    return Response(memo.build(letter_content(scope), reviewer(request)),
                    media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": 'attachment; filename="DPR_review_memorandum.docx"'})


def _json(rel: str, default):
    p = project.out(rel)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


@app.get("/api/accuracy")
def accuracy():
    """How far the checks can be trusted: the engine's tests on the sample DPR (planted errors, clean controls,
    extracted values found on their PDF row) and, for the open project, the officer's verdicts so far."""
    ev = ROOT / "out" / "eval"

    def rows(name):
        f = ev / name
        if not f.exists():
            return []
        with open(f, encoding="utf-8") as fh:
            return list(csv.DictReader(fh))
    planted, controls = rows("planted_errors.csv"), rows("clean_controls.csv")
    va = (json.loads((ev / "evaluation.json").read_text(encoding="utf-8")) if (ev / "evaluation.json").exists() else {}).get("value_agreement", {})
    v = [r["verdict"] for r in verdicts().values()]
    confirmed, rejected = v.count(VERDICT_LABELS["true"]), v.count(VERDICT_LABELS["false"])
    return {
        "planted": {"caught": sum(r["caught"] == "yes" for r in planted), "total": len(planted), "cases": planted},
        "controls": {"clean": sum(r["false_flags"] == "0" for r in controls), "total": len(controls),
                     "false_flags": sum(int(r["false_flags"]) for r in controls), "cases": controls},
        "values": {"on_row": va.get("numeric_values_on_row"), "checked": va.get("numeric_values_checked")},
        "officer": {"confirmed": confirmed, "rejected": rejected, "total": len(findings()),
                    "precision": round(confirmed / (confirmed + rejected), 3) if confirmed + rejected else None},
    }


@app.get("/api/overview")
def overview():
    """Dashboard numbers: severity counts, review progress, approval gate, coverage, documents, deficiency density."""
    fs = get_findings()["findings"]
    register, coverage = _json("docs/register.json", []), _json("findings/coverage.json", [])
    sev = {s: sum(1 for f in fs if f["severity"] == s) for s in ("Critical", "Major", "Minor", "Advisory")}
    critical_open = [f for f in fs if f["severity"] == "Critical" and f["verdict"] != "false"]
    pages = sum(r.get("pages", 0) for r in register if r.get("exists"))
    families = {}
    for f in fs:
        families[f["family"]] = families.get(f["family"], 0) + 1
    return {
        "project": project.project()["name"], "severity": sev, "total": len(fs),
        "reviewed": sum(1 for f in fs if f["verdict"]), "confirmed": sum(1 for f in fs if f["verdict"] == "true"),
        "rejected": sum(1 for f in fs if f["verdict"] == "false"),
        "gate": {"blocked": bool(critical_open), "critical_open": len(critical_open)},
        "coverage": {o: sum(1 for c in coverage if c["outcome"] == o) for o in ("FAIL", "PASS", "UNABLE TO VALIDATE")},
        "documents": {"configured": len(register), "found": sum(1 for r in register if r.get("exists")), "pages": pages},
        # consultant quality: observations per 100 pages reviewed, by family (feeds the DPR consultant rating)
        "density": {k: round(100 * v / pages, 2) for k, v in sorted(families.items(), key=lambda kv: -kv[1])} if pages else {},
        "density_total": round(100 * len(fs) / pages, 2) if pages else None,
    }


@app.get("/api/coverage")
def coverage():
    """What was checked: every check's outcome, the document register, and tables no rule maps."""
    unmapped = []
    p = project.out("items", "unmapped.csv")
    if p.exists():
        with open(p, encoding="utf-8") as fh:
            unmapped = list(csv.DictReader(fh))
    return {"checks": _json("findings/coverage.json", []), "register": _with_ocr(_json("docs/register.json", [])),
            "unmapped_tables": unmapped}


class Texts(BaseModel):
    texts: list[str]


@app.get("/api/hi")
def hindi_cache():
    """Every Hindi translation made so far (offline IndicTrans2, see src/translate.py)."""
    import translate
    return translate.all_cached()


@app.post("/api/translate")
def hindi(body: Texts):
    """Hindi for the texts the page shows; translated on this machine, never online."""
    import translate
    if not translate.available():
        raise HTTPException(503, "Translator not installed (pip install torch transformers sentencepiece)")
    texts = [t for t in body.texts[:80] if isinstance(t, str) and len(t) <= 4000]
    return translate.translate_many(texts)


@app.get("/api/clauses")
def clause_library():
    import clauses
    manual, edition = clauses.manual_and_edition()
    lib = clauses.library()
    return {"version": lib["library_version"], "manual": manual, "edition": edition,
            "limits": lib["limits"].get(manual, {}).get(edition, {}), "catalogue": clauses.catalogue()}


@app.get("/api/audit/verify")
def audit_verify():
    return db.verify_chain()


@app.post("/api/baseline")
def set_baseline(request: Request):
    """Remember the current findings as the previous revision."""
    if not FINDINGS().exists():
        raise HTTPException(404, "no findings yet")
    shutil.copyfile(FINDINGS(), BASELINE())
    db.log(reviewer(request), "baseline_saved", details={"findings": len(findings())})
    return {"ok": True, "saved": datetime.now().isoformat(timespec="minutes")}


@app.get("/api/compare")
def compare():
    """Findings new in this run, resolved since the baseline, and still open."""
    if not BASELINE().exists():
        return {"baseline": None}
    old = {key(f): f for f in json.loads(BASELINE().read_text(encoding="utf-8"))}
    new = {key(f): f for f in findings()}
    pick = lambda d, keys: [{k2: d[k][k2] for k2 in ("finding_id", "severity", "title", "chainage")} for k in keys]
    gone, added = [k for k in old if k not in new], [k for k in new if k not in old]
    # a finding of the same check at the same chainage whose wording changed: the value changed, not fixed
    place = lambda f: (f["check"], f["chainage"])
    old_at = {place(old[k]): k for k in gone if old[k]["chainage"] is not None}
    changed = [{"check": new[k]["check"], "chainage": new[k]["chainage"], "before": old[old_at[place(new[k])]]["title"],
                "after": new[k]["title"], "finding_id": new[k]["finding_id"], "severity": new[k]["severity"]}
               for k in added if place(new[k]) in old_at]
    moved_old = {old_at[(c["check"], c["chainage"])] for c in changed}
    moved_new = {k for k in added if place(new[k]) in old_at}
    return {"baseline": datetime.fromtimestamp(BASELINE().stat().st_mtime).isoformat(timespec="minutes"),
            "new": pick(new, [k for k in added if k not in moved_new]),
            "resolved": pick(old, [k for k in gone if k not in moved_old]),
            "changed": changed,
            "open": len([k for k in new if k in old])}


def _env() -> dict:
    return {**os.environ, "PYTHONIOENCODING": "utf-8", "DPR_HOME": str(project.home())}


# Stages that do not depend on each other run side by side: the intake register and the search index (which reads
# the register) beside the review chain, which never reads either.
BRANCHES = [PIPELINE[:2], PIPELINE[2:]]


def _pipeline(env: dict):
    _run.update(state="running", log=[], started=time.time(), finished=None)
    running, failed = {}, []

    def branch(steps):
        for name, script in steps:
            if failed:
                return
            running[name] = True
            _run["step"] = " + ".join(running)
            t = time.perf_counter()
            r = subprocess.run([sys.executable, script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", env=env)
            running.pop(name, None)
            _run["step"] = " + ".join(running)
            tail = (r.stdout.strip().splitlines() or [""])[-1]
            _run["log"].append({"step": name, "seconds": round(time.perf_counter() - t, 1), "ok": r.returncode == 0,
                                "output": tail if r.returncode == 0 else r.stderr.strip()[-600:]})
            if r.returncode:
                failed.append(name)
                return

    threads = [threading.Thread(target=branch, args=(b,), daemon=True) for b in BRANCHES]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    if failed:
        db.log("system", "pipeline_finished", target=failed[0], new="failed")
        _run.update(state="failed", finished=time.time())
        return
    db.log("system", "pipeline_finished", new="done")
    _run.update(state="done", step="", finished=time.time())


@app.get("/api/audit")
def audit(limit: int = 300):
    return db.history(limit)


@app.get("/api/memory")
def review_memory():
    return db.memory()


@app.post("/api/run")
def run_pipeline(request: Request):
    if _run["state"] == "running":
        raise HTTPException(409, "already running")
    db.log(reviewer(request), "pipeline_started")
    _run["project"] = project.id_of(project.home())
    threading.Thread(target=_pipeline, args=(_env(),), daemon=True).start()
    return {"ok": True}


@app.get("/api/run")
def run_status():
    return {**_run, "steps": [name for name, _ in PIPELINE]}


# ------------------------------------------------------------------ AI reasoning layer (src/ai_review.py)

_ai_run = {"state": "idle", "log": []}


def _ai_pipeline(summary_only: bool, env: dict):
    _ai_run.update(state="running", log=[], started=time.time())
    args = [sys.executable, "src/ai_review.py"] + (["--summary"] if summary_only else [])
    r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
    _ai_run.update(state="done" if r.returncode == 0 else "failed", finished=time.time(),
                   error="" if r.returncode == 0 else (r.stderr.strip() or r.stdout.strip())[-600:])


@app.get("/api/ai/status")
def ai_status():
    import llm
    ok, why = llm.available()
    path = AI_DIR() / "status.json"
    progress = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    return {"available": ok, "engine": why, "key_source": llm._key_and_source()[1], "run": _ai_run, "progress": progress,
            "opinions": len(ai_opinions()), "summary": (AI_DIR() / "summary.json").exists()}


class GeminiKey(BaseModel):
    key: str = ""


@app.post("/api/ai/key")
def set_ai_key(request: Request, body: GeminiKey):
    """Paste (or remove, with '') the Gemini API key. It is kept in the user's home folder, outside the project, and
    is never sent back to the browser. JSON only, so another web site cannot set it through a plain form."""
    import llm
    key = body.key.strip()
    checked, note = None, ""
    if key:
        # No guessing from the key's shape: Google is asked whether it works. Only a key Google refuses is turned
        # away; when Google cannot be reached (offline), the key is kept and checked on first use.
        if len(key) > 512 or any(ch.isspace() or not ch.isprintable() for ch in key):
            raise HTTPException(422, "The pasted key has a space, line break or hidden character in it: copy it again.")
        checked, note = llm.check_key(key)
        if checked is False:
            raise HTTPException(422, note)
    llm.save_key(key)
    db.log(reviewer(request), "ai_key_saved" if key else "ai_key_removed",  # the key itself is never logged
           details={"checked_with_google": checked} if key else None)
    ok, why = llm.available()
    return {"available": ok, "engine": why, "key_source": llm._key_and_source()[1], "checked": checked, "note": note}


@app.post("/api/ai/run")
def ai_run(request: Request, summary_only: bool = False):
    import llm
    ok, why = llm.available()
    if not ok:
        raise HTTPException(400, why)
    if _ai_run["state"] == "running":
        raise HTTPException(409, "already running")
    db.log(reviewer(request), "ai_review_started", details={"summary_only": summary_only})
    threading.Thread(target=_ai_pipeline, args=(summary_only, _env()), daemon=True).start()
    return {"ok": True}


@app.get("/api/ai/summary")
def ai_summary():
    path = AI_DIR() / "summary.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


class Statement(BaseModel):
    text: str


@app.post("/api/compliance")
def compliance_check(body: Statement, request: Request):
    """Map the consultant's replies to findings, verify claimed fixes by the re-run, weigh disagreements (AI)."""
    import compliance
    import llm
    ok, why = llm.available()
    if not ok:
        raise HTTPException(400, why)
    if not body.text.strip():
        raise HTTPException(422, "empty statement")
    res = compliance.check_statement(body.text)
    db.log(reviewer(request), "compliance_checked", details=res["counts"])
    return res


@app.get("/api/compliance")
def compliance_last():
    path = AI_DIR() / "compliance.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


@app.get("/api/compliance/sample")
def compliance_sample():
    path = ROOT / "docs" / "sample_compliance_statement.txt"
    return {"text": path.read_text(encoding="utf-8") if path.exists() else ""}


class ChatTurn(BaseModel):
    question: str
    history: list[dict] = []


@app.post("/api/chat")
def chat(body: ChatTurn):
    """Ask the DPR: the assistant answers from the review data through tools (src/assistant.py)."""
    import assistant
    if not body.question.strip():
        raise HTTPException(422, "empty question")
    return assistant.ask(body.question.strip(), body.history)


# ------------------------------------------------------------------ projects: one DPR each

MAX_UPLOAD = 2 * 1024 ** 3  # 2 GB: the largest drawing sets are a few hundred MB


def project_summary(folder: Path) -> dict:
    """A project card: its documents, its last run and how far the review has got (read without opening it)."""
    cfg, docs = project.read(folder), project.documents(folder)
    out = folder / "out"
    fpath = out / "findings" / "findings_final.json"
    fs = json.loads(fpath.read_text(encoding="utf-8")) if fpath.exists() else []
    v = db.get_verdicts(out / "dpr.db") if (out / "dpr.db").exists() else {}
    ran = fpath.stat().st_mtime if fpath.exists() else None
    newest = max((((folder / cfg["documents"][d["code"]][0]).stat().st_mtime) for d in docs if d["exists"]), default=None)
    sev = {s: sum(1 for f in fs if f["severity"] == s) for s in ("Critical", "Major", "Minor", "Advisory")}
    pid = project.id_of(folder)
    return {"id": pid, "name": cfg["name"], "highway": str(cfg.get("highway") or ""), "builtin": pid == project.SAMPLE,
            "active": folder == project.home(), "created": cfg.get("created"), "opened": _recent().get(pid),
            "documents": sum(d["exists"] for d in docs), "slots": len(project.SLOTS),
            "last_run": datetime.fromtimestamp(ran).isoformat(timespec="minutes") if ran else None,
            "stale": bool(ran and newest and newest > ran),  # a document was added or replaced after the last run
            "findings": len(fs), "severity": sev,
            "critical_open": sum(1 for f in fs if f["severity"] == "Critical" and v.get(key(f), {}).get("verdict") != "false"),
            "decided": sum(1 for f in fs if key(f) in v)}


def _recent() -> dict:
    try:
        return json.loads(RECENT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _folders() -> list[Path]:
    """Every project, the most recently opened first (a project never opened: by when it was created)."""
    mine = [p.parent for p in project.PROJECTS.glob("*/project.yaml")] if project.PROJECTS.exists() else []
    seen = _recent()
    made = lambda p: datetime.fromtimestamp((p / "project.yaml").stat().st_mtime).isoformat(timespec="seconds")
    return sorted([*mine, ROOT], key=lambda p: seen.get(project.id_of(p)) or (made(p) if p != ROOT else ""), reverse=True)


@app.get("/api/projects")
def list_projects():
    out = []
    for folder in _folders():
        try:
            out.append(project_summary(folder))
        except Exception as e:  # a damaged project file is listed, not fatal
            out.append({"id": project.id_of(folder), "name": folder.name, "error": f"{type(e).__name__}: {e}"})
    return {"projects": out, "running": _run["project"] if _run["state"] == "running" else None,
            "slots": [{"code": c, "name": n, "types": t.split(), "checks": _checks_per_doc().get(c, 0)}
                      for c, (n, t) in project.SLOTS.items()]}


@lru_cache(maxsize=1)
def _checks_per_doc() -> dict[str, int]:
    """How many checks read each document: what a missing document costs."""
    try:
        import checks
        scope = checks.all_checks()[1]
    except Exception:  # the counts are a hint; the dashboard works without them
        return {}
    out: dict[str, int] = {}
    for _, docs in scope.values():
        for d in docs:
            out[d] = out.get(d, 0) + 1
    return out


class NewProject(BaseModel):
    name: str
    highway: str = ""


def _forget() -> None:
    """Drop what the server remembers of the previous project."""
    import sys as _sys
    if "assistant" in _sys.modules:
        _sys.modules["assistant"].forget()
    if "clauses" in _sys.modules:
        _sys.modules["clauses"].irc_rules.cache_clear()


def _open(pid: str) -> None:
    project.activate(pid)
    _forget()
    project.PROJECTS.mkdir(exist_ok=True)
    ACTIVE.write_text(pid, encoding="utf-8")
    seen = _recent()
    seen[pid] = datetime.now().isoformat(timespec="seconds")
    RECENT.write_text(json.dumps(seen, indent=1), encoding="utf-8")


@app.post("/api/projects")
def create_project(body: NewProject, request: Request):
    name = " ".join(body.name.split())[:120]
    highway = re.sub(r"^NH[-\s]*", "", body.highway.strip(), flags=re.I)[:20]
    if not name:
        raise HTTPException(422, "the project needs a name")
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "project"
    pid, n = base, 2
    while pid == project.SAMPLE or (project.PROJECTS / pid).exists():
        pid, n = f"{base}-{n}", n + 1
    sample = project.read(ROOT)
    cfg = {"name": name, "highway": highway, "standards": sample.get("standards", {"manual": "IRC:SP:84", "edition": "2019"}),
           "created": datetime.now().isoformat(timespec="minutes"), "documents": {}}
    if "ai" in sample:
        cfg["ai"] = sample["ai"]
    folder = project.PROJECTS / pid
    (folder / "data").mkdir(parents=True)
    (folder / "project.yaml").write_text(yaml.safe_dump(cfg, sort_keys=False, allow_unicode=True), encoding="utf-8")
    _open(pid)
    db.log(reviewer(request), "project_created", pid, new=name, details={"highway": highway})
    return project_summary(folder)


@app.post("/api/projects/{pid}/open")
def open_project(pid: str):
    try:
        _open(pid)
    except KeyError:
        raise HTTPException(404, "no such project")
    return project_summary(project.home())


class Rename(BaseModel):
    name: str
    highway: str = ""


def _own(pid: str) -> Path:
    """A project the officer made (the sample's file is part of the repository)."""
    if pid == project.SAMPLE:
        raise HTTPException(403, "the sample DPR cannot be renamed or archived")
    try:
        return project.folder_of(pid)
    except KeyError:
        raise HTTPException(404, "no such project")


@app.patch("/api/projects/{pid}")
def rename_project(pid: str, body: Rename, request: Request):
    folder = _own(pid)
    name = " ".join(body.name.split())[:120]
    if not name:
        raise HTTPException(422, "the project needs a name")
    cfg = project.read(folder)
    old = f"{cfg['name']} (NH {cfg.get('highway') or '-'})"
    cfg["name"], cfg["highway"] = name, re.sub(r"^NH[-\s]*", "", body.highway.strip(), flags=re.I)[:20]
    _save_config(folder, cfg)
    db.log(reviewer(request), "project_renamed", pid, old=old, new=f"{name} (NH {cfg['highway'] or '-'})",
           path=folder / "out" / "dpr.db")
    return project_summary(folder)


@app.post("/api/projects/{pid}/archive")
def archive_project(pid: str, request: Request):
    """Take a project off the list. Nothing is deleted: the folder, with its files, verdicts and audit trail, moves
    to projects/archive/ and can be moved back."""
    folder = _own(pid)
    if _run["state"] == "running" and _run["project"] == pid:
        raise HTTPException(409, "the review is running on this project")
    db.log(reviewer(request), "project_archived", pid, path=folder / "out" / "dpr.db")
    dest = project.PROJECTS / "archive" / f"{pid}-{datetime.now():%Y%m%d-%H%M%S}"
    dest.parent.mkdir(exist_ok=True)
    if folder == project.home():
        _open(project.SAMPLE)
    shutil.move(str(folder), str(dest))
    return {"ok": True, "archived_to": str(dest.relative_to(ROOT)).replace("\\", "/")}


def _writable() -> tuple[Path, dict]:
    folder = project.home()
    if folder == ROOT:
        raise HTTPException(403, "the sample DPR's documents are fixed; create a project to add your own")
    if _run["state"] == "running" and _run["project"] == project.id_of(folder):
        raise HTTPException(409, "the review is running on this project; add documents when it has finished")
    return folder, project.read(folder)


def _save_config(folder: Path, cfg: dict) -> None:
    tmp = folder / "project.yaml.tmp"
    tmp.write_text(yaml.safe_dump(cfg, sort_keys=False, allow_unicode=True), encoding="utf-8")
    tmp.replace(folder / "project.yaml")
    project.project.cache_clear()
    _forget()


def _drop_file(folder: Path, cfg: dict, code: str) -> str:
    """Forget a document; its uploaded copy is deleted unless another document uses the same file."""
    rel = cfg["documents"].pop(code, [None])[0]
    if rel and not any(r[0] == rel for r in cfg["documents"].values()):
        (folder / rel).unlink(missing_ok=True)
    return Path(rel).name if rel else ""


RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(10)), *(f"LPT{i}" for i in range(10))}


def _store(folder: Path, cfg: dict, code: str, filename: str, src) -> tuple[str, int, str]:
    """Write one document of the package from a file-like source; returns (stored name, bytes, replaced file)."""
    what, types = project.SLOTS[code]
    name = re.sub(r'[<>:"/\|?*\x00-\x1f]', "_", Path(filename or "").name).strip(" .")[:150]
    if Path(name).suffix.lower() not in types.split():
        raise HTTPException(422, f"{what} must be a {' or '.join(types.split())} file")
    if any(r[0] == f"data/{name}" for c, r in cfg["documents"].items() if c != code) or Path(name).stem.upper() in RESERVED:
        name = f"{code} {name}"
    dest, tmp = folder / "data" / name, folder / "data" / f".upload-{code}"
    dest.parent.mkdir(exist_ok=True)
    size = 0
    try:
        with open(tmp, "wb") as fh:
            while block := src.read(1 << 20):
                size += len(block)
                if size > MAX_UPLOAD:
                    raise HTTPException(413, "file larger than 2 GB")
                fh.write(block)
        old = _drop_file(folder, cfg, code) if code in cfg["documents"] else ""
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    cfg["documents"][code] = [f"data/{name}", what]
    return name, size, old


@app.post("/api/project/files")
def add_document(request: Request, code: str, file: UploadFile = File(...)):
    """Add (or replace) one document of the open project's DPR package."""
    folder, cfg = _writable()
    if code not in project.SLOTS:
        raise HTTPException(422, "unknown document")
    name, size, old = _store(folder, cfg, code, file.filename, file.file)
    _save_config(folder, cfg)
    db.log(reviewer(request), "document_added", code, old=old, new=name, details={"bytes": size})
    return {"ok": True, "documents": project.documents()}


# A whole package as one ZIP, as it comes from a download.
# Each file finds its document by its name, with the same rules as the drop zone (web/app.js GUESS); only the file
# name of a member is used, never its path, so nothing is written outside the project's data folder.
GUESS = [("schA", r"sch(edule)?[\s_.-]*a\b"), ("schB", r"sch(edule)?[\s_.-]*b\b"), ("schC", r"sch(edule)?[\s_.-]*c\b"),
         ("schD", r"sch(edule)?[\s_.-]*d\b"), ("tcsS", r"tcs.*sch|sch.*tcs"), ("tcsDWG", r"tcs|cross[\s_-]*section"),
         ("ppDWG", r"plan.*profile|p\s*&\s*p\b|\bpnp\b"), ("rfDWG", r"furniture"), ("curveXL", r"curve|alignment"),
         ("kmz", r"."), ("costXL", r"cost|boq|estimate|abstract"), ("patsc", r"."), ("pavRPT", r"pavement|crust"),
         ("trafRPT", r"traffic"), ("mainRPT", r"main|dpr|report")]
MAX_PACKAGE = 4 * MAX_UPLOAD


def guess_document(name: str, taken: set) -> str:
    ext = Path(name).suffix.lower()
    return next((c for c, rx in GUESS if c not in taken and ext in project.SLOTS[c][1].split()
                 and re.search(rx, name, re.I)), "")


@app.post("/api/project/package")
def add_package(request: Request, file: UploadFile = File(...)):
    """Add every recognised document from a ZIP of the DPR package."""
    import zipfile
    from pathlib import PurePosixPath
    folder, cfg = _writable()
    tmp = folder / "data" / ".upload-package.zip"
    tmp.parent.mkdir(exist_ok=True)
    added, unmatched, size = [], [], 0
    try:
        with open(tmp, "wb") as fh:
            while block := file.file.read(1 << 20):
                size += len(block)
                if size > MAX_UPLOAD:
                    raise HTTPException(413, "ZIP larger than 2 GB")
                fh.write(block)
        try:
            z = zipfile.ZipFile(tmp)
        except zipfile.BadZipFile:
            raise HTTPException(422, "not a ZIP file")
        with z:
            members = [m for m in z.infolist() if not m.is_dir()
                       and not any(part.startswith(("__MACOSX", ".")) for part in PurePosixPath(m.filename).parts)
                       and not PurePosixPath(m.filename).name.startswith("~$")]
            if sum(m.file_size for m in members) > MAX_PACKAGE:  # guard against a ZIP that unpacks to far more
                raise HTTPException(413, "the ZIP unpacks to more than 8 GB")
            taken = set()
            for m in sorted(members, key=lambda m: PurePosixPath(m.filename).name.lower()):
                name = PurePosixPath(m.filename).name
                code = guess_document(name, taken)
                if not code or m.file_size > MAX_UPLOAD:
                    unmatched.append(name)
                    continue
                taken.add(code)
                with z.open(m) as src:
                    stored, n, old = _store(folder, cfg, code, name, src)
                added.append({"code": code, "file": stored, "replaced": old})
                db.log(reviewer(request), "document_added", code, old=old, new=stored, details={"bytes": n, "from_zip": file.filename})
    finally:
        tmp.unlink(missing_ok=True)
        if added:  # files already stored stay in the package even if a later member failed
            _save_config(folder, cfg)
    return {"added": added, "unmatched": unmatched, "documents": project.documents()}


@app.delete("/api/project/files/{code}")
def remove_document(code: str, request: Request):
    folder, cfg = _writable()
    if code not in cfg["documents"]:
        raise HTTPException(404, "that document was not added")
    old = _drop_file(folder, cfg, code)
    _save_config(folder, cfg)
    db.log(reviewer(request), "document_removed", code, old=old)
    return {"ok": True, "documents": project.documents()}


def chainage(m) -> str:
    return "" if m is None else f"{int(m // 1000)}+{int(round(m % 1000)):03d}"


# ------------------------------------------------------------------ frontend

@app.get("/", response_class=HTMLResponse)
def index():
    """The page, with ?v=<file time> on the script and stylesheet so browsers fetch them again after an update."""
    html = (WEB / "index.html").read_text(encoding="utf-8")
    for name in ("app.js", "style.css"):
        html = html.replace(f"/static/{name}", f"/static/{name}?v={int((WEB / name).stat().st_mtime)}")
    return html


app.mount("/static", StaticFiles(directory=WEB), name="static")
