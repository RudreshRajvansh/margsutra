"""Further checks on the DPR package, beside the core checks in checks.py.

  standards    - superseded or withdrawn code editions cited anywhere in the DPR; the governing manual does not fit
                 the project's lane configuration; Schedule B's own clearance table below the code minimum
  consistency  - duplicate structure rows; structures outside the project extent; a built structure class with no
                 clearance requirement; stated project length vs design extent
  arithmetic   - every labelled sum and percentage line of the cost recapitulation; BOQ lines repeated within an estimate

Every check returns findings in the same shape as checks.finding(), so the report, letter and web app need nothing new.
"""
from __future__ import annotations

import re
from collections import defaultdict

import clauses
from checks import CFG, IRC, ev, finding, km, num
from diskcache import cached
from project import paths, project

TEXT_DOCS = ("schA", "schB", "schC", "schD", "tcsS", "pavRPT", "trafRPT", "mainRPT")
SCHEDULES = ("schA", "schB", "schC", "schD", "tcsS")
STRUCTURE_KINDS = {"box_culvert", "pipe_culvert", "culvert", "minor_bridge", "major_bridge", "rob", "rub", "vup",
                   "lvup", "svup", "pup", "vop", "flyover", "fob", "canal_syphon", "underpass", "grade_separator"}


def _doc_ev(doc: str, page: int, value: str, section: str = "") -> dict:
    return {"doc": doc, "page": page, "section": section, "table_title": "", "item_id": f"{doc}-p{page}",
            "chainage": "", "value": value}


def _text_sources():
    return list(paths(*TEXT_DOCS).values())


@cached("page_texts", _text_sources)
def page_texts() -> dict:
    """{doc: [text of page 1, page 2, ...]} for every text document of the DPR (PyMuPDF: fast on long reports)."""
    import pymupdf as fitz
    out = {}
    for doc, p in paths(*TEXT_DOCS).items():
        if not p.exists():
            continue
        with fitz.open(p) as pdf:
            out[doc] = [re.sub(r"\s+", " ", page.get_text()) for page in pdf]
    return out


# ---------------------------------------------------------------- standards

def check_superseded_codes(**_):
    """Every IRC / MoRTH citation in the DPR against the clause library: superseded or withdrawn editions."""
    seen: dict[tuple, list] = defaultdict(list)
    for doc, pages in page_texts().items():
        for n, text in enumerate(pages, start=1):
            for code, edition, printed in clauses.citations(text):
                status = clauses.edition_status(code, edition)
                if status and status["status"] in ("superseded", "withdrawn"):
                    seen[(code, edition)].append((doc, n, printed))
    out = []
    for (code, edition), hits in seen.items():
        status = clauses.edition_status(code, edition)
        newer = status["superseded_by"]
        newer = newer if newer.startswith(("IRC", "MoRTH")) else f"{code}-{newer}"
        in_schedule = any(d in SCHEDULES for d, _, _ in hits)
        docs = sorted({d for d, _, _ in hits})
        out.append(finding(
            "superseded_code_in_schedule" if in_schedule else "superseded_code_in_report", "standards",
            f"{code}-{edition} is cited {len(hits)} time(s) but is {status['status']}; current: {newer}",
            f"The clause library records {code}-{edition} as {status['status']}, replaced by {newer}"
            + (f" ({status['note']})" if status.get("note") else "") + f". It is cited in {', '.join(docs)}"
            + (", including the concession schedules, which become contract documents." if in_schedule else ".")
            + " Designs or specifications based on the older edition may not meet the current requirement.",
            [_doc_ev(d, n, p) for d, n, p in hits[:3]],
            f"Clause library {clauses.library()['library_version']}: {code} editions",
            f"Cite {newer} (or record why the earlier edition governs) and confirm the values taken from it.",
            confidence="high" if in_schedule else "medium"))
    return out


def _schedule_d_manual():
    """The manual Schedule D names as governing: (code, edition, page, text as printed) or None."""
    pages = page_texts().get("schD", [])
    for n, text in enumerate(pages[:5], start=1):
        m = re.search(r"(IRC\s*:?\s*SP\s*:?\s*\d+\s*[-–]\s*\d{4})[^.]{0,40}?referred to (?:herein|hereinafter) as", text, re.I)
        if m:
            code, edition, _ = clauses.citations(m.group(1))[0]
            return code, edition, n, " ".join(m.group(1).split())
    return None


