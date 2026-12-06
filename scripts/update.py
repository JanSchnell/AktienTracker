"""Holt Kurse, Kennzahlen, Insider-Trades und 13F-Filings und schreibt sie als JSON nach docs/data/.

Aufruf:  python scripts/update.py
Umgebungsvariablen (optional):
  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID  -> Benachrichtigungen per Telegram
  SEC_USER_AGENT                        -> Kontaktangabe für SEC-Abfragen, z. B. "AktienTracker max@example.com"
"""
import bisect
import html
import json
import math
import os
import re
import sys
import time
import traceback
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import requests
import yfinance as yf

import analyse
import backtest
import etfs
import uebersetzen

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config"
OUT = ROOT / "docs" / "data"
STATE_FILE = ROOT / "state" / "state.json"
# Median des erwarteten KGV je Sektor, aus dem vorigen Lauf (Watchlist + Entdecken)
BRANCHEN_KGV = {}

_SEC_RAW = os.environ.get("SEC_USER_AGENT") or ""
# Zeilenumbrüche/Tabs aus dem Secret entfernen, sonst lehnt requests den Header ab
SEC_UA = " ".join(_SEC_RAW.split()) or "AktienTracker research-tool admin@aktientracker.invalid"
TG_TOKEN = (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
TG_CHAT = (os.environ.get("TELEGRAM_CHAT_ID") or "").strip()
CONGRESS_API = "https://www.bargo.ai/free-apis/congress/v1"


def load_json(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def save_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=str), encoding="utf-8")


def clean(x):
    """NaN/inf -> None, numpy -> python."""
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return x
    return None if math.isnan(f) or math.isinf(f) else f


def fmt_pct(v):
    return "–" if v is None else f"{v:+.1f} %"


def load_profiles():
    """Unternehmensprofile aus config/profiles/*.json zu {symbol: profil} zusammenführen."""
    out = {}
    for p in sorted((CONFIG / "profiles").glob("*.json")):
        try:
            out.update({k: v for k, v in load_json(p, {}).items() if not k.startswith("_")})
        except Exception as e:
            print("Profil-Datei fehlerhaft:", p.name, e)
    for sym, ceo in (load_json(CONFIG / "ceos.json", {}) or {}).items():
        if sym in out:
            out[sym]["ceo_bio"] = ceo
    return out


def komma(text):
    """Zahlen in fertigen Texten deutsch schreiben (16.1 -> 16,1) und „-0,0“ ohne Vorzeichen."""
    text = re.sub(r"(?<=\d)\.(?=\d)", ",", text)
    return re.sub(r"(?<![\d,])[+-](0(?:,0)?)(?![\d,])", r"\1", text)


def safe_name(symbol):
    return re.sub(r"[^A-Za-z0-9_-]", "_", symbol)


def tier_for(drawdown, stufen):
    """Höchste Stufe, deren Schwelle der Rückgang erreicht (Index ab 1, 0 = keine)."""
    tier = 0
    for i, s in enumerate(stufen, start=1):
        if drawdown >= s["ab_prozent"]:
            tier = i
    return tier


def pct(a, b):
    if a is None or b in (None, 0):
        return None
    return (a / b - 1) * 100


def scrub(msg):
    """Geheimnisse (z. B. E-Mail aus SEC_USER_AGENT) aus Fehlermeldungen entfernen – die landen öffentlich."""
    msg = str(msg)
    for s in {_SEC_RAW, SEC_UA, TG_TOKEN, TG_CHAT, *(_SEC_RAW.split())}:
        if s and len(s) > 3:
            msg = msg.replace(s, "***").replace(repr(s)[1:-1], "***")
    return re.sub(r"[\w.+-]+@[\w-]+\.[\w.]+", "***", msg)[:300]


def cagr(first, last, years):
    if first is None or last is None or years <= 0 or first <= 0 or last <= 0:
        return None
    return ((last / first) ** (1 / years) - 1) * 100


def rsi(close, n=14):
    # Mit weniger als n Kursänderungen (z. B. kurz nach einem Börsengang) ist der Wert nicht aussagekräftig
    if close.count() <= n:
        return None
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    down = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    rs = up / down
    v = float((100 - 100 / (1 + rs)).iloc[-1])
    return None if math.isnan(v) else v


# ---------------------------------------------------------------- Telegram

# Ergebnis der letzten Telegram-Abfrage, erscheint auf der Webseite neben „Stand“
TG_STATUS = {"ok": None, "hinweis": ""}


def tg_hinweis(code, beschreibung):
    """Telegram-Fehler in einen verständlichen Hinweis übersetzen."""
    b = (beschreibung or "").lower()
    if code == 401 or code == 404:
        return "Der Bot-Token (Secret TELEGRAM_BOT_TOKEN) ist falsch."
    if "chat not found" in b:
        return "Die Chat-ID (Secret TELEGRAM_CHAT_ID) stimmt nicht, oder du hast dem Bot noch nie geschrieben."
    if "bot can't send messages to the bot" in b:
        return "In TELEGRAM_CHAT_ID steht die Nummer des Bots, nicht deine eigene Chat-ID."
    if "blocked" in b:
        return "Du hast den Bot in Telegram blockiert oder gelöscht."
    if "can't parse entities" in b:
        return "Eine Nachricht hatte ungültige Formatierung."
    return f"Telegram meldet: {code} {scrub(beschreibung)}"


def tg_aufruf(methode, daten):
    """Ruft die Telegram-API auf. Liefert True bei Erfolg und merkt sich sonst den Grund."""
    if not (TG_TOKEN and TG_CHAT):
        fehlt = " und ".join(n for n, v in (("TELEGRAM_BOT_TOKEN", TG_TOKEN), ("TELEGRAM_CHAT_ID", TG_CHAT)) if not v)
        TG_STATUS.update(ok=False, hinweis=f"Telegram ist nicht eingerichtet: {fehlt} fehlt in den Secrets.")
        return False
    try:
        r = requests.post(f"https://api.telegram.org/bot{TG_TOKEN}/{methode}", json=daten, timeout=20)
        try:
            antwort = r.json()
        except ValueError:
            antwort = {}
        if r.ok and antwort.get("ok"):
            TG_STATUS.update(ok=True, hinweis="")
            return True
        TG_STATUS.update(ok=False, hinweis=tg_hinweis(r.status_code, antwort.get("description") or r.reason))
    except Exception as e:
        TG_STATUS.update(ok=False, hinweis="Telegram war nicht erreichbar: " + scrub(e))
    print("Telegram-Fehler:", TG_STATUS["hinweis"])
    return False


def telegram(text):
    """Sendet eine Nachricht, liefert True nur bei Erfolg."""
    ok = tg_aufruf("sendMessage", {"chat_id": TG_CHAT, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True})
    if not ok and not (TG_TOKEN and TG_CHAT):
        print("[telegram aus]", text.replace("\n", " | "))
    return ok


def telegram_pruefen():
    """Prüft bei jedem Lauf ohne Nachricht, ob Token und Chat-ID funktionieren."""
    if TG_STATUS["ok"] is None:
        tg_aufruf("getChat", {"chat_id": TG_CHAT})


# ---------------------------------------------------------------- Kurse & Kennzahlen

def lade_historie(t):
    """Yahoo liefert gelegentlich kurz nichts (Überlastung). Dann zweimal mit Pause erneut versuchen."""
    for versuch in range(3):
        try:
            hist = t.history(period="max", auto_adjust=False)
            if hist is not None and not hist.empty and hist["Close"].notna().any():
                return hist
        except Exception:
            pass
        if versuch < 2:
            time.sleep(4 * (versuch + 1))
    raise RuntimeError("keine Kursdaten (3 Versuche)")


def gesamtrendite_reihe(hist):
    """Schlusskurse inklusive Dividenden (Yahoo „Adj Close“), damit eine Ausschüttung nicht wie ein Kursverlust aussieht.
    Fällt auf die normalen Schlusskurse zurück, wenn die Reihe fehlt oder unplausibel ist."""
    close = hist["Close"].dropna()
    if "Adj Close" not in hist:
        return close, False
    adj = hist["Adj Close"].reindex(close.index)
    if adj.isna().any() or (adj <= 0).any():
        return close, False
    r = adj / close
    # Faktor muss zwischen 0 und 1 liegen und zum heutigen Tag auf 1 zulaufen
    if not (abs(float(r.iloc[-1]) - 1) < 0.01 and float(r.min()) > 0 and float(r.max()) < 1.01):
        return close, False
    return adj, True


def price_block(hist, rules):
    close = hist["Close"].dropna()
    last = float(close.iloc[-1])
    last_date = close.index[-1]
    ath = float(close.max())
    ath_date = close.idxmax()
    year = close[close.index >= last_date - pd.Timedelta(days=365)]
    high52 = float(year.max())
    sma200 = float(close.iloc[-200:].mean()) if len(close) >= 200 else None
    prev = float(close.iloc[-2]) if len(close) > 1 else None

    # Rückgänge und Wertentwicklung inklusive Dividenden
    tr, inkl_div = gesamtrendite_reihe(hist)
    tr_last = float(tr.iloc[-1])
    tr_year = tr[tr.index >= last_date - pd.Timedelta(days=365)]

    def back(days):
        s = tr[tr.index <= last_date - pd.Timedelta(days=days)]
        return float(s.iloc[-1]) if len(s) else None

    ytd = tr[tr.index.year < last_date.year]
    drawdown = (1 - tr_last / float(tr.max())) * 100
    # Kurzfristiger Rückgang: vom höchsten Schlusskurs der letzten N Handelstage
    k = rules.get("kursrutsch") or {}
    n = k.get("handelstage", 10)
    kurz = tr.iloc[-n:]
    # Was ist für diesen Wert ein üblicher kurzer Rückgang? Perzentil der letzten Jahre
    fenster = tr.iloc[-int(252 * k.get("jahre", 2)):]
    dd = (1 - fenster / fenster.rolling(n, min_periods=n).max()).dropna() * 100
    typisch = float(dd.quantile(k.get("perzentil", 95) / 100)) if len(dd) >= 120 else None
    # Überkauft: Abstand zur 200-Tage-Linie im Vergleich zur eigenen Geschichte der letzten Jahre
    u = rules.get("ueberkauft") or {}
    hist_u = close.iloc[-(int(252 * u.get("jahre", 4)) + 200):]
    abst = ((hist_u / hist_u.rolling(200).mean() - 1).dropna() * 100)
    genug = len(abst) >= 250
    return {
        "rsi": rsi(close),
        "kurs": last,
        "datum": last_date.strftime("%Y-%m-%d"),
        "tag_pct": pct(last, prev),
        "ath": ath,
        "ath_datum": ath_date.strftime("%Y-%m-%d"),
        "rueckgang_ath": drawdown,
        "hoch52": high52,
        "rueckgang_52w": (1 - tr_last / float(tr_year.max())) * 100,
        "rueckgang_kurz": (1 - tr_last / float(kurz.max())) * 100,
        "rutsch_typisch": typisch,
        "sma200_p": float(abst.quantile(u.get("perzentil", 90) / 100)) if genug else None,
        "sma200_p_stark": float(abst.quantile(u.get("perzentil_stark", 98) / 100)) if genug else None,
        "inkl_dividenden": inkl_div,
        "kurz_hoch_datum": kurz.idxmax().strftime("%Y-%m-%d"),
        "tief52": float(year.min()),
        "sma200": sma200,
        "abstand_sma200": pct(last, sma200),
        "perf_1w": pct(tr_last, back(7)),
        "perf_1m": pct(tr_last, back(30)),
        "perf_3m": pct(tr_last, back(91)),
        "perf_6m": pct(tr_last, back(182)),
        "perf_1j": pct(tr_last, back(365)),
        "perf_5j": pct(tr_last, back(5 * 365)),
        "perf_ytd": pct(tr_last, float(ytd.iloc[-1])) if len(ytd) else None,
        "tag_tief": clean(hist["Low"].dropna().iloc[-1]) if "Low" in hist else None,
        "tag_hoch": clean(hist["High"].dropna().iloc[-1]) if "High" in hist else None,
    }


def history_series(hist):
    """Tageskurse der letzten 2 Jahre, davor Wochenkurse (hält die Dateien klein)."""
    close = hist["Close"].dropna()
    close.index = close.index.tz_localize(None) if close.index.tz is not None else close.index
    cut = close.index[-1] - pd.Timedelta(days=730)
    older = close[close.index < cut].resample("W-FRI").last().dropna()
    recent = close[close.index >= cut]
    s = pd.concat([older, recent])
    return [[d.strftime("%Y-%m-%d"), round(float(v), 4)] for d, v in s.items()]


def runden_sig(v, stellen=5):
    """Auf signifikante Stellen runden, damit Mini-Verläufe klein bleiben."""
    if v is None or not math.isfinite(v) or v == 0:
        return v
    return round(v, max(0, stellen - 1 - int(math.floor(math.log10(abs(v))))))


def mini_verlauf(hist, tage=65):
    """Letzte Schlusskurse für die kleinen Linien auf der Startseite."""
    close = hist["Close"].dropna().iloc[-tage:]
    return [runden_sig(float(v)) for v in close.values]


MAERKTE = [
    ("^GDAXI", "DAX", "Deutschland, 40 größte Unternehmen"),
    ("^GSPC", "S&P 500", "USA, 500 große Unternehmen"),
    ("EUNL.DE", "MSCI World", "Industrieländer, über ETF in Euro"),
    ("^NDX", "Nasdaq 100", "USA, vor allem Technologie"),
    ("^STOXX50E", "Euro Stoxx 50", "Eurozone, 50 große Unternehmen"),
    ("GC=F", "Gold", "US-Dollar je Feinunze"),
    ("EURUSD=X", "Euro in Dollar", "Wechselkurs EUR/USD"),
]


