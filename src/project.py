"""The DPR being reviewed: its folder, its document paths and where its results go.

A project is a folder with its own documents and results:
    projects/<id>/project.yaml   name, NH number, standards, documents (paths relative to the folder)
    projects/<id>/data/          the uploaded DPR files
    projects/<id>/out/           everything the pipeline and the officer produce (findings, crops, verdicts, audit log)
The sample DPR is the built-in project "sample": its folder is the repository itself (config/project.yaml, data/, out/;
DPR_PROJECT may name another project file for it).

Which project: the web app opens one with activate(); the pipeline scripts it starts get DPR_HOME (the folder).
Every reader takes its paths from here, so reviewing another DPR means adding a project, not editing code.
"""
from __future__ import annotations

import os
import re
from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
PROJECTS = ROOT / "projects"


def _load_env_file(path: Path = ROOT / ".env") -> set[str]:
    """Settings from a .env file in the app folder (KEY=value lines, # comments), e.g. GEMINI_API_KEY or
    MARGSUTRA_PASSWORD. A variable already set in the environment wins. Returns the names taken from the file."""
    taken = set()
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return taken
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = (s.strip() for s in line.removeprefix("export ").split("=", 1))
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name) and value and name not in os.environ:
            os.environ[name] = value
            taken.add(name)
    return taken


FROM_ENV_FILE = _load_env_file()
SAMPLE = "sample"

# The documents of a DPR package the checks read: code -> (what it is, file types accepted).
SLOTS = {
    "schA": ("Schedule A - site and existing features", ".pdf"),
    "schB": ("Schedule B - development of the project highway", ".pdf"),
    "schC": ("Schedule C - project facilities", ".pdf"),
    "schD": ("Schedule D - specifications and standards", ".pdf"),
    "tcsS": ("TCS schedule", ".pdf"),
    "tcsDWG": ("Typical cross-section drawings", ".pdf"),
    "ppDWG": ("Plan and profile drawings", ".pdf"),
    "rfDWG": ("Road furniture drawings", ".pdf"),
    "curveXL": ("Curve report (horizontal and vertical alignment)", ".xlsx .xlsm"),
    "kmz": ("Alignment KMZ (Google Earth)", ".kmz"),
    "costXL": ("Cost estimate and BOQ", ".xlsx .xlsm"),
    "patsc": ("PATSC presentation", ".pptx"),
    "pavRPT": ("Pavement design report", ".pdf"),
    "trafRPT": ("Traffic survey report", ".pdf"),
    "mainRPT": ("Main DPR report", ".pdf"),
}

_active: Path | None = None  # set by the web app; scripts use DPR_HOME


def home() -> Path:
    """Folder of the project under review."""
    return _active or Path(os.environ.get("DPR_HOME") or ROOT)


def out(*parts: str) -> Path:
    """A path in the project's results folder."""
    return home().joinpath("out", *parts)


def config_file(folder: Path) -> Path:
    if folder.resolve() == ROOT:
        return ROOT / os.environ.get("DPR_PROJECT", "config/project.yaml")
    return folder / "project.yaml"


def folder_of(pid: str) -> Path:
    """Folder of a project by id (KeyError if there is no such project)."""
    if pid == SAMPLE:
        return ROOT
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,60}", pid) or not (PROJECTS / pid / "project.yaml").exists():
        raise KeyError(pid)
    return PROJECTS / pid


def id_of(folder: Path) -> str:
    return SAMPLE if folder.resolve() == ROOT else folder.name


def activate(pid: str) -> None:
    global _active
    _active = folder_of(pid)
    project.cache_clear()


def read(folder: Path) -> dict:
    return yaml.safe_load(config_file(folder).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def project() -> dict:
    return read(home())


def path(code: str) -> Path:
    """Absolute path of a document by its code (schA, rfDWG, costXL, ...). A document not added yet gives a path
    that does not exist, which every reader treats as a missing document."""
    rel = project()["documents"].get(code)
    if rel:
        return home() / rel[0]
    ext = SLOTS[code][1].split()[0] if code in SLOTS else ""  # readers that look at the type first still see a missing file
    return home() / "data" / f"(not added) {code}{ext}"


def paths(*codes: str) -> dict[str, Path]:
    """Paths of the documents of the package; one not added yet is there as a missing file, like a configured
    document whose file is absent, so every reader handles both the same way."""
    return {c: path(c) for c in codes if c in project()["documents"] or c in SLOTS}


def documents(folder: Path | None = None) -> list[dict]:
    """Every document of the package with whether it exists and its size (for the intake view and the dashboard):
    the standard set first, then any other document the project file names."""
    folder = folder or home()
    docs = read(folder)["documents"] if folder != home() else project()["documents"]
    out_ = []
    for code in [*SLOTS, *(c for c in docs if c not in SLOTS)]:
        rel, what = docs.get(code) or (None, SLOTS[code][0])
        p = folder / rel if rel else None
        ok = bool(p and p.is_file())
        out_.append({"code": code, "name": what, "file": Path(rel).name if rel else "", "exists": ok,
                     "size_mb": round(p.stat().st_size / 1e6, 1) if ok else None})
    return out_