def check_manual_applicability(**_):
    """The governing manual Schedule D names must be the manual for the project's lane configuration."""
    named = _schedule_d_manual()
    if not named:
        return []
    code, edition, page, printed = named
    lanes = clauses.project_lanes(project().get("name", ""))
    where = "project name"
    if lanes is None:
        for n, text in enumerate(page_texts().get("schA", [])[:3], start=1):
            if (lanes := clauses.project_lanes(text)) is not None:
                where = f"Schedule A p.{n}"
                break
    manual_lanes = clauses.manual_lanes(code)
    if lanes is None or manual_lanes is None or manual_lanes == lanes:
        return []
    right = next((c for c, e in clauses.library()["codes"].items()
                  if (e.get("applies_to") or {}).get("lanes") == lanes), "the matching manual")
    return [finding(
        "manual_lane_mismatch", "standards",
        f"Schedule D names {code}-{edition} ({manual_lanes}-lane manual) for a {lanes}-lane project",
        f"The project is a {lanes}-lane highway ({where}), but Schedule D names {code}-{edition}, the manual for "
        f"{manual_lanes}-lane highways, as the governing manual. Geometric, cross-section and structure limits differ "
        f"between the manuals; the correct manual is {right}.",
        [_doc_ev("schD", page, printed)],
        f"Clause library: {code} applies to {manual_lanes}-lane highways; {right} to {lanes}-lane highways",
        f"Replace the governing manual in Schedule D with {right} (current edition) and re-check the design against it.")]


def check_code_clearance_standard(items, **_):
    """Schedule B's own clearance table for vehicular underpasses must not set less than the code minimum."""
    need = IRC.get("vertical_clearance", {}).get("min_m")
    if not need:
        return []
    out = []
    for std in (i for i in items if i["kind"] == "underpass_clearance_standard"):
        label = str(std["attrs"].get("type_of_underpass", ""))
        v = num(std["attrs"].get("vertical_clearance"))
        if v is None or "vehicular" not in label.lower() or "light" in label.lower() or "small" in label.lower():
            continue
        if v < need:
            out.append(finding(
                "clearance_standard_below_code", "standards",
                f"Schedule B sets {v:g} m vertical clearance for {label}; {IRC['source']} requires {need:g} m",
                f"Schedule B 2.6.2 gives {v:g} m as the minimum vertical clearance for a {label}, below the "
                f"{need:g} m the governing manual requires, so every structure checked against it inherits the shortfall.",
                [ev(std, f"{label}: {v:g} m")], IRC["vertical_clearance"]["clause"],
                "Correct the clearance table in Schedule B to the manual's minimum."))
    return out


# ---------------------------------------------------------------- consistency

def check_duplicate_structures(items, **_):
    """The same structure listed twice in one schedule list (same kind, section and chainage)."""
    groups = defaultdict(list)
    for i in items:
        if i["kind"] in STRUCTURE_KINDS and i["ch_start"] is not None and i["doc"] in SCHEDULES:
            groups[(i["doc"], i["section"], i["kind"], i["tag"], round(i["ch_start"]))].append(i)
    out = []
    for (doc, section, kind, _, ch), rows in groups.items():
        if len(rows) < 2:
            continue
        sides = {str(r["attrs"].get("side", "")).lower() for r in rows}
        if len(sides) == len(rows) and sides - {""}:
            continue  # one row per side of the road (LHS / RHS): two structures, not a duplicate
        out.append(finding(
            "duplicate_structure_row", "consistency",
            f"{doc} §{section}: {kind.replace('_', ' ')} at Ch. {km(ch)} is listed {len(rows)} times",
            f"The same {kind.replace('_', ' ')} chainage appears in {len(rows)} rows of one list (pages "
            f"{', '.join(sorted({str(r['page']) for r in rows}))}). Either a structure is double-counted, which inflates "
            "quantities and cost, or one row carries the wrong chainage.",
            [ev(r, f"row {r['row_no']}") for r in rows[:3]], "Each structure appears once in its schedule list",
            "Confirm whether these are separate structures; delete the duplicate or correct the chainage.",
            chainage=ch))
    return out


