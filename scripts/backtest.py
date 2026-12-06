"""Backtest-Protokoll: Prüft, ob Daten-Score und Kaufstufen in der Vergangenheit etwas getaugt haben.

1. Vorwärts-Protokoll (ab Start, wird mit jeder Woche aussagekräftiger): Einmal pro Woche wird festgehalten,
   welche Aktien welchen Score hatten und welche in einer Kaufstufe lagen, mit Kurs und Indexstand.
   Nach 3, 6 und 12 Monaten wird ausgewertet, wie sie sich gegenüber dem Index entwickelt haben.
   Kein Rückschaufehler: Es zählt nur, was zum damaligen Zeitpunkt bekannt war.
2. Rückblick auf die Kaufstufen (sofort): Zusammenfassung der 20-Jahres-Rückblicke aller Werte.

Vereinfachungen: Aktienkurse ohne Dividenden, der Index inklusive (leicht zuungunsten der Aktien).
Aktien in Pfund oder Franken werden mit dem MSCI World in Euro verglichen (Währungseffekte nicht bereinigt).
"""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

HORIZONTE = [("3M", 91), ("6M", 182), ("12M", 365)]
# Gruppen des Vorwärts-Protokolls mit Beschreibung für Bericht und Webseite
GRUPPEN = {
    "top10": "Top 10 im Daten-Score (Ideen und Watchlist)",
    "score_hoch": "Score ab 70 (Ideen und Watchlist)",
    "score_tief": "Score unter 50 (Ideen und Watchlist)",
    "index_hoch": "Index-Aktien mit Score ab 70",
    "index_tief": "Index-Aktien mit Score unter 50",
    "stufe": "In einer Kaufstufe (Rückgang vom 52-Wochen-Hoch)",
}


