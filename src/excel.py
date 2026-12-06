"""Read the DPR spreadsheets: the curve report (alignment) and formula-error scan.

The curve report is exported from the design software (Civil 3D), so its sheets
are already structured: one row per horizontal element (HCR) and one row per
vertical intersection point (VCR DATA). Each row keeps its sheet and row number
so a finding can point an officer to the exact cell.
"""
from __future__ import annotations

import functools
import re
import warnings
from pathlib import Path

import openpyxl

from diskcache import cached
from project import paths
ROOT = Path(__file__).resolve().parents[1]
XLSX = paths("curveXL", "costXL")
# non-PDF sources that findings point to by sheet/slide instead of a page image
POINTER_SOURCES = {**XLSX, **paths("patsc", "kmz")}
XLSX_NAMES = {"curveXL": "Curve report (Excel)", "costXL": "Cost estimate (Excel)", "patsc": "PATSC slides", "kmz": "Alignment KMZ"}

warnings.filterwarnings("ignore", message="Data Validation extension")


def metres(value) -> float | None:
    """'117+295.16m' -> 117295.16, '8696.348m' -> 8696.348, 0.025 -> 0.025."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().rstrip("m").strip()
    if m := re.fullmatch(r"(\d+)\+(\d+(?:\.\d+)?)", text):
        return int(m.group(1)) * 1000 + float(m.group(2))
    try:
        return float(text)
    except ValueError:
        return None


def speed(value) -> float | None:
    m = re.match(r"(\d+)", str(value or ""))
    return float(m.group(1)) if m else None


def _sheet(wb, name):
    return next(ws for ws in wb.worksheets if ws.title.strip() == name)


@functools.lru_cache(maxsize=4)
def _values(doc: str) -> dict[str, list[tuple]]:
    """Saved cell values of every sheet of a workbook, read once per process (the cost estimate is 2.5 MB and
    several checks read it; reopening it for each one used to cost minutes)."""
    wb = openpyxl.load_workbook(XLSX[doc], read_only=True, data_only=True)
    try:
        return {ws.title.strip(): list(ws.iter_rows(values_only=True)) for ws in wb.worksheets}
    finally:
        wb.close()


@cached("horizontal_elements", lambda: [XLSX["curveXL"]])
def horizontal_elements() -> list[dict]:
    """Lines and curves from the 'HCR' sheet, in chainage order."""
    wb = openpyxl.load_workbook(XLSX["curveXL"], read_only=True, data_only=True)
    out = []
    for row_no, r in enumerate(_sheet(wb, "HCR").iter_rows(min_row=1, values_only=True), start=1):
        if not isinstance(r[0], (int, float)) or r[15] not in ("Line", "Curve", "Spiral-Curve-Spiral"):
            continue
        kind = r[15]
        if kind == "Spiral-Curve-Spiral":
            # a transition curve is 3 rows: spiral in, the circular arc (has the radius), spiral out
            kind = "Curve" if metres(r[7]) else "Spiral"
        out.append({"source": "curveXL", "sheet": "HCR", "row": row_no, "sr": int(r[0]), "type": kind,
                    "scs": r[15] == "Spiral-Curve-Spiral",
                    "start": metres(r[9]), "end": metres(r[10]), "radius": metres(r[7]),
                    "transition": metres(r[8]), "speed": speed(r[12]), "superelevation": r[13],
                    "extra_widening": r[14], "raw_start": r[9], "raw_end": r[10]})
    return out


@cached("vertical_points", lambda: [XLSX["curveXL"]])
def vertical_points() -> list[dict]:
    """Vertical intersection points from 'VCR DATA': grades, curve type, K and the stated minimum K."""
    wb = openpyxl.load_workbook(XLSX["curveXL"], read_only=True, data_only=True)
    out = []
    for row_no, r in enumerate(_sheet(wb, "VCR DATA").iter_rows(min_row=1, values_only=True), start=1):
        if not isinstance(r[0], (int, float)):
            continue
        out.append({"source": "curveXL", "sheet": "VCR DATA", "row": row_no, "sr": int(r[0]),
                    "station": metres(r[1]), "raw_station": r[1], "grade_in": r[3], "grade_out": r[4],
                    "curve_type": r[6], "k": r[9] if isinstance(r[9], (int, float)) else None,
                    "speed": speed(r[15]),
                    "min_k_ssd": r[16] if isinstance(r[16], (int, float)) else None})
    return out


_recap_readers: dict = {}


def recap_rows(sheet: str = "RECAP (HAM)") -> list[dict]:
    """Lines of the cost estimate's recapitulation sheet: description and amount in crore, with row number.
    Cached on disk per sheet, so an unchanged cost estimate is not opened again."""
    if sheet not in _recap_readers:
        slug = re.sub(r"\W+", "_", sheet).strip("_").lower()
        _recap_readers[sheet] = cached(f"recap_rows_{slug}", lambda: [XLSX["costXL"]])(lambda: _recap_rows(sheet))
    return _recap_readers[sheet]()


def _recap_rows(sheet: str) -> list[dict]:
    out = []
    for row_no, r in enumerate(_values("costXL")[sheet], start=1):
        if r[1] is None or not isinstance(r[3], (int, float)):
            continue
        out.append({"source": "costXL", "sheet": sheet, "row": row_no, "sr": str(r[0] or "").strip(),
                    "description": str(r[1]).strip(), "crore": float(r[3])})
    return out


@cached("abstract_sheets", lambda: [XLSX["costXL"]])
def abstract_sheets() -> list[dict]:
    """Sub-estimate abstract sheets of the cost estimate: lines (qty, unit, description, rate, amount) and total.

    A sheet counts as an abstract when one of its first rows says "Sub Estimate No. <id>" and a header row
    names quantity, rate and amount columns. Cells showing formula errors are kept as text so a line whose
    amount is #REF! is reported as unverifiable rather than skipped silently.
    """
    out = []
    for title, all_rows in _values("costXL").items():
        rows = all_rows[:400]
        head_text = " ".join(str(c) for r in rows[:4] for c in r if c is not None)
        sub = re.search(r"Sub Estimate No\.?\s*(\w+)\s*:\s*([^\n]+?)(?:\s{2,}|$)", head_text)
        if not sub:
            continue
        header_i = next((i for i, r in enumerate(rows[:8])
                         if any(isinstance(c, str) and c.strip().lower() in ("quantity", "qty") for c in r)
                         and any(isinstance(c, str) and c.strip().lower() == "rate" for c in r)), None)
        if header_i is None:
            continue
        cols = {str(c).strip().lower(): j for j, c in enumerate(rows[header_i]) if c is not None}
        qj = cols.get("quantity", cols.get("qty"))
        rj, aj = cols.get("rate"), cols.get("amount")
        uj = cols.get("unit.", cols.get("unit"))
        dj = next((j for k, j in cols.items() if k.startswith("description")), None)
        if None in (qj, rj, aj):
            continue
        lines, total = [], None
        for i, r in enumerate(rows[header_i + 1:], start=header_i + 2):
            first = " ".join(str(c) for c in r[:3] if c is not None)
            if re.search(r"total", first, re.I):
                # the total sits in the Amount column; fall back to the last number on the row
                value = r[aj] if isinstance(r[aj], (int, float)) else next(
                    (c for c in reversed(r) if isinstance(c, (int, float))), None)
                total = {"row": i, "value": value}
                break
            q, rate, amt = r[qj], r[rj], r[aj]
            if rate is None or (q is None and amt is None):
                continue
            lines.append({"row": i, "qty": q, "unit": r[uj] if uj is not None else None,
                          "description": str(r[dj])[:200] if dj is not None and r[dj] else "", "rate": rate, "amount": amt})
        out.append({"sheet": title, "sub_no": sub.group(1), "title": sub.group(2).strip()[:60],
                    "lines": lines, "total": total})
    return out


CELL_REF = re.compile(r"\$?([A-Z]{1,3})\$?(\d+)")
ARITH = re.compile(r"[0-9.eE+\-*/() ]+")


def _relative(formula: str, row: int) -> str:
    """=F10*E10 at row 10 -> F[0]*E[0]: the same formula copied down reads the same."""
    return CELL_REF.sub(lambda m: f"{m.group(1)}[{int(m.group(2)) - row:+d}]", formula.replace(" ", "").upper())


def _evaluate(pattern: str, row: int, values: dict) -> float | None:
    """Value of a relative arithmetic formula at a row, from the workbook's saved values; None if not arithmetic."""
    def cell(m):
        v = values.get((m.group(1), row + int(m.group(2))))
        if not isinstance(v, (int, float)) or isinstance(v, bool):
            raise ValueError
        return f"({v!r})"
    try:
        expr = re.sub(r"([A-Z]{1,3})\[([+-]\d+)\]", cell, pattern.lstrip("="))
    except ValueError:
        return None
    if not ARITH.fullmatch(expr):
        return None
    try:
        return float(eval(expr, {"__builtins__": {}}, {}))  # digits, operators and brackets only (checked above)
    except (ArithmeticError, SyntaxError):
        return None


