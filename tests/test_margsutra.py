"""Unit tests for the MargSutra additions: clause library, new checks, coverage outcomes, audit hash chain.

Run:  .venv\\Scripts\\python -m pytest tests -q      (needs no DPR data)
"""
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import clauses  # noqa: E402
import checks  # noqa: E402
import extra_checks  # noqa: E402


def item(item_id, kind, ch, doc="schB", section="7.2.5", tag="", attrs=None, row=1):
    return {"item_id": item_id, "kind": kind, "tag": tag, "ch_basis": "design" if ch is not None else "",
            "ch_start": ch, "ch_end": ch, "attrs": attrs or {}, "doc": doc, "page": 5, "section": section,
            "table_title": "", "row_no": row}


TCS = item("t1", "tcs_segment", 116670.0, section="2.10")
TCS["ch_end"] = 172900.0


# ---------------------------------------------------------------- clause library

def test_limits_come_from_the_selected_edition():
    rules = clauses.irc_rules()
    assert rules["source"] == "IRC:SP:84-2019"
    assert rules["horizontal_radius"]["absolute_min_m"] == 250
    assert "IRC:SP:84-2019" in rules["horizontal_radius"]["clause"]


@pytest.mark.parametrize("text,code,edition,status", [
    ("as per IRC:SP:84-2014", "IRC:SP:84", "2014", "superseded"),
    ("IRC: 37-2012 guidelines", "IRC:37", "2012", "superseded"),
    ("IRC SP 73 - 2018", "IRC:SP:73", "2018", "current"),
    ("IRC:21-2000", "IRC:21", "2000", "withdrawn"),
])
def test_citations_and_edition_status(text, code, edition, status):
    (c, e, _), = clauses.citations(text)
    assert (c, e) == (code, edition)
    assert clauses.edition_status(c, e)["status"] == status


def test_lane_configuration_from_text():
    assert clauses.project_lanes("Four Laning of NH-753B") == 4
    assert clauses.project_lanes("2-lane with paved shoulder") == 2
    assert clauses.manual_lanes("IRC:SP:73") == 2


# ---------------------------------------------------------------- new checks

def test_duplicate_structure_row_is_flagged_but_lhs_rhs_pair_is_not():
    dup = [item("a", "box_culvert", 120000.0, row=1), item("b", "box_culvert", 120000.0, row=2)]
    assert len(extra_checks.check_duplicate_structures(dup)) == 1
    sides = [item("a", "box_culvert", 120000.0, attrs={"side": "LHS"}), item("b", "box_culvert", 120000.0, attrs={"side": "RHS"})]
    assert extra_checks.check_duplicate_structures(sides) == []


def test_structure_outside_extent():
    inside, outside = item("in", "vup", 150000.0, section="2.9.2"), item("out", "vup", 190000.0, section="2.9.2")
    found = extra_checks.check_outside_extent([TCS, inside, outside])
    assert [f["evidence"][0]["item_id"] for f in found] == ["out"]


def test_clearance_class_missing_and_standard_below_code():
    std = item("s", "underpass_clearance_standard", None, section="2.6.2",
               attrs={"type_of_underpass": "Vehicular Underpass (VUP)", "vertical_clearance": 5.0})
    pup = item("p", "pup", 130000.0, section="2.9.5")
    assert len(extra_checks.check_clearance_class_missing([std, pup])) == 1
    below = extra_checks.check_code_clearance_standard([std])
    assert len(below) == 1 and below[0]["severity"] == "Critical"
    std["attrs"]["vertical_clearance"] = 5.5
    assert extra_checks.check_code_clearance_standard([std]) == []


def test_every_new_check_has_a_severity_and_scope():
    for check in extra_checks.EXTRA_CHECKS:
        assert check.__name__ in extra_checks.CHECK_SCOPE
    sev = checks.SEV
    for name in ("superseded_code_in_schedule", "superseded_code_in_report", "manual_lane_mismatch",
                 "clearance_standard_below_code", "duplicate_structure_row", "structure_outside_extent",
                 "clearance_class_missing", "length_not_reconciled", "recap_formula_mismatch", "boq_duplicate_line"):
        assert sev[name] in ("Critical", "Major", "Minor", "Advisory")


# ---------------------------------------------------------------- coverage outcomes

def test_run_checks_reports_an_outcome_for_every_check(monkeypatch):
    def unable(**_):
        raise checks.Unable("vision model unavailable")
    every = [extra_checks.check_duplicate_structures, extra_checks.check_outside_extent, unable]
    monkeypatch.setattr(checks, "all_checks", lambda: (every, extra_checks.CHECK_SCOPE))  # fast, needs no DPR files
    found = checks.run_checks([TCS, item("a", "box_culvert", 120000.0), item("b", "box_culvert", 120000.0, row=2)], [], [], [], [])
    assert len(checks.COVERAGE) == len(checks.all_checks()[0])
    outcomes = {c["check"]: c["outcome"] for c in checks.COVERAGE}
    assert outcomes["check_duplicate_structures"] == "FAIL"
    assert outcomes["unable"] == "UNABLE TO VALIDATE"
    assert all(o in ("FAIL", "PASS", "UNABLE TO VALIDATE") for o in outcomes.values())
    assert any(f["check"] == "duplicate_structure_row" for f in found)
    assert [f["finding_id"] for f in found] == [f"F{n:03d}" for n in range(1, len(found) + 1)]


