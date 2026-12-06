"""Text of every document page (PDF pages, spreadsheet rows, slides), OCR for scanned pages, and an offline search.

Stage: python src/pagetext.py  -> out/text/<code>.json  (one file per document, keyed by its SHA-256 so an unchanged
document is not read again)

Scanned pages: a page with under 40 characters of text that carries an image is rendered at 200 dpi and read by
PP-OCRv4 (RapidOCR on ONNX Runtime, on this machine). The OCR text is marked as such with its mean confidence, so
nothing read by OCR is mistaken for the document's own text layer.

search(query) ranks pages by BM25 and returns document, page and a snippet around the best match. No network, no
model.
"""
from __future__ import annotations

import json
import math
import re
import sys
import time
from collections import Counter
from functools import lru_cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import project  # noqa: E402

MIN_TEXT_CHARS = 40        # same threshold as intake.py: fewer characters means a scan or a drawing without text
OCR_DPI = 200
TOKEN = re.compile(r"\d{2,3}\+\d{3}(?:\.\d+)?|[a-z]+|\d+(?:\.\d+)?")


def tokens(text: str) -> list[str]:
    """Words and numbers; a spreadsheet chainage such as 138690.28 also counts as 138+690, as the reports write it."""
    out = TOKEN.findall(text.lower())
    out += [f"{int(float(t)) // 1000}+{int(float(t)) % 1000:03d}" for t in out if re.fullmatch(r"\d{5,6}(?:\.\d+)?", t)]
    out += [t.split(".")[0] for t in out if "+" in t and "." in t]  # 138+600.28m -> 138+600 as well
    return out


@lru_cache(maxsize=1)
def _engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR()


def ocr_page(page) -> dict:
    """OCR one PyMuPDF page: text in reading order, mean confidence, seconds."""
    import numpy as np
    t = time.perf_counter()
    pix = page.get_pixmap(dpi=OCR_DPI)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
    result, _ = _engine()(img)
    lines = sorted(result or [], key=lambda r: (round(r[0][0][1] / 12), r[0][0][0]))  # rows top to bottom, then left
    conf = [float(r[2]) for r in lines]
    return {"text": "\n".join(r[1] for r in lines), "ocr": True, "ocr_confidence": round(sum(conf) / len(conf), 3) if conf else 0.0,
            "ocr_seconds": round(time.perf_counter() - t, 1)}


def read_document(path: Path) -> list[dict]:
    import pymupdf
    pages = []
    with pymupdf.open(path) as pdf:
        for i, page in enumerate(pdf, start=1):
            text = page.get_text().strip()
            if len(text) < MIN_TEXT_CHARS and page.get_images():
                try:
                    pages.append({"page": i, **ocr_page(page)})
                    continue
                except Exception as exc:  # no OCR engine: the page stays "no text", as intake reports it
                    pages.append({"page": i, "text": text, "ocr": False, "ocr_error": f"{type(exc).__name__}: {exc}"[:200]})
                    continue
            pages.append({"page": i, "text": text, "ocr": False})
    return pages


NL = chr(10)
ROWS_PER_PART = 40  # a spreadsheet is indexed in parts of 40 rows, each cited as "sheet rows a-b"


def read_workbook(path: Path) -> list[dict]:
    from openpyxl import load_workbook
    wb = load_workbook(path, read_only=True, data_only=True)
    parts = []
    try:
        for ws in wb.worksheets:
            rows, first = [], None
            for r, row in enumerate(ws.iter_rows(values_only=True), start=1):
                cells = [str(v).strip() for v in row if v is not None and str(v).strip()]
                if not cells:
                    continue
                first = first or r
                rows.append(" | ".join(cells))
                if len(rows) == ROWS_PER_PART:
                    parts.append({"page": f"{ws.title} rows {first}-{r}", "text": NL.join(rows), "ocr": False})
                    rows, first = [], None
            if rows:
                parts.append({"page": f"{ws.title} rows {first}-{r}", "text": NL.join(rows), "ocr": False})
    finally:
        wb.close()
    return parts


def read_slides(path: Path) -> list[dict]:
    from pptx import Presentation
    out = []
    for i, slide in enumerate(Presentation(str(path)).slides, start=1):
        texts = []
        for sh in slide.shapes:
            if sh.has_text_frame:
                texts.append(sh.text_frame.text)
            if getattr(sh, "has_table", False) and sh.has_table:
                texts += [" | ".join(c.text for c in row.cells) for row in sh.table.rows]
        out.append({"page": f"slide {i}", "text": NL.join(t for t in texts if t.strip()), "ocr": False})
    return out


READERS = {".pdf": read_document, ".xlsx": read_workbook, ".xlsm": read_workbook, ".pptx": read_slides}