def maerkte_laden():
    """Kurs, Tagesveränderung und Ein-Jahres-Verlauf der wichtigsten Märkte für die Startseite."""
    out = []
    for sym, name, info in MAERKTE:
        try:
            h = yf.Ticker(sym).history(period="2y", auto_adjust=False)
            c = analyse.tages_reihe(h["Close"])
            if len(c) < 30:
                raise RuntimeError("zu wenige Kurse")
            letzt = float(c.iloc[-1])

            def vor(tage):
                alt = c[c.index <= c.index[-1] - pd.Timedelta(days=tage)]
                return pct(letzt, float(alt.iloc[-1])) if len(alt) else None

            jahr = c[c.index >= c.index[-1] - pd.Timedelta(days=365)]
            ytd = c[c.index < pd.Timestamp(c.index[-1].year, 1, 1)]
            out.append({
                "symbol": sym, "name": name, "info": info, "kurs": runden_sig(letzt, 6), "datum": c.index[-1].strftime("%Y-%m-%d"),
                "tag_pct": pct(letzt, float(c.iloc[-2])), "perf_1m": vor(30), "perf_1j": vor(365),
                "perf_ytd": pct(letzt, float(ytd.iloc[-1])) if len(ytd) else None,
                "verlauf": [[d.strftime("%Y-%m-%d"), runden_sig(float(v))] for d, v in jahr.items()],
            })
            print("ok    Markt", name)
        except Exception as ex:
            print("FEHLER Markt", name, scrub(ex))
    return out


ROWS_INCOME = {
    "umsatz": ["Total Revenue", "Operating Revenue"],
    "bruttogewinn": ["Gross Profit"],
    "operatives_ergebnis": ["Operating Income", "Total Operating Income As Reported"],
    "nettogewinn": ["Net Income", "Net Income Common Stockholders"],
    "eps": ["Diluted EPS", "Basic EPS"],
}


def brutto_marge(bruttogewinn, umsatz):
    """Über 100 % ist unmöglich. Yahoo bucht bei manchen Firmen (z. B. Scout24) negative Herstellungskosten,
    dann ist die Zahl nicht aussagekräftig und wird weggelassen."""
    if not umsatz or umsatz <= 0 or bruttogewinn is None:
        return None
    m = bruttogewinn / umsatz
    return m if m <= 1 else None


def pick_row(df, names):
    for n in names:
        if df is not None and n in df.index:
            return df.loc[n]
    return None


def by_year(df, names):
    """{jahr: wert} aus einer Jahresbilanz-Zeile."""
    row = pick_row(df, names)
    if row is None:
        return {}
    return {c.year: clean(v) for c, v in row.items() if clean(v) is not None}


