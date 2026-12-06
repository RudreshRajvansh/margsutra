"""Intake register: every document of the DPR with its SHA-256 fingerprint and a readability check.

Chain of custody: the register records exactly which bytes were reviewed. Every run writes the fingerprints into the
audit trail, so a finding can always be traced to the version of the document it was raised on, and a resubmitted
document is recognised as changed.

Quality gate: for PDFs the share of pages that carry machine-readable text. A page without text (a scan) cannot be
checked by the rules; the coverage report and the web app show it instead of silently skipping it.

Usage:  python src/intake.py      -> out/docs/register.json
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from project import documents, home, out, project

OUT = out("docs")
MIN_TEXT_CHARS = 40  # a page with fewer characters of text is treated as a scan / drawing without text


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _pdf_quality(path: Path) -> dict:
    import pymupdf
    with pymupdf.open(path) as pdf:
        text_pages = [i + 1 for i, p in enumerate(pdf) if len(p.get_text().strip()) >= MIN_TEXT_CHARS]
        n = pdf.page_count
    no_text = [p for p in range(1, n + 1) if p not in set(text_pages)]
    return {"pages": n, "text_pages": len(text_pages), "digital_pct": round(100 * len(text_pages) / max(n, 1), 1),
            "pages_without_text": no_text[:50]}


def _xlsx_quality(path: Path) -> dict:
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True)
    return {"sheets": len(wb.sheetnames), "sheet_names": wb.sheetnames[:60]}


def _quality(path: str) -> dict:
    p = Path(path)
    try:
        if p.suffix.lower() == ".pdf":
            return _pdf_quality(p)
        if p.suffix.lower() in (".xlsx", ".xlsm"):
            return _xlsx_quality(p)
    except Exception as e:  # an unreadable file is reported, not fatal
        return {"error": f"{type(e).__name__}: {e}"}
    return {}


def register() -> list[dict]:
    """Every file is hashed afresh on every run (the fingerprint is the chain of custody). The readability check is
    kept per fingerprint, so it is redone only for bytes not seen before; new files are checked in parallel."""
    from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
    rows, files = [], {}
    docs = project()["documents"]
    for d in documents():
        p = home() / docs[d["code"]][0] if d["exists"] else None
        rows.append({"code": d["code"], "name": d["name"], "file": d["file"], "exists": d["exists"]})
        if p:
            files[d["code"]] = p
    with ThreadPoolExecutor(max_workers=4) as pool:  # hashlib releases the GIL: large files hash side by side
        digests = dict(zip(files, pool.map(sha256, files.values())))
    cache = out("cache", "intake")
    cache.mkdir(parents=True, exist_ok=True)
    quality, todo = {}, []
    for code, p in files.items():
        f = cache / f"{digests[code]}.json"
        if f.exists():
            quality[code] = json.loads(f.read_text(encoding="utf-8"))
        else:
            todo.append(code)
    if todo:
        with ProcessPoolExecutor(max_workers=min(4, len(todo))) as pool:
            for code, q in zip(todo, pool.map(_quality, [str(files[c]) for c in todo])):
                quality[code] = q
                if "error" not in q:
                    (cache / f"{digests[code]}.json").write_text(json.dumps(q), encoding="utf-8")
    for row in rows:
        if row["code"] in files:
            row.update(size_bytes=files[row["code"]].stat().st_size, sha256=digests[row["code"]], **quality[row["code"]])
    return rows


def main() -> None:
    import db
    OUT.mkdir(parents=True, exist_ok=True)
    rows = register()
    (OUT / "register.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")
    db.log("pipeline", "intake", project().get("name", ""), details={r["code"]: r.get("sha256", "missing") for r in rows})
    for r in rows:
        if not r["exists"]:
            print(f"  {r['code']:8} MISSING   {r['file']}")
            continue
        extra = (f"{r['digital_pct']:5.1f}% text pages ({r['pages']} p)" if "pages" in r
                 else f"{r['sheets']} sheets" if "sheets" in r else f"{r['size_bytes'] / 1e6:.1f} MB")
        print(f"  {r['code']:8} {r['sha256'][:12]}  {extra}  {r['file']}")


if __name__ == "__main__":
    main()