# ---------------------------------------------------------------- audit chain

def test_audit_chain_detects_an_edit_outside_the_app(tmp_path, monkeypatch):
    import db
    monkeypatch.setattr(db, "db_path", lambda: tmp_path / "audit.db")  # the open project's database
    db.log("officer", "verdict", "F001", "", "true")
    db.log("officer", "verdict", "F002", "", "false")
    assert db.verify_chain()["ok"]
    con = sqlite3.connect(db.db_path())
    con.execute("DROP TRIGGER audit_no_update")  # what someone editing the file directly could do
    con.execute("UPDATE audit_log SET new_value = 'true' WHERE target = 'F002'")
    con.commit()
    con.close()
    result = db.verify_chain()
    assert not result["ok"] and result["broken_at"] == 2


# ---------------------------------------------------------------- radius vs design speed

def test_radius_below_desirable_is_permitted_only_in_a_listed_reduced_speed_stretch(monkeypatch):
    monkeypatch.setattr(checks, "_manual_note", lambda: "")
    listed = item("d", "speed_deviation", 120000.0, doc="schD")
    listed["ch_end"] = 122000.0

    def curve(start, radius, speed):
        return {"type": "Curve", "start": start, "end": start + 80, "radius": radius, "speed": speed, "row": 5}

    alignment = {"horizontal": [curve(120500, 300, 80),    # 80 km/h, listed: permitted
                                curve(150000, 300, 80),    # 80 km/h, not listed
                                curve(121000, 300, 100),   # ruling speed needs the desirable radius
                                curve(121500, 230, 80)]}   # below absolute: never permitted
    found = {(f["chainage"], f["check"]) for f in checks.check_horizontal_radius([listed], alignment)}
    assert found == {(150000, "radius_below_desirable"), (121000, "radius_below_desirable"),
                     (121500, "radius_below_absolute")}


# ---------------------------------------------------------------- document search, OCR index, map

def test_chainages_match_however_they_are_written():
    import pagetext
    toks = pagetext.tokens("Ch. 138+600.28m and 138690.28 in the sheet")
    assert "138+600" in toks and "138+690" in toks


def test_search_ranks_the_page_that_has_the_words(tmp_path, monkeypatch):
    import json
    import pagetext
    import project
    (tmp_path / "text").mkdir()
    pages = [{"page": 1, "text": "General notes and scope of work", "ocr": False},
             {"page": 2, "text": "Dowel bar 32 mm at 300 mm spacing, contraction joint", "ocr": True},
             {"page": 3, "text": "Traffic count at the toll plaza", "ocr": False}]
    (tmp_path / "text" / "pavRPT.json").write_text(json.dumps({"code": "pavRPT", "name": "Pavement design report", "pages": pages}))
    monkeypatch.setattr(project, "out", lambda *parts: tmp_path.joinpath(*parts))
    hits = pagetext.search("dowel bar spacing")
    assert hits[0]["page"] == 2 and hits[0]["read_by_ocr"] is True
    assert all(h["page"] != 3 for h in hits)


def test_map_coordinates_round_trip(monkeypatch):
    import kmz
    monkeypatch.setattr(kmz, "_origin", lambda key: (73.8, 21.5))
    monkeypatch.setattr(kmz, "_key", lambda: ("x.kmz", 0))
    lon, lat = kmz.lonlat(1500.0, -800.0)
    x, y = kmz._plane()(lon, lat)
    assert abs(x - 1500.0) < 1e-6 and abs(y + 800.0) < 1e-6


def test_typed_value_is_compared_with_the_columns_formula():
    import excel
    pattern = excel._relative("=+Q11*P11", 11)              # copied down: the same at every row
    assert pattern == excel._relative("=+Q13*P13", 13)
    values = {("Q", 12): 500, ("P", 12): 0}                 # area 0 at a rate of 500 (invented figures)
    assert excel._evaluate(pattern, 12, values) == 0.0      # so a typed amount cannot come from the formula
    assert excel._evaluate(excel._relative("=SUM(A1:A3)", 4), 4, values) is None  # functions are not evaluated
    running = excel._relative("=(C9+C10)*10/2", 10)         # reads the row above: a typed 0 starts a new block
    assert "[-1]" in running


def test_typed_over_formula_only_reports_a_different_value():
    typed = [{"doc": "costXL", "sheet": "Bridges", "cell": "S12", "row": 12, "typed": 1234567, "expected": 0.0,
              "formula": "=+Q12*P12"},
             {"doc": "costXL", "sheet": "Bridges", "cell": "W9", "row": 9, "typed": 4500.5, "expected": 4500.5,
              "formula": "=+V9*X9"}]
    out = checks.check_typed_over_formula({"typed": typed})
    assert [f["evidence"][0]["item_id"] for f in out] == ["Bridges!S12"]
    assert "1,234,567" in out[0]["title"]
