"""Build the Windows app: dist/MargSutra/MargSutra.exe and dist/MargSutra-windows.zip.

    pip install pyinstaller
    python build_exe.py

The program goes in dist/MargSutra/; the interface (web/) and the settings (config/) sit beside it as plain files,
so the clause library and severities can still be edited after the build. No DPR documents or results are included.
Optional parts that need very large libraries (the local Hindi translation model) are left out of the build.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
APP = DIST / "MargSutra"

MODULES = sorted(p.stem for p in (ROOT / "src").glob("*.py") if p.stem != "launcher")
COLLECT = ["rapidocr_onnxruntime", "onnxruntime", "pymupdf", "docx", "pptx", "pdfminer", "pdfplumber", "uvicorn",
           "google.genai", "certifi", "rapidfuzz"]
EXCLUDE = ["torch", "transformers", "sentencepiece", "IndicTransToolkit", "pandas", "pyarrow", "streamlit", "altair",
           "matplotlib", "tkinter", "IPython", "scipy", "sklearn", "pytest"]
BESIDE = ["web", "config", "README.md", ".env.example"]


def main() -> None:
    import PyInstaller.__main__
    shutil.rmtree(APP, ignore_errors=True)
    args = [str(ROOT / "src" / "launcher.py"), "--name", "MargSutra", "--onedir", "--console", "--noconfirm",
            "--clean", "--distpath", str(DIST), "--workpath", str(ROOT / "build"), "--specpath", str(ROOT / "build"),
            "--paths", str(ROOT / "src")]
    for m in MODULES:
        args += ["--hidden-import", m]
    for c in COLLECT:
        args += ["--collect-all", c]
    for e in EXCLUDE:
        args += ["--exclude-module", e]
    PyInstaller.__main__.run(args)

    for name in BESIDE:
        src = ROOT / name
        if src.is_dir():
            shutil.copytree(src, APP / name, ignore=shutil.ignore_patterns("__pycache__"))
        elif src.exists():
            shutil.copy2(src, APP / name)
    (APP / "projects").mkdir(exist_ok=True)
    (APP / "start MargSutra.txt").write_text(
        "Double-click MargSutra.exe. The review app opens in your browser at http://localhost:8000.\r\n"
        "Close the black window to stop it.\r\n"
        "Optional: copy .env.example to .env and put your Gemini API key in it.\r\n", encoding="utf-8")
    zip_base = DIST / "MargSutra-windows"
    shutil.make_archive(str(zip_base), "zip", DIST, "MargSutra")
    print(f"built {APP / 'MargSutra.exe'} and {zip_base}.zip")


if __name__ == "__main__":
    sys.exit(main())
