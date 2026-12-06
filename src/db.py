"""SQLite store for officer verdicts and the audit trail (out/dpr.db).

Tables
  verdicts   the current verdict for each finding, keyed by check|title (stable across runs)
  audit_log  every action: who, when, what changed. Rows can be added but never changed or deleted, and each row
             carries a SHA-256 hash of its content and of the row before it (a hash chain), so a row edited outside
             the app (directly in the database file) is detected by verify_chain().

    python src/db.py --import out/findings/verdicts.csv     one-time move of the old CSV verdicts
"""
from __future__ import annotations

import csv
import hashlib
import json
import sqlite3
import sys
import threading
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS verdicts (
    key        TEXT PRIMARY KEY,
    finding_id TEXT,
    check_name TEXT,
    title      TEXT,
    verdict    TEXT NOT NULL CHECK (verdict IN ('true', 'false', 'unsure')),
    remarks    TEXT DEFAULT '',
    reviewer   TEXT DEFAULT '',
    updated    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    at         TEXT NOT NULL,
    reviewer   TEXT NOT NULL,
    action     TEXT NOT NULL,
    target     TEXT DEFAULT '',
    old_value  TEXT DEFAULT '',
    new_value  TEXT DEFAULT '',
    details    TEXT DEFAULT '',
    prev_hash  TEXT DEFAULT '',
    hash       TEXT DEFAULT ''
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
"""


def db_path() -> Path:
    import project
    return project.out("dpr.db")


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


@contextmanager
def session(path: Path | None = None):
    """Open the database (the open project's, or the one at path); commit if everything worked, undo if anything
    failed; always close."""
    DB = path or db_path()
    DB.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    cols = {r["name"] for r in con.execute("PRAGMA table_info(audit_log)")}
    for col in ("prev_hash", "hash"):
        if col not in cols:
            con.execute(f"ALTER TABLE audit_log ADD COLUMN {col} TEXT DEFAULT ''")
    try:
        with con:
            yield con
    finally:
        con.close()


AUDIT_FIELDS = ("at", "reviewer", "action", "target", "old_value", "new_value", "details")


def _row_hash(prev_hash: str, values: tuple) -> str:
    return hashlib.sha256((prev_hash + "" + "".join(map(str, values))).encode("utf-8")).hexdigest()


def _add_log(con, reviewer, action, target="", old="", new="", details=None) -> None:
    values = (now(), reviewer or "unknown", action, target, old, new, json.dumps(details or {}, ensure_ascii=False))
    last = con.execute("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1").fetchone()
    prev = last["hash"] if last and last["hash"] else ""
    con.execute("INSERT INTO audit_log (at, reviewer, action, target, old_value, new_value, details, prev_hash, hash) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (*values, prev, _row_hash(prev, values)))


def verify_chain() -> dict:
    """Recompute every audit row's hash in order. Returns {'ok': bool, 'rows': n, 'broken_at': id or None}."""
    with session() as con:
        prev = ""
        rows = con.execute("SELECT * FROM audit_log ORDER BY id").fetchall()
        for r in rows:
            values = tuple(r[f] for f in AUDIT_FIELDS)
            if r["prev_hash"] != prev or r["hash"] != _row_hash(prev, values):
                return {"ok": False, "rows": len(rows), "broken_at": r["id"]}
            prev = r["hash"]
        return {"ok": True, "rows": len(rows), "broken_at": None, "head": prev}


def log(reviewer, action, target="", old="", new="", details=None, path: Path | None = None) -> None:
    """Record one action in the audit trail (of the open project, or of the database at path)."""
    with _lock, session(path) as con:
        _add_log(con, reviewer, action, target, old, new, details)


def get_verdicts(path: Path | None = None) -> dict[str, dict]:
    with session(path) as con:
        return {r["key"]: dict(r) for r in con.execute("SELECT * FROM verdicts")}


def set_verdict(key, finding_id, verdict, remarks, reviewer) -> None:
    """Save one verdict (or clear it when verdict is "") and log the change, both in one transaction."""
    check_name, title = key.split("|", 1)
    with _lock, session() as con:
        old = con.execute("SELECT verdict, remarks FROM verdicts WHERE key = ?", (key,)).fetchone()
        before = (f"{old['verdict']} | {old['remarks']}" if old['remarks'] else old['verdict']) if old else ""
        if verdict:
            con.execute("""INSERT INTO verdicts (key, finding_id, check_name, title, verdict, remarks, reviewer, updated)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                           ON CONFLICT(key) DO UPDATE SET finding_id = excluded.finding_id,
                             verdict = excluded.verdict, remarks = excluded.remarks,
                             reviewer = excluded.reviewer, updated = excluded.updated""",
                        (key, finding_id, check_name, title, verdict, remarks, reviewer, now()))
            after = f"{verdict} | {remarks}" if remarks else verdict
        else:
            con.execute("DELETE FROM verdicts WHERE key = ?", (key,))
            after = ""
        if before != after:
            _add_log(con, reviewer, "verdict" if verdict else "verdict_cleared", finding_id, before, after,
                     {"key": key})


def history(limit: int = 300) -> list[dict]:
    with session() as con:
        return [dict(r) for r in con.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (limit,))]


def memory() -> list[dict]:
    """Review memory, first step: per check, how many findings officers confirmed or rejected."""
    with session() as con:
        return [dict(r) for r in con.execute("""
            SELECT check_name, COUNT(*) AS reviewed,
                   SUM(verdict = 'true') AS confirmed, SUM(verdict = 'false') AS rejected,
                   ROUND(100.0 * SUM(verdict = 'false') / COUNT(*)) AS rejected_pct
            FROM verdicts GROUP BY check_name ORDER BY rejected DESC, reviewed DESC""")]


def import_csv(path: Path) -> int:
    """Move verdicts saved by the old CSV version into the database (safe to run twice)."""
    labels = {"✅ True": "true", "❌ False": "false", "❓ Unsure": "unsure"}
    n = 0
    with open(path, encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if r.get("check") and r["verdict"] in labels:
                set_verdict(f"{r['check']}|{r['title']}", r["finding_id"], labels[r["verdict"]], r["remarks"],
                            "import from verdicts.csv")
                n += 1
    return n


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--import":
        print(f"imported {import_csv(Path(sys.argv[2]))} verdicts into {db_path()}")
    else:
        print(__doc__)