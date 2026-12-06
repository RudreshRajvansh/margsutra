"""English -> Hindi for the review app, done on this machine by IndicTrans2 (AI4Bharat, open model, CPU), never by an
online service: the DPR is confidential.

Every number, chainage, clause code, finding id, file name and acronym is taken out before translation and put back
after it (<ID0>, <ID1> … in the text the model sees), so a translation can never change a value. If the model drops
or alters a placeholder, the English text is kept. Translations are cached in out/translations_hi.json, so each text
is translated once; the model loads on first use (about 10 s) and stays loaded.

    python src/translate.py              # translate every finding and coverage text now (the app also does it on demand)
    python src/translate.py --download   # first time only: fetch the model (log in to Hugging Face and accept
                                         # AI4Bharat's terms on the model page first; the model is gated)
"""
from __future__ import annotations

import json
import re
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE_FILE = ROOT / "out" / "translations_hi.json"
MODEL = "ai4bharat/indictrans2-en-indic-dist-200M"
SRC, TGT = "eng_Latn", "hin_Deva"

# values that must survive untouched: chainage (Ch. 138+690), anything with a digit (IRC:SP:84-2019, F001, 7.0%,
# 230.000), acronyms (DPR, NHAI, BOQ, HCR), file names, document codes (schA, #REF!), symbols, and text quoted from
# the DPR ('Abs-SR(RE)', a heading): a quote stays as the document wrote it
KEEP = re.compile(r"""\bMargSutra\b
                    | (?<![A-Za-z])'[^'\n]{1,90}'(?![A-Za-z]) | "[^"\n]{1,140}"
                    | \bsch[A-E]\b | \#[A-Z/0-9]+[!?]? | §\s*\d(?:[\d.]*\d)? | §
                    | \b(?:pup|vup|lvup|svup|mnb|mjb|rob|rub|fob|cup|abs)\b
                    | [\w.\-]+\.(?:pdf|xlsx|xls|kmz|pptx|docx|yaml|csv|png|json)\b
                    | \b[Cc][Hh]\.?\s*\d(?:[\d+.]*\d)?(?:\s*[–—-]\s*\d(?:[\d+.]*\d)?)?
                    | [≈±×≤≥≠<>→←–—°~]+(?:\s*\d(?:[\d.,]*\d)?)?
                    | (?:[A-Za-z]+[:\-/])*[A-Za-z]*\d(?:[\w.:+\-/%,]*[\w%])?
                    | \b[A-Z][A-Z0-9&]{1,}(?:[:\-][A-Z0-9]+)*\b""", re.X)
DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# The model writes formal, Sanskrit-heavy Hindi and sometimes the wrong sense of a road word. Officers read the
# everyday words used on site, so these are swapped in when the translation is served (the cache keeps the model's
# own output, so this list can change without translating again). Longer phrases first.
PLAIN = [
    ("परिवर्तित श्रृंखला", "बदली हुई चेनेज"), ("श्रृंखलाओं", "चेनेज"), ("श्रृंखला", "चेनेज"), ("शृंखला", "चेनेज"),
    ("निरपेक्ष न्यूनतम", "न्यूनतम सीमा"), ("वांछनीय न्यूनतम", "बेहतर न्यूनतम"),
    ("क्षैतिज वक्र", "सड़क का मोड़"), ("ऊर्ध्वाधर वक्र", "ढलान का मोड़"), ("वक्रों", "मोड़ों"), ("वक्र", "मोड़"),
    ("त्रिज्या", "रेडियस"), ("संरेखण", "अलाइनमेंट"), ("फुटपाथ", "पेवमेंट"), ("अधिउत्थान", "सुपरएलिवेशन"),
    ("शासी नियमावली", "लागू मैनुअल"), ("नियमावली", "मैनुअल"), ("सत्तारूढ़", "लागू"), ("शासी", "लागू"),
    ("निकासी", "क्लीयरेंस"), ("पत्रक", "शीट"), ("प्रविष्टियों", "एंट्री"), ("प्रविष्टियाँ", "एंट्री"), ("प्रविष्टि", "एंट्री"),
    ("विचलन", "अंतर"), ("असहमत हैं", "मेल नहीं खाते"), ("असहमत है", "मेल नहीं खाते"), ("असहमत", "अलग"),
    ("पिल्ला", "PUP"), ("अनुसूचि ", "अनुसूची "), ("क्रमांकन", "क्रम संख्या"), ("आवश्यकता", "ज़रूरत"),
    ("इंगित", "दिखाया"), ("पुनर्निर्मित", "दोबारा बने"), ("पुनर्निर्माण", "दोबारा निर्माण"),
    ("रेखाचित्रों", "ड्राइंग"), ("रेखाचित्र", "ड्राइंग"), ("चित्रों", "ड्राइंग"), ("बाधा", "बैरियर"),
    ("अनुभाग", "सेक्शन"), ("निष्कर्षों", "कमियों"), ("निष्कर्ष", "कमी"), ("सत्यापित", "जाँचा"), ("संभवतः", "शायद"),
    ("उपरोक्त", "ऊपर दिए"), ("प्रस्तुत", "जमा"), ("अनुमोदन", "मंज़ूरी"),
]