def _read(path: str) -> list[dict]:
    p = Path(path)
    return READERS[p.suffix.lower()](p)


def build() -> dict:
    out_dir = project.out("text")
    out_dir.mkdir(parents=True, exist_ok=True)
    reg = project.out("docs", "register.json")
    shas = {r["code"]: r.get("sha256") for r in json.loads(reg.read_text(encoding="utf-8"))} if reg.exists() else {}
    summary = {"documents": 0, "pages": 0, "ocr_pages": 0, "reused": 0}
    keep, todo, done = set(), [], {}
    for d in project.documents():
        p = project.path(d["code"])
        if p.suffix.lower() not in READERS or not p.exists():
            continue
        target = out_dir / f"{d['code']}.json"
        keep.add(target.name)
        sha = shas.get(d["code"])
        if target.exists() and sha and json.loads(target.read_text(encoding="utf-8")).get("sha256") == sha:
            done[d["code"]] = json.loads(target.read_text(encoding="utf-8"))
            summary["reused"] += 1
        else:
            todo.append({"code": d["code"], "name": d["name"], "file": p.name, "sha256": sha, "path": str(p)})
    # changed documents are read in parallel, one process each (the large drawing PDFs dominate the time)
    if todo:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(max_workers=min(4, len(todo))) as pool:
            for job, pages in zip(todo, pool.map(_read, [j["path"] for j in todo])):
                data = {k: v for k, v in job.items() if k != "path"} | {"pages": pages}
                (out_dir / f"{job['code']}.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                done[job["code"]] = data
    for data in done.values():
        summary["documents"] += 1
        summary["pages"] += len(data["pages"])
        summary["ocr_pages"] += sum(1 for pg in data["pages"] if pg.get("ocr"))
    for old in out_dir.glob("*.json"):  # a document removed from the project leaves the index
        if old.name not in keep and old.name != "summary.json":
            old.unlink()
    (out_dir / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    return summary


# ------------------------------------------------------------------ offline search (BM25)

def _key() -> tuple:
    d = project.out("text")
    return tuple(sorted((f.name, f.stat().st_mtime) for f in d.glob("*.json"))) if d.exists() else ()


@lru_cache(maxsize=2)
def _index(key: tuple):
    docs = []
    for name, _ in key:
        if name == "summary.json":
            continue
        data = json.loads(project.out("text", name).read_text(encoding="utf-8"))
        for pg in data["pages"]:
            tf = Counter(tokens(pg["text"]))
            if tf:
                docs.append({"code": data["code"], "name": data["name"], "page": pg["page"], "ocr": pg.get("ocr", False),
                             "text": pg["text"], "tf": tf, "len": sum(tf.values())})
    df = Counter(t for d in docs for t in d["tf"])
    avg = sum(d["len"] for d in docs) / max(len(docs), 1)
    return docs, df, avg


def _snippet(text: str, terms: set[str], width: int = 240) -> str:
    flat = re.sub(r"\s+", " ", text)
    low = flat.lower()
    terms = set(terms) | {t.replace("+", "") for t in terms if "+" in t}  # a sheet writes 138+830 as 138830
    hits = [low.find(t) for t in terms if low.find(t) >= 0]
    start = max(0, min(hits) - width // 3) if hits else 0
    s = flat[start:start + width].strip()
    return ("…" if start else "") + s + ("…" if start + width < len(flat) else "")


def search(query: str, k: int = 8, document: str = "") -> list[dict]:
    """Pages that best match the query (BM25, k1 1.5, b 0.75), with document, page and a snippet."""
    docs, df, avg = _index(_key())
    q = [t for t in tokens(query) if len(t) > 1 or t.isdigit()]
    if not docs or not q:
        return []
    n, k1, b = len(docs), 1.5, 0.75
    idf = {t: math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5)) for t in set(q) if df[t]}
    scored = []
    for d in docs:
        if document and d["code"] != document:
            continue
        s = sum(idf[t] * d["tf"][t] * (k1 + 1) / (d["tf"][t] + k1 * (1 - b + b * d["len"] / avg)) for t in idf if d["tf"][t])
        if s > 0:
            scored.append((s, d))
    scored.sort(key=lambda x: -x[0])
    return [{"document": d["name"].split(" - ")[0], "code": d["code"], "page": d["page"], "score": round(s, 2),
             "read_by_ocr": d["ocr"], "snippet": _snippet(d["text"], set(idf))} for s, d in scored[:k]]


def main() -> None:
    t = time.perf_counter()
    s = build()
    print(f"{s['pages']} pages, sheet parts and slides of {s['documents']} documents indexed ({s['reused']} unchanged), "
          f"{s['ocr_pages']} scanned pages read by OCR, {time.perf_counter() - t:.0f}s")


if __name__ == "__main__":
    main()
