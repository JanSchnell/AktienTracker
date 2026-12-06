"""Firmenbeschreibungen von Yahoo (englisch) kostenlos ins Deutsche übersetzen.

Jeder Text wird nur einmal übersetzt und in state/uebersetzungen.json gemerkt (Schlüssel: Prüfsumme des
englischen Texts). Ändert Yahoo den Text, wird neu übersetzt. Pro Lauf höchstens MAX_NEU neue Texte, damit
die kostenlosen Dienste nicht überlastet werden. Geht die Übersetzung schief, bleibt es beim englischen Text.

Dienste: zuerst der frei zugängliche Google-Übersetzer (inoffizielle Schnittstelle, ohne Schlüssel),
ersatzweise MyMemory (offizielle kostenlose Schnittstelle, ohne Anmeldung begrenzt auf wenige tausend Zeichen am Tag).
"""
import hashlib
import json
import re
import time
from pathlib import Path

import requests

DATEI = Path(__file__).resolve().parent.parent / "state" / "uebersetzungen.json"
MAX_NEU = 150

_cache = None
_neu = 0
_geaendert = False


def _laden():
    global _cache
    if _cache is None:
        try:
            _cache = json.loads(DATEI.read_text(encoding="utf-8"))
        except Exception:
            _cache = {}
    return _cache


def _teile(text, n):
    """Text an Satzgrenzen in Stücke von höchstens n Zeichen schneiden."""
    saetze = re.split(r"(?<=[.!?])\s+", text.strip())
    teile, akt = [], ""
    for s in saetze:
        while len(s) > n:  # einzelner überlanger Satz: hart teilen
            teile.append(s[:n]); s = s[n:]
        if akt and len(akt) + 1 + len(s) > n:
            teile.append(akt); akt = s
        else:
            akt = f"{akt} {s}".strip()
    if akt:
        teile.append(akt)
    return teile


def _google(teil):
    r = requests.get("https://translate.googleapis.com/translate_a/single",
                     params={"client": "gtx", "sl": "en", "tl": "de", "dt": "t", "q": teil}, timeout=20)
    r.raise_for_status()
    out = "".join(x[0] for x in r.json()[0] if x and x[0])
    if not out.strip():
        raise ValueError("leere Übersetzung")
    return out


def _mymemory(teil):
    r = requests.get("https://api.mymemory.translated.net/get", params={"q": teil, "langpair": "en|de"}, timeout=20)
    r.raise_for_status()
    d = r.json()
    out = (d.get("responseData") or {}).get("translatedText") or ""
    if d.get("responseStatus") != 200 or not out.strip() or "MYMEMORY WARNING" in out:
        raise ValueError("MyMemory: " + str(d.get("responseDetails") or d.get("responseStatus")))
    return out


def _uebersetze(text):
    try:
        return " ".join(_google(t) for t in _teile(text, 1500))
    except Exception as ex:
        print("Übersetzung Google fehlgeschlagen, versuche MyMemory:", str(ex)[:120])
    teile = []
    for t in _teile(text, 450):  # MyMemory nimmt höchstens 500 Bytes je Anfrage
        teile.append(_mymemory(t))
        time.sleep(0.3)
    return " ".join(teile)


def uebersetzen(text):
    """Deutsche Fassung des Texts oder None (kein Text, Grenze erreicht oder Fehler)."""
    global _neu, _geaendert
    if not text or not text.strip():
        return None
    cache = _laden()
    key = hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]
    if key in cache:
        return cache[key]
    if _neu >= MAX_NEU:
        return None
    _neu += 1
    try:
        de = _uebersetze(text)
    except Exception as ex:
        print("Übersetzung fehlgeschlagen:", str(ex)[:160])
        return None
    cache[key] = de
    _geaendert = True
    time.sleep(0.2)
    return de


def speichern():
    if _geaendert and _cache is not None:
        DATEI.parent.mkdir(parents=True, exist_ok=True)
        DATEI.write_text(json.dumps(_cache, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
        print(f"Übersetzungen: {_neu} neu, {len(_cache)} gespeichert")