def plain(h: str) -> str:
    for a, b in PLAIN:
        h = h.replace(a, b)
    return h
SENTENCE = re.compile(r"(?<=[.;:!?])\s+(?=[A-Z(\"'])")

_lock = threading.Lock()      # cache
_mlock = threading.Lock()     # model (one batch at a time)
_cache: dict[str, str] | None = None
_m = None


_mtime = 0.0


def _load() -> dict[str, str]:
    """The cache, merged with the file whenever another process (the server, a warm-up run) has written it since."""
    global _cache, _mtime
    if _cache is None:
        _cache = {}
    m = CACHE_FILE.stat().st_mtime if CACHE_FILE.exists() else 0.0
    if m > _mtime:
        disk = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        for k, v in disk.items():
            if k not in _cache or _cache[k] == k:  # a real translation wins over an English fallback
                _cache[k] = v
        _mtime = m
    return _cache


def _save() -> None:
    global _mtime
    _load()  # take in what others wrote, so nothing is lost
    CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = CACHE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(_cache, ensure_ascii=False, indent=0), encoding="utf-8")
    tmp.replace(CACHE_FILE)
    _mtime = CACHE_FILE.stat().st_mtime


def mask(text: str) -> tuple[str, list[str]]:
    kept: list[str] = []
    def put(m: re.Match) -> str:
        kept.append(m.group(0))
        return "<ID%d>" % (len(kept) - 1)
    return KEEP.sub(put, text), kept


def unmask(text: str, kept: list[str]) -> str | None:
    """Put the kept values back; None if the model lost, repeated or invented a placeholder."""
    text = text.translate(DEVANAGARI_DIGITS)
    text = re.sub(r"<\s*ID\s*(\d+)\s*>", r"<ID\1>", text)
    found = [int(n) for n in re.findall(r"<ID(\d+)>", text)]
    if sorted(found) != list(range(len(kept))):
        return None
    return re.sub(r"<ID(\d+)>", lambda m: kept[int(m.group(1))], text)


def available() -> bool:
    try:
        import torch, transformers  # noqa: F401,E401
        return True
    except ImportError:
        return False


def _model():
    global _m
    if _m is None:
        import os
        # the model is downloaded once (python src/translate.py --download, needs a Hugging Face login: the model is
        # gated); after that nothing is fetched from the internet
        if "--download" not in sys.argv:
            os.environ.setdefault("HF_HUB_OFFLINE", "1")
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
        torch.set_num_threads(max(1, (__import__("os").cpu_count() or 2) - 1))
        tok = AutoTokenizer.from_pretrained(MODEL, trust_remote_code=True)
        model = AutoModelForSeq2SeqLM.from_pretrained(MODEL, trust_remote_code=True).eval()
        try:
            from IndicTransToolkit.processor import IndicProcessor
            ip = IndicProcessor(inference=True)
        except Exception:
            ip = None  # the toolkit did not build here; plain tagging works for English -> Hindi
        _m = (tok, model, ip, torch)
    return _m


