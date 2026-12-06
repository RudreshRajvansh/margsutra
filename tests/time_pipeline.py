"""Time each pipeline step end to end (each run as its own process, like a user would).

Usage:  python tests/time_pipeline.py
Output: out/eval/timing.csv
"""
from __future__ import annotations

import csv
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STEPS = [("0 intake", "src/intake.py"), ("0b pagetext", "src/pagetext.py"), ("1 reader", "src/reader.py"), ("2 items", "src/items.py"), ("3 linker", "src/linker.py"),
         ("4 checks", "src/checks.py"), ("5 report", "src/report.py")]


def run(step: str, script: str, rows: list) -> bool:
    start = time.perf_counter()
    r = subprocess.run([sys.executable, script], cwd=ROOT, capture_output=True)
    rows.append({"step": step, "seconds": round(time.perf_counter() - start, 1)})
    print(f"{step:12} {rows[-1]['seconds']:7.1f} s", flush=True)
    return r.returncode == 0


def main() -> None:
    """Runs the stages as the app does: intake + search index beside the review chain. Prints each stage and the
    wall-clock total (what the officer waits for)."""
    import threading
    rows: list[dict] = []
    start = time.perf_counter()
    branches = [STEPS[:2], STEPS[2:]]
    threads = [threading.Thread(target=lambda b=b: all(run(s, sc, rows) for s, sc in b)) for b in branches]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    wall = round(time.perf_counter() - start, 1)
    rows.append({"step": "sum of stages", "seconds": round(sum(r["seconds"] for r in rows), 1)})
    rows.append({"step": "total (wall)", "seconds": wall})
    print(f"{'sum':12} {rows[-2]['seconds']:7.1f} s")
    print(f"{'wall clock':12} {wall:7.1f} s")
    (ROOT / "out/eval").mkdir(parents=True, exist_ok=True)
    with open(ROOT / "out/eval/timing.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["step", "seconds"])
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
