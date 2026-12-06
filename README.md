---
title: MargSutra
sdk: docker
app_port: 8000
pinned: false
---

# MargSutra — automated review of highway DPRs

**NHAI Innovation Hackathon 8.0 · Automated review and validation of Detailed Project Reports**

A National Highway DPR runs to thousands of pages: reports, Schedules A–D, drawings, BOQs, cost estimates, survey
data. MargSutra reads the whole package, cross-checks every document against the others and against the IRC / MoRTH
limits, and gives the reviewing officer a short list of **evidence-linked, clause-referenced observations** to confirm
or reject. Every observation points to the document, page and value it came from, with the value framed on the page.

It runs on the officer's own computer, works without the internet, and never decides on its own: the officer's
verdict is what goes into the memorandum.

**Demo video:** [youtu.be/qjPpenbyvgQ](https://youtu.be/qjPpenbyvgQ) (3 min 39 s) ·
**Windows app:** [MargSutra-windows.zip](https://github.com/RudreshRajvansh/margsutra/releases/download/v1.0.0/MargSutra-windows.zip)

**Documents:** [Concept note](deliverables/MargSutra_Concept_Note.pdf) ·
[Technical documentation](deliverables/MargSutra_Technical_Documentation.pdf) ·
[Project report](deliverables/MargSutra_Report.pdf) ·
[Pitch deck (PDF)](deliverables/MargSutra_Pitch_Deck.pdf) · [Pitch deck (PowerPoint)](deliverables/MargSutra_Pitch_Deck.pptx)

---

## Contents

- [What it does, against the problem statement](#what-it-does-against-the-problem-statement)
- [Screens](#screens)
- [The checks](#the-checks)
- [How far the results can be trusted](#how-far-the-results-can-be-trusted)
- [Run it](#run-it) — Windows app · one-click start · Docker · on a server
- [Hindi translation on this machine](#hindi-translation-on-this-machine-optional)
- [Gemini API key (optional)](#gemini-api-key-optional)
- [How it works](#how-it-works)
- [Project layout](#project-layout)
- [Tests](#tests)

---

## What it does, against the problem statement

Each point NHAI asked for, the screen that answers it, and the checks behind it.

| # | NHAI asked for | Screen that answers it | Checks / components behind it |
|---|---|---|---|
| (i) | **Information extraction** from the DPR package: reports, schedules, drawings, BOQ, cost estimate | **Documents** (register of every file, pages, SHA-256 fingerprint, readability) · **Ask the DPR** (search every page) · **Road map** (alignment from the KMZ) | `reader.py` schedule tables with page provenance · `drawings.py` vector text of plan & profile, TCS and road-furniture drawings · `excel.py` curve report, cost estimate, BOQ, RECAP (formulas and saved values) · `slides.py` PATSC deck · `kmz.py` alignment · `pagetext.py` page text with OCR for scanned pages |
| (ii) | **Technical validation** against IRC codes, MoRTH specifications and circulars | **Findings** (each with clause and edition) · **Clause library** (every limit, its code, edition and how it was verified) | `design_speed` · `horizontal_radius` · `superelevation` · `curve_data_stated` · `gradients` · `vertical_k` · `clearances` · `code_clearance_standard` · `governing_manual` · `manual_applicability` · `superseded_codes` |
| (iii) | **Technical schedule validation**: Schedules A–D, TCS, drawings, reports and BOQ consistent with each other | **Findings** · **Road map** (click any structure → *Open analysis*: what every document says about it) | `openings` · `junction_types` · `unlinked` · `summary_counts` · `tcs_coverage` · `drawing_curves` · `profile_culverts` · `pavement_layers` · `furniture_structures` · `sign_counts` · `sign_inventory` · `slide_structures` · `boq_quantities` · `boq_layer_thickness` · `kmz_alignment` |
| (iv) | **Completeness and consistency**, arithmetic and quantities | **Coverage** (every check: failed / passed / unable to validate, and why) · **Findings** | `empty_appendix` · `serial_numbering` · `duplicate_structures` · `outside_extent` · `clearance_class_missing` · `length_reconciliation` · `range_lengths` · `side_sums` · `total_rows` · `boq` · `boq_duplicates` · `cost_abstract` · `recap_arithmetic` · `spreadsheet_errors` · `typed_over_formula` · `project_identity` |
| (v) | **Review observations** with severity, evidence and the compliance action | **Overview** (approval gate, what to look at first) · **Findings** (evidence, verdict, remarks) · **Memo & letter** (NHAI-style memorandum and letter to the consultant, Word) · Excel register | `checks.finding()` (severity, evidence, clause, action, confidence) · `report.py` evidence re-found and framed on the page · `memo.py` · `db.py` verdicts |

**Expected characteristics**

| NHAI expects | How MargSutra meets it | Where to see it |
|---|---|---|
| Every observation linked to evidence | Document, page or sheet/row, the extracted value, the page with the value framed in the severity colour, the clause and edition relied on | Findings → *Open full page* |
| Severity classification | Critical / Major / Minor / Advisory, set per check in `config/checks.yaml` | Findings, Overview |
| No unsupported assertions | Findings come only from deterministic rules. A check that cannot run (document missing or unreadable) is shown as *unable to validate*, never as passed. The optional AI never creates a finding, and any AI wording with a number that is not in the evidence is rejected | Coverage · AI second opinion |
| Assists the officer, does not replace | Every observation is marked *machine-generated · for officer review*; only confirmed observations go into the memorandum by default; every verdict is kept in a hash-chained audit trail | Findings · Audit trail |
| Codes change | Limits live in `config/clauses.yaml` with code, edition, clause and verification status; a new edition is a data change, and citations of superseded editions in the DPR are flagged | Clause library |
| Consultants resubmit | A re-run is compared with the saved baseline: resolved, new, and *value changed but problem remains*; the consultant's compliance statement is checked against the re-run | Revisions |

---

## Screens

| Screen | What the officer does there |
|---|---|
| **Projects** | One project per DPR: create it, drop the files (or one ZIP of the whole package), each file finds its slot by name |
| **Overview** | Approval gate (Critical observations still open, decisions made), the observations to look at first, check coverage, document register |
| **Findings** | Work through the list: filters by severity, family, document and verdict; evidence side by side; *Confirm / Reject / Unsure* with remarks; keyboard shortcuts |
| **Road map** | The alignment from the KMZ in plan or as a **3-D corridor** coloured by typical cross-section; observations as markers at their chainage; click a culvert, bridge or underpass for its **structure analysis** (every schedule record, every observation within 60 m, every page that mentions that chainage, opened in place) |
| **Coverage** | Every check with its result and the documents it needs; **How far the checks can be trusted** (planted errors caught, clean controls, value agreement, precision from the officer's verdicts) |
| **Clause library** | Every IRC / MoRTH limit used, with code, edition, clause and how it was verified |
| **Memo & letter** | The review memorandum and the letter to the consultant (Word), the observation register (Excel), print view |
| **Revisions** | Save a baseline, re-run after the consultant resubmits, see what changed; check a compliance statement |
| **Documents** | Register of every file: pages, SHA-256, readable or scanned, which checks need it |
| **Audit trail** | Every verdict, export and run, hash-chained; the chain is verified on open (*intact* / *broken*) |
| **AI second opinion** | Optional: a language model's view of each observation (likely true / likely false / needs an engineer), never a finding of its own |
| **Ask the DPR** | Ask in English, Hindi or Hinglish (*"138+830 pe pul ka span kya hai"*): answers from the observations, the schedules and the page text, with the pages to open; works offline |
| **Run review** | Runs the pipeline on the open project with live progress |

The interface is available in **English and Hindi** (switch at the top), with light and dark themes, and prints cleanly.

---

## The checks

42 checks in three families of evidence (rules in `src/checks.py` and `src/extra_checks.py`, severities in
`config/checks.yaml`, limits in `config/clauses.yaml`):

- **Geometry and standards** — design speed, curve radius (desirable / absolute minimum), superelevation, gradient,
  vertical curve K, underpass clearances, the governing manual and whether it fits the lane configuration, superseded
  or withdrawn code editions cited anywhere in the DPR.
- **Consistency across documents** — Schedule A ↔ B ↔ C ↔ D, TCS schedule, plan & profile drawings, TCS and
  road-furniture drawings, pavement design report, PATSC deck, BOQ and the alignment KMZ, matched by chainage
  (existing and design chainage are mapped onto each other first).
- **Arithmetic and completeness** — lengths, LHS + RHS, totals, serial numbers, empty appendices, duplicate rows,
  structures outside the extent, BOQ quantity × rate and abstracts, the cost recapitulation (cess, GST, centages),
  formula errors in the workbooks, and numbers typed over a calculation column's formula.

Every check reports **FAIL** (with observations), **PASS**, or **UNABLE TO VALIDATE** (with the reason, e.g. a
document is missing) — a check that did not run is never counted as passed.

---

## How far the results can be trusted

Measured on the NHAI sample DPR (shown on the Coverage screen; `python tests/inject_errors.py` re-runs it):

| Measure | Result |
|---|---|
| Documents read | 15 of 15 (PDF, XLSX, PPTX, KMZ) |
| Planted errors caught (each planted into a copy of the real data, full re-link and re-check) | **23 / 23** |
| Harmless changes left alone (row order, current edition cited, sides swapped, rounding, …) | **6 / 6**, 0 false flags |
| Extracted rows found again on their PDF page | 99.9 % |
| Extracted numbers found on that row | 99.2 % |
| Evidence values framed on their page | 139 of 142 |
| Re-run time after a change (cached) | about 20 s; first full run a few minutes |

Precision on real observations is measured from the officer's verdicts as they are entered (Coverage screen).

---

## Run it

### Windows app (no Python needed)

1. Download `MargSutra-windows.zip` from the repository's **Releases** page and unzip it.
2. Double-click `MargSutra.exe`. The app opens in the browser at http://localhost:8000.
3. Create a project and drop the DPR files on it, then *Run the review*.

Optional: put a `.env` file next to `MargSutra.exe` (see `.env.example`) for the Gemini key.

> **The Windows app does not include the Hindi translation suite** (the translation model and its libraries are
> several GB). Everything else is in it: reading, OCR, checks, evidence, maps, memorandum, Ask in English / Hindi /
> Hinglish, and the Hindi interface. Observation texts already translated are shown in Hindi; translating new ones
> needs the source install with the translation suite (see
> [Hindi translation on this machine](#hindi-translation-on-this-machine-optional)).

### One-click start from the source (Windows)

Double-click **`start.bat`**. The first run creates a Python environment in `.venv` and installs the requirements
(a few minutes, needs the internet once); every run after that starts the app and opens the browser.
`start.bat 8010` uses another port. On Linux / macOS: `./start.sh`.

Needs Python 3.11 or newer.

### By hand

```bash
python -m venv .venv
.venv\Scripts\activate            # Linux / macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn src.web:app --port 8000
```

The pipeline can also run step by step from the command line:

```bash
python src/intake.py && python src/pagetext.py && python src/reader.py && python src/items.py \
  && python src/linker.py && python src/checks.py && python src/report.py
```

### Docker

```bash
docker build -t margsutra .                               # the app
docker build -t margsutra --build-arg WITH_HINDI=1 .      # the app + Hindi translation suite (about 3 GB more)
docker run -p 8000:8000 -v "$PWD/projects:/app/projects" -v "$PWD/out:/app/out" margsutra
```

The Hindi build needs `HF_TOKEN` at run time (see below); it fetches the translation model once into `out/hf`.

### On a server (online)

The same Docker image runs on any container host. It takes the port from `PORT` when the host sets one. Two secret
environment variables:

| Variable | Why |
|---|---|
| `MARGSUTRA_PASSWORD` | The browser asks for this password before anything is shown (any user name). **Always set it on a server**: without it anyone with the link can open the projects |
| `GEMINI_API_KEY` | Optional, for the AI second opinion and Ask with Gemini |
| `HF_TOKEN` | Hindi build only: a Hugging Face *read* token of an account that accepted the terms of [ai4bharat/indictrans2-en-indic-dist-200M](https://huggingface.co/ai4bharat/indictrans2-en-indic-dist-200M); the model is fetched once at first start |

Give the server **at least 2 GB of memory** (OCR and large drawings need it) and a **persistent disk** mounted at
`/app/projects`, so projects and verdicts survive a restart. No DPR is built into the image: after logging in,
create a project and upload the documents (or one ZIP of the package). DPR documents are confidential: upload them
only to a server NHAI has approved.

**Hugging Face Spaces** (free, 16 GB memory: runs everything, Gemini and Hindi translation included)

1. huggingface.co → *New Space* → SDK **Docker** → *Blank* → hardware *CPU basic (free)*. Public, so judges can
   open it (the password still protects it), or private.
2. *Settings → Variables and secrets*:
   - variable `WITH_HINDI` = `1` (passed to the build, adds the translation suite)
   - secrets `MARGSUTRA_PASSWORD`, `GEMINI_API_KEY`, `HF_TOKEN`
3. Push this repository to the Space (its settings come from the block at the top of this README):
   ```bash
   git remote add space https://huggingface.co/spaces/<user>/<space-name>
   git push space main
   ```
   Git asks for a Hugging Face *write* token as the password.
4. The first build takes about 10 minutes. Open the app at `https://<user>-<space-name>.hf.space` (the direct
   address; the password prompt can be hidden inside the Space page's frame).

The free Space's disk is cleared when it restarts or sleeps (after 48 hours unused): projects then need uploading
again, and the model is fetched again at start. Persistent storage is a paid add-on.

**Render** (connects to the GitHub repository)

1. render.com → *New* → *Web Service* → connect GitHub and pick this repository.
2. *Language / Runtime*: **Docker** (it finds the `Dockerfile`). Instance type with 2 GB or more (4 GB with Hindi).
3. *Environment*: add `MARGSUTRA_PASSWORD` and, if wanted, `GEMINI_API_KEY`.
4. *Disks*: add a disk mounted at `/app/projects` (1–5 GB).
5. *Create Web Service*. Each push to `main` redeploys. The app is at `https://<service-name>.onrender.com`.

**Any Linux server or VM with Docker** (AWS, Azure, Google Cloud, NIC / MeghRaj)

```bash
git clone <this repository> margsutra && cd margsutra
docker build -t margsutra .
docker run -d --restart unless-stopped -p 80:8000   -e MARGSUTRA_PASSWORD='choose-a-password' -e GEMINI_API_KEY='your-key'   -v /srv/margsutra/projects:/app/projects -v /srv/margsutra/out:/app/out margsutra
```

Put HTTPS in front (Caddy, nginx or the cloud's load balancer) before real use.

**Google Cloud Run**: `gcloud run deploy margsutra --source . --memory 2Gi --set-env-vars MARGSUTRA_PASSWORD=...`
(Cloud Run's disk is temporary: projects last only while an instance runs, enough for a demonstration).

Build with `--build-arg WITH_HINDI=1` (on Render and Hugging Face, an environment variable `WITH_HINDI=1` is passed to the build) and set `HF_TOKEN` for Hindi translation on the
server; the default image, like the Windows app, leaves the translation suite out.

---

## Hindi translation on this machine (optional)

The interface is in Hindi out of the box. Observation texts (titles, explanations, actions) are translated into
Hindi **on the officer's computer** by IndicTrans2, an open English → Indian-languages model (about 200 M
parameters, runs on the CPU). Nothing is sent to an online service: the DPR is confidential. Numbers, chainages,
clause codes and file names are held out of the text the model sees and put back afterwards, so a translation can
never change a value.

This needs the source install (not the Windows app) and about 3 GB of disk:

```bash
# 1. the translation suite (CPU build of PyTorch)
pip install torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu
pip install transformers==4.46.3 sentencepiece==0.2.3 IndicTransToolkit==1.1.1

# 2. the model, once: it is gated, so first log in to Hugging Face and accept the terms on
#    https://huggingface.co/ai4bharat/indictrans2-en-indic-dist-200M
pip install huggingface_hub
hf auth login
python src/translate.py --download

# 3. translate every observation of the open project now (the app also translates on demand)
python src/translate.py
```

After step 2 the model is on the machine and nothing is downloaded again: translation works offline. Start the app
as usual (`start.bat` or `uvicorn src.web:app`) and switch the language to हिंदी at the top. Translations are kept in
`out/translations_hi.json`, so each text is translated once.

---

## Gemini API key (optional)

The review, the evidence, the memorandum and *Ask the DPR* all work **without** a key and without the internet. A
key switches on the AI second opinion and Gemini answers in Ask. Three ways to give it, use any one:

1. **In the app:** *AI second opinion* → **Gemini API key** box → paste → *Save key*. The app asks Google whether the
   key works before saving it, and keeps it in your user folder (`%USERPROFILE%\.margsutra\`), outside the project.
2. **`.env` file** in the app folder (next to `start.bat` or `MargSutra.exe`): copy `.env.example` to `.env` and set
   `GEMINI_API_KEY=...`. The `.env` file is git-ignored.
3. **Environment variable:** `setx GEMINI_API_KEY "your-key"` (Windows) or `export GEMINI_API_KEY=your-key`.

Get a key at https://aistudio.google.com/apikey. To keep data on the machine, a local model through Ollama can be
used instead: set `ai: provider: ollama` in `config/project.yaml`.

---

## How it works

```
DPR package (PDF, XLSX, PPTX, KMZ, or one ZIP)
  1 Intake     SHA-256 fingerprint and readability of every file; scanned pages flagged
  2 Read       schedule tables with page provenance; vector drawing text; workbooks (formulas and values);
               slides; KMZ; page text with OCR for scanned pages (offline search index)
  3 Items      typed items: kind, chainage (existing / design), attributes, source
  4 Link       existing → design chainage map; one node per real asset across documents
  5 Check      deterministic rules + clause library → FAIL / PASS / UNABLE TO VALIDATE
  6 Evidence   each value found again on its page and framed; Excel register
  7 Optional   AI second opinion and wording, number-guarded
  8 Review     web app: verdicts, memorandum, letter, revisions, audit trail
```

Steps 1–2 (intake, page text) run beside steps 2–6 (the review chain); every reader caches its result against the
file's signature, so a re-run only reads what changed.

**Design rules**

- **Offline first.** No CDN, no web fonts; maps work without tiles; OCR and search run on the machine.
- **Evidence or nothing.** A finding without a document, page and value is not produced.
- **Codes as data.** Limits, severities, synonyms and linking tolerances are YAML in `config/`.
- **A project per DPR.** Reviewing another DPR means creating a project, not editing code.
- **Accountable.** Every verdict, export and run is written to a hash-chained audit log.

---

## Project layout

```
src/            pipeline steps, checks and the web server (FastAPI)
  web.py        the app and its API
  intake.py  pagetext.py  reader.py  items.py  linker.py  checks.py  extra_checks.py  report.py
  drawings.py  excel.py  slides.py  kmz.py  reports.py  signs.py      readers per document type
  clauses.py  compliance.py  memo.py  assistant.py  ai_review.py  llm.py  translate.py  db.py
web/            the interface (HTML, CSS, JavaScript; maps and 3-D bundled in web/vendor)
config/         clause library, severities, synonyms, linking tolerances, project settings
tests/          unit tests, planted-error harness, timing
start.bat       one-click start (Windows) · start.sh (Linux / macOS) · Dockerfile
```

DPR documents (`data/`, `projects/`) and everything derived from them (`out/`) are never part of the repository.

---

## Tests

```bash
python -m pytest tests            # unit tests
python tests/inject_errors.py     # planted errors and clean controls on the sample DPR
python tests/time_pipeline.py     # time every step
```