def _run(sentences: list[str]) -> list[str]:
    """Translate masked English sentences with the model, in batches."""
    tok, model, ip, torch = _model()
    out: list[str] = []
    for i in range(0, len(sentences), 16):
        chunk = sentences[i:i + 16]
        batch = ip.preprocess_batch(chunk, src_lang=SRC, tgt_lang=TGT) if ip else [f"{SRC} {TGT} {s}" for s in chunk]
        enc = tok(batch, truncation=True, padding="longest", return_tensors="pt", return_attention_mask=True)
        with torch.inference_mode():
            gen = model.generate(**enc, use_cache=True, min_length=0, max_length=256, num_beams=4, num_return_sequences=1)
        dec = tok.batch_decode(gen, skip_special_tokens=True, clean_up_tokenization_spaces=True)
        out += ip.postprocess_batch(dec, lang=TGT) if ip else dec
    return out


def _needs(text: str) -> bool:
    return bool(re.search(r"[A-Za-z]{2}", KEEP.sub("", text)))


def translate_many(texts: list[str]) -> dict[str, str]:
    """Hindi for each text (cached); a text that cannot be translated safely stays English."""
    texts = [t.strip() for t in texts if t and t.strip()]
    result: dict[str, str] = {}
    todo: list[str] = []
    with _lock:
        c = _load()
        for t in dict.fromkeys(texts):
            if not _needs(t):
                result[t] = t  # nothing to translate (a number, a code, an id)
            elif t in c:
                result[t] = plain(c[t])
            else:
                todo.append(t)
    if not todo:
        return result
    sentences = list(dict.fromkeys(s for t in todo for s in SENTENCE.split(t) if _needs(s)))
    with _mlock:
        hi = _sentences(sentences)
    with _lock:
        c = _load()
        for t in todo:
            c[t] = " ".join(hi.get(s) or s for s in SENTENCE.split(t))  # an untranslatable sentence stays English
            result[t] = plain(c[t])
        _save()
    return result


CLAUSE = re.compile(r"(?<=[:;,])\s+")


def _sentences(sents: list[str], depth: int = 0) -> dict[str, str | None]:
    """Hindi for each English sentence, or None when the model lost a kept value. A failed sentence is tried again
    clause by clause (split at : ; ,), since the model keeps the values of a short text more reliably."""
    masked = {s: mask(s) for s in sents}
    uniq = list(dict.fromkeys(m for m, _ in masked.values()))
    raw = dict(zip(uniq, _run(uniq))) if uniq else {}
    out: dict[str, str | None] = {}
    retry: list[str] = []
    for s, (m, kept) in masked.items():
        h = raw.get(m, "")
        if ":" in m:  # the model writes a colon as visarga
            h = re.sub(r"ः(?=\s|$)", ":", h)
        out[s] = unmask(h, kept)
        if out[s] is None and depth == 0 and len(CLAUSE.split(s)) > 1:
            retry.append(s)
    if retry:
        parts = list(dict.fromkeys(p for s in retry for p in CLAUSE.split(s) if _needs(p)))
        sub = _sentences(parts, depth + 1)
        for s in retry:
            out[s] = " ".join(sub.get(p) or p for p in CLAUSE.split(s))
    return out


def translate_one(text: str) -> str:
    return translate_many([text]).get(text.strip(), text)


def all_cached() -> dict[str, str]:
    with _lock:
        return {k: plain(v) for k, v in _load().items() if v != k}


if __name__ == "__main__":  # warm the cache for everything the app shows from the review results
    sys.path.insert(0, str(Path(__file__).parent))
    import web  # noqa: E402  (reuses the app's own view of findings and coverage)
    texts: list[str] = []
    for f in web.get_findings()["findings"]:
        texts += [f.get("title"), f.get("detail"), f.get("rule"), f.get("suggested_action"), f.get("family")]
        texts += [e.get("value") or "" for e in f.get("evidence", [])]
    cov = web.coverage() if hasattr(web, "coverage") else {}
    for ch in cov.get("checks", []):
        texts += [ch.get("scope"), ch.get("reason")]
    texts = [t for t in dict.fromkeys(texts) if t]
    todo = [t for t in texts if t.strip() not in _load() and _needs(t)]
    print(f"{len(todo)} texts to translate with {MODEL}", flush=True)
    for i in range(0, len(todo), 32):
        translate_many(todo[i:i + 32])
        print(f"  {min(i + 32, len(todo))}/{len(todo)}", flush=True)