def _laden(pfad):
    try:
        return json.loads(Path(pfad).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def _bench_symbol(waehrung):
    return "^SP500TR" if waehrung == "USD" else "EUNL.DE"


def schnappschuss(entdecken, breit, stufen, bench_stand, tier_for):
    """Liste je Gruppe: [Symbol, Kurs, Index-Symbol, (Stufe)]. bench_stand: {Index-Symbol: letzter Stand}."""
    def eintrag(x, extra=()):
        if not x.get("kurs"):
            return None
        return [x["symbol"], round(float(x["kurs"]), 4), _bench_symbol(x.get("waehrung")), *extra]

    ideen = [x for x in entdecken if x.get("score") is not None]
    index = [x for x in breit if x.get("score") is not None]
    g = {
        "top10": sorted(ideen, key=lambda x: -x["score"])[:10],
        "score_hoch": [x for x in ideen if x["score"] >= 70],
        "score_tief": [x for x in ideen if x["score"] < 50],
        "index_hoch": [x for x in index if x["score"] >= 70],
        "index_tief": [x for x in index if x["score"] < 50],
    }
    out = {k: [e for e in (eintrag(x) for x in v) if e] for k, v in g.items()}
    stufe = []
    for x in entdecken + breit:
        r = x.get("rueckgang_52w")
        st = tier_for(r, stufen) if r is not None else 0
        if st:
            e = eintrag(x, (st,))
            if e:
                stufe.append(e)
    out["stufe"] = stufe
    return {"gruppen": out, "bench": {k: round(float(v), 4) for k, v in bench_stand.items()}}


def auswerten(protokoll, kurse, bench_stand, heute):
    """Trägt für jeden Schnappschuss, der einen Horizont erreicht hat, das Ergebnis ein (einmalig je Horizont)."""
    for s in protokoll["schnappschuesse"]:
        alter = (heute - datetime.strptime(s["datum"], "%Y-%m-%d")).days
        erg = s.setdefault("erg", {})
        for h, tage in HORIZONTE:
            # Nur in einem Fenster kurz nach dem Horizont, damit „nach 3 Monaten“ auch ungefähr 3 Monate sind
            if h in erg or alter < tage or alter > tage + 21:
                continue
            erg[h] = {}
            for gruppe, liste in s["gruppen"].items():
                r = []
                for e in liste:
                    sym, kurs, b = e[0], e[1], e[2]
                    jetzt, b0, b1 = kurse.get(sym), s["bench"].get(b), bench_stand.get(b)
                    if not jetzt or not kurs or not b0 or not b1:
                        continue
                    a = (jetzt / kurs - 1) * 100
                    r.append((a, a - (b1 / b0 - 1) * 100))
                if r:
                    erg[h][gruppe] = {"n": len(r), "mittel": round(sum(x for x, _ in r) / len(r), 2),
                                      "vs_index": round(sum(y for _, y in r) / len(r), 2),
                                      "besser": round(sum(1 for _, y in r if y > 0) / len(r) * 100, 1)}


def zusammenfassen(protokoll):
    """Über alle ausgewerteten Schnappschüsse: Durchschnitt je Gruppe und Horizont (gewichtet nach Anzahl)."""
    out = {}
    for h, _ in HORIZONTE:
        for gruppe in GRUPPEN:
            teile = [s["erg"][h][gruppe] for s in protokoll["schnappschuesse"] if h in s.get("erg", {}) and gruppe in s["erg"][h]]
            n = sum(t["n"] for t in teile)
            if not n:
                continue
            w = lambda k: round(sum(t[k] * t["n"] for t in teile) / n, 2)
            out.setdefault(h, {})[gruppe] = {"wochen": len(teile), "n": n, "mittel": w("mittel"), "vs_index": w("vs_index"), "besser": w("besser")}
    return out


def kaufstufen_rueckblick(detail_dateien, breit_cache=None):
    """Fasst die 20-Jahres-Rückblicke auf die Kaufstufen aller Werte zusammen (gewichtet nach Signalen)."""
    summe, werte = {}, 0
    for f in detail_dateien:
        d = _laden(f)
        sig = ((d.get("extra") or {}).get("signale") or {})
        if not sig.get("auswertung") or (d.get("item") or {}).get("typ") == "etf":
            continue
        werte += 1
        for z in sig["auswertung"]:
            for h in ("3M", "6M", "12M"):
                x = z.get(h)
                if not x or not x.get("n"):
                    continue
                s = summe.setdefault((z["stufe"], h), {"n": 0, "mittel": 0, "vs_index": 0, "n_idx": 0, "besser": 0, "vs_schnitt": 0, "n_schnitt": 0})
                s["n"] += x["n"]
                s["mittel"] += x["mittel"] * x["n"]
                if x.get("vs_index") is not None:
                    s["vs_index"] += x["vs_index"] * x["n"]
                    s["besser"] += x.get("besser_als_index", 0) * x["n"]
                    s["n_idx"] += x["n"]
                if x.get("vs_durchschnitt") is not None:
                    s["vs_schnitt"] += x["vs_durchschnitt"] * x["n"]
                    s["n_schnitt"] += x["n"]
    out = []
    reihenfolge = {"3M": 0, "6M": 1, "12M": 2}
    for (stufe, h), s in sorted(summe.items(), key=lambda kv: (kv[0][0], reihenfolge[kv[0][1]])):
        out.append({"stufe": stufe, "horizont": h, "signale": s["n"], "mittel": round(s["mittel"] / s["n"], 2),
                    "vs_index": round(s["vs_index"] / s["n_idx"], 2) if s["n_idx"] else None,
                    "besser": round(s["besser"] / s["n_idx"], 1) if s["n_idx"] else None,
                    "vs_durchschnitt": round(s["vs_schnitt"] / s["n_schnitt"], 2) if s["n_schnitt"] else None})
    return {"werte": werte, "zeilen": out, "vergleich": ehrlicher_vergleich(detail_dateien, breit_cache)}


def _gruppe_sammeln(sammlung, gruppe, sym, kompakt):
    for key, (r, ri) in (kompakt or {}).items():
        g = sammlung.setdefault((gruppe, key), {"r": [], "ri": [], "aktien": set()})
        g["r"] += r
        g["ri"] += ri
        g["aktien"].add(sym)


def ehrlicher_vergleich(detail_dateien, breit_cache):
    """Kaufstufen-Rückblick über mehrere Gruppen, mit Median statt nur Durchschnitt:
    Watchlist (selbst ausgewählt, Auswahl-Verzerrung), Watchlist nur ohne rote Ampel (soweit alte Zahlen da sind),
    Index-Aktien mit festen und mit angepassten Stufen (weniger Auswahl, aber nur heutige Index-Mitglieder).
    Je Signal zählt die Rendite gegenüber dem Durchschnitt aller Tage derselben Aktie und gegenüber dem Index."""
    sammlung = {}
    for f in detail_dateien:
        d = _laden(f)
        sig = (d.get("extra") or {}).get("signale") or {}
        if (d.get("item") or {}).get("typ") == "etf" or not sig:
            continue
        sym = (d.get("item") or {}).get("symbol")
        _gruppe_sammeln(sammlung, "watchlist", sym, sig.get("kompakt"))
        if sig.get("kompakt_ampel") is not None:
            _gruppe_sammeln(sammlung, "watchlist_ampel", sym, sig.get("kompakt_ampel"))
            _gruppe_sammeln(sammlung, "watchlist_ampel_ohne", sym, sig.get("kompakt_ampel_alle"))
    for sym, x in (breit_cache or {}).items():
        ks = x.get("ks") or {}
        _gruppe_sammeln(sammlung, "index_fest", sym, ks.get("f"))
        _gruppe_sammeln(sammlung, "index_angepasst", sym, ks.get("a"))
    out = []
    for (gruppe, key), g in sorted(sammlung.items()):
        stufe, h = key.split("_")
        r, ri = g["r"], g["ri"]
        if len(r) < 5:
            continue
        out.append({"gruppe": gruppe, "stufe": int(stufe), "horizont": h, "signale": len(r), "aktien": len(g["aktien"]),
                    "mittel": round(sum(r) / len(r), 2), "median": round(_median(r), 2),
                    "besser": round(sum(1 for v in r if v > 0) / len(r) * 100, 1),
                    "idx_mittel": round(sum(ri) / len(ri), 2) if ri else None,
                    "idx_median": round(_median(ri), 2) if ri else None,
                    "idx_besser": round(sum(1 for v in ri if v > 0) / len(ri) * 100, 1) if ri else None})
    return out


def _median(w):
    w = sorted(w)
    n = len(w)
    return (w[n // 2] if n % 2 else (w[n // 2 - 1] + w[n // 2]) / 2) if n else None


def lauf(pfad, woche, entdecken, breit, items, stufen, bench_stand, tier_for, detail_dateien, breit_vollstaendig, score_version=1, breit_cache=None):
    """Einmal pro Lauf: neue Woche festhalten, fällige Horizonte auswerten, Zusammenfassung zurückgeben."""
    protokoll = _laden(pfad) or {}
    protokoll.setdefault("schnappschuesse", [])
    # Neue Score-Berechnung: alte Score-Gruppen sind nicht vergleichbar, Kaufstufen-Gruppen bleiben
    if protokoll.get("score_version", 1) != score_version:
        for s in protokoll["schnappschuesse"]:
            for g in ("top10", "score_hoch", "score_tief", "index_hoch", "index_tief"):
                s.get("gruppen", {}).pop(g, None)
                for h in (s.get("erg") or {}).values():
                    if isinstance(h, dict):
                        h.pop(g, None)
        protokoll["score_version"] = score_version
    heute = datetime.now(timezone.utc).replace(tzinfo=None)
    kurse = {x["symbol"]: x.get("kurs") for x in list(breit) + list(entdecken) + list(items) if x.get("kurs")}
    auswerten(protokoll, kurse, bench_stand, heute)
    if protokoll.get("woche") != woche and bench_stand:
        s = schnappschuss(entdecken, breit, stufen, bench_stand, tier_for)
        # Ohne genug Index-Aktien wären deren Gruppen nicht vergleichbar mit späteren Wochen
        if not breit_vollstaendig:
            s["gruppen"].pop("index_hoch", None)
            s["gruppen"].pop("index_tief", None)
        protokoll["schnappschuesse"].append({"datum": heute.strftime("%Y-%m-%d"), **s})
        protokoll["woche"] = woche
    # Schnappschüsse, deren letzter Horizont ausgewertet ist, brauchen keine Einzelwerte mehr
    for s in protokoll["schnappschuesse"]:
        if "12M" in s.get("erg", {}) and s.get("gruppen"):
            s["gruppen"] = {}
    protokoll["auswertung"] = zusammenfassen(protokoll)
    protokoll["kaufstufen"] = kaufstufen_rueckblick(detail_dateien, breit_cache)
    protokoll["stand"] = heute.strftime("%Y-%m-%d")
    Path(pfad).write_text(json.dumps(protokoll, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    erster = protokoll["schnappschuesse"][0]["datum"] if protokoll["schnappschuesse"] else None
    return {"auswertung": protokoll["auswertung"], "kaufstufen": protokoll["kaufstufen"], "seit": erster,
            "wochen": len(protokoll["schnappschuesse"]), "stand": protokoll["stand"], "gruppen": GRUPPEN}


def _pp(v):
    return ("+" if v > 0 else "") + f"{v:.1f}".replace(".", ",")


def bericht_zeilen(bt):
    """Kurzer Abschnitt für den Telegram-Wochenbericht."""
    if not bt:
        return []
    z = ["", "<b>Regel-Check (Backtest)</b>"]
    ks = [r for r in bt["kaufstufen"]["zeilen"] if r["horizont"] == "12M" and r.get("vs_index") is not None]
    if ks:
        teile = [f"St. {r['stufe']} {_pp(r['vs_index'])} Pp. ({r['signale']}×)" for r in ks]
        z.append(f"Kaufstufen rückwirkend, nach 12 Mon. ggü. Index ({bt['kaufstufen']['werte']} Werte): " + ", ".join(teile))
    a = bt.get("auswertung") or {}
    h = next((h for h in ("12M", "6M", "3M") if h in a), None)
    if h:
        g = a[h]
        teile = [f"{name} {_pp(g[k]['vs_index'])} Pp." for k, name in (("top10", "Top 10"), ("score_hoch", "Score ≥70"), ("score_tief", "Score <50"), ("index_hoch", "Index ≥70"), ("index_tief", "Index <50")) if k in g]
        z.append(f"Daten-Score nach {h[:-1]} Mon. ggü. Index: " + ", ".join(teile))
    elif bt.get("seit"):
        bis = (datetime.strptime(bt["seit"], "%Y-%m-%d") + timedelta(days=91)).strftime("%m/%Y")
        z.append(f"Daten-Score: Protokoll läuft seit {bt['seit'][8:10]}.{bt['seit'][5:7]}.{bt['seit'][:4]}, erste Auswertung ab {bis}.")
    return z if len(z) > 2 else []
