"""Zusätzliche Auswertungen für die Aktienseite: Gewinnlinie, Piotroski F-Score, Prüfprofil,
Dividenden, Vergleich mit einem Index und Rückblick auf die eigenen Kaufstufen.

Alles beschreibt nur Daten der Vergangenheit und die eigenen Regeln. Nichts davon ist eine Prognose
oder Kaufempfehlung. Texte nennen immer die Zahl mit Bezugswert, keine Wertungen wie „günstig“.
"""
import math

import pandas as pd


def _zahl(x):
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) or math.isinf(f) else f


def _de(v, d=1):
    return f"{v:,.{d}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _pct(v, d=1, vz=True):
    return (f"{v:+.{d}f}" if vz else f"{v:.{d}f}").replace(".", ",") + " %"


def tages_reihe(s):
    """Zeitreihe mit Datum ohne Zeitzone und Uhrzeit (Kurse verschiedener Börsen vergleichbar machen)."""
    s = s.dropna()
    idx = s.index.tz_localize(None) if getattr(s.index, "tz", None) is not None else s.index
    s = pd.Series(s.values, index=pd.DatetimeIndex(idx).normalize())
    return s[~s.index.duplicated(keep="last")].sort_index()


def _kurs_am(close, datum):
    vor = close[close.index <= pd.Timestamp(datum)]
    return float(vor.iloc[-1]) if len(vor) else None