def annual(t):
    """Jahreszahlen der letzten ~4 Geschäftsjahre (mehr liefert Yahoo kostenlos nicht)."""
    try:
        inc, bs, cf = t.income_stmt, t.balance_sheet, t.cashflow
    except Exception:
        return []
    if inc is None or inc.empty:
        return []
    f = {
        "umsatz": by_year(inc, ROWS_INCOME["umsatz"]),
        "bruttogewinn": by_year(inc, ROWS_INCOME["bruttogewinn"]),
        "operatives_ergebnis": by_year(inc, ROWS_INCOME["operatives_ergebnis"]),
        "nettogewinn": by_year(inc, ROWS_INCOME["nettogewinn"]),
        "eps": by_year(inc, ROWS_INCOME["eps"]),
        "ebitda": by_year(inc, ["EBITDA", "Normalized EBITDA"]),
        "schulden": by_year(bs, ["Total Debt"]),
        "cash": by_year(bs, ["Cash Cash Equivalents And Short Term Investments", "Cash And Cash Equivalents"]),
        "eigenkapital": by_year(bs, ["Stockholders Equity", "Common Stock Equity"]),
        "aktien": by_year(bs, ["Ordinary Shares Number", "Share Issued"]) or by_year(inc, ["Diluted Average Shares"]),
        "ocf": by_year(cf, ["Operating Cash Flow"]),
        "capex": by_year(cf, ["Capital Expenditure"]),
        "fcf": by_year(cf, ["Free Cash Flow"]),
        "rueckkaeufe": by_year(cf, ["Repurchase Of Capital Stock"]),
        "dividenden": by_year(cf, ["Cash Dividends Paid", "Common Stock Dividend Paid"]),
        "sbc": by_year(cf, ["Stock Based Compensation"]),
        "ebit": by_year(inc, ["EBIT", "Operating Income"]),
        "steuerquote": by_year(inc, ["Tax Rate For Calcs"]),
        "investiertes_kapital": by_year(bs, ["Invested Capital"]),
        "summe_aktiva": by_year(bs, ["Total Assets"]),
        "umlaufvermoegen": by_year(bs, ["Current Assets"]),
        "kurzfr_verbindl": by_year(bs, ["Current Liabilities"]),
        "langfr_schulden": by_year(bs, ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"]),
        "zinsaufwand": by_year(inc, ["Interest Expense", "Interest Expense Non Operating"]),
        # für das Geldfluss-Diagramm (Umsatz → Kosten → Gewinn)
        "forschung": by_year(inc, ["Research And Development"]),
        "vertrieb_verwaltung": by_year(inc, ["Selling General And Administration"]),
        "steuern": by_year(inc, ["Tax Provision"]),
    }
    stichtage = {c.year: c.strftime("%Y-%m-%d") for c in inc.columns}
    jahre = sorted({y for v in f.values() for y in v})
    out = []
    for y in jahre:
        e = {"jahr": y, **{k: v.get(y) for k, v in f.items()}}
        if e["umsatz"] is None and e["nettogewinn"] is None:
            continue
        u = e["umsatz"]
        e["bruttomarge"] = brutto_marge(e["bruttogewinn"], u)
        e["operative_marge"] = e["operatives_ergebnis"] / u if u and e["operatives_ergebnis"] is not None else None
        e["nettomarge"] = e["nettogewinn"] / u if u and e["nettogewinn"] is not None else None
        e["capex_quote"] = abs(e["capex"]) / u if u and e["capex"] is not None else None
        e["netto_schulden"] = (e["schulden"] or 0) - (e["cash"] or 0) if e["schulden"] is not None or e["cash"] is not None else None
        e["stichtag"] = stichtage.get(y)
        e["roic"] = roic(e["ebit"], e["steuerquote"], e["investiertes_kapital"])
        out.append(e)
    return out


def roic(ebit, steuer, kapital):
    """Rendite auf das investierte Kapital (Eigen- + Fremdkapital): EBIT nach Steuern ÷ investiertes Kapital.
    Anders als die Eigenkapitalrendite nicht durch Aktienrückkäufe oder Schulden aufgebläht."""
    if ebit is None or not kapital or kapital <= 0:
        return None
    t = steuer if steuer is not None and 0 <= steuer <= 0.5 else 0.21
    return ebit * (1 - t) / kapital


def kgv_historie(jahre, hist, info):
    """KGV zum Ende jedes Geschäftsjahres: Schlusskurs am Stichtag ÷ verwässerter Gewinn je Aktie.
    Nur wenn Kurs und Bilanz dieselbe Währung haben (sonst z. B. ADRs falsch)."""
    if hist is None or hist.empty or (info.get("financialCurrency") or info.get("currency")) != info.get("currency"):
        return []
    close = hist["Close"].dropna()
    idx = close.index.tz_localize(None) if getattr(close.index, "tz", None) is not None else close.index
    close = pd.Series(close.values, index=idx)
    out = []
    for e in jahre:
        if not e.get("stichtag") or not e.get("eps") or e["eps"] <= 0:
            continue
        vor = close[close.index <= pd.Timestamp(e["stichtag"])]
        if vor.empty:
            continue
        k = float(vor.iloc[-1]) / e["eps"]
        if 0 < k < 300:
            out.append({"jahr": e["jahr"], "kgv": k})
    return out


def median(werte):
    w = sorted(werte)
    n = len(w)
    return None if not n else w[n // 2] if n % 2 else (w[n // 2 - 1] + w[n // 2]) / 2


def bewertungs_vergleich(f, info):
    """Ist die Aktie gerade teurer oder günstiger als in ihren letzten Jahren und als die Branche?"""
    out = {}
    hist = (f or {}).get("kgv_historie") or []
    jetzt = clean(info.get("trailingPE"))
    if len(hist) >= 3 and jetzt and jetzt > 0:
        m = median([x["kgv"] for x in hist])
        out |= {"kgv_jetzt": jetzt, "kgv_median_hist": m, "verhaeltnis_hist": jetzt / m,
                "hist_von": hist[0]["jahr"], "hist_bis": hist[-1]["jahr"]}
    fpe, sektor, branche = clean(info.get("forwardPE")), info.get("sector"), info.get("industry")
    # Möglichst eng vergleichen (z. B. „Semiconductors“ statt „Technology“), bei zu wenigen Werten den Sektor
    b, name, ebene = (BRANCHEN_KGV.get("branche") or {}).get(branche), branche, "Branche"
    if not b:
        b, name, ebene = (BRANCHEN_KGV.get("sektor") or {}).get(sektor), sektor, "Sektor"
    if fpe and fpe > 0 and b and b.get("median") and sektor != "Financial Services":
        out |= {"kgv_erwartet": fpe, "branche": name, "branche_ebene": ebene, "branche_median": b["median"], "branche_n": b["n"],
                "verhaeltnis_branche": fpe / b["median"]}
    return out or None


def relativ_punkte(r):
    """Punkte 0-20 für das Verhältnis aktuelle Bewertung ÷ Vergleichswert (unter 1 = günstiger)."""
    return glatt(r, [(0.8, 20), (0.95, 16), (1.1, 11), (1.3, 7), (1.8, 3)])


def pruefung(jahre, info, sektor):
    """Beantwortet die Kennzahlen-Fragen automatisch: Liste aus {frage, antwort, farbe}."""
    out = []

    def add(frage, antwort, farbe):
        out.append({"frage": frage, "antwort": komma(antwort), "farbe": farbe})

    if len(jahre) >= 2:
        a, b = jahre[0], jahre[-1]
        n = b["jahr"] - a["jahr"]
        zr = f"{a['jahr']}–{b['jahr']}"
        g = cagr(a["umsatz"], b["umsatz"], n)
        if g is not None:
            add("Steigt der Umsatz?", f"{g:+.1f} % pro Jahr ({zr})", "gruen" if g >= 8 else "gelb" if g >= 0 else "rot")
        gn = cagr(a["nettogewinn"], b["nettogewinn"], n)
        if g is not None and gn is not None:
            add("Wächst der Gewinn schneller als der Umsatz?",
                f"Gewinn {gn:+.1f} % vs. Umsatz {g:+.1f} % pro Jahr",
                "gruen" if gn > g + 1 else "gelb" if gn >= g - 3 else "rot")
        elif b["nettogewinn"] is not None and b["nettogewinn"] < 0:
            add("Wächst der Gewinn schneller als der Umsatz?", "Unternehmen schreibt aktuell Verluste", "rot")
        if a["operative_marge"] is not None and b["operative_marge"] is not None:
            d = (b["operative_marge"] - a["operative_marge"]) * 100
            add("Verbessern sich die Margen?",
                f"op. Marge {a['operative_marge'] * 100:.1f} % → {b['operative_marge'] * 100:.1f} % ({d:+.1f} Pp.)",
                "gruen" if d >= 2 else "gelb" if d > -2 else "rot")
        if a["schulden"] is not None and b["schulden"] is not None and a["schulden"] > 0:
            d = pct(b["schulden"], a["schulden"])
            add("Steigen die Schulden?", f"{d:+.0f} % seit {a['jahr']}", "gruen" if d <= 0 else "gelb" if d <= 30 else "rot")
        sh = cagr(a["aktien"], b["aktien"], n)
        if sh is not None:
            add("Werden Aktionäre verwässert?",
                f"Aktienanzahl {sh:+.1f} % pro Jahr" + (" (Rückkäufe)" if sh <= -0.5 else ""),
                "gruen" if sh <= -0.5 else "gelb" if sh <= 1 else "rot")

    finanz = (sektor or "") == "Financial Services"
    if jahre and not finanz:
        b = jahre[-1]
        if b["fcf"] is not None:
            ni = b["nettogewinn"]
            if b["fcf"] < 0:
                add("Erzeugt das Unternehmen echten Cashflow?", "Nein, Free Cashflow negativ (verbrennt Geld)", "rot")
                if b["cash"]:
                    add("Wie lange reicht das Geld?", f"Cash reicht beim aktuellen Verbrauch ca. {b['cash'] / abs(b['fcf']):.1f} Jahre", "gelb")
            else:
                q = b["fcf"] / ni if ni and ni > 0 else None
                add("Erzeugt das Unternehmen echten Cashflow?",
                    "Ja, Free Cashflow positiv" + (f", {q * 100:.0f} % des Gewinns kommen als Cash an" if q else ""),
                    "gruen" if q is None or q >= 0.8 else "gelb")
        if b["capex_quote"] is not None:
            c = b["capex_quote"] * 100
            add("Muss es viel investieren, um zu wachsen?", f"Investitionen (CapEx) = {c:.1f} % vom Umsatz",
                "gruen" if c < 5 else "gelb" if c < 15 else "rot")

    ebitda = clean(info.get("ebitda"))
    debt, cash = clean(info.get("totalDebt")), clean(info.get("totalCash"))
    if finanz:
        add("Wie hoch sind die Schulden?", "Bei Banken/Versicherungen nicht aussagekräftig (Schulden sind Teil des Geschäfts)", "gelb")
    elif debt is not None and cash is not None:
        net = debt - cash
        if net <= 0:
            add("Wie hoch sind die Schulden?", "Mehr Cash als Schulden (Nettocash)", "gruen")
        elif ebitda and ebitda > 0:
            x = net / ebitda
            add("Wie hoch sind die Schulden?", f"Nettoschulden = {x:.1f}× EBITDA (in {x:.1f} Jahren tilgbar)",
                "gruen" if x < 2 else "gelb" if x < 3.5 else "rot")
        else:
            add("Wie hoch sind die Schulden?", "Nettoschulden bei negativem operativem Ergebnis", "rot")

    mc = clean(info.get("marketCap"))
    fcf = jahre[-1]["fcf"] if jahre and not finanz else None
    same_ccy = (info.get("financialCurrency") or info.get("currency")) == info.get("currency")
    fpe = clean(info.get("forwardPE"))
    teile = []
    farbe = "gelb"
    if mc and fcf is not None and same_ccy:
        fy = fcf / mc * 100
        teile.append(f"FCF-Rendite {fy:.1f} %")
        farbe = "gruen" if fy >= 4 else "gelb" if fy >= 2 else "rot"
    if fpe:
        teile.append(f"KGV erwartet {fpe:.1f}")
        if not teile[:-1]:
            farbe = "gruen" if 0 < fpe <= 18 else "gelb" if 0 < fpe <= 35 else "rot"
    if teile:
        add("Welchen Preis zahle ich für das Wachstum?", ", ".join(teile), farbe)

    ins = clean(info.get("heldPercentInsiders"))
    if ins is not None:
        add("Besitzt das Management selbst Aktien?",
            f"Insider halten {ins * 100:.1f} %" + (" (bei Großkonzernen üblich niedrig)" if ins < 0.01 else ""),
            "gruen" if ins >= 0.05 else "gelb")
    return out


def officers(info):
    out = []
    for o in (info.get("companyOfficers") or [])[:8]:
        title = o.get("title") or ""
        out.append({
            "name": re.sub(r"\s+", " ", o.get("name") or "").strip(),
            "titel": title,
            "alter": o.get("age"),
            "verguetung": clean(o.get("totalPay")),
            "ceo": bool(re.search(r"\bCEO\b|Chief Executive|Vorstandsvorsitz", title, re.I)),
        })
    return out


def sec_abgleich(out, sec, info):
    """SEC-Quartalszahlen (nur US-Werte) einbauen und mit Yahoo abgleichen:
    fehlenden Gewinn je Aktie und Vorjahresvergleiche ergänzen, Abweichungen über 10 % melden."""
    hinweise = out.setdefault("datencheck", [])
    if not sec:
        return
    out["sec_quartale"] = [{k: x.get(k) for k in ("ende", "umsatz", "eps", "umsatz_yoy", "eps_yoy", "marge_diff", "gemeldet")} for x in sec[-40:]]
    q = out.get("quartale") or []
    if not q:
        # Yahoo liefert keine Quartale: die letzten sechs von der SEC zeigen
        for x in sec[-6:]:
            u, o = x.get("umsatz"), x.get("op")
            q.append({"periode": x["ende"], "umsatz": u, "eps": x.get("eps"), "operatives_ergebnis": o,
                      "operative_marge": o / u if u and o is not None else None, "bruttogewinn": None, "bruttomarge": None,
                      "nettogewinn": None, "nettomarge": None, "fcf": None, "umsatz_yoy": x.get("umsatz_yoy"),
                      "eps_yoy": x.get("eps_yoy"), "quelle": "SEC"})
        out["quartale"] = q
        return
    ccy_ok = (info.get("financialCurrency") or "USD") == "USD"
    nach_datum = [(pd.Timestamp(x["ende"]), x) for x in sec]
    abweichungen = []
    for e in q:
        d = pd.Timestamp(e["periode"])
        x = next((y for dd, y in nach_datum if abs((d - dd).days) <= 10), None)
        if not x:
            continue
        if e.get("eps") is None and x.get("eps") is not None:
            e["eps"], e["eps_quelle"] = x["eps"], "SEC"
        for k in ("umsatz_yoy", "eps_yoy"):
            if e.get(k) is None and x.get(k) is not None:
                e[k] = x[k]
                e[k + "_quelle"] = "SEC"
        if ccy_ok and e.get("umsatz") and x.get("umsatz"):
            abw = (e["umsatz"] / x["umsatz"] - 1) * 100
            if abs(abw) > 10:
                abweichungen.append(f"Quartal bis {d.strftime('%d.%m.%Y')}: Umsatz Yahoo {e['umsatz'] / 1e9:.2f} Mrd., SEC {x['umsatz'] / 1e9:.2f} Mrd. ({abw:+.0f} %)")
    if abweichungen:
        hinweise.append({"art": "abgleich", "text": komma("Yahoo und SEC weichen um mehr als 10 % voneinander ab. " + "; ".join(abweichungen[-2:]) + ".")})
    letzte_y = pd.Timestamp(q[-1]["periode"])
    neuer = [x for dd, x in nach_datum if (dd - letzte_y).days > 30]
    if neuer:
        hinweise.append({"art": "veraltet", "text": f"Bei der SEC gibt es schon Zahlen bis {pd.Timestamp(neuer[-1]['ende']).strftime('%d.%m.%Y')}, Yahoo zeigt sie noch nicht."})


def plausibel(out, info):
    """Einfache Plausibilitätsregeln für die Kennzahlen. Ergebnis: Hinweise für die Webseite, nichts wird verändert."""
    hinweise = out.setdefault("datencheck", [])
    q = out.get("quartale") or []
    if q:
        alter = (pd.Timestamp.now() - pd.Timestamp(q[-1]["periode"])).days
        if alter > 200:
            hinweise.append({"art": "alt", "text": f"Die letzten Quartalszahlen sind vom {pd.Timestamp(q[-1]['periode']).strftime('%d.%m.%Y')}, also {alter // 30} Monate alt."})
        u = q[-1].get("umsatz_yoy")
        if u is not None and (u > 150 or u < -60):
            hinweise.append({"art": "sprung", "text": komma(f"Umsatz {u:+.0f} % zum Vorjahresquartal. So große Sprünge kommen meist von Übernahmen, Abspaltungen oder Datenfehlern.")})
    fw, kgv = out.get("kgv_erwartet"), out.get("kgv")
    if fw and kgv and fw > 0 and kgv > 0 and fw < kgv * 0.4:
        hinweise.append({"art": "kgv", "text": komma(f"Erwartetes KGV ({fw:.1f}) liegt weit unter dem aktuellen ({kgv:.1f}). Entweder wird ein starker Gewinnanstieg erwartet, oder der letzte Gewinn war durch Einmaleffekte gedrückt.")})
    if fw is not None and 0 < fw < 4:
        hinweise.append({"art": "kgv", "text": komma(f"Erwartetes KGV {fw:.1f} ist ungewöhnlich niedrig, möglicherweise ein Datenfehler. Im Daten-Score nicht gewertet.")})
    fin, kurs = info.get("financialCurrency"), info.get("currency")
    if fin and kurs and fin != kurs and not (fin == "GBP" and kurs == "GBp"):
        hinweise.append({"art": "waehrung", "text": f"Bilanz in {fin}, Kurs in {kurs}. Kennzahlen aus Bilanz und Kurs zusammen (z. B. Free-Cashflow-Rendite) werden deshalb nicht gewertet."})
    j = [e for e in out.get("jahre") or [] if e.get("umsatz")]
    if len(j) >= 2 and j[-2]["umsatz"] and abs(j[-1]["umsatz"] / j[-2]["umsatz"] - 1) > 1.5:
        hinweise.append({"art": "sprung", "text": f"Jahresumsatz {j[-1]['jahr']} mehr als verdoppelt bzw. stark gefallen gegenüber {j[-2]['jahr']}. Bitte im Geschäftsbericht prüfen."})


def fundamentals(t, info, hist=None, sec=None):
    out = {
        "sektor": info.get("sector"),
        "branche": info.get("industry"),
        "land": info.get("country"),
        "marktkap": clean(info.get("marketCap")),
        "kgv": clean(info.get("trailingPE")),
        "kgv_erwartet": clean(info.get("forwardPE")),
        "peg": clean(info.get("trailingPegRatio") or info.get("pegRatio")),
        "kuv": clean(info.get("priceToSalesTrailing12Months")),
        "dividendenrendite": clean(info.get("dividendYield")),
        "bruttomarge": brutto_marge(clean(info.get("grossMargins")), 1),
        "operative_marge": clean(info.get("operatingMargins")),
        "nettomarge": clean(info.get("profitMargins")) or None,  # Yahoo meldet 0, wenn die Angabe fehlt
        "umsatzwachstum": clean(info.get("revenueGrowth")),
        "gewinnwachstum": clean(info.get("earningsGrowth")),
        "eigenkapitalrendite": clean(info.get("returnOnEquity")),
        "verschuldung_ek": clean(info.get("debtToEquity")),
        "kursziel": clean(info.get("targetMeanPrice")),
        "kursziel_hoch": clean(info.get("targetHighPrice")),
        "kursziel_tief": clean(info.get("targetLowPrice")),
        "analysten_empfehlung": info.get("recommendationKey"),
        "analysten_anzahl": clean(info.get("numberOfAnalystOpinions")),
        "beschreibung": info.get("longBusinessSummary"),
        "beschreibung_de": uebersetzen.uebersetzen(info.get("longBusinessSummary")),
        "quartale": [],
        "naechste_zahlen": None,
    }

    try:
        q = t.quarterly_income_stmt
        cf = t.quarterly_cashflow
    except Exception:
        q, cf = None, None

    if q is not None and not q.empty:
        rows = {k: pick_row(q, v) for k, v in ROWS_INCOME.items()}
        fcf = pick_row(cf, ["Free Cash Flow"]) if cf is not None and not cf.empty else None
        cols = sorted(q.columns)  # alt -> neu
        quartale = []
        for c in cols:
            e = {"periode": c.strftime("%Y-%m-%d")}
            for k, row in rows.items():
                e[k] = clean(row.get(c)) if row is not None else None
            e["fcf"] = clean(fcf.get(c)) if fcf is not None and c in fcf.index else None
            u = e["umsatz"]
            e["bruttomarge"] = brutto_marge(e["bruttogewinn"], u)
            e["operative_marge"] = e["operatives_ergebnis"] / u if u and e["operatives_ergebnis"] is not None else None
            e["nettomarge"] = e["nettogewinn"] / u if u and e["nettogewinn"] is not None else None
            quartale.append(e)
        # Wachstum ggü. Vorjahresquartal (gleiche Periode ~1 Jahr früher)
        by_date = {pd.Timestamp(e["periode"]): e for e in quartale}
        for d, e in by_date.items():
            prev = [x for dd, x in by_date.items() if 330 <= (d - dd).days <= 400]
            if prev:
                p = prev[0]
                e["umsatz_yoy"] = pct(e["umsatz"], p["umsatz"])
                e["eps_yoy"] = pct(e["eps"], p["eps"]) if (p["eps"] or 0) > 0 else None
                e["netto_yoy"] = pct(e["nettogewinn"], p["nettogewinn"]) if (p["nettogewinn"] or 0) > 0 else None
        # Wachstum ggü. Vorquartal
        for a, b in zip(quartale, quartale[1:]):
            if abstand_tage(a, b) <= 100:  # sonst fehlen Quartale dazwischen
                b["umsatz_qoq"] = pct(b["umsatz"], a["umsatz"])
        out["quartale"] = quartale

    try:
        cal = t.calendar or {}
        ed = cal.get("Earnings Date")
        if ed:
            out["naechste_zahlen"] = str(ed[0])
            out["erwartung_eps"] = clean(cal.get("Earnings Average"))
            out["erwartung_umsatz"] = clean(cal.get("Revenue Average"))
    except Exception:
        pass

    out["datencheck"] = []
    try:
        sec_abgleich(out, sec, info)
    except Exception as ex:
        print("FEHLER SEC-Abgleich", scrub(ex))
    out["jahre"] = annual(t)
    out.update(eigenes_wachstum(out["quartale"], out["jahre"]))
    out["kgv_historie"] = kgv_historie(out["jahre"], hist, info)
    letzte = next((e for e in reversed(out["jahre"]) if e.get("roic") is not None), None)
    out["roic"] = letzte["roic"] if letzte else None
    out["bewertung_vergleich"] = bewertungs_vergleich(out, info)
    out["ampel"] = ampel(out) or ampel_jahr(out["jahre"])
    if out["ampel"] and out["quartale"] and out["quartale"][-1].get("quelle") == "SEC":
        out["ampel"]["quelle"] = "SEC"
    out["pruefung"] = pruefung(out["jahre"], info, out["sektor"])
    out["management"] = officers(info)
    out["mitarbeiter"] = clean(info.get("fullTimeEmployees"))
    out["website"] = info.get("website")
    out["schulden"] = clean(info.get("totalDebt"))
    out["cash"] = clean(info.get("totalCash"))
    out["ebitda"] = clean(info.get("ebitda"))
    out["insider_anteil"] = clean(info.get("heldPercentInsiders"))
    out["institutionen_anteil"] = clean(info.get("heldPercentInstitutions"))
    out["bilanzwaehrung"] = info.get("financialCurrency")
    try:
        plausibel(out, info)
    except Exception as ex:
        print("FEHLER Plausibilität", scrub(ex))
    return out


def ueberkauft_grenzen(p, typ, rules):
    """Ab welchem Abstand zur 200-Tage-Linie dieser Wert als überkauft bzw. stark überkauft gilt:
    Perzentil der eigenen Kursgeschichte (siehe rules.json), mindestens aber die feste Untergrenze."""
    u = rules.get("ueberkauft") or {}
    mind = (u.get("mindestens") or {}).get("etf" if typ == "etf" else "aktie", 5 if typ == "etf" else 10)
    # Zu kurze Kursgeschichte (z. B. Börsenneuling): nur die doppelte Untergrenze
    g1 = max(mind, p.get("sma200_p") or 2 * mind)
    g2 = max(g1, p.get("sma200_p_stark") or 3 * mind)
    return g1, g2


def eigenes_wachstum(quartale, jahre):
    """Umsatz- und EPS-Wachstum aus den eigenen Quartalszahlen (gegenüber dem Vorjahresquartal),
    sonst aus den letzten zwei Geschäftsjahren. Ersetzt Yahoos fertige Angabe, die oft eine andere Periode meint."""
    q = [e for e in quartale if e.get("umsatz") is not None]
    if q and q[-1].get("umsatz_yoy") is not None:
        e = q[-1]
        # Gewinn je Aktie bevorzugt, fehlt er bei Yahoo, der Nettogewinn
        g, art = (e.get("eps_yoy"), "eps") if e.get("eps_yoy") is not None else (e.get("netto_yoy"), "netto")
        return {"umsatzwachstum": e["umsatz_yoy"] / 100, "gewinnwachstum": None if g is None else g / 100, "gewinn_art": art,
                "wachstum_basis": "quartal", "wachstum_periode": e["periode"]}
    j = [e for e in jahre if e.get("umsatz")]
    if len(j) >= 2 and j[-1]["jahr"] - j[-2]["jahr"] == 1:
        a, b = j[-2], j[-1]
        u, g = pct(b["umsatz"], a["umsatz"]), pct(b["eps"], a["eps"]) if (a["eps"] or 0) > 0 else None
        return {"umsatzwachstum": None if u is None else u / 100, "gewinnwachstum": None if g is None else g / 100, "gewinn_art": "eps",
                "wachstum_basis": "jahr", "wachstum_periode": b["jahr"]}
    return {"wachstum_basis": "yahoo"}


def overheat_level(p, typ, rules):
    """0 = normal, 1 = überkauft, 2 = stark überkauft (Abstand zur 200-Tage-Linie für diesen Wert ungewöhnlich hoch oder RSI hoch)."""
    u = rules.get("ueberkauft") or {}
    g1, g2 = ueberkauft_grenzen(p, typ, rules)
    a, r = p.get("abstand_sma200"), p.get("rsi")
    if (a is not None and a >= g2) or (r is not None and r >= u.get("rsi_stark", 80)):
        return 2
    if (a is not None and a >= g1) or (r is not None and r >= u.get("rsi", 70)):
        return 1
    return 0


def congress_trades(sym):
    """Aktiengeschäfte von US-Kongressmitgliedern (STOCK Act) über die freie Bargo-API."""
    try:
        r = requests.get(f"{CONGRESS_API}/trades/{sym}", params={"limit": 20}, timeout=20)
        r.raise_for_status()
        time.sleep(0.3)
    except Exception:
        return None
    out = []
    for x in r.json().get("trades", []):
        out.append({
            "person": x.get("member"), "kammer": x.get("chamber"), "staat": x.get("state"),
            "art": "kauf" if x.get("type") == "purchase" else "verkauf" if str(x.get("type", "")).startswith("sale") else x.get("type"),
            "betrag": x.get("amount_range"), "betrag_min": x.get("amount_low"),
            "datum": x.get("transaction_date"), "gemeldet": x.get("disclosure_date"),
            "symbol": sym,
        })
    return out


def ampel_wertung(uy, ey, d, fcf):
    """Grün / gelb / rot + Begründungen aus Umsatz- und EPS-Wachstum, Margenänderung (Pp.) und Free Cashflow."""
    punkte, gruende = 0, []
    if uy is not None:
        if uy >= 10:
            punkte += 1; gruende.append(f"Umsatz +{uy:.0f} % ggü. Vorjahr")
        elif uy < 0:
            punkte -= 1; gruende.append(f"Umsatz {uy:.0f} % ggü. Vorjahr")
        else:
            gruende.append(f"Umsatz +{uy:.0f} % ggü. Vorjahr")
    if ey is not None:
        if ey >= 10:
            punkte += 1; gruende.append(f"Gewinn/Aktie +{ey:.0f} %")
        elif ey < 0:
            punkte -= 1; gruende.append(f"Gewinn/Aktie {ey:.0f} %")
    if d is not None:
        if d >= 1:
            punkte += 1; gruende.append(f"op. Marge +{d:.1f} Pp.")
        elif d <= -2:
            punkte -= 1; gruende.append(f"op. Marge {d:.1f} Pp.")
    if fcf is not None and fcf < 0:
        punkte -= 1; gruende.append("negativer Free Cashflow")
    farbe = "gruen" if punkte >= 2 else "rot" if punkte <= -1 else "gelb"
    return {"farbe": farbe, "punkte": punkte, "gruende": [komma(g) for g in gruende]}


def abstand_tage(a, b):
    return (pd.Timestamp(b["periode"]) - pd.Timestamp(a["periode"])).days


def margen_diff(a, b):
    """Änderung der operativen Marge von a nach b in Prozentpunkten."""
    if a.get("operative_marge") is None or b.get("operative_marge") is None:
        return None
    return (b["operative_marge"] - a["operative_marge"]) * 100


def ampel(f):
    """Einfache Trend-Ampel aus dem letzten Quartal."""
    q = f.get("quartale") or []
    if not q:
        return None
    last = q[-1]
    # Bis 200 Tage Abstand, damit auch Halbjahresberichte zählen; größere Lücken sind kein Vergleich
    d = margen_diff(q[-2], last) if len(q) >= 2 and abstand_tage(q[-2], last) <= 200 else None
    return ampel_wertung(last.get("umsatz_yoy"), last.get("eps_yoy"), d, last.get("fcf"))


def ampel_jahr(jahre):
    """Dieselbe Ampel aus dem letzten vollen Geschäftsjahr, für Werte ohne Quartalsdaten bei Yahoo."""
    j = [e for e in jahre if e.get("umsatz")]
    if len(j) < 2 or j[-1]["jahr"] - j[-2]["jahr"] != 1:
        return None
    a, b = j[-2], j[-1]
    ey = pct(b["eps"], a["eps"]) if (a["eps"] or 0) > 0 else None
    return {**ampel_wertung(pct(b["umsatz"], a["umsatz"]), ey, margen_diff(a, b), b["fcf"]), "basis": "jahr", "jahr": b["jahr"]}


def termin_ergaenzen(f, sym, berichte, heute):
    """Vergangene Yahoo-Termine verwerfen und aus config/berichte.json ergänzen. Ein künftiges Yahoo-Datum hat Vorrang."""
    b = berichte.get(sym) or {}
    f["berichtsrhythmus"] = b.get("rhythmus")
    f["naechste_zahlen_geschaetzt"] = False
    if (f.get("naechste_zahlen") or "")[:10] >= heute:
        return
    # Die Analystenschätzungen gehören zum abgelaufenen Termin
    f["naechste_zahlen"] = f["erwartung_eps"] = f["erwartung_umsatz"] = None
    if (b.get("naechste") or "") >= heute:
        f["naechste_zahlen"] = b["naechste"]
        f["naechste_zahlen_geschaetzt"] = not b.get("sicher")


def insider_trades(t):
    """Insider-Transaktionen (nur US-Werte liefern Daten). Käufe sind das stärkere Signal."""
    try:
        df = t.insider_transactions
    except Exception:
        return []
    if df is None or df.empty:
        return []
    out = []
    for _, r in df.head(25).iterrows():
        text = str(r.get("Text") or "")
        tx = str(r.get("Transaction") or "")
        art = "kauf" if re.search(r"purchase|bought", text + tx, re.I) else \
              "verkauf" if re.search(r"sale", text + tx, re.I) else "sonstiges"
        d = r.get("Start Date")
        out.append({
            "datum": d.strftime("%Y-%m-%d") if hasattr(d, "strftime") else str(d)[:10],
            "person": str(r.get("Insider") or "").title(),
            "position": str(r.get("Position") or ""),
            "art": art,
            "text": text,
            "aktien": clean(r.get("Shares")),
            "wert": clean(r.get("Value")),
        })
    return out


def insider_bestand(t):
    """Aktueller Aktienbestand der Insider laut letzter Meldung (nur US-Werte)."""
    try:
        df = t.insider_roster_holders
    except Exception:
        return []
    if df is None or df.empty:
        return []
    out = []
    for _, r in df.iterrows():
        d = r.get("Latest Transaction Date")
        out.append({
            "person": str(r.get("Name") or "").title(),
            "position": str(r.get("Position") or ""),
            "aktien": clean(r.get("Shares Owned Directly")),
            "letzte_art": str(r.get("Most Recent Transaction") or ""),
            "datum": d.strftime("%Y-%m-%d") if hasattr(d, "strftime") else None,
        })
    return sorted(out, key=lambda x: -(x["aktien"] or 0))


SCORE_VERSION = 2   # 2: weiche Übergänge, nur die vier Kern-Bausteine zählen
SCORE_KERN = ("wachstum", "profit", "bewertung", "bilanz")


def glatt(v, punkte):
    """Punkte linear zwischen Stützstellen [(wert, punkte), ...] (aufsteigend nach wert), ohne Sprünge an festen Grenzen."""
    if v <= punkte[0][0]:
        return punkte[0][1]
    for (x0, y0), (x1, y1) in zip(punkte, punkte[1:]):
        if v <= x1:
            return y0 + (y1 - y0) * (v - x0) / (x1 - x0)
    return punkte[-1][1]


def score_raenge(scores, mindestens=200):
    """Funktion: Anteil der Vergleichswerte (in %) mit niedrigerem Score. None, wenn zu wenige Werte da sind."""
    ref = sorted(x for x in scores if x is not None)
    if len(ref) < mindestens:
        return None
    return lambda sc: None if sc is None else round(bisect.bisect_left(ref, sc) / len(ref) * 100)


def screen(info, p, f=None):
    """Daten-Score (0-100) aus den vier Kern-Bausteinen je 0-20: Wachstum, Qualität (Marge + ROIC),
    Bewertung (absolut, ggü. eigener Historie und Branche) und Bilanz. Die gibt es für jede Aktie gleich,
    deshalb sind Watchlist, Ideen und Index-Aktien vergleichbar. Punkte steigen linear zwischen Stützstellen.
    Kurstrend, letzte Zahlen (Ampel) und Langfrist-Check stehen als Zusatz daneben, zählen aber nicht mit:
    der Trend würde sonst genau dann fallen, wenn eine Kaufstufe erreicht wird.
    Beschreibt nur die aktuelle Datenlage, ist keine Prognose und keine Kaufempfehlung."""
    f = f or {}
    pc = lambda k: None if clean(info.get(k)) is None else clean(info.get(k)) * 100
    wachstum, gewinn, marge, roe = pc("revenueGrowth"), pc("earningsGrowth"), pc("operatingMargins"), pc("returnOnEquity")
    if f.get("wachstum_basis") in ("quartal", "jahr"):
        wachstum = None if f.get("umsatzwachstum") is None else f["umsatzwachstum"] * 100
        gewinn = None if f.get("gewinnwachstum") is None else f["gewinnwachstum"] * 100
    fpe, peg, kuv = clean(info.get("forwardPE")), clean(info.get("trailingPegRatio")), clean(info.get("priceToSalesTrailing12Months"))
    # Wie in den Daten für die Webseite auf zwei Stellen runden, damit Text und Kennzahl gleich gerundet erscheinen
    fpe = round(fpe, 2) if fpe is not None else None
    mc, fcf = clean(info.get("marketCap")), clean(info.get("freeCashflow"))
    debt, cash, ebitda = clean(info.get("totalDebt")), clean(info.get("totalCash")), clean(info.get("ebitda"))
    same_ccy = (info.get("financialCurrency") or info.get("currency")) == info.get("currency")
    finanz = info.get("sector") == "Financial Services"
    fcf_rendite = fcf / mc * 100 if fcf is not None and mc and same_ccy and not finanz else None
    plus, minus = [], []
    b = {}

    if wachstum is not None:
        b["wachstum"] = glatt(wachstum, [(-10, 0), (0, 5), (8, 11), (15, 16), (25, 20)])
        if wachstum >= 15:
            plus.append(f"Umsatzwachstum {wachstum:+.0f} % ggü. Vorjahr")
        elif wachstum < 0:
            minus.append(f"Umsatzwachstum {wachstum:+.0f} % ggü. Vorjahr")
    q = []
    if marge is not None:
        q.append(glatt(marge, [(-10, 0), (0, 5), (10, 11), (20, 16), (30, 20)]))
        if marge >= 25:
            plus.append(f"Operative Marge {marge:.0f} %")
        elif marge < 0:
            minus.append(f"Operative Marge {marge:.0f} % (operativer Verlust)")
    # Kapitalrendite: ROIC, bei Banken/Versicherungen die Eigenkapitalrendite
    kr = roe if finanz else (f.get("roic") * 100 if f.get("roic") is not None else None)
    kr_name = "Eigenkapitalrendite" if finanz else "ROIC"
    if kr is not None:
        q.append(glatt(kr, [(0, 2), (4, 6), (8, 11), (12, 16), (15, 20)]) if finanz else glatt(kr, [(-5, 0), (0, 3), (5, 6), (10, 11), (15, 16), (25, 20)]))
        if kr >= (15 if finanz else 20):
            plus.append(f"{kr_name} {kr:.0f} %")
        elif kr < (6 if finanz else 5):
            minus.append(f"{kr_name} {kr:.0f} %")
    if q:
        b["profit"] = sum(q) / len(q)
    if fpe is not None and 0 < fpe < 4:
        minus.append(f"KGV erwartet {fpe:.1f} (unter 4) nicht gewertet: Datenfehler oder einmalige Gewinnspitze möglich")
    elif fpe is not None and fpe > 0:
        absolut = glatt(fpe, [(15, 20), (22, 16), (30, 11), (45, 6), (70, 2)])
        if fcf_rendite is not None and fcf_rendite >= 4:
            absolut = min(20, absolut + 3)
        # Feste Grenzen passen nicht für jede Branche: Vergleich mit eigener Historie und Branche zählt mit
        teile = [absolut]
        v = f.get("bewertung_vergleich") or {}
        if v.get("verhaeltnis_hist"):
            r = v["verhaeltnis_hist"]
            teile.append(relativ_punkte(r))
            zr = f"{v['hist_von']}–{v['hist_bis']}"
            if r <= 0.8:
                plus.append(f"KGV {v['kgv_jetzt']:.1f}, eigener Median {zr}: {v['kgv_median_hist']:.1f} ({(r - 1) * 100:+.0f} %)")
            elif r >= 1.3:
                minus.append(f"KGV {v['kgv_jetzt']:.1f}, eigener Median {zr}: {v['kgv_median_hist']:.1f} ({(r - 1) * 100:+.0f} %)")
        if v.get("verhaeltnis_branche"):
            r = v["verhaeltnis_branche"]
            teile.append(relativ_punkte(r))
            if r <= 0.8:
                plus.append(f"KGV erwartet {fpe:.1f}, Branchenmedian {v['branche_median']:.1f} ({(r - 1) * 100:+.0f} %)")
            elif r >= 1.3:
                minus.append(f"KGV erwartet {fpe:.1f}, Branchenmedian {v['branche_median']:.1f} ({(r - 1) * 100:+.0f} %)")
        b["bewertung"] = sum(teile) / len(teile)
        # Mit Branchenvergleich steht das KGV schon oben
        r = v.get("verhaeltnis_branche")
        if fpe <= 18 and not (r and r <= 0.8):
            plus.append(f"KGV erwartet {fpe:.1f}")
        elif fpe >= 45 and not (r and r >= 1.3):
            minus.append(f"KGV erwartet {fpe:.1f}")
        if peg is not None and 0 < peg <= 1.2 and fpe > 18:
            plus.append(f"PEG {peg:.1f}")
    elif fpe is not None:
        # Verlust erwartet: mit dem KGV nicht messbar, aber kein neutraler Wert
        b["bewertung"] = 2
        minus.append("Für das nächste Jahr werden Verluste erwartet")
    a, p6, p12 = p.get("abstand_sma200"), p.get("perf_6m"), p.get("perf_1j")
    if a is not None or p6 is not None or p12 is not None:
        b["trend"] = glatt(a or 0, [(-10, 0), (10, 8)]) + glatt(p6 or 0, [(-15, 0), (15, 6)]) + glatt(p12 or 0, [(-20, 0), (20, 6)])
        if a is not None and a >= 30:
            b["trend"] = max(0, b["trend"] - glatt(a, [(30, 0), (60, 6)]))
        if a is not None and a >= 50:
            minus.append(f"Kurs {a:+.0f} % über der 200-Tage-Linie")
        elif (p6 or 0) >= 20 and (a or 0) > 0:
            plus.append(f"Kurs {p6:+.0f} % in 6 Monaten, über der 200-Tage-Linie")
        elif b["trend"] <= 7:
            # Momentum ist gut belegt: Abwärtstrends setzen sich im Schnitt eher fort
            teil = [t for t in (f"{a:+.0f} % zur 200-Tage-Linie" if a is not None else None,
                                f"{p6:+.0f} % in 6 Monaten" if p6 is not None else None,
                                f"{p12:+.0f} % in 12 Monaten" if p12 is not None else None) if t]
            minus.append("Kurs " + ", ".join(teil))
        if p.get("rueckgang_ath", 0) >= 40:
            minus.append(f"{p['rueckgang_ath']:.0f} % unter dem Allzeithoch")
    if not finanz and debt is not None and cash is not None:
        net = debt - cash
        if net <= 0:
            b["bilanz"] = 20
            plus.append("Mehr Cash als Schulden")
        elif ebitda and ebitda > 0:
            x = net / ebitda
            b["bilanz"] = glatt(x, [(0, 20), (1, 16), (2, 13), (3.5, 7), (5, 2)])
            if x >= 3.5:
                minus.append(f"Nettoschulden {x:.1f}× EBITDA")
        else:
            b["bilanz"] = 0
            minus.append("Schulden bei negativem operativem Ergebnis")
    if fcf_rendite is not None:
        if fcf_rendite >= 4:
            plus.append(f"Free-Cashflow-Rendite {fcf_rendite:.1f} %")
        elif fcf_rendite < 0:
            minus.append("Free Cashflow negativ")
    am = f.get("ampel")
    if am and am.get("farbe"):
        b["zahlen"] = {"gruen": 18, "gelb": 11, "rot": 3}[am["farbe"]]
        titel = f"Geschäftsjahr {am['jahr']}" if am.get("basis") == "jahr" else "Letztes Quartal"
        if am["farbe"] == "gruen":
            plus.append(f"{titel} stark ({', '.join(am['gruende'][:2])})")
        elif am["farbe"] == "rot":
            minus.append(f"{titel} schwach ({', '.join(am['gruende'][:2])})")
    pr = f.get("pruefung") or []
    if len(pr) >= 4:
        b["langfrist"] = round(sum({"gruen": 1, "gelb": 0.5}.get(x["farbe"], 0) for x in pr) / len(pr) * 20)
    kern = [b[k] for k in SCORE_KERN if k in b]
    return {
        "score": round(sum(kern) / len(kern) * 5) if len(kern) >= 3 else None,
        "score_basis": len(kern), "sv": SCORE_VERSION,
        "bausteine": {k: round(v, 1) for k, v in b.items()}, "plus": [komma(t) for t in plus], "minus": [komma(t) for t in minus],
        "m": {"umsatzwachstum": wachstum, "gewinnwachstum": gewinn, "op_marge": marge, "roe": roe,
              "roic": f.get("roic") * 100 if f.get("roic") is not None else None, "kgv": clean(info.get("trailingPE")), "kgv_erwartet": fpe, "peg": peg,
              "kuv": kuv, "dividende": clean(info.get("dividendYield")), "fcf_rendite": fcf_rendite},
        "marktkap": mc, "sektor": info.get("sector"), "branche": info.get("industry"),
        "analysten": info.get("recommendationKey"), "kursziel": clean(info.get("targetMeanPrice")),
    }


def entdecken_eintrag(entry, p, s, waehrung, in_watchlist, heiss):
    keys = ("kurs", "tag_pct", "rueckgang_ath", "rueckgang_52w", "rueckgang_kurz", "abstand_sma200", "rsi", "perf_1m", "perf_6m", "perf_1j")
    return {k: entry.get(k) for k in ("symbol", "name", "kategorie", "thema", "bekannt", "kurz", "these", "risiko") + KURZ_KEYS} | \
        {k: p.get(k) for k in keys} | s | {"waehrung": waehrung, "in_watchlist": in_watchlist, "heiss": heiss}


def kaufstufe(typ, p, f, rules):
    """ETFs: Rückgang vom Allzeithoch (breite Indizes erholen sich bisher immer).
    Aktien: Rückgang vom 52-Wochen-Hoch, und nur wenn die Ampel nicht rot ist,
    damit ein dauerhaft schrumpfendes Geschäft nicht als „günstig“ erscheint."""
    basis = "ath" if typ == "etf" else "52w"
    rueck = p["rueckgang_ath"] if basis == "ath" else p["rueckgang_52w"]
    roh = tier_for(rueck, rules["stufen"])
    gesperrt = bool(roh) and typ != "etf" and ((f or {}).get("ampel") or {}).get("farbe") == "rot"
    return {"stufe": 0 if gesperrt else roh, "stufe_basis": basis, "stufe_rueckgang": rueck, "stufe_gesperrt": gesperrt}


def rueckgang_einordnen(typ, st, p, f, rules):
    """Hilft bei der Frage, ob ein Rückgang mehr ist als ein fallender Kurs:
    Ist auch der Gewinn gefallen (dann sinkt das KGV kaum)? Fällt der Kurs noch (Trend)?
    Nur Zahlen mit Vergleichswert, keine Wertung."""
    erste = rules["stufen"][0]["ab_prozent"]
    r = st["stufe_rueckgang"] or 0
    if r < erste * 0.8:
        return None
    out = {}
    a, p1 = p.get("abstand_sma200"), p.get("perf_1m")
    if a is not None and a < 0 and (p1 or 0) < 0:
        out["trend_faellt"] = True
        out["trend_text"] = (f"Kurs {a:+.0f} % unter der 200-Tage-Linie und {p1:+.0f} % im letzten Monat. "
                             "Abwärtstrends haben sich in Studien im Schnitt eher fortgesetzt als sofort gedreht.")
    if typ == "etf" or not f:
        return out or None
    g = f.get("gewinnwachstum")
    v = f.get("bewertung_vergleich") or {}
    teile = []
    if g is not None:
        g100 = g * 100
        if g100 >= -5:
            out["gewinn"] = "stabil"
            teile.append(f"Der Kurs liegt {r:.0f} % unter dem {'Allzeithoch' if st['stufe_basis'] == 'ath' else '52-Wochen-Hoch'}, "
                         f"der Gewinn je Aktie ist nicht gefallen ({g100:+.0f} % zum Vorjahr). Gemessen am Gewinn ist die Aktie damit tatsächlich im Preis gesunken")
        else:
            out["gewinn"] = "faellt"
            teile.append(f"Kurs {r:.0f} % unter dem Hoch, aber auch der Gewinn je Aktie ist gefallen ({g100:+.0f} % zum Vorjahr). "
                         "Der Rückgang folgt zum Teil dem Gewinn, das KGV ist deshalb weniger gesunken als der Kurs")
    if v.get("verhaeltnis_hist") and v.get("kgv_jetzt"):
        teile.append(f"KGV jetzt {v['kgv_jetzt']:.1f}, eigener Median {v['hist_von']}–{v['hist_bis']}: {v['kgv_median_hist']:.1f} "
                     f"({(v['verhaeltnis_hist'] - 1) * 100:+.0f} %)")
        out["kgv_vs_median"] = round((v["verhaeltnis_hist"] - 1) * 100)
    if teile:
        out["text"] = komma(". ".join(teile) + ".")
    return out or None


def kursrutsch(typ, p, rules):
    """Ungewöhnlich starker Rückgang für genau diesen Wert: über dem üblichen kurzen Rückgang der letzten Jahre
    (Perzentil, siehe rules.json), mindestens aber die feste Untergrenze. Liefert (ja/nein, Grenze)."""
    k = rules.get("kursrutsch") or {}
    minimum = (k.get("mindestens") or {}).get("etf" if typ == "etf" else "aktie", 5 if typ == "etf" else 10)
    grenze = max(minimum, p.get("rutsch_typisch") or 0)
    return p.get("rueckgang_kurz", 0) >= grenze, grenze


def sicher(fn, name):
    """Teilergebnis berechnen, bei einem Fehler None statt Abbruch des ganzen Werts."""
    try:
        return fn()
    except Exception as ex:
        print("FEHLER", name, scrub(ex))
        return None


def dividenden_termine(t, info, hist):
    """Nächster Ex-Tag, Zahltag und Betrag für den Dividendenkalender.
    Ex-Tag von Yahoo, wenn schon angekündigt, sonst geschätzt aus dem üblichen Abstand der letzten Zahlungen."""
    if hist is None or "Dividends" not in hist:
        return None
    d = analyse.tages_reihe(hist["Dividends"])
    d = d[d > 0]
    heute = pd.Timestamp.now().normalize()
    if d.empty or (heute - d.index[-1]).days > 550:
        return None
    letzter = d.index[-1]
    abstaende = [(b - a).days for a, b in zip(d.index[-9:], d.index[-8:])]
    abstand = sorted(abstaende)[len(abstaende) // 2] if abstaende else 365
    pro_jahr = min(12, max(1, round(365 / max(abstand, 1))))
    betrag = clean(info.get("lastDividendValue")) or float(d.iloc[-1])
    ex, geschaetzt = None, True
    roh = info.get("exDividendDate")
    if roh:
        x = pd.Timestamp(int(roh), unit="s").normalize()
        if x > letzter and x >= heute - pd.Timedelta(days=3):
            ex, geschaetzt = x, False
    if ex is None and abstand >= 20:
        ex = letzter + pd.Timedelta(days=abstand)
        while ex < heute - pd.Timedelta(days=3):
            ex += pd.Timedelta(days=abstand)
    zahltag = None
    try:
        z = (t.calendar or {}).get("Dividend Date")
        if z and pd.Timestamp(z) >= heute - pd.Timedelta(days=3):
            zahltag = pd.Timestamp(z).strftime("%Y-%m-%d")
    except Exception:
        pass
    return {"ex_tag": ex.strftime("%Y-%m-%d") if ex is not None else None, "ex_geschaetzt": geschaetzt,
            "letzter_ex": letzter.strftime("%Y-%m-%d"), "betrag": round(betrag, 4), "pro_jahr": pro_jahr,
            "zahltag": zahltag, "waehrung": info.get("currency")}


def kern_item(entry, info, p, f, heiss, rules):
    """Gemeinsame Felder für die Analyse-Seite, für Watchlist-Werte und Ideen aus „Entdecken“."""
    stufen = rules["stufen"]
    typ = entry.get("typ")
    st = kaufstufe(typ, p, f, rules)
    rutsch = kursrutsch(typ, p, rules)
    grund = rules["grundbetrag"].get(typ, 0)
    faktor = stufen[st["stufe"] - 1]["faktor"] if st["stufe"] else 0
    f = f or {}
    return {
        **entry,
        "langname": info.get("longName") or info.get("shortName"),
        "waehrung": info.get("currency"),
        **p,
        **st,
        "einordnung": rueckgang_einordnen(typ, st, p, f, rules),
        "kursrutsch": rutsch[0],
        "rutsch_grenze": rutsch[1],
        "zusatzkauf": grund * faktor,
        "naechste_stufe": next((s["ab_prozent"] for s in stufen if s["ab_prozent"] > st["stufe_rueckgang"]), None),
        "ampel": f.get("ampel"),
        "kgv": f.get("kgv"),
        "kgv_erwartet": f.get("kgv_erwartet"),
        "naechste_zahlen": f.get("naechste_zahlen"),
        "naechste_zahlen_geschaetzt": f.get("naechste_zahlen_geschaetzt"),
        "kursziel": f.get("kursziel"),
        "heiss": heiss,
        "ueberkauft_grenze": ueberkauft_grenzen(p, typ, rules)[0],
        "pruefung_gruen": sum(1 for x in f.get("pruefung", []) if x["farbe"] == "gruen"),
        "pruefung_rot": sum(1 for x in f.get("pruefung", []) if x["farbe"] == "rot"),
        "pruefung_anzahl": len(f.get("pruefung", [])),
        "ceo": next((o["name"] for o in f.get("management", []) if o["ceo"]), None),
        "sektor": f.get("sektor"),
        "branche": f.get("branche"),
    }


def idee_kennzahlen(e, t, hist, info, state=None):
    try:
        f = fundamentals(t, info, hist, sec_quartale_holen(e["symbol"], state) if state is not None else None)
        termin_ergaenzen(f, e["symbol"], load_json(CONFIG / "berichte.json", {}) or {}, datetime.now().strftime("%Y-%m-%d"))
        return f
    except Exception as ex:
        print("FEHLER Idee Kennzahlen", e["symbol"], scrub(ex))
        return None


def idee_detail(e, hist, info, p, f, s, heiss, rules, extra):
    """Analyse-Seite für eine Idee, damit sie sich vor der Aufnahme in die Watchlist ansehen lässt."""
    entry = {k: e[k] for k in ("symbol", "name", "kategorie") if k in e} | {"typ": "aktie"}
    item = kern_item(entry, info, p, f, heiss, rules) | analyse.kurzwerte(extra) | {"screen": s, "idee": True}
    save_json(OUT / "werte" / f"{safe_name(e['symbol'])}.json", {
        "item": item, "historie": history_series(hist), "fundamentaldaten": f, "insider": [], "insider_bestand": [],
        "politiker": None, "profil": None, "idee": {k: e.get(k) for k in ("kurz", "these", "risiko", "thema")}, "extra": extra})


def scan_universe(watch, rules, profiles, items, state):
    """Daten-Score für die Watchlist und die zusätzlichen Ideen aus config/universe.json."""
    out = []
    for w in items:
        if w.get("screen"):
            prof = profiles.get(w["symbol"]) or {}
            risiko = " · ".join((prof.get("risiken") or [])[:2])
            out.append(entdecken_eintrag({**w, "kurz": prof.get("kurz"), "these": prof.get("zukunft"), "risiko": risiko},
                                         w, w["screen"], w.get("waehrung"), True, w.get("heiss")))
    im_tracker = {w["symbol"].upper() for w in watch}
    for e in (load_json(CONFIG / "universe.json", {}) or {}).get("werte", []):
        if e["symbol"].upper() in im_tracker:
            continue
        try:
            t = yf.Ticker(e["symbol"])
            hist = lade_historie(t)
            p = price_block(hist, rules)
            info = t.info or {}
            f = idee_kennzahlen(e, t, hist, info, state)
            sc, heiss = screen(info, p, f), overheat_level(p, "aktie", rules)
            extra = zusatz({**e, "typ": "aktie"}, hist, info, f, rules, state)
            idee_detail(e, hist, info, p, f, sc, heiss, rules, extra)
            out.append(entdecken_eintrag({**e, **analyse.kurzwerte(extra)}, p, sc, info.get("currency"), False, heiss))
            print("ok    Idee", e["symbol"])
        except Exception as ex:
            print("FEHLER Idee", e["symbol"], scrub(ex))
    return sorted(out, key=lambda x: -(x["score"] or 0))


# ---------------------------------------------------------------- Breites Universum für den Filter

CACHE = ROOT / "cache"   # zwischen den Läufen über actions/cache erhalten, nicht im Repository
SEKTOR_DE = {"Technology": "Technologie", "Healthcare": "Gesundheit & Pharma", "Financial Services": "Banken & Versicherungen",
             "Consumer Cyclical": "Konsum (zyklisch)", "Consumer Defensive": "Basiskonsum", "Industrials": "Industrie",
             "Communication Services": "Telekom & Medien", "Energy": "Energie", "Basic Materials": "Rohstoffe & Chemie",
             "Real Estate": "Immobilien", "Utilities": "Versorger"}


def _runden(x):
    """Kommazahlen auf zwei Stellen kürzen, damit die Datei für die Webseite klein bleibt."""
    if isinstance(x, float):
        return round(x, 2) if abs(x) < 1e6 else round(x)
    if isinstance(x, dict):
        return {k: _runden(v) for k, v in x.items() if v is not None}
    if isinstance(x, list):
        return [_runden(v) for v in x]
    return x


def scan_breit(watch, entdecken, rules, stapel=120, erstbefuellung=300):
    """Filter-Daten für die Aktien aus S&P 500, DAX, Euro Stoxx 50, SMI und FTSE 100 (config/filter_universum.json).
    Jeder Lauf aktualisiert nur einen Stapel, die ältesten zuerst. Der Rest kommt aus dem Cache des letzten Laufs.
    Der Daten-Score nutzt hier nur Yahoo-Kennzahlen und den Kursverlauf (ohne Quartalsampel und Langfrist-Check)."""
    liste = (load_json(CONFIG / "filter_universum.json", {}) or {}).get("werte", [])
    cache = load_json(CACHE / "breit.json", {}) or {}
    symbole = {e["symbol"] for e in liste}
    cache = {k: v for k, v in cache.items() if k in symbole}
    n = erstbefuellung if len(cache) < len(liste) / 2 else stapel
    heute = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    # Einträge mit älterer Score-Berechnung zuerst, damit alle schnell vergleichbar sind
    alter = lambda e: (cache.get(e["symbol"]) or {}).get("stand", "") if (cache.get(e["symbol"]) or {}).get("sv") == SCORE_VERSION else ""
    todo = sorted(liste, key=alter)[:n]
    ok = 0
    for e in todo:
        sym = e["symbol"]
        try:
            t = yf.Ticker(sym)
            hist = lade_historie(t)
            p = price_block(hist, rules)
            info = t.info or {}
            sc, heiss = screen(info, p), overheat_level(p, "aktie", rules)
            tr, _ = gesamtrendite_reihe(hist)
            b = analyse.benchmark_fuer(sym, info.get("currency"))
            kurz = analyse.kurzwerte({"index": analyse.index_vergleich(tr, BENCH.get(b), b)}) if BENCH.get(b) is not None else {}
            eintrag = entdecken_eintrag({**e, **kurz, "kategorie": SEKTOR_DE.get(info.get("sector"), info.get("sector") or "Sonstige")},
                                        p, sc, info.get("currency"), False, heiss)
            voll = {**eintrag, "breit": True, "indizes": e.get("index", []), "land": info.get("country"), "stand": heute,
                    "ks": kaufstufen_kompakt(hist, tr, BENCH.get(b), rules)}
            cache[sym] = _runden({k: v for k, v in voll.items() if v is not None})
            ok += 1
        except Exception as ex:
            print("FEHLER Filter", sym, scrub(ex))
        time.sleep(0.15)
    print(f"Filter: {ok} von {len(todo)} aktualisiert, {len(cache)} von {len(liste)} im Bestand")
    save_json(CACHE / "breit.json", cache)
    # Werte aus Watchlist und Ideen haben die ausführlicheren Daten, dort nicht doppelt aufführen
    schon = {w["symbol"].upper() for w in watch} | {x["symbol"].upper() for x in entdecken}
    return [{a: b for a, b in v.items() if a != "ks"} for k, v in cache.items() if k.upper() not in schon]


def kaufstufen_kompakt(hist, tr, bench, rules):
    """Kaufstufen-Rückblick einer Index-Aktie in Kurzform, feste und angepasste Stufen (für den ehrlichen Vergleich)."""
    out = {}
    for modus, kurz in (("fest", "f"), ("angepasst", "a")):
        try:
            rb = analyse.signal_rueckblick(hist["Close"], tr, bench, "aktie", rules["stufen"], modus=modus)
            if rb:
                out[kurz] = rb["kompakt"]
        except Exception as ex:
            print("FEHLER Rückblick kompakt", modus, scrub(ex))
    return out


SEC_TICKER = {}
BENCH = {}
KURZ_KEYS = ("fscore", "fscore_n", "profil", "div_cagr5", "div_ohne_kuerzung", "div_quote", "rel_1j", "rel_3j", "rel_5j", "abstand_linie")


def sec_cik(sym):
    """CIK-Nummer der SEC zu einem US-Ticker (Liste einmal pro Lauf laden)."""
    if not SEC_TICKER:
        try:
            for x in sec_get("https://www.sec.gov/files/company_tickers.json").values():
                SEC_TICKER[x["ticker"].upper()] = int(x["cik_str"])
        except Exception as ex:
            print("FEHLER SEC-Tickerliste", scrub(ex))
            SEC_TICKER["_fehler"] = True
    return SEC_TICKER.get(sym.upper().replace(".", "-"))


def sec_eps_holen(sym, state):
    """Gewinn je Aktie aller Geschäftsjahre von der SEC (nur US-Werte), eine Woche zwischengespeichert."""
    if "." in sym or sym.startswith("^"):
        return None
    cache = state.setdefault("eps_sec", {})
    alt = cache.get(sym)
    heute = datetime.now().strftime("%Y-%m-%d")
    if alt and alt.get("stand", "") >= (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d"):
        return alt.get("punkte")
    cik = sec_cik(sym)
    punkte = []
    if cik:
        for konzept in ("EarningsPerShareDiluted", "EarningsPerShareBasic"):
            try:
                punkte = analyse.sec_eps(sec_get(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik:010d}/us-gaap/{konzept}.json"))
            except Exception:
                punkte = []
            if len(punkte) >= 3:
                break
    cache[sym] = {"stand": heute, "punkte": punkte}
    return punkte


def sec_quartale_holen(sym, state):
    """Quartalszahlen von der SEC (companyfacts, nur US-Werte), eine Woche zwischengespeichert.
    Im Zwischenspeicher kompakt: [ende, umsatz in Mio., eps, operatives Ergebnis in Mio., gemeldet]."""
    if "." in sym or sym.startswith("^"):
        return None
    cache = state.setdefault("quartale_sec", {})
    alt = cache.get(sym)
    if alt and alt.get("stand", "") >= (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d"):
        return analyse.sec_aus_kompakt(alt.get("q") or [])
    cik = sec_cik(sym)
    if not cik:
        return None
    try:
        q = analyse.sec_quartale(sec_get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"))
    except Exception as ex:
        print("FEHLER SEC-Quartale", sym, scrub(ex))
        return analyse.sec_aus_kompakt(alt.get("q") or []) if alt else None
    mio = lambda v: None if v is None else round(v / 1e6, 1)
    cache[sym] = {"stand": datetime.now().strftime("%Y-%m-%d"),
                  "q": [[x["ende"], mio(x["umsatz"]), x["eps"], mio(x["op"]), x["gemeldet"]] for x in q]}
    return q


def ampel_historie(sec):
    """Funktion datum -> True (rote Ampel), False, None (keine Zahlen): nach den Quartalszahlen, die an diesem Tag
    schon gemeldet waren (höchstens 200 Tage alt). Wie die heutige Ampel, aber mit Margenänderung zum Vorjahr
    und ohne Free Cashflow, weil die SEC-Daten dafür nicht reichen."""
    punkte = []
    for x in sec or []:
        if x.get("umsatz_yoy") is None and x.get("eps_yoy") is None:
            continue
        farbe = ampel_wertung(x.get("umsatz_yoy"), x.get("eps_yoy"), x.get("marge_diff"), None)["farbe"]
        punkte.append((pd.Timestamp(x["gemeldet"]), farbe == "rot"))
    punkte.sort()
    if len(punkte) < 8:
        return None
    daten = [d for d, _ in punkte]

    def rot(tag):
        i = bisect.bisect_right(daten, tag) - 1
        if i < 0 or (tag - daten[i]).days > 200:
            return None
        return punkte[i][1]
    return rot


def benchmarks_laden():
    for b in analyse.BENCHMARKS:
        try:
            h = lade_historie(yf.Ticker(b))
            BENCH[b] = analyse.tages_reihe(h["Close"])
            print("ok    Index", b)
        except Exception as ex:
            print("FEHLER Index", b, scrub(ex))


def zusatz(entry, hist, info, f, rules, state, insider=None):
    """Gewinnlinie, F-Score, Dividenden, Prüfprofil, Indexvergleich und Rückblick auf die Kaufstufen."""
    sym, typ = entry["symbol"], entry.get("typ")
    out = {}
    tr, _ = gesamtrendite_reihe(hist)
    b = analyse.benchmark_fuer(sym, info.get("currency"))
    teile = [
        ("index", lambda: analyse.index_vergleich(tr, BENCH.get(b), b)),
        ("signale", lambda: analyse.signal_rueckblick(hist["Close"], tr, BENCH.get(b), typ, rules["stufen"],
                                                      ampel_rot=ampel_historie((f or {}).get("sec_quartale")))),
    ]
    if f:
        teile += [
            ("gewinnlinie", lambda: analyse.gewinnlinie(f.get("jahre") or [], hist, info, sec_eps_holen(sym, state))),
            ("fscore", lambda: analyse.piotroski(f.get("jahre") or [], f.get("sektor"))),
            ("dividende", lambda: analyse.dividenden(hist, f.get("jahre") or [], info)),
        ]
    for name, fn in teile:
        try:
            out[name] = fn()
        except Exception as ex:
            print("FEHLER", name, sym, scrub(ex))
            traceback.print_exc()
            out[name] = None
    if f:
        try:
            out["profil"] = analyse.pruefprofil(f, info, out.get("dividende"), out.get("fscore"), out.get("gewinnlinie"), insider)
        except Exception as ex:
            print("FEHLER Profil", sym, scrub(ex))
            traceback.print_exc()
    return out


def process_ticker(entry, rules, state, meldungen, profiles, politik):
    sym = entry["symbol"]
    # Neu aufgenommene Werte: Ausgangszustand speichern, aber nichts für den Wochenbericht vormerken
    bekannt = state.setdefault("bekannt", [])
    tg_name = html.escape(entry["name"])
    meldungen_start = len(meldungen)
    t = yf.Ticker(sym)
    hist = lade_historie(t)
    p = price_block(hist, rules)
    try:
        info = t.info or {}
    except Exception:
        info = {}

    is_etf = entry.get("typ") == "etf"
    f = None if is_etf else fundamentals(t, info, hist, sec_quartale_holen(sym, state))
    if f:
        termin_ergaenzen(f, sym, load_json(CONFIG / "berichte.json", {}) or {}, datetime.now().strftime("%Y-%m-%d"))
    ins = [] if is_etf else insider_trades(t)
    bestand = [] if is_etf or "." in sym else insider_bestand(t)
    since = (datetime.now() - timedelta(days=90)).strftime("%Y-%m-%d")
    ins_kaeufe_90 = [x for x in ins if x["art"] == "kauf" and x["datum"] >= since]
    us_aktie = not is_etf and "." not in sym
    pol = congress_trades(sym) if us_aktie else None
    pol_90 = [x for x in (pol or []) if (x.get("gemeldet") or "") >= since]
    politik.extend(pol_90)
    heiss = overheat_level(p, entry.get("typ"), rules)

    extra = zusatz(entry, hist, info, f, rules, state, ins)
    item = kern_item(entry, info, p, f, heiss, rules) | analyse.kurzwerte(extra) | {
        "insider_kaeufe_90t": len(ins_kaeufe_90),
        "politiker_90t": len(pol_90),
        "screen": None if is_etf else screen(info, p, f),
        "spark": mini_verlauf(hist),
        "div_termine": sicher(lambda: dividenden_termine(t, info, hist), "Dividendentermine " + sym),
    }
    detail = {"item": item, "historie": history_series(hist), "fundamentaldaten": f, "insider": ins, "insider_bestand": bestand,
              "politiker": pol, "profil": profiles.get(sym), "extra": extra}
    save_json(OUT / "werte" / f"{safe_name(sym)}.json", detail)

    # Bewegungen landen gesammelt im Wochenbericht, sofort kommen nur eigene Preisalarme
    seen_p = state.setdefault("politiker_gemeldet", {})
    for x in pol_90:
        key = f"{sym}|{x['person']}|{x['datum']}|{x['art']}|{x['betrag']}"
        if key not in seen_p:
            seen_p[key] = x["gemeldet"]
            if state.get("initialisiert") and state.get("politiker_init"):
                art = "Kauf" if x["art"] == "kauf" else "Verkauf"
                meldungen.append({"art": "politiker", "text": f"{tg_name}: {art} von {html.escape(str(x['person']))} ({html.escape(str(x['betrag']))})"})

    seen = state.setdefault("insider_gemeldet", {})
    for x in ins_kaeufe_90:
        key = f"{sym}|{x['datum']}|{x['person']}|{x['aktien']}"
        if key not in seen:
            seen[key] = x["datum"]
            if state.get("initialisiert"):
                wert = f" für {de_zahl(x['wert'] / 1e6)} Mio. $" if x["wert"] else ""
                meldungen.append({"art": "insider", "text": f"{tg_name}: {html.escape(x['person'])} ({html.escape(x['position'])}){wert}"})
    if sym not in bekannt:
        del meldungen[meldungen_start:]
        bekannt.append(sym)
    return item


def wechselkurse(items, entdecken):
    """Kurs in Euro je Währungseinheit, für den Größenvergleich zwischen Aktien."""
    out = {"EUR": 1.0}
    for c in sorted({x.get("waehrung") for x in [*items, *entdecken] if x.get("waehrung")} - {"EUR"}):
        basis, faktor = ("GBP", 0.01) if c in ("GBp", "GBX") else (c, 1)
        try:
            kurs = yf.Ticker(f"{basis}EUR=X").history(period="5d")["Close"].dropna()
            out[c] = float(kurs.iloc[-1]) * faktor
        except Exception as ex:
            print("FEHLER Wechselkurs", c, scrub(ex))
    return out


# ---------------------------------------------------------------- Eigene Preisalarme

ALARM_DATEI = CONFIG / "alarme.json"


def de_zahl(v, d=2):
    return f"{v:,.{d}f}".replace(",", "§").replace(".", ",").replace("§", ".")


def alarm_erreicht(a, w):
    """Auch ein Tagestief oder -hoch zwischen zwei Läufen zählt, damit kurze Ausschläge nicht untergehen."""
    if a["art"] == "kurs_unter":
        return (w.get("tag_tief") or w["kurs"]) <= a["wert"]
    if a["art"] == "kurs_ueber":
        return (w.get("tag_hoch") or w["kurs"]) >= a["wert"]
    if a["art"] == "erholung":
        # Schlusskurs statt Tageshoch, sonst löst ein kurzer Ausschlag nach dem Tief schon aus
        return bool(a.get("tief")) and w["kurs"] >= a["tief"] * (1 + a["wert"] / 100)
    return a["art"] == "rueckgang_ath" and w["rueckgang_ath"] >= a["wert"]


def alarm_text(a, w):
    cur = w.get("waehrung") or ""
    grund = {
        "kurs_unter": f"Der Kurs ist auf deine Grenze von {de_zahl(a['wert'])} {cur} gefallen.",
        "kurs_ueber": f"Der Kurs ist auf deine Grenze von {de_zahl(a['wert'])} {cur} gestiegen.",
        "rueckgang_ath": f"Der Kurs liegt mindestens {de_zahl(a['wert'], 0)} % unter dem Allzeithoch.",
        "erholung": f"Der Kurs ist um {de_zahl(a['wert'], 0)} % über seinen Tiefpunkt von {de_zahl(a.get('tief') or 0)} {cur}"
                    f" ({a.get('tief_datum', '')[8:10]}.{a.get('tief_datum', '')[5:7]}.) gestiegen. Das kann heißen, dass der Boden erreicht ist, muss es aber nicht.",
    }[a["art"]]
    z = [f"🔔 <b>Preisalarm: {html.escape(w['name'])}</b>", grund, "",
         f"Aktuell: <b>{de_zahl(w['kurs'])} {cur}</b> ({fmt_pct(w.get('tag_pct')).replace('.', ',')} heute)",
         f"{de_zahl(w['rueckgang_ath'], 0)} % unter dem Allzeithoch"]
    if (w.get("ampel") or {}).get("farbe"):
        titel = f"Geschäftsjahr {w['ampel']['jahr']}" if w["ampel"].get("basis") == "jahr" else "Letztes Quartal"
        z.append(f"{titel}: " + {"gruen": "stark", "gelb": "gemischt", "rot": "schwach"}[w["ampel"]["farbe"]])
    if (w.get("naechste_zahlen") or "") >= datetime.now().strftime("%Y-%m-%d"):
        n = w["naechste_zahlen"]
        z.append(f"Nächste Zahlen: {'ca. ' if w.get('naechste_zahlen_geschaetzt') else ''}{n[8:10]}.{n[5:7]}.{n[:4]}")
    if a.get("notiz"):
        z += ["", f"Deine Notiz: {html.escape(a['notiz'])}"]
    repo = os.environ.get("GITHUB_REPOSITORY") or "JanSchnell/AktienTracker"
    owner, name_repo = repo.split("/")
    z += ["", "Prüfe vor einer Entscheidung, warum sich der Kurs so bewegt hat.",
          f"https://{owner.lower()}.github.io/{name_repo}/#/wert/{w['symbol']}"]
    return "\n".join(z)


def tief_merken(a, w):
    """Tiefster Kurs seit Anlage des Erholungs-Alarms. True, wenn das Tief neu ist (dann noch nicht auslösen).
    Beim ersten Lauf zählt der aktuelle Kurs, ab dem nächsten Handelstag auch das Tagestief."""
    kandidat = w["kurs"] if not a.get("tief") or w["datum"] <= a.get("tief_datum", "") else min(w["kurs"], w.get("tag_tief") or w["kurs"])
    if a.get("tief") and kandidat >= a["tief"]:
        return False
    a["tief"], a["tief_datum"] = round(kandidat, 4), w["datum"]
    return True


def alarme_pruefen(items, now):
    """Löst jeden Alarm einmal aus. Scheitert das Senden, bleibt er aktiv und wird beim nächsten Lauf wiederholt."""
    daten = load_json(ALARM_DATEI, {"alarme": []}) or {"alarme": []}
    werte = {w["symbol"]: w for w in items}
    geaendert = False
    for a in daten["alarme"]:
        w = werte.get(a["symbol"])
        if a.get("ausgeloest") or not w:
            continue
        if a["art"] == "erholung" and tief_merken(a, w):
            geaendert = True
            continue
        if not alarm_erreicht(a, w):
            continue
        if telegram(alarm_text(a, w)):
            a["ausgeloest"] = now.strftime("%Y-%m-%d")
            a["kurs_ausloesung"] = w["kurs"]
            geaendert = True
    if geaendert:
        ALARM_DATEI.write_text(json.dumps(daten, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return daten["alarme"]


# ---------------------------------------------------------------- Wochenbericht

def woche_key(now):
    """Montag der Berichtswoche: Sonntag und der Montag danach ergeben denselben Schlüssel."""
    tag = now.date() + timedelta(days=1)
    return (tag - timedelta(days=tag.weekday())).isoformat()


def wochenbericht(items, entdecken, state, now, bt=None):
    """Telegram-Zusammenfassung. Liefert (text, neuer Stand für den nächsten Vergleich)."""
    zeilen = [f"🗓 <b>Wochenrückblick</b> {now.strftime('%d.%m.%Y')}"]
    name = lambda w: html.escape(w["name"])

    bew = sorted((w for w in items if w.get("perf_1w") is not None), key=lambda w: w["perf_1w"], reverse=True)
    if bew:
        zeilen += ["", "<b>Stärkste Kursbewegungen (1 Woche)</b>"]
        zeilen += [f"📈 {name(w)} {fmt_pct(w["perf_1w"]).replace(".", ",")}" for w in bew[:3] if w["perf_1w"] > 0]
        zeilen += [f"📉 {name(w)} {fmt_pct(w["perf_1w"]).replace(".", ",")}" for w in bew[::-1][:3] if w["perf_1w"] < 0]

    heute, bis = now.strftime("%Y-%m-%d"), (now + timedelta(days=8)).strftime("%Y-%m-%d")
    zahlen = sorted((w for w in items if heute <= (w.get("naechste_zahlen") or "")[:10] <= bis), key=lambda w: w["naechste_zahlen"])
    if zahlen:
        zeilen += ["", "<b>Quartalszahlen in den nächsten Tagen</b>"]
        zeilen += [f"• {'ca. ' if w.get('naechste_zahlen_geschaetzt') else ''}{w['naechste_zahlen'][8:10]}.{w['naechste_zahlen'][5:7]}. {name(w)}" for w in zahlen[:12]]
        if len(zahlen) > 12:
            zeilen.append(f"… und {len(zahlen) - 12} weitere")

    stufen_alt = state.get("woche_stufen")
    stufen_neu = {w["symbol"]: w.get("stufe") or 0 for w in items}
    if stufen_alt:
        neu_in_stufe = [w for w in items if (w.get("stufe") or 0) > stufen_alt.get(w["symbol"], w.get("stufe") or 0)]
        if neu_in_stufe:
            zeilen += ["", "<b>Neu in einer höheren Kaufstufe</b>"]
            zeilen += [f"• {name(w)}: {w['stufe_rueckgang']:.0f} % unter {'Allzeithoch' if w.get('stufe_basis') == 'ath' else '52-Wochen-Hoch'}" for w in neu_in_stufe[:8]]
    heiss = [w for w in items if w.get("heiss")]
    if heiss:
        zeilen += ["", f"▲ <b>Überkauft:</b> {', '.join(name(w) for w in heiss[:6])}"]

    log = state.get("woche_log", [])
    for art, titel, n in (("insider", "🟢 <b>Insider-Käufe</b>", 6), ("politiker", "🏛 <b>Politiker-Trades</b>", 5), ("13f", "🏦 <b>Neue Meldungen großer Investoren</b>", 4)):
        eintraege = [m["text"] for m in log if m["art"] == art]
        if eintraege:
            zeilen += ["", titel] + [f"• {t}" for t in eintraege[:n]]
            if len(eintraege) > n:
                zeilen.append(f"… und {len(eintraege) - n} weitere")

    zeilen += backtest.bericht_zeilen(bt)

    schon = state.get("woche_ideen", [])
    ideen = [x for x in entdecken if not x.get("in_watchlist") and (x.get("score") or 0) >= 70 and x["symbol"] not in schon][:3]
    if ideen:
        zeilen += ["", "<b>Neue Ideen für deine Recherche</b>"]
        for x in ideen:
            grund = html.escape((x.get("plus") or [x.get("kurz") or ""])[0])
            zeilen.append(f"💡 <b>{html.escape(x['name'])}</b> ({html.escape(x['kategorie'])}, Score {x['score']}/100): {grund}")

    repo = os.environ.get("GITHUB_REPOSITORY") or "JanSchnell/AktienTracker"
    owner, name_repo = repo.split("/")
    fuss = ["", "Automatisch aus festen Regeln erstellt, keine Kaufempfehlung.", f"https://{owner.lower()}.github.io/{name_repo}/"]
    # Telegram erlaubt 4096 Zeichen. Zeilenweise kürzen, damit keine Formatierung zerschnitten wird.
    while len("\n".join(zeilen + fuss)) > 3900:
        zeilen.pop()
    # Ideen rotieren: bereits genannte erst wieder nach längerer Zeit
    stand = {"woche_stufen": stufen_neu, "woche_ideen": (schon + [x["symbol"] for x in ideen])[-30:]}
    return "\n".join(zeilen + fuss), stand


# ---------------------------------------------------------------- 13F-Filings großer Investoren

def sec_get(url, as_json=True):
    r = requests.get(url, headers={"User-Agent": SEC_UA, "Accept-Encoding": "gzip, deflate"}, timeout=30)
    r.raise_for_status()
    time.sleep(0.15)  # SEC erlaubt max. 10 Anfragen/Sekunde
    return r.json() if as_json else r.content


def parse_13f_table(cik, acc):
    folder = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace('-', '')}"
    idx = sec_get(f"{folder}/index.json")
    xmls = [i["name"] for i in idx["directory"]["item"]
            if i["name"].lower().endswith(".xml") and "primary_doc" not in i["name"].lower()]
    if not xmls:
        return {}
    root = ET.fromstring(sec_get(f"{folder}/{xmls[0]}", as_json=False))
    ns = {"n": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {}
    p = "n:" if ns else ""
    pos = {}
    for it in root.findall(f".//{p}infoTable", ns):
        def g(tag):
            el = it.find(f".//{p}{tag}", ns)
            return el.text.strip() if el is not None and el.text else None
        if g("putCall"):
            continue  # Optionen auslassen, nur Aktienpositionen
        cusip = g("cusip")
        e = pos.setdefault(cusip, {"name": g("nameOfIssuer"), "klasse": g("titleOfClass"), "wert": 0, "stueck": 0})
        e["wert"] += float(g("value") or 0)
        e["stueck"] += float(g("sshPrnamt") or 0)
    # Manche Filer melden trotz SEC-Regel (seit 2023 in Dollar) noch in Tausend Dollar.
    preise = sorted(x["wert"] / x["stueck"] for x in pos.values() if x["stueck"])
    if preise and preise[len(preise) // 2] < 1:
        for x in pos.values():
            x["wert"] *= 1000
    return pos


def amendment_typ(cik, acc):
    """„RESTATEMENT“ (ersetzt die Meldung) oder „NEW HOLDINGS“ (ergänzt Positionen, z. B. nach erlaubter Geheimhaltung)."""
    folder = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace('-', '')}"
    idx = sec_get(f"{folder}/index.json")
    prim = [i["name"] for i in idx["directory"]["item"] if "primary_doc" in i["name"].lower() and i["name"].lower().endswith(".xml")]
    if not prim:
        return None
    root = ET.fromstring(sec_get(f"{folder}/{prim[0]}", as_json=False))
    el = next((e for e in root.iter() if e.tag.split("}")[-1] == "amendmentType"), None)
    return (el.text or "").strip().upper() if el is not None else None


def quartal_positionen(cik, meldungen_q):
    """Positionen eines Stichtags: ursprüngliche Meldung plus spätere Korrekturen (13F-HR/A), in Meldereihenfolge."""
    pos = {}
    for form, acc in meldungen_q:
        if form == "13F-HR":
            pos = parse_13f_table(cik, acc)
            continue
        typ = amendment_typ(cik, acc)
        teil = parse_13f_table(cik, acc)
        if typ and "RESTATEMENT" in typ:
            pos = teil
        else:
            for cusip, x in teil.items():
                e = pos.setdefault(cusip, {**x, "wert": 0, "stueck": 0})
                e["wert"] += x["wert"]
                e["stueck"] += x["stueck"]
    return pos


SPLIT_FAKTOREN = (2, 3, 4, 5, 8, 10, 15, 20, 25, 30, 40, 50)


def split_faktor(n, a):
    """Erkennt einen Aktiensplit zwischen zwei Stichtagen: Stückzahl genau ein glattes Vielfaches (±2 %),
    der Preis je Aktie fällt fast im selben Verhältnis (±25 %). Nur Splits, keine Zusammenlegungen,
    sonst würde ein halbierter Bestand bei steigendem Kurs fälschlich als Split gelten. Sonst 1."""
    if not (n["stueck"] and a["stueck"] and n["wert"] and a["wert"]):
        return 1
    r = n["stueck"] / a["stueck"]
    preis = (n["wert"] / n["stueck"]) / (a["wert"] / a["stueck"])
    for k in SPLIT_FAKTOREN:
        if abs(r / k - 1) < 0.02 and 0.8 < preis * k < 1.25:
            return k
    return 1


def investor_holdings(inv, state, meldungen):
    cik = str(inv["cik"]).zfill(10)
    sub = sec_get(f"https://data.sec.gov/submissions/CIK{cik}.json")
    r = sub["filings"]["recent"]
    # Neueste zuerst. Korrekturen (13F-HR/A) gehören zum Stichtag ihrer ursprünglichen Meldung.
    alle = [(r["form"][i], r["accessionNumber"][i], r["filingDate"][i], r["reportDate"][i])
            for i in range(len(r["form"])) if r["form"][i] in ("13F-HR", "13F-HR/A")]
    filings = [(acc, fdat, rdat) for form, acc, fdat, rdat in alle if form == "13F-HR"]
    if len(filings) < 1:
        raise RuntimeError("keine 13F-HR-Filings")
    (acc_neu, fdat, rdat) = filings[0]
    # 13F-NT nach der letzten eigenen Meldung: Die Positionen meldet inzwischen eine andere Gesellschaft
    nt = [r["filingDate"][i] for i in range(len(r["form"])) if r["form"][i] == "13F-NT" and r["filingDate"][i] > fdat]
    nur_nt_seit = min(nt) if nt else None
    stichtage = [rdat] + ([filings[1][2]] if len(filings) > 1 else [])
    je_stichtag = {d: [(form, acc) for form, acc, _, rd in reversed(alle) if rd == d] for d in stichtage}
    schluessel = ";".join(acc for d in stichtage for _, acc in je_stichtag[d])
    cache = state.setdefault("13f_cache", {})
    cached = cache.get(cik)
    if cached and cached.get("acc") == schluessel:
        return {**cached["ergebnis"], "nur_nt_seit": nur_nt_seit}

    neu = quartal_positionen(cik, je_stichtag[rdat])
    alt = quartal_positionen(cik, je_stichtag[stichtage[1]]) if len(stichtage) > 1 else {}
    gesamt = sum(x["wert"] for x in neu.values()) or 1
    pos = []
    for cusip in set(neu) | set(alt):
        n, a = neu.get(cusip), alt.get(cusip)
        sf = 1
        if n and not a:
            aenderung, delta = "neu", None
        elif a and not n:
            aenderung, delta = "verkauft", -100.0
        else:
            sf = split_faktor(n, a)
            delta = pct(n["stueck"], a["stueck"] * sf)
            aenderung = "aufgestockt" if delta and delta > 0.5 else "reduziert" if delta and delta < -0.5 else "unveraendert"
        src = n or a
        pos.append({
            "name": src["name"], "cusip": cusip, "aenderung": aenderung, "delta_stueck_pct": delta,
            "wert": n["wert"] if n else 0, "anteil": (n["wert"] / gesamt * 100) if n else 0,
            "stueck": n["stueck"] if n else 0, "stueck_vorher": a["stueck"] if a else 0,
            "split": (sf if n and a and sf != 1 else None),
        })
    pos.sort(key=lambda x: (-x["wert"], x["name"]))
    ergebnis = {
        "name": inv["name"], "person": inv.get("person"), "cik": cik,
        "filing_datum": fdat, "stichtag": rdat, "vorheriger_stichtag": filings[1][2] if len(filings) > 1 else None,
        "gesamtwert": gesamt, "positionen": pos,
        "link": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={cik}&type=13F-HR",
    }
    if cached and state.get("initialisiert") and (cached.get("ergebnis") or {}).get("stichtag") != rdat:
        # Lange Depots kurz halten: je Art nur wenige Namen
        kurz = []
        for titel, art in (("neu", "neu"), ("komplett verkauft", "verkauft")):
            namen = [html.escape(x["name"]) for x in pos if x["aenderung"] == art]
            if namen:
                kurz.append(f"{titel} {', '.join(namen[:4])}" + (f" +{len(namen) - 4}" if len(namen) > 4 else ""))
        meldungen.append({"art": "13f", "text": f"{html.escape(inv['name'])} (Stichtag {rdat}): " + ("; ".join(kurz) or "nur Änderungen an bestehenden Positionen")})
    cache[cik] = {"acc": schluessel, "ergebnis": ergebnis}
    return {**ergebnis, "nur_nt_seit": nur_nt_seit}


# ---------------------------------------------------------------- Hauptprogramm

def branchen_kgv(entdecken, breit=None):
    """Median des erwarteten KGV je Branche (Industry) und je Sektor (mindestens 4 Werte).
    Grundlage: Watchlist, Ideen und die rund 690 Index-Aktien, damit der Vergleich nicht nur aus wenigen,
    oft wachstumsstarken Ideen besteht. Jede Aktie zählt einmal."""
    out = {}
    alle = {}
    for x in list(breit or []) + list(entdecken):
        alle[x.get("symbol", "").upper()] = x
    for ebene, feld in (("branche", "branche"), ("sektor", "sektor")):
        gruppen = {}
        for x in alle.values():
            k = (x.get("m") or {}).get("kgv_erwartet")
            if x.get(feld) and k and 0 < k < 200:
                gruppen.setdefault(x[feld], []).append(k)
        out[ebene] = {s: {"median": median(v), "n": len(v)} for s, v in gruppen.items() if len(v) >= 4}
    return out


def etf_daten(now):
    """ETF-Bereich der Webseite: Kennzahlen und Monatskurse der ETF-Liste (config/etfs.json)."""
    liste = (load_json(CONFIG / "etfs.json", {}) or {}).get("etfs", [])
    if not liste:
        return
    werte, fehler = etfs.erzeugen(liste, lambda sym: gesamtrendite_reihe(lade_historie(yf.Ticker(sym))))
    save_json(OUT / "etfs.json", {"aktualisiert": now, "etfs": werte, "fehler": fehler})


def main():
    watch = load_json(CONFIG / "watchlist.json")["werte"]
    rules = load_json(CONFIG / "rules.json")
    investors = (load_json(CONFIG / "investors.json", {}) or {}).get("investoren", [])
    state = load_json(STATE_FILE, {}) or {}
    profiles = load_profiles()
    BRANCHEN_KGV.clear()
    alt = state.get("branchen_kgv") or {}
    # Älteres Format: nur Sektoren
    BRANCHEN_KGV.update(alt if "sektor" in alt else {"sektor": alt, "branche": {}})
    meldungen, fehler, items, politik = [], [], [], []
    # Frühere Alarm-Stände ablösen: die Stufen dienen einmalig als Vergleich für den ersten Bericht
    alte_stufen = state.pop("stufen", None)
    if alte_stufen and "woche_stufen" not in state:
        state["woche_stufen"] = alte_stufen
    state.pop("heiss", None)
    # Kaufstufen für Aktien beziehen sich jetzt aufs 52-Wochen-Hoch: alter Vergleichsstand passt nicht mehr
    if state.get("stufen_basis") != "etf_ath_aktie_52w":
        state.pop("woche_stufen", None)
        state["stufen_basis"] = "etf_ath_aktie_52w"

    benchmarks_laden()
    for e in watch:
        try:
            items.append(process_ticker(e, rules, state, meldungen, profiles, politik))
            print("ok   ", e["symbol"])
        except Exception as ex:
            fehler.append({"symbol": e["symbol"], "fehler": scrub(ex)})
            print("FEHLER", e["symbol"], scrub(ex))
    state["politiker_init"] = True

    inv_out = []
    for inv in investors:
        try:
            # Beschreibung frisch aus der Konfiguration, das Filing-Ergebnis kann aus dem Cache kommen
            inv_out.append({**investor_holdings(inv, state, meldungen), "person": inv.get("person"), "kurz": inv.get("kurz"), "beschreibung": inv.get("beschreibung")})
            print("ok    13F", inv["name"])
        except Exception as ex:
            fehler.append({"symbol": f"13F {inv['name']}", "fehler": scrub(ex)})
            print("FEHLER 13F", inv["name"], scrub(ex))

    entdecken = scan_universe(watch, rules, profiles, items, state)
    state["branchen_kgv"] = branchen_kgv(entdecken)
    # Rang des Scores unter den Index-Aktien (Stand des letzten Laufs, nur gleiche Score-Version)
    vorrat = [x for x in (load_json(CACHE / "breit.json", {}) or {}).values() if x.get("sv") == SCORE_VERSION]
    rang = score_raenge(x.get("score") for x in vorrat)
    if rang:
        for x in entdecken:
            x["score_rang"] = rang(x.get("score"))
        for w in items:
            if w.get("screen"):
                w["screen"]["score_rang"] = rang(w["screen"].get("score"))
    alarme = alarme_pruefen(items, datetime.now(timezone.utc))
    maerkte = maerkte_laden()
    telegram_pruefen()
    now =datetime.now(timezone.utc).isoformat(timespec="minutes")
    namen = {e["symbol"]: e["name"] for e in watch}
    for x in politik:
        x["name"] = namen.get(x["symbol"], x["symbol"])
    politik.sort(key=lambda x: (x.get("gemeldet") or "", x.get("datum") or ""), reverse=True)
    save_json(OUT / "overview.json", {"aktualisiert": now, "regeln": rules, "werte": items, "fehler": fehler, "fx": wechselkurse(items, entdecken), "alarme": alarme, "maerkte": maerkte, "telegram": TG_STATUS,
                                      "repo": os.environ.get("GITHUB_REPOSITORY") or "JanSchnell/AktienTracker"})
    save_json(OUT / "investoren.json", {"aktualisiert": now, "investoren": inv_out, "politiker": politik})
    save_json(OUT / "entdecken.json", {"aktualisiert": now, "werte": entdecken})
    etf_daten(now)
    breit = []
    try:
        breit = scan_breit(watch, entdecken, rules)
        rang = score_raenge(x.get("score") for x in breit if x.get("sv") == SCORE_VERSION)
        if rang:
            for x in breit:
                x["score_rang"] = rang(x.get("score")) if x.get("sv") == SCORE_VERSION else None
        save_json(OUT / "breit.json", {"aktualisiert": now, "werte": breit})
    except Exception as ex:
        print("FEHLER Filter-Universum", scrub(ex))
    # Branchenvergleich fürs nächste Mal über alle Index-Aktien (Cache enthält auch Watchlist und Ideen)
    try:
        state["branchen_kgv"] = branchen_kgv(entdecken, (load_json(CACHE / "breit.json", {}) or {}).values())
    except Exception as ex:
        print("FEHLER Branchen-KGV", scrub(ex))
    # Backtest-Protokoll: wöchentlicher Schnappschuss von Score und Kaufstufen, Auswertung nach 3, 6 und 12 Monaten
    bt = None
    try:
        bench_stand = {k: float(v.iloc[-1]) for k, v in BENCH.items() if v is not None and len(v)}
        bt = backtest.lauf(ROOT / "state" / "backtest.json", woche_key(datetime.now(timezone.utc)), entdecken, breit, items,
                           rules["stufen"], bench_stand, tier_for, sorted((OUT / "werte").glob("*.json")),
                           len(breit) >= 400 and all(x.get("sv") == SCORE_VERSION for x in breit), SCORE_VERSION,
                           load_json(CACHE / "breit.json", {}) or {})
        save_json(OUT / "backtest.json", bt)
    except Exception as ex:
        print("FEHLER Backtest", scrub(ex))

    if state.get("initialisiert"):
        state["woche_log"] = (state.get("woche_log", []) + meldungen)[-200:]
    jetzt = datetime.now(timezone.utc)
    erzwungen = os.environ.get("WOCHENBERICHT") == "true"
    if erzwungen or (state.get("initialisiert") and jetzt.weekday() in (6, 0) and state.get("woche_gesendet") != woche_key(jetzt)):
        text, stand = wochenbericht(items, entdecken, state, jetzt, bt)
        # Scheitert das Senden, bleibt alles gesammelt und der nächste Lauf versucht es erneut.
        # Ein manueller Test ändert nichts am regulären Bericht.
        if telegram(text) and not erzwungen:
            state.update(stand, woche_gesendet=woche_key(jetzt), woche_log=[])
    state["initialisiert"] = True
    save_json(STATE_FILE, state)
    uebersetzen.speichern()
    print(f"Fertig: {len(items)} Werte, {len(inv_out)} Investoren, {len(fehler)} Fehler, {len(meldungen)} neue Meldungen für den Wochenbericht.")
    return 0 if items else 1


if __name__ == "__main__":
    sys.exit(main())