@cached("typed_in_formula_columns", lambda: list(XLSX.values()))
def typed_in_formula_columns() -> list[dict]:
    """Numbers typed by hand into a calculation column (the workbook's formulas read against its saved
    values): a cell whose neighbours above and below hold the same arithmetic formula (e.g. =F10*E10,
    =F12*E12) but which itself holds a typed number. `expected` is what the column's formula would give there."""
    from openpyxl.utils import get_column_letter
    out = []
    for doc, path in XLSX.items():
        if not path.exists():
            continue
        wf = openpyxl.load_workbook(path, read_only=True, data_only=False)
        try:
            for ws in wf.worksheets:
                # one pass: the filled cells of each column, and the rows holding a typed number among formulas
                columns: dict[int, list] = {}
                for r, row in enumerate(ws.iter_rows(values_only=True), start=1):
                    for c, v in enumerate(row):
                        if v is not None and v != "":
                            columns.setdefault(c, []).append((r, v))
                candidates = []
                for c, cells in columns.items():
                    for k in range(1, len(cells) - 1):
                        (ru, fu), (r, v), (rd, fd) = cells[k - 1], cells[k], cells[k + 1]
                        if (isinstance(v, (int, float)) and not isinstance(v, bool) and r - ru <= 3 and rd - r <= 3
                                and isinstance(fu, str) and isinstance(fd, str) and fu[:1] == "=" and fd[:1] == "="
                                and ("*" in fu or "/" in fu) and len(CELL_REF.findall(fu)) >= 2):
                            pattern = _relative(fu, ru)
                            if pattern != _relative(fd, rd):
                                continue
                            # a running formula (it reads the row above) starts a new block with a typed 0: normal
                            if v == 0 and re.search(r"\[[+-][1-9]", pattern):
                                continue
                            candidates.append((c, r, v, fu, ru, pattern))
                if not candidates:
                    continue
                need = {r + d for _, r, *_ in candidates for d in range(-3, 4)}
                values = {}
                for r, row in enumerate(_values(doc)[ws.title.strip()], start=1):
                    if r in need:
                        for c, v in enumerate(row):
                            if isinstance(v, (int, float)) and not isinstance(v, bool):
                                values[(get_column_letter(c + 1), r)] = v
                for c, r, v, fu, ru, pattern in candidates:
                    expected = _evaluate(pattern, r, values)
                    if expected is None:
                        continue
                    out.append({"doc": doc, "sheet": ws.title.strip(), "cell": f"{get_column_letter(c + 1)}{r}", "row": r,
                                "typed": v, "expected": round(expected, 4),
                                "formula": CELL_REF.sub(lambda m: f"{m.group(1)}{int(m.group(2)) - ru + r}", fu.replace(" ", ""))})
        finally:
            wf.close()
    return out