def _design_extent(items):
    tcs = [i for i in items if i["kind"] == "tcs_segment" and i["doc"] == "schB" and i["ch_start"] is not None]
    if not tcs:
        return None
    return min(i["ch_start"] for i in tcs), max(i["ch_end"] or i["ch_start"] for i in tcs), tcs


def check_outside_extent(items, **_):
    """A structure in Schedule B (design chainage) outside the project's design extent."""
    extent = _design_extent(items)
    if not extent:
        return []
    lo, hi, tcs = extent
    tol = 50.0
    out = []
    for i in items:
        if i["doc"] != "schB" or i["kind"] not in STRUCTURE_KINDS or i["ch_start"] is None or i["ch_basis"] != "design":
            continue
        if lo - tol <= i["ch_start"] <= hi + tol:
            continue
        out.append(finding(
            "structure_outside_extent", "consistency",
            f"Schedule B {i['kind'].replace('_', ' ')} at Ch. {km(i['ch_start'])} lies outside the project extent {km(lo)}–{km(hi)}",
            f"Schedule B's typical cross-section schedule covers design Ch. {km(lo)} to {km(hi)}; this structure's "
            "chainage falls outside it, so either the chainage is mistyped or the structure belongs to another package.",
            [ev(i, km(i["ch_start"])), ev(tcs[0], f"TCS schedule {km(lo)}–{km(hi)}")],
            "Every scheduled structure lies within the project highway", "Correct the chainage or the project extent.",
            chainage=i["ch_start"]))
    return out


def check_clearance_class_missing(items, **_):
    """A structure class Schedule B builds (e.g. PUP) has no row in the clearance table it is checked against."""
    standards = [i for i in items if i["kind"] == "underpass_clearance_standard"]
    if not standards:
        return []
    labels = " ".join(str(s["attrs"].get("type_of_underpass", "")) for s in standards).lower()
    names = {"pup": ("pedestrian", "pup", "cattle"), "vop": ("overpass", "vop")}
    out = []
    for kind, words in names.items():
        built = [i for i in items if i["doc"] == "schB" and i["kind"] == kind]
        if not built or any(w in labels for w in words):
            continue
        out.append(finding(
            "clearance_class_missing", "completeness",
            f"Schedule B builds {len(built)} {kind.upper()}(s) but its clearance table has no {kind.upper()} row",
            f"Schedule B 2.6.2 tabulates minimum clearances for {', '.join(sorted({str(s['attrs'].get('type_of_underpass', '')) for s in standards}))} "
            f"only, yet lists {len(built)} {kind.upper()}(s). Their clearances cannot be verified against a contractual minimum.",
            [ev(standards[0], str(standards[0]["attrs"].get("type_of_underpass", "clearance table"))),
             ev(built[0], f"first {kind.upper()}")],
            "Schedule B must state a minimum clearance for every class of underpass it builds",
            f"Add the {kind.upper()} clearance requirement to Schedule B 2.6.2 and check each {kind.upper()} against it."))
    return out


LENGTH_RE = re.compile(r"(?:total\s+)?length\s+of\s+(?:about\s+|approx\.?\s+)?(\d{1,3}\.\d{1,3})\s*km", re.I)


def check_length_reconciliation(items, **_):
    """The project length stated in Schedule A vs the design extent of the TCS schedule in Schedule B."""
    extent = _design_extent(items)
    if not extent:
        return []
    lo, hi, tcs = extent
    design_km = (hi - lo) / 1000
    for n, text in enumerate(page_texts().get("schA", [])[:6], start=1):
        m = LENGTH_RE.search(text)
        if not m:
            continue
        stated = float(m.group(1))
        if abs(stated - design_km) < 0.005:
            return []
        return [finding(
            "length_not_reconciled", "consistency",
            f"Project length: Schedule A states {stated:.3f} km, the design extent is {design_km:.3f} km",
            f"Schedule A gives the project length as {stated:.3f} km; the typical cross-section schedule in Schedule B "
            f"runs from design Ch. {km(lo)} to {km(hi)} = {design_km:.3f} km, a difference of "
            f"{(design_km - stated) * 1000:+.0f} m. Realignments and bypasses change the length, but the schedules "
            "do not reconcile the two figures, so the length that governs payment is unclear.",
            [_doc_ev("schA", n, " ".join(m.group(0).split())), ev(tcs[0], f"design extent {km(lo)}–{km(hi)}")],
            "The project length must be stated consistently, with existing and design lengths reconciled",
            "State which length governs and reconcile it with the realignment/bypass schedule.",
            confidence="medium")]
    return []


