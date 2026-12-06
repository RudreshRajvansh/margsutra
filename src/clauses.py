"""Versioned clause library (config/clauses.yaml): codes, editions and the limits the checks apply.

The compliance checks read their limits through `irc_rules()`, which picks the manual and edition named in the
project file (config/project.yaml -> standards) or the library default. Every clause string carries its edition,
so a finding always says which edition the limit came from.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

import yaml

from project import project

ROOT = Path(__file__).resolve().parents[1]

# "IRC:SP:84-2014", "IRC SP 84 - 2014", "IRC: 37-2012", "IRC:SP:73-2018"
CITATION = re.compile(r"IRC\s*:?\s*(SP\s*:?\s*)?(\d{1,3})\s*[-–]\s*((?:19|20)\d{2})", re.I)
MORTH_REV = re.compile(r"MoRT&?H[^.\n]{0,60}?\b(\d)(?:st|nd|rd|th)\s+Revision", re.I)


@lru_cache(maxsize=1)
def library() -> dict:
    return yaml.safe_load((ROOT / "config/clauses.yaml").read_text(encoding="utf-8"))


def manual_and_edition() -> tuple[str, str]:
    """The manual whose limits apply, and its edition: from the project file, else the library's current edition."""
    lib = library()
    std = (project().get("standards") or {})
    manual = std.get("manual", lib["default_manual"])
    editions = lib["codes"][manual]["editions"]
    edition = str(std.get("edition") or next(e for e, v in editions.items() if v["status"] == "current"))
    return manual, edition


@lru_cache(maxsize=1)
def irc_rules() -> dict:
    """Limits for the selected manual/edition, in the shape the checks use."""
    manual, edition = manual_and_edition()
    limits = library()["limits"][manual][edition]
    return {**limits, "source": f"{manual}-{edition}", "manual": manual, "edition": edition}


def code_key(series_sp: str | None, number: str) -> str:
    return f"IRC:SP:{int(number)}" if series_sp else f"IRC:{int(number)}"


def edition_status(code: str, edition: str) -> dict | None:
    """Library entry for a cited code and edition: {'status': ..., 'superseded_by': ...}, or None if unknown."""
    entry = library()["codes"].get(code)
    if not entry:
        return None
    if entry.get("withdrawn_by"):
        return {"status": "withdrawn", "superseded_by": entry["withdrawn_by"], "note": entry.get("note", "")}
    return entry.get("editions", {}).get(str(edition))


def citations(text: str) -> list[tuple[str, str, str]]:
    """Every code citation in a text: (code, edition, the text as printed)."""
    out = [(code_key(m.group(1), m.group(2)), m.group(3), m.group(0)) for m in CITATION.finditer(text)]
    ordinal = {"1": "1st", "2": "2nd", "3": "3rd"}
    out += [("MoRTH Specifications", f"{ordinal.get(m.group(1), m.group(1) + 'th')} Revision", m.group(0))
            for m in MORTH_REV.finditer(text)]
    return out


def manual_lanes(code: str):
    return (library()["codes"].get(code, {}).get("applies_to") or {}).get("lanes")


def project_lanes(text: str) -> int | None:
    """Lane configuration a text describes ("four laning", "4-lane"), or None."""
    low = text.lower()
    for lanes, words in library()["lane_words"].items():
        if any(w in low for w in words):
            return int(lanes)
    return None


def catalogue() -> list[dict]:
    """Flat list of every code/edition in the library, for the rule-library view and the concept note."""
    out = []
    for code, entry in library()["codes"].items():
        if entry.get("withdrawn_by"):
            out.append({"code": code, "edition": "", "title": entry["title"], "status": "withdrawn",
                        "superseded_by": entry["withdrawn_by"], "note": entry.get("note", "")})
            continue
        for ed, v in entry["editions"].items():
            out.append({"code": code, "edition": ed, "title": entry["title"], "status": v["status"],
                        "superseded_by": v.get("superseded_by", ""), "note": v.get("note", "")})
    return out
