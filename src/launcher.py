"""MargSutra as one program (the Windows app, MargSutra.exe, is built from this file).

    MargSutra.exe                    the review app, opened in the browser (port 8000, or the number given)
    MargSutra.exe src/<step>.py ...  one pipeline step: the app starts its steps this way (sys.executable + script),
                                     so the same command works from the source and from the built app

Build:  python build_exe.py   ->  dist/MargSutra/
"""
from __future__ import annotations

import importlib
import multiprocessing
import os
import runpy
import sys
import threading
import webbrowser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def run_step(script: str, args: list[str]) -> None:
    """Run a pipeline step as `python <script>` would. Its main() is called on the imported module, so worker
    processes it starts can find its functions by module name."""
    sys.argv = [script, *args]
    module = importlib.import_module(Path(script).stem)
    if callable(getattr(module, "main", None)):
        module.main()
    else:
        runpy.run_module(Path(script).stem, run_name="__main__")


def serve(port: int) -> None:
    import uvicorn
    import web
    url = f"http://localhost:{port}"
    print(f"MargSutra is running at {url}  (close this window to stop it)")
    if not os.environ.get("MARGSUTRA_NO_BROWSER"):
        threading.Timer(2.5, webbrowser.open, [url]).start()
    uvicorn.run(web.app, host="127.0.0.1", port=port, log_level="warning")


def main() -> None:
    multiprocessing.freeze_support()  # worker processes of a step start this program again
    args = sys.argv[1:]
    if args and args[0].endswith(".py"):
        run_step(args[0], args[1:])
    else:
        serve(int(args[0]) if args and args[0].isdigit() else int(os.environ.get("PORT") or 8000))


if __name__ == "__main__":
    main()