# ---------------------------------------------------------------- arithmetic (cost estimate)

def _xl(sheet, row, value):
    return {"doc": "costXL", "page": row, "section": sheet, "table_title": "", "item_id": f"{sheet}!{row}",
            "chainage": "", "value": value, "xlsx": True}


RECAP_LABEL = re.compile(r"\(?([A-Z]|[ivx]{1,4})\)?")
FORMULA = re.compile(r"\(\s*((?:[A-Z]|[ivx]{1,4})(?:\s*\+\s*(?:[A-Z]|[ivx]{1,4}))+)\s*\)")
PERCENT = re.compile(r"(\d+(?:\.\d+)?)\s*%")


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= max(0.01, abs(b) * 0.001)  # crore figures: 1 lakh or 0.1 %


def check_recap_arithmetic(**_):
    """Every line of the cost recapitulation that states how it is computed must equal that computation.

    Two kinds of line are recomputed: labelled sums - "(C) Total Estimated Project Cost (A+ii+iii+iv)" - and
    percentage lines - "Contingencies @ 1% on (A)", "Financing Cost @ 1.5% on Debt (70% of (A))", "O&M @ 2.5% of (A)
    with GST", "Labour Cess @ 1%" (on the total above it). Labels repeat down the sheet, so each refers to the nearest
    line above with that label. Lines charged per annum or over a number of years are not recomputed (the schedule of
    years is not in the sheet). When the stated amount equals the computation with a different line, the finding says so.
    """
    import excel
    rows = excel.recap_rows()
    out, seen, totals = [], {}, []
    for r in rows:
        desc, low, stated = r["description"], r["description"].lower(), r["crore"]
        m = RECAP_LABEL.fullmatch(r["sr"].strip())
        expected, how, alt = None, "", ""
        if (f := FORMULA.search(desc)) and all(p.strip() in seen for p in f.group(1).split("+")):
            parts = [p.strip() for p in f.group(1).split("+")]
            expected = sum(seen[p]["crore"] for p in parts)
            how = " + ".join(f"({p}) {seen[p]['crore']:.2f}" for p in parts)
            for i, p in enumerate(parts):  # which single substitution would explain the stated amount
                for q, other in seen.items():
                    if q != p and other["row"] != seen[p]["row"] and _close(stated, expected - seen[p]["crore"] + other["crore"]):
                        alt = f" The stated amount equals the same sum with ({q}) '{other['description'][:50]}' in place of ({p})."
                        break
                if alt:
                    break
            for p in parts:  # or a part left out
                if not alt and _close(stated, expected - seen[p]["crore"]):
                    alt = f" The stated amount equals the sum without ({p}) '{seen[p]['description'][:50]}'."
        elif (pc := PERCENT.findall(desc)) and "@" in desc and not re.search(r"p\.\s*a\.|per annum|for \d+ years", low):
            rate = float(pc[0]) / 100
            share = 1.0
            for extra in pc[1:]:
                share *= float(extra) / 100
            gst = 1.18 if "with gst" in low else 1.0
            label = re.search(r"\(\s*([A-Z]|[ivx]{1,4})\s*\)", desc[desc.index("@"):])
            base = seen.get(label.group(1)) if label else (totals[-1] if totals else None)
            if base is not None:
                expected = base["crore"] * rate * share * gst
                how = (f"{rate:.2%}".rstrip("0").rstrip(".") + f" × {'%.0f%% × ' % (share * 100) if share != 1 else ''}"
                       f"'{base['description'][:50]}' {base['crore']:.2f}" + (" × 1.18 (GST)" if gst != 1 else ""))
                for other in totals + list(seen.values()):
                    if other["row"] != base["row"] and _close(stated, other["crore"] * rate * share * gst):
                        alt = f" The stated amount equals the same rate applied to '{other['description'][:50]}' ({other['crore']:.2f} cr)."
                        break
        if expected is not None and not _close(stated, expected):
            out.append(finding(
                "recap_formula_mismatch", "arithmetic",
                f"Cost RECAP row {r['row']}: '{desc[:55]}' is {stated:.2f} cr; as labelled it computes to {expected:.2f} cr",
                f"The line states how it is computed: {how} = {expected:.2f} crore. The sheet shows {stated:.2f} crore "
                f"(difference {stated - expected:+.2f} crore).{alt} Either the computation or its label is wrong, and the "
                "project cost that rests on it is uncertain.",
                [_xl(r["sheet"], r["row"], f"{stated:.2f} cr")], "Each recapitulation line must equal the computation it states",
                "Correct the formula or its label, and re-derive the totals that depend on it.",
                confidence="high" if not alt else "medium"))
        if m:
            seen[m.group(1)] = r
        if m and m.group(1).isupper() or low.startswith("total"):
            totals.append(r)
    return out


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(text).lower()).strip()