def _median(w):
    w = sorted(w)
    n = len(w)
    return None if not n else w[n // 2] if n % 2 else (w[n // 2 - 1] + w[n // 2]) / 2


def _cagr(a, b, jahre):
    if not a or not b or a <= 0 or b <= 0 or jahre <= 0:
        return None
    return float(((b / a) ** (1 / jahre) - 1) * 100)


# ---------------------------------------------------------------- Gewinn je Aktie (EPS) über viele Jahre

def sec_eps(facts):
    """Gewinn je Aktie aus der SEC-Schnittstelle (companyconcept): je Geschäftsjahr der zuletzt gemeldete Wert.
    Spätere Berichte rechnen frühere Jahre auf Aktiensplits um, deshalb zählt der jüngste Bericht.
    Liefert [{ende, eps, gemeldet}]."""
    einheiten = (facts or {}).get("units") or {}
    zeilen = einheiten.get("USD/shares") or next(iter(einheiten.values()), [])
    beste = {}
    for z in zeilen:
        if z.get("form") not in ("10-K", "10-K/A") or not z.get("start") or not z.get("end"):
            continue
        tage = (pd.Timestamp(z["end"]) - pd.Timestamp(z["start"])).days
        if not 340 <= tage <= 380 or _zahl(z.get("val")) is None:
            continue
        alt = beste.get(z["end"])
        if alt is None or z.get("filed", "") > alt["gemeldet"]:
            beste[z["end"]] = {"ende": z["end"], "eps": float(z["val"]), "gemeldet": z.get("filed", "")}
    return sorted(beste.values(), key=lambda x: x["ende"])


SEC_UMSATZ = ("RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet",
              "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueGoodsNet")


def _sec_reihe(fakten, konzept, einheit):
    """Quartalswerte eines Konzepts: {ende: (wert, zuerst_gemeldet, start)}. Q4 = Geschäftsjahr minus Q1 bis Q3."""
    zeilen = (((fakten.get(konzept) or {}).get("units") or {}).get(einheit)) or []
    quartal, jahr = {}, {}
    for z in zeilen:
        if not z.get("start") or not z.get("end") or _zahl(z.get("val")) is None:
            continue
        tage = (pd.Timestamp(z["end"]) - pd.Timestamp(z["start"])).days
        ziel = quartal if 80 <= tage <= 100 else jahr if 340 <= tage <= 380 else None
        if ziel is None:
            continue
        alt = ziel.get(z["end"])
        gemeldet = z.get("filed", "")
        if alt is None:
            ziel[z["end"]] = [float(z["val"]), gemeldet, z["start"], gemeldet]
        else:
            # Wert aus dem jüngsten Bericht (Korrekturen, Splits), Datum der ersten Meldung (was damals bekannt war)
            if gemeldet > alt[3]:
                alt[0], alt[3] = float(z["val"]), gemeldet
            alt[1] = min(alt[1], gemeldet)
    q4 = {}
    for ende, (wert, gemeldet, start, _) in jahr.items():
        if ende in quartal:
            continue
        drin = [v for e, v in quartal.items() if start <= v[2] and e < ende]
        if len(drin) == 3:
            q4[ende] = [wert - sum(v[0] for v in drin), gemeldet, None, gemeldet]
    return {e: (v[0], v[1]) for e, v in {**quartal, **q4}.items()}


def sec_quartale(facts, max_quartale=48):
    """Quartalszahlen aus SEC companyfacts: Umsatz, Gewinn je Aktie (verwässert), operatives Ergebnis.
    Liefert [{ende, umsatz, eps, op, gemeldet}] alt -> neu, mit Vorjahresvergleich."""
    f = ((facts or {}).get("facts") or {}).get("us-gaap") or {}
    umsatz = {}
    for k in SEC_UMSATZ:
        for e, v in _sec_reihe(f, k, "USD").items():
            umsatz.setdefault(e, v)
    eps = _sec_reihe(f, "EarningsPerShareDiluted", "USD/shares") or _sec_reihe(f, "EarningsPerShareBasic", "USD/shares")
    op = _sec_reihe(f, "OperatingIncomeLoss", "USD")
    out = []
    for ende in sorted(set(umsatz) | set(eps)):
        u, e, o = umsatz.get(ende), eps.get(ende), op.get(ende)
        gem = min(x[1] for x in (u, e) if x)
        out.append({"ende": ende, "umsatz": u[0] if u else None, "eps": round(e[0], 3) if e else None,
                    "op": o[0] if o else None, "gemeldet": gem})
    # Vorjahresquartal: Ende 350-380 Tage früher
    return _vorjahr(out)[-max_quartale:]


def sec_aus_kompakt(zeilen):
    """Zwischenspeicher [ende, umsatz Mio., eps, op Mio., gemeldet] wieder in die Form von sec_quartale bringen."""
    out = [{"ende": z[0], "umsatz": None if z[1] is None else z[1] * 1e6, "eps": z[2],
            "op": None if z[3] is None else z[3] * 1e6, "gemeldet": z[4]} for z in zeilen]
    return _vorjahr(out)


def _vorjahr(out):
    nach_datum = [(pd.Timestamp(x["ende"]), x) for x in out]
    for d, x in nach_datum:
        vj = next((y for dd, y in nach_datum if 350 <= (d - dd).days <= 380), None)
        if vj:
            x["umsatz_yoy"] = round((x["umsatz"] / vj["umsatz"] - 1) * 100, 1) if x["umsatz"] and vj["umsatz"] and vj["umsatz"] > 0 else None
            x["eps_yoy"] = round((x["eps"] / vj["eps"] - 1) * 100, 1) if x["eps"] is not None and vj["eps"] and vj["eps"] > 0 else None
            if x["op"] is not None and vj["op"] is not None and x["umsatz"] and vj["umsatz"]:
                x["marge_diff"] = round((x["op"] / x["umsatz"] - vj["op"] / vj["umsatz"]) * 100, 2)
    return out


def _splits(hist):
    if hist is None or "Stock Splits" not in hist:
        return pd.Series(dtype=float)
    s = tages_reihe(hist["Stock Splits"])
    return s[s > 0]


def _split_faktor_nach(splits, datum):
    """Produkt aller Splits nach einem Datum (z. B. 10 bei einem 10:1-Split)."""
    f = 1.0
    for d, v in splits.items():
        if d > pd.Timestamp(datum) and v > 0:
            f *= v
    return f


def gewinnlinie(jahre, hist, info, sec_punkte=None):
    """Kurs gegen „Gewinn je Aktie × eigenes Median-KGV“.
    Quelle: SEC (US-Werte, oft 15 Jahre und mehr), sonst die Jahreszahlen von Yahoo (ca. 4 Jahre).
    Liefert Punkte, das Median-KGV und den Abstand des Kurses zur Linie heute."""
    if hist is None or hist.empty:
        return None
    if (info.get("financialCurrency") or info.get("currency")) != info.get("currency"):
        return None  # z. B. ADRs: Bilanz in einer anderen Währung als der Kurs
    close = tages_reihe(hist["Close"])
    splits = _splits(hist)
    punkte, quelle = [], None
    if sec_punkte and len(sec_punkte) >= 5:
        quelle = "SEC"
        for p in sec_punkte:
            punkte.append({"datum": p["ende"], "eps": p["eps"] / _split_faktor_nach(splits, p["gemeldet"] or p["ende"]), "art": "jahr"})
    else:
        quelle = "Yahoo"
        # Fehlt der Gewinn je Aktie (z. B. SAP), dann Nettogewinn ÷ Aktienanzahl
        roh = [e if e.get("eps") is not None else {**e, "eps": e["nettogewinn"] / e["aktien"]}
               for e in jahre if e.get("stichtag") and (e.get("eps") is not None or (e.get("nettogewinn") is not None and e.get("aktien")))]
        # Yahoo rechnet ältere Jahre nicht immer auf spätere Splits um. Erkennbar an der Aktienzahl,
        # die sich aus Gewinn ÷ EPS ergibt: springt sie um den Splitfaktor, wird umgerechnet.
        letzte = next((e for e in reversed(roh) if e.get("nettogewinn") and e["eps"]), None)
        n_letzt = letzte["nettogewinn"] / letzte["eps"] if letzte else None
        for e in roh:
            eps = e["eps"]
            f = _split_faktor_nach(splits, e["stichtag"])
            if f > 1 and n_letzt and e.get("nettogewinn") and eps:
                n = e["nettogewinn"] / eps
                if n > 0 and n_letzt > 0 and 0.7 * f <= n_letzt / n <= 1.4 * f:
                    eps = eps / f
            punkte.append({"datum": e["stichtag"], "eps": eps, "art": "jahr"})
    if len(punkte) < 2:
        return None
    kgvs = []
    for p in punkte:
        k = _kurs_am(close, p["datum"])
        if k and p["eps"] > 0 and 0 < k / p["eps"] < 300:
            kgvs.append(k / p["eps"])
    letzter = close.index[-1]
    ttm = _zahl(info.get("trailingEps"))
    if ttm is not None and pd.Timestamp(punkte[-1]["datum"]) < letzter - pd.Timedelta(days=60) and abs(ttm - punkte[-1]["eps"]) > abs(ttm) * 0.01:
        punkte.append({"datum": letzter.strftime("%Y-%m-%d"), "eps": ttm, "art": "ttm"})
    fwd = _zahl(info.get("forwardEps"))
    if fwd is not None:
        punkte.append({"datum": (letzter + pd.Timedelta(days=365)).strftime("%Y-%m-%d"), "eps": fwd, "art": "erwartet"})
    m = _median(kgvs) if len(kgvs) >= 3 else None
    out = {"punkte": punkte, "quelle": quelle, "kgv_median": m, "kgv_anzahl": len(kgvs),
           "von": punkte[0]["datum"][:4], "bis": next((p["datum"][:4] for p in reversed(punkte) if p["art"] == "jahr"), None)}
    aktuell = next((p for p in reversed(punkte) if p["art"] in ("ttm", "jahr")), None)
    if m and aktuell and aktuell["eps"] > 0:
        linie = aktuell["eps"] * m
        out |= {"linie_heute": linie, "kurs": float(close.iloc[-1]), "abstand": (float(close.iloc[-1]) / linie - 1) * 100}
    return out


# ---------------------------------------------------------------- Piotroski F-Score

def piotroski(jahre, sektor=None):
    """Neun Ja/Nein-Prüfungen aus den letzten zwei Geschäftsjahren (Joseph Piotroski, 2000).
    Je erfüllter Prüfung ein Punkt. Prüfungen ohne Daten zählen nicht mit (n sagt, wie viele möglich waren)."""
    j = [e for e in jahre if e.get("summe_aktiva")]
    if len(j) < 2:
        return None
    a, b = j[-2], j[-1]
    checks = []

    def add(frage, ok, wert):
        checks.append({"frage": frage, "ok": ok, "wert": wert})

    roa = lambda e: e["nettogewinn"] / e["summe_aktiva"] if e.get("nettogewinn") is not None else None
    ra, rb = roa(a), roa(b)
    if b.get("nettogewinn") is not None:
        add("Gewinn positiv", b["nettogewinn"] > 0, f"Nettogewinn GJ {b['jahr']}: {'positiv' if b['nettogewinn'] > 0 else 'negativ'}")
    if b.get("ocf") is not None:
        add("Operativer Cashflow positiv", b["ocf"] > 0, f"GJ {b['jahr']}: {'positiv' if b['ocf'] > 0 else 'negativ'}")
    if ra is not None and rb is not None:
        add("Gesamtkapitalrendite gestiegen", rb > ra, f"{_pct(ra * 100, 1, False)} → {_pct(rb * 100, 1, False)}")
    if b.get("ocf") is not None and b.get("nettogewinn") is not None:
        add("Cashflow über dem Gewinn", b["ocf"] > b["nettogewinn"], "operativer Cashflow " + ("über" if b["ocf"] > b["nettogewinn"] else "unter") + " dem Nettogewinn")
    lt = lambda e: (e.get("langfr_schulden") or 0) / e["summe_aktiva"]
    if a.get("langfr_schulden") is not None or b.get("langfr_schulden") is not None:
        add("Langfristige Schulden gesunken (im Verhältnis zur Bilanz)", lt(b) <= lt(a), f"{_pct(lt(a) * 100, 1, False)} → {_pct(lt(b) * 100, 1, False)} der Bilanzsumme")
    cr = lambda e: e["umlaufvermoegen"] / e["kurzfr_verbindl"] if e.get("umlaufvermoegen") and e.get("kurzfr_verbindl") else None
    if cr(a) is not None and cr(b) is not None:
        add("Liquidität verbessert (Current Ratio)", cr(b) > cr(a), f"{_de(cr(a), 2)} → {_de(cr(b), 2)}")
    if a.get("aktien") and b.get("aktien"):
        d = (b["aktien"] / a["aktien"] - 1) * 100
        add("Keine neuen Aktien ausgegeben", d <= 0.5, f"Aktienanzahl {_pct(d)}")
    if a.get("bruttomarge") is not None and b.get("bruttomarge") is not None:
        add("Bruttomarge gestiegen", b["bruttomarge"] > a["bruttomarge"], f"{_pct(a['bruttomarge'] * 100, 1, False)} → {_pct(b['bruttomarge'] * 100, 1, False)}")
    if a.get("umsatz") and b.get("umsatz"):
        ua, ub = a["umsatz"] / a["summe_aktiva"], b["umsatz"] / b["summe_aktiva"]
        add("Kapitalumschlag gestiegen (Umsatz ÷ Bilanzsumme)", ub > ua, f"{_de(ua, 2)} → {_de(ub, 2)}")
    if len(checks) < 6:
        return None
    return {"score": sum(1 for c in checks if c["ok"]), "n": len(checks), "jahre": f"GJ {a['jahr']} → {b['jahr']}", "checks": checks}


# ---------------------------------------------------------------- Dividenden

def dividenden(hist, jahre, info):
    """Dividende je Aktie pro Kalenderjahr (Yahoo rechnet auf Splits um), Wachstum, Jahre ohne Kürzung.
    Ausschüttungsquote aus dem Cashflow: gezahlte Dividenden ÷ Nettogewinn des Geschäftsjahres."""
    if hist is None or "Dividends" not in hist:
        return {"zahlt": False}
    d = tages_reihe(hist["Dividends"])
    d = d[d > 0]
    if d.empty:
        return {"zahlt": False}
    heute = pd.Timestamp.now().normalize()
    pro_jahr = d.groupby(d.index.year).sum()
    voll = pro_jahr[pro_jahr.index < heute.year]
    quoten = {e["jahr"]: abs(e["dividenden"]) / e["nettogewinn"] for e in jahre
              if e.get("dividenden") and e.get("nettogewinn") and e["nettogewinn"] > 0}
    liste = [{"jahr": int(y), "dps": float(v), "quote": quoten.get(int(y))} for y, v in pro_jahr.items() if y >= heute.year - 15]
    if liste and liste[-1]["jahr"] == heute.year:
        liste[-1]["laufend"] = True
    out = {"zahlt": True, "jahre": liste, "waehrung": info.get("currency"),
           "letzte": {"datum": d.index[-1].strftime("%Y-%m-%d"), "betrag": float(d.iloc[-1])},
           "zahlungen_jahr": int((d.index >= heute - pd.Timedelta(days=365)).sum()),
           "rendite": _zahl(info.get("dividendYield"))}
    # Zahlt das Unternehmen noch? Letzte Zahlung länger als 15 Monate her: eingestellt
    if d.index[-1] < heute - pd.Timedelta(days=460):
        out["eingestellt"] = True
    if len(voll):
        last = int(voll.index[-1])
        out["cagr5"] = _cagr(voll.get(last - 5), voll.get(last), 5) if last - 5 in voll.index else None
        out["cagr10"] = _cagr(voll.get(last - 10), voll.get(last), 10) if last - 10 in voll.index else None
        # Jahre in Folge mit Zahlung und ohne Kürzung (2 % Toleranz für Rundung und Wechselkurse).
        # Eine Sonderdividende (Jahr über 15 % höher als davor) zählt nicht als Maßstab für das Folgejahr.
        jahre_v, w = list(voll.index), [float(x) for x in voll.values]
        mit = 1
        while mit < len(jahre_v) and jahre_v[-mit] - jahre_v[-mit - 1] == 1:
            mit += 1
        ohne = 0
        for i in range(len(w) - 1, len(w) - mit, -1):
            vorher = w[i - 1]
            if i >= 2 and w[i - 1] > w[i - 2] * 1.15 and len(w) - mit < i - 2:
                vorher = min(vorher, w[i - 2])
            if w[i] >= vorher * 0.98:
                ohne += 1
            else:
                break
        out["jahre_ohne_kuerzung"] = ohne
        out["jahre_mit_zahlung"] = mit
        q = [x["quote"] for x in liste if x.get("quote") is not None]
        out["quote_letzte"] = q[-1] if q else None
    return out


# ---------------------------------------------------------------- Vergleich mit einem Index

BENCHMARKS = {
    "^SP500TR": "S&P 500 inkl. Dividenden",
    "EUNL.DE": "MSCI World (iShares-ETF, Dividenden reinvestiert, in Euro)",
}


def benchmark_fuer(symbol, waehrung):
    """US-Dollar-Werte gegen den S&P 500, alles andere gegen den MSCI World. Nie gegen sich selbst."""
    b = "^SP500TR" if waehrung == "USD" else "EUNL.DE"
    if symbol.upper() == b:
        b = "^SP500TR" if b == "EUNL.DE" else "EUNL.DE"
    return b


def index_vergleich(tr, bench, bench_symbol):
    """Wertentwicklung inkl. Dividenden gegen den Index: Zeiträume, Kalenderjahre, Verlauf (5 Jahre, wöchentlich)
    und größter Rückgang. Beide Reihen in ihrer eigenen Währung."""
    if bench is None or bench.empty or tr is None or len(tr) < 30:
        return None
    a = tages_reihe(tr)
    b = tages_reihe(bench).reindex(a.index, method="ffill")
    df = pd.DataFrame({"a": a, "b": b}).dropna()
    if len(df) < 30:
        return None
    letzt = df.index[-1]
    zr = []
    for label, tage in (("1 Jahr", 365), ("3 Jahre", 3 * 365), ("5 Jahre", 5 * 365), ("10 Jahre", 10 * 365)):
        vor = df[df.index <= letzt - pd.Timedelta(days=tage)]
        if len(vor) and (df.index[0] <= letzt - pd.Timedelta(days=tage - 7)):
            s = vor.iloc[-1]
            ra, rb = (df["a"].iloc[-1] / s["a"] - 1) * 100, (df["b"].iloc[-1] / s["b"] - 1) * 100
            j = tage / 365
            zr.append({"label": label, "aktie": ra, "index": rb,
                       "aktie_pa": _cagr(1, 1 + ra / 100, j) if j > 1 else None, "index_pa": _cagr(1, 1 + rb / 100, j) if j > 1 else None})
    jahre = []
    ende = df.groupby(df.index.year).last()
    for y in ende.index[-11:]:
        if y - 1 in ende.index:
            jahre.append({"jahr": int(y), "aktie": (ende.loc[y, "a"] / ende.loc[y - 1, "a"] - 1) * 100,
                          "index": (ende.loc[y, "b"] / ende.loc[y - 1, "b"] - 1) * 100, "laufend": bool(y == letzt.year)})
    f5 = df[df.index >= letzt - pd.Timedelta(days=5 * 365)]
    w = f5.resample("W-FRI").last().dropna()
    if len(w) and w.index[-1] < letzt:
        w = pd.concat([w, f5.iloc[[-1]]])
    reihe = [[d.strftime("%Y-%m-%d"), round(float(r["a"] / w["a"].iloc[0] * 100), 2), round(float(r["b"] / w["b"].iloc[0] * 100), 2),
              round(float((r["a"] / f5["a"][:d].max() - 1) * 100), 2), round(float((r["b"] / f5["b"][:d].max() - 1) * 100), 2)]
             for d, r in w.iterrows()]
    mdd = lambda s: float((s / s.cummax() - 1).min() * 100)
    return {"symbol": bench_symbol, "name": BENCHMARKS.get(bench_symbol, bench_symbol), "zeitraeume": zr, "jahre": jahre,
            "reihe": reihe, "max_rueckgang_5j": {"aktie": mdd(f5["a"]), "index": mdd(f5["b"])}}


# ---------------------------------------------------------------- Rückblick: Was brachten die eigenen Kaufstufen?

HORIZONTE = [("1M", 21), ("3M", 63), ("6M", 126), ("12M", 252)]


# Angepasste Kaufstufen (nur als Vergleich im Rückblick): Stufe k gilt ab einem Rückgang, der bei diesem Wert nur an
# ANTEIL_TAGE[k] % der Handelstage der letzten 10 Jahre erreicht wurde (mindestens 60 % der festen Schwelle).
# In einer Stichprobe von 70 Index-Aktien (20 Jahre) schnitt das bei jeder Stufe schlechter ab als feste Stufen,
# deshalb bleiben die festen Grenzen die Regel.
ANTEIL_TAGE = (40, 20, 10, 5, 2.5)
FENSTER_ANGEPASST = 2520


def rueckgang_reihe(s, typ):
    """Rückgang in % vom Allzeithoch (ETFs) bzw. vom 52-Wochen-Hoch (Aktien), täglich."""
    hoch = s.cummax() if typ == "etf" else s.rolling(252, min_periods=200).max()
    return (1 - s / hoch) * 100


def stufen_schwellen(dd, stufen, modus="fest"):
    """Schwellen je Tag und Stufe (DataFrame). Angepasst: nur aus der Vergangenheit bis zum Vortag, kein Blick voraus."""
    fest = [st["ab_prozent"] for st in stufen]
    df = pd.DataFrame({k: float(sw) for k, sw in enumerate(fest)}, index=dd.index)
    if modus != "angepasst" or len(fest) > len(ANTEIL_TAGE):
        return df
    for k, sw in enumerate(fest):
        q = dd.rolling(FENSTER_ANGEPASST, min_periods=750).quantile(1 - ANTEIL_TAGE[k] / 100).shift(1)
        df[k] = q.clip(lower=sw * 0.6).fillna(sw)
    return df.cummax(axis=1)


def signal_rueckblick(close, tr, bench, typ, stufen, jahre_max=20, modus="fest", ampel_rot=None):
    """Wendet die Kaufstufen-Regel rückwirkend auf die Kursgeschichte an und prüft, was danach passiert ist.

    Signal = erster Tag, an dem der Rückgang eine Stufe erreicht (Aktien vom 52-Wochen-Hoch, ETFs vom Allzeithoch,
    gerechnet mit Kursen inkl. Dividenden). Dieselbe Stufe meldet sich erst wieder, wenn sich der Kurs bis auf
    die halbe Schwelle erholt hat; so zählt jeder Rückgang je Stufe nur einmal. Danach: Rendite nach 1, 3, 6 und
    12 Monaten, verglichen mit dem Index im selben Zeitraum und mit dem Durchschnitt aller Tage.
    modus „angepasst“: Schwellen aus der eigenen Schwankung (siehe stufen_schwellen).
    ampel_rot: optional Funktion datum -> True/False/None (rote Ampel nach damals bekannten Zahlen). Signale an Tagen
    mit roter Ampel werden markiert und in der Auswertung „mit Ampel“ weggelassen."""
    s = tages_reihe(tr)
    c = tages_reihe(close).reindex(s.index, method="ffill")
    if len(s) < 300:
        return None
    dd = rueckgang_reihe(s, typ)
    sw_df = stufen_schwellen(dd, stufen, modus if typ != "etf" else "fest")
    start = s.index[-1] - pd.Timedelta(days=int(jahre_max * 365.25))
    b = tages_reihe(bench).reindex(s.index, method="ffill") if bench is not None and not bench.empty else None
    werte, idx = s.values, s.index
    ddv, swv = dd.values, sw_df.values
    n = len(s)
    anz = len(stufen)
    scharf = [True] * anz
    signale = []
    erster = idx.searchsorted(start)
    for i in range(n):
        x = ddv[i]
        if math.isnan(x):
            continue
        for k in range(anz):
            sw = swv[i][k]
            if x < sw / 2:
                scharf[k] = True
            elif x >= sw and scharf[k]:
                scharf[k] = False
                if i < erster:
                    continue
                e = {"datum": idx[i].strftime("%Y-%m-%d"), "stufe": k + 1, "rueckgang": round(float(x), 1), "kurs": round(float(c.iloc[i]), 4)}
                if modus == "angepasst":
                    e["schwelle"] = round(float(sw), 1)
                if ampel_rot is not None:
                    rot = ampel_rot(idx[i])
                    if rot is not None:
                        e["ampel_rot"] = bool(rot)
                for name, h in HORIZONTE:
                    if i + h < n:
                        e[name] = round((werte[i + h] / werte[i] - 1) * 100, 2)
                        if b is not None and not math.isnan(b.iloc[i]) and not math.isnan(b.iloc[i + h]):
                            e[name + "_idx"] = round((b.iloc[i + h] / b.iloc[i] - 1) * 100, 2)
                if i + HORIZONTE[-1][1] >= n:
                    e["bis_heute"] = round((werte[-1] / werte[i] - 1) * 100, 2)
                    e["tage"] = int(n - 1 - i)
                signale.append(e)
    # Vergleichswert: Durchschnitt aller Tage im selben Zeitraum
    basis = {}
    for name, h in HORIZONTE:
        fw = (s.shift(-h) / s - 1).iloc[erster:].dropna() * 100
        if len(fw):
            basis[name] = {"mittel": round(float(fw.mean()), 2), "im_plus": round(float((fw > 0).mean() * 100), 1)}

    def zeile_fuer(sig, k):
        zeile = {"stufe": k + 1, "ab_prozent": stufen[k]["ab_prozent"], "anzahl": len(sig)}
        for name, _ in HORIZONTE:
            r = [e[name] for e in sig if name in e]
            if r:
                zeile[name] = {"n": len(r), "mittel": round(sum(r) / len(r), 2), "median": round(_median(r), 2),
                               "im_plus": round(sum(1 for v in r if v > 0) / len(r) * 100, 1)}
                ri = [e[name] - e[name + "_idx"] for e in sig if name in e and name + "_idx" in e]
                if ri:
                    zeile[name]["vs_index"] = round(sum(ri) / len(ri), 2)
                    zeile[name]["besser_als_index"] = round(sum(1 for v in ri if v > 0) / len(ri) * 100, 1)
                if name in basis:
                    zeile[name]["vs_durchschnitt"] = round(zeile[name]["mittel"] - basis[name]["mittel"], 2)
                    zeile[name]["besser_als_schnitt"] = round(sum(1 for v in r if v > basis[name]["mittel"]) / len(r) * 100, 1)
        return zeile

    auswertung = [zeile_fuer([e for e in signale if e["stufe"] == k + 1], k) for k in range(anz)]
    out = {"basis": "Allzeithoch" if typ == "etf" else "52-Wochen-Hoch", "modus": modus if typ != "etf" else "fest",
           "von": idx[erster].strftime("%Y-%m-%d"), "signale": signale[-60:], "anzahl_gesamt": len(signale),
           "auswertung": auswertung, "durchschnitt": basis, "kompakt": kompakt(signale, basis, anz)}
    if any("ampel_rot" in e for e in signale):
        # Gleicher Zeitraum (nur Signale, zu denen damals Quartalszahlen bekannt waren): alle gegen ohne rote Ampel
        zeitraum = [e for e in signale if "ampel_rot" in e]
        ohne_rot = [e for e in zeitraum if not e["ampel_rot"]]
        out["auswertung_ampel_alle"] = [zeile_fuer([e for e in zeitraum if e["stufe"] == k + 1], k) for k in range(anz)]
        out["auswertung_ampel"] = [zeile_fuer([e for e in ohne_rot if e["stufe"] == k + 1], k) for k in range(anz)]
        out["ampel_von"] = next((e["datum"] for e in signale if "ampel_rot" in e), None)
        out["kompakt_ampel"] = kompakt([e for e in signale if "ampel_rot" in e and not e["ampel_rot"]], basis, anz)
        out["kompakt_ampel_alle"] = kompakt([e for e in signale if "ampel_rot" in e], basis, anz)
    return out


def kompakt(signale, basis, anz):
    """Je Stufe und Horizont die Einzelergebnisse ggü. Ø aller Tage und ggü. Index (Pp., 1 Nachkommastelle),
    damit sich Werte über viele Aktien mit Median zusammenfassen lassen."""
    out = {}
    for k in range(anz):
        sig = [e for e in signale if e["stufe"] == k + 1]
        for name in ("6M", "12M"):
            if name not in basis:
                continue
            r = [round(e[name] - basis[name]["mittel"], 1) for e in sig if name in e]
            ri = [round(e[name] - e[name + "_idx"], 1) for e in sig if name in e and name + "_idx" in e]
            if r:
                out[f"{k + 1}_{name}"] = [r, ri]
    return out


# ---------------------------------------------------------------- Prüfprofil: sechs Bereiche mit je bis zu sechs Ja/Nein-Prüfungen

def pruefprofil(f, info, dividende=None, fscore=None, linie=None, insider=None):
    """Sechs Bereiche, je bis zu sechs Ja/Nein-Prüfungen mit festen Grenzen. Jede Prüfung nennt die Zahl.
    Fehlen Daten, entfällt die Prüfung (n zählt nur die möglichen)."""
    jahre = f.get("jahre") or []
    finanz = f.get("sektor") == "Financial Services"
    bereiche = []

    def bereich(bid, name, checks):
        checks = [c for c in checks if c is not None]
        bereiche.append({"id": bid, "name": name, "ok": sum(1 for c in checks if c["ok"]), "n": len(checks), "checks": checks})

    def c(frage, ok, wert):
        return {"frage": frage, "ok": bool(ok), "wert": wert}

    a, b = (jahre[0], jahre[-1]) if len(jahre) >= 2 else (None, jahre[-1] if jahre else None)
    vj = jahre[-2] if len(jahre) >= 2 else None
    n = (b["jahr"] - a["jahr"]) if a and b else 0
    zr = f"{a['jahr']}–{b['jahr']}" if a and b else ""

    # Wachstum
    gu = _cagr(a["umsatz"], b["umsatz"], n) if a and b else None
    ge = _cagr(a["eps"], b["eps"], n) if a and b else None
    q = [x for x in (f.get("quartale") or []) if x.get("umsatz_yoy") is not None]
    te, fe = _zahl(info.get("trailingEps")), _zahl(info.get("forwardEps"))
    bereich("wachstum", "Wachstum", [
        c("Umsatz wächst über 5 % pro Jahr", gu > 5, f"{_pct(gu)} pro Jahr ({zr})") if gu is not None else None,
        c("Umsatz im letzten Geschäftsjahr gestiegen", b["umsatz"] > vj["umsatz"], f"GJ {b['jahr']}: {_pct((b['umsatz'] / vj['umsatz'] - 1) * 100)}") if vj and b and vj.get("umsatz") and b.get("umsatz") else None,
        c("Gewinn je Aktie wächst über 5 % pro Jahr", ge > 5, f"{_pct(ge)} pro Jahr ({zr})") if ge is not None else None,
        c("Gewinn je Aktie im letzten Geschäftsjahr gestiegen", b["eps"] > vj["eps"], f"{_de(vj['eps'], 2)} → {_de(b['eps'], 2)}") if vj and b and vj.get("eps") is not None and b.get("eps") is not None else None,
        c("Letztes Quartal: Umsatz über Vorjahresquartal", q[-1]["umsatz_yoy"] > 0, _pct(q[-1]["umsatz_yoy"]) + " ggü. Vorjahr") if q else None,
        c("Analysten erwarten mehr Gewinn je Aktie", fe > te, f"erwartet {_de(fe, 2)} vs. letzte 12 Monate {_de(te, 2)}") if te is not None and fe is not None and te > 0 else None,
    ])

    # Rentabilität
    om, nm = f.get("operative_marge"), f.get("nettomarge")
    kr = f.get("eigenkapitalrendite") if finanz else f.get("roic")
    fcf = b.get("fcf") if b and not finanz else None
    bereich("rentabilitaet", "Rentabilität", [
        c("Operative Marge über 15 %", om > 0.15, _pct(om * 100, 1, False)) if om is not None and not finanz else None,
        c("Nettomarge über 10 %", nm > 0.10, _pct(nm * 100, 1, False)) if nm is not None else None,
        c(("Eigenkapitalrendite" if finanz else "ROIC") + " über 12 %", kr > 0.12, _pct(kr * 100, 1, False)) if kr is not None else None,
        c("Free Cashflow positiv", fcf > 0, f"GJ {b['jahr']}: {'positiv' if fcf > 0 else 'negativ'}") if fcf is not None else None,
        c("Mindestens 80 % des Gewinns kommen als Cash an", fcf / b["nettogewinn"] >= 0.8, f"FCF = {_de(fcf / b['nettogewinn'] * 100, 0)} % des Nettogewinns")
        if fcf is not None and b.get("nettogewinn") and b["nettogewinn"] > 0 else None,
        c("Operative Marge gestiegen", b["operative_marge"] > a["operative_marge"], f"{_pct(a['operative_marge'] * 100, 1, False)} → {_pct(b['operative_marge'] * 100, 1, False)} ({zr})")
        if a and b and a.get("operative_marge") is not None and b.get("operative_marge") is not None else None,
    ])

    # Bilanz
    net = (f["schulden"] - f["cash"]) if f.get("schulden") is not None and f.get("cash") is not None else None
    lev = net / f["ebitda"] if net is not None and f.get("ebitda") and f["ebitda"] > 0 else None
    zins = (b["ebit"] / abs(b["zinsaufwand"])) if b and b.get("ebit") and b.get("zinsaufwand") else None
    sh = _cagr(a["aktien"], b["aktien"], n) if a and b else None
    bereich("bilanz", "Bilanz", [
        c("Nettoschulden unter 2× EBITDA", net <= 0 or (lev is not None and lev < 2), "Nettocash" if net <= 0 else f"{_de(lev, 1)}× EBITDA" if lev is not None else "operatives Ergebnis negativ")
        if net is not None and not finanz else None,
        c("Schulden nicht gestiegen", b["schulden"] <= a["schulden"] * 1.02, f"{_pct((b['schulden'] / a['schulden'] - 1) * 100, 0)} seit {a['jahr']}")
        if a and b and a.get("schulden") and b.get("schulden") is not None and not finanz else None,
        c("Eigenkapital positiv", b["eigenkapital"] > 0, "positiv" if b["eigenkapital"] > 0 else "negativ (Schulden größer als Vermögen)") if b and b.get("eigenkapital") is not None else None,
        c("Zinsen mindestens 5× durch das operative Ergebnis gedeckt", zins >= 5, f"EBIT = {_de(zins, 1)}× Zinsaufwand") if zins is not None and not finanz else None,
        c("Aktienanzahl steigt höchstens 1 % pro Jahr", sh <= 1, f"{_pct(sh)} pro Jahr ({zr})") if sh is not None else None,
        c("Piotroski F-Score mindestens 6", fscore["score"] >= 6, f"{fscore['score']} von {fscore['n']}") if fscore else None,
    ])

    # Bewertung
    v = f.get("bewertung_vergleich") or {}
    mc = _zahl(info.get("marketCap"))
    same = (info.get("financialCurrency") or info.get("currency")) == info.get("currency")
    fy = fcf / mc * 100 if fcf is not None and mc and same else None
    peg = _zahl(info.get("trailingPegRatio") or info.get("pegRatio"))
    fpe = f.get("kgv_erwartet")
    bereich("bewertung", "Bewertung", [
        c("KGV unter dem eigenen Median", v["verhaeltnis_hist"] < 1, f"KGV {_de(v['kgv_jetzt'], 1)}, Median {v['hist_von']}–{v['hist_bis']}: {_de(v['kgv_median_hist'], 1)}") if v.get("verhaeltnis_hist") else None,
        c("Erwartetes KGV unter dem Branchenmedian", v["verhaeltnis_branche"] < 1, f"{_de(fpe, 1)} vs. {_de(v['branche_median'], 1)} ({v['branche']})") if v.get("verhaeltnis_branche") else None,
        c("Kurs unter der Gewinnlinie", linie["abstand"] < 0, f"Kurs {_pct(linie['abstand'], 0)} zur Linie (EPS × Median-KGV {_de(linie['kgv_median'], 1)})") if linie and linie.get("abstand") is not None else None,
        c("Free-Cashflow-Rendite über 4 %", fy > 4, _pct(fy, 1, False)) if fy is not None else None,
        c("Erwartetes KGV unter 25", 0 < fpe < 25, _de(fpe, 1)) if fpe is not None and fpe > 0 else None,
        c("PEG unter 1,5", 0 < peg < 1.5, _de(peg, 2)) if peg is not None and peg > 0 else None,
    ])

    # Dividende
    d = dividende or {}
    if d.get("zahlt") and not d.get("eingestellt"):
        bereich("dividende", "Dividende", [
            c("Zahlt eine Dividende", True, f"letzte Zahlung {d['letzte']['datum']}"),
            c("Dividendenrendite über 2 %", (d.get("rendite") or 0) > 2, _pct(d.get("rendite") or 0, 2, False)) if d.get("rendite") is not None else None,
            c("Seit mindestens 5 Jahren nicht gekürzt", d.get("jahre_ohne_kuerzung", 0) >= 5, f"{d.get('jahre_ohne_kuerzung', 0)} Jahre in Folge ohne Kürzung"),
            c("Dividende wächst über 5 % pro Jahr (5 Jahre)", d["cagr5"] > 5, f"{_pct(d['cagr5'])} pro Jahr") if d.get("cagr5") is not None else None,
            c("Ausschüttungsquote unter 75 %", d["quote_letzte"] < 0.75, f"{_de(d['quote_letzte'] * 100, 0)} % des Nettogewinns") if d.get("quote_letzte") is not None else None,
            c("Seit mindestens 10 Jahren Zahlungen", d.get("jahre_mit_zahlung", 0) >= 10, f"{d.get('jahre_mit_zahlung', 0)} Jahre in Folge"),
        ])
    else:
        bereich("dividende", "Dividende", [c("Zahlt eine Dividende", False, "eingestellt" if d.get("eingestellt") else "keine Dividende")])

    # Eigentümer & Kapital: Was passiert mit dem Anteil der Aktionäre?
    ins = _zahl(info.get("heldPercentInsiders"))
    rk = b.get("rueckkaeufe") if b else None
    sbc = b.get("sbc") if b else None
    jahr_her = (pd.Timestamp.now() - pd.Timedelta(days=365)).strftime("%Y-%m-%d")
    kauf = sum(x.get("wert") or 0 for x in (insider or []) if x["art"] == "kauf" and x["datum"] >= jahr_her)
    verk = sum(x.get("wert") or 0 for x in (insider or []) if x["art"] == "verkauf" and x["datum"] >= jahr_her)
    bereich("eigentuemer", "Eigentümer", [
        c("Insider halten mindestens 1 %", ins >= 0.01, _pct(ins * 100, 1, False)) if ins is not None else None,
        c("Insider haben im letzten Jahr gekauft", kauf > 0, f"Käufe {_de(kauf / 1e6, 1)} Mio. $, Verkäufe {_de(verk / 1e6, 1)} Mio. $") if insider else None,
        c("Aktienanzahl gesunken", sh < 0, f"{_pct(sh)} pro Jahr ({zr})") if sh is not None else None,
        c("Aktienrückkäufe im letzten Geschäftsjahr", abs(rk) > 0, f"{_de(abs(rk) / 1e9, 2)} Mrd.") if rk is not None else None,
        c("Aktienvergütung unter 5 % vom Umsatz", sbc / b["umsatz"] < 0.05, f"{_de(sbc / b['umsatz'] * 100, 1)} % vom Umsatz") if sbc is not None and b.get("umsatz") else None,
        c("Institutionelle Investoren halten über 50 %", _zahl(info.get("heldPercentInstitutions")) > 0.5, _pct(_zahl(info.get("heldPercentInstitutions")) * 100, 0, False)) if _zahl(info.get("heldPercentInstitutions")) is not None else None,
    ])
    return {"bereiche": bereiche}


def kurzwerte(extra):
    """Wenige Zahlen für Übersicht, Screener und Konkurrenzvergleich."""
    if not extra:
        return {}
    out = {}
    fs = extra.get("fscore")
    if fs:
        out |= {"fscore": fs["score"], "fscore_n": fs["n"]}
    pp = extra.get("profil")
    if pp:
        out["profil"] = {b["id"]: [b["ok"], b["n"]] for b in pp["bereiche"]}
    d = extra.get("dividende") or {}
    if d.get("zahlt"):
        out |= {"div_cagr5": d.get("cagr5"), "div_ohne_kuerzung": d.get("jahre_ohne_kuerzung"), "div_quote": d.get("quote_letzte")}
    iv = extra.get("index") or {}
    for z in iv.get("zeitraeume", []):
        k = {"1 Jahr": "1j", "3 Jahre": "3j", "5 Jahre": "5j"}.get(z["label"])
        if k:
            out[f"rel_{k}"] = z["aktie"] - z["index"]
    gl = extra.get("gewinnlinie") or {}
    if gl.get("abstand") is not None:
        out["abstand_linie"] = gl["abstand"]
    return out