ERROR_CODES = ("#REF!", "#N/A", "#VALUE!", "#DIV/0!", "#NAME?", "#NUM!", "#NULL!")


@cached("error_cells", lambda: list(XLSX.values()))
def _error_cells_all() -> dict[str, dict[str, dict]]:
    from openpyxl.utils import get_column_letter
    out: dict[str, dict[str, dict]] = {}
    for doc, path in XLSX.items():
        if not path.exists():
            continue
        for sheet, rows in _values(doc).items():
            for r, row in enumerate(rows, start=1):
                for c, value in enumerate(row):
                    if isinstance(value, str) and value[:1] == "#" and value.strip() in ERROR_CODES:
                        out.setdefault(doc, {}).setdefault(sheet, {}).setdefault(value.strip(), []).append(f"{get_column_letter(c + 1)}{r}")
    return out


def error_cells(codes: list[str]) -> dict[str, dict[str, dict]]:
    """Formula errors per workbook and sheet: {doc: {sheet: {code: [cell, ...]}}} (read once, cached on disk)."""
    out: dict[str, dict[str, dict]] = {}
    for doc, sheets in _error_cells_all().items():
        for sheet, found in sheets.items():
            keep = {k: v for k, v in found.items() if k in codes}
            if keep:
                out.setdefault(doc, {})[sheet] = keep
    return out