def check_boq_duplicates(**_):
    """The same BOQ line (description, unit, quantity, rate) repeated within one sub-estimate: possible double count."""
    import excel
    out = []
    for s in excel.abstract_sheets():
        seen = defaultdict(list)
        for l in s["lines"]:
            if not isinstance(l["qty"], (int, float)) or not isinstance(l["rate"], (int, float)) or l["qty"] <= 20:
                continue
            desc = _norm(l["description"])
            if len(desc) < 15:
                continue
            seen[(desc, _norm(l["unit"]), round(l["qty"], 2), round(l["rate"], 2))].append(l)
        for (desc, _, qty, rate), lines in seen.items():
            if len(lines) < 2:
                continue
            out.append(finding(
                "boq_duplicate_line", "arithmetic",
                f"Cost estimate '{s['sheet']}': the same line appears {len(lines)} times (qty {qty:g} @ {rate:g})",
                f"Rows {', '.join(str(l['row']) for l in lines)} carry the same description, unit, quantity and rate: "
                f"\"{lines[0]['description'][:120]}\". If they are the same work, the amount "
                f"{qty * rate:,.0f} is counted {len(lines)} times.",
                [_xl(s["sheet"], l["row"], f"{qty:g} × {rate:g}") for l in lines[:2]],
                "Each item of work is priced once", "Confirm these are separate works or delete the repeated line.",
                confidence="medium"))
    return out


EXTRA_CHECKS = [check_superseded_codes, check_manual_applicability, check_code_clearance_standard,
                check_duplicate_structures, check_outside_extent, check_clearance_class_missing,
                check_length_reconciliation, check_recap_arithmetic, check_boq_duplicates]

# What each check verifies and which documents it needs: the coverage report lists a check as UNABLE TO VALIDATE
# when one of its documents is missing.
CHECK_SCOPE = {
    "check_superseded_codes": ("Code editions cited anywhere in the DPR vs the clause library", TEXT_DOCS),
    "check_manual_applicability": ("Governing manual in Schedule D vs the project's lane configuration", ("schD",)),
    "check_code_clearance_standard": ("Schedule B clearance table vs the manual's minimum vertical clearance", ("schB",)),
    "check_duplicate_structures": ("No structure listed twice in a schedule list", ("schA", "schB")),
    "check_outside_extent": ("Schedule B structures inside the design extent", ("schB",)),
    "check_clearance_class_missing": ("A clearance requirement for every underpass class Schedule B builds", ("schB",)),
    "check_length_reconciliation": ("Stated project length vs design extent", ("schA", "schB")),
    "check_recap_arithmetic": ("Every labelled sum and percentage line of the cost recapitulation (cess, GST, centages, totals)", ("costXL",)),
    "check_boq_duplicates": ("No BOQ line priced twice in a sub-estimate", ("costXL",)),
}
