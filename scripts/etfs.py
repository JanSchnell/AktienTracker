"""ETF-Bereich: Kennzahlen und Monatskurse für die ETF-Liste in config/etfs.json.

Gerechnet wird mit Kursen inklusive Ausschüttungen (Gesamtrendite), damit ausschüttende und thesaurierende
ETFs vergleichbar sind. Die laufenden Kosten (TER) stecken schon im Kurs. Alles beschreibt nur die Vergangenheit.
"""
import math

import pandas as pd

from analyse import tages_reihe


def _z(x, d=4):
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) or math.isinf(f) else round(f, d)


def _cagr(close, jahre):
    """Rendite pro Jahr über die letzten n Jahre, None wenn die Historie zu kurz ist."""
    ende = close.index[-1]
    start = ende - pd.DateOffset(years=jahre)
    if close.index[0] > start + pd.Timedelta(days=10):
        return None
    vor = close[close.index <= start]
    basis = float(vor.iloc[-1]) if len(vor) else float(close.iloc[0])
    return (float(close.iloc[-1]) / basis) ** (1 / jahre) - 1


def kennzahlen(close, ab=None):
    close = tages_reihe(close)
    if ab:
        close = close[close.index >= pd.Timestamp(ab)]
    ende = close.index[-1]
    tage = (ende - close.index[0]).days
    ret = close.pct_change().dropna()
    drei = ret[ret.index >= ende - pd.DateOffset(years=3)]
    spitze = close.cummax()
    dd = close / spitze - 1
    tief = dd.idxmin()
    vor_tief = close[:tief]
    hoch_datum = vor_tief.idxmax()
    nachher = close[tief:]
    erholt = nachher[nachher >= float(close[hoch_datum])]
    # Kalenderjahre: nur volle Jahre mit Kurs am Ende des Vorjahres
    jahresende = close.groupby(close.index.year).last()
    jahre = {}
    for j in jahresende.index[1:]:
        if j == ende.year:
            continue
        jahre[str(j)] = _z(jahresende[j] / jahresende[j - 1] - 1)
    vorjahr = jahresende.get(ende.year - 1)
    monate = close.groupby([close.index.year, close.index.month]).last()
    return {
        "kurs": _z(close.iloc[-1], 2), "datum": ende.strftime("%Y-%m-%d"), "start": close.index[0].strftime("%Y-%m-%d"),
        "r1": _cagr(close, 1), "r3": _cagr(close, 3), "r5": _cagr(close, 5), "r10": _cagr(close, 10),
        "r_start": _z((float(close.iloc[-1]) / float(close.iloc[0])) ** (365.25 / tage) - 1) if tage > 365 else None,
        "ytd": _z(close.iloc[-1] / vorjahr - 1) if vorjahr else None,
        "vola3": _z(drei.std() * math.sqrt(252)) if len(drei) > 200 else None,
        "max_verlust": _z(dd.min()), "max_verlust_von": hoch_datum.strftime("%Y-%m-%d"), "max_verlust_bis": tief.strftime("%Y-%m-%d"),
        "erholt": erholt.index[0].strftime("%Y-%m-%d") if len(erholt) else None,
        "vom_hoch": _z(dd.iloc[-1]),
        "jahre": jahre,
        "monate": [[f"{y}-{m:02d}", _z(v, 4)] for (y, m), v in monate.items()],
    }


def erzeugen(liste, lade_reihe):
    """liste: Einträge aus config/etfs.json. lade_reihe(symbol) -> (Kursreihe inkl. Ausschüttungen, inkl_ausschuettung)."""
    out, fehler = [], []
    for e in liste:
        try:
            reihe, inkl = lade_reihe(e["symbol"])
            k = kennzahlen(reihe, e.get("ab"))
            for f in ("r1", "r3", "r5", "r10"):
                k[f] = _z(k[f])
            out.append({**e, **k, "inkl_ausschuettung": bool(inkl)})
            print("ok    ETF", e["symbol"])
        except Exception as ex:
            fehler.append({"symbol": e["symbol"], "fehler": str(ex)[:200]})
            print("FEHLER ETF", e["symbol"], str(ex)[:200])
    return out, fehler
