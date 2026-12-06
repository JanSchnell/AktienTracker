# Finanzen

Deine Finanzen auf einer Seite, in fünf Bereichen: **Start**, **Aktien** (Watchlist, Mein Depot, Ideen, Filter, Vergleich, Dividenden, Große Investoren, Alarme, Kaufregeln), **ETFs**, **Rechner** und **Wissen** (Artikel und Lexikon). Oben rechts: Hell/Dunkel, Einstellungen und eine **Suche über alles** (Aktien, ETFs, Rechner, Begriffe, Artikel und Seiten; Enter öffnet den ersten Treffer).

Menü: **Start** (Überblick) · **Aktien** · **ETFs** · **Rechner** · **Wissen**. Auf dem Handy steht es als Leiste unten.

**Startseite**: Märkte (DAX, S&P 500, MSCI World, Nasdaq 100, Euro Stoxx 50, Gold, Euro/Dollar) mit Mini-Verlauf und großem Diagramm (1 Monat bis 1 Jahr, markierbar), die Watchlist als Kacheln mit 3-Monats-Verlauf (sortierbar), eine Zeitleiste mit Quartalszahlen und ausgelösten Alarmen sowie „Zuletzt angesehen“ (nur auf dem Gerät gespeichert).

**Watchlist**: Schnellfilter als Knöpfe mit Anzahl (In Kaufstufe, Score ab 70, Kurs rutscht, Zahlen bald, …) sowie eine Auswahlliste für die Branche, Ansicht als Tabelle oder als Kacheln mit Verlauf und Hinweise (Klumpenrisiko, Budget) in einem Kasten.

**Einstellungen** (Regler-Symbol oben rechts): Hell, Dunkel oder automatisch nach Gerät, Akzentfarbe, Schriftgröße, kompakte Abstände und die Startseite. Gilt nur für das jeweilige Gerät. Der Knopf mit Sonne/Mond schaltet schnell zwischen Hell und Dunkel um.

**ETFs**: 21 bekannte ETFs (Welt, Schwellenländer, USA, Europa, Dividende, Anleihen, Geldmarkt, Gold) mit Kosten, Renditen, Schwankung und größtem Verlust. Dazu ein Vergleich von bis zu vier ETFs, ein Sparplan mit echten Kursen der Vergangenheit sowie Überschneidung und Mix zweier ETFs. Die Liste mit Kosten und Regionen steht in `config/etfs.json`.

**Rechner** (laufen nur im Browser, Eingaben bleiben auf dem Gerät): Sparrechner, Entnahmeplan, finanzielle Unabhängigkeit (FIRE), Inflation, Rentenlücke, Dividenden, Abgeltungsteuer & Vorabpauschale, Baufinanzierung, Kaufnebenkosten, Mieten oder kaufen, Auto kaufen/finanzieren/leasen (mit Listenpreis und Nachlass, geschätztem Restwert nach Antrieb, Alter und Kilometern sowie geschätzter Leasingrate über den Leasingfaktor, dazu Richtwerte für Leasingraten, Restwert und Finanzierungsraten), Auto-Gesamtkosten, dazu Rebalancing (nur kaufen, kaufen und verkaufen oder Sparrate aufteilen), Gesetzliche Rente (netto, mit Abschlägen und Besteuerungsanteil), ETF oder private Rentenversicherung (inklusive Kombination mit Sofortrente), Wie viel Haus kann ich mir leisten? und Firmenwagen (1-%-Regel für Verbrenner, Hybrid, Elektro). Der Sparrechner dient mit Sparrate 0 auch als Zins- und Renditerechner. Die Seite passt sich an Handy, Tablet und große Monitore an (auf großen Bildschirmen etwas breiter und mit größerer Schrift). Jeder Rechner hat „Was möchtest du berechnen?“ (z. B. nötige Sparrate statt Endkapital), Schieberegler, erweiterte Einstellungen, eine Bandbreite, einen Ergebnissatz, Tabelle (Jahre/Monate, als CSV), „Als Vergleich merken“ und einen Link zum Teilen.

**Merkliste auf diesem Gerät**: Über „＋ Wert hinzufügen“, den Stern ☆ im Filter oder „☆ Merken“ in der Kurzansicht lässt sich jede der rund 690 Index-Aktien und jede Idee mit einem Klick merken, ohne GitHub. Gemerkte Werte stehen unter der Watchlist-Tabelle und auf der Startseite, mit der Veränderung seit dem Merken. Für Telegram-Alarme und die volle Analyse bleibt die dauerhafte Aufnahme über GitHub.

**Mein Depot** (Aktien → Mein Depot): Käufe, Verkäufe und Dividenden von Hand oder als CSV-Datei der Bank einlesen (Datum, Symbol oder ISIN, Art, Stück, Kurs, Betrag, Gebühren; Vorlage zum Herunterladen). Zeigt Depotwert, Einstand (Durchschnittsmethode), Gewinn, realisierte Gewinne, erhaltene und erwartete Dividenden, die Aufteilung und wie sich Käufe in einer Kaufstufe seitdem im Vergleich zu den übrigen Käufen entwickelt haben. Die Daten liegen **nur im Browser** (localStorage), nie auf GitHub; Sicherung über „Als CSV sichern“. Stückzahlen erscheinen auch im Dividendenkalender, auf der Detailseite und auf der Startseite.

**Wissen**: Sechs kurze Artikel mit Beispielen und Links zu den Rechnern: Steuern auf Kapitalerträge (Abgeltungsteuer, Pauschbetrag, Teilfreistellung, Vorabpauschale, Verlusttöpfe, Quellensteuer, mit Beispielrechner Schritt für Schritt), ETFs in fünf Minuten, Zinseszins und Inflation, Altersvorsorge, Risiko und Rebalancing, Immobilie kaufen.

**Interaktive Diagramme**: In Kurs-, Index-, Vergleichs- und Rechner-Diagrammen kann man einen Zeitraum mit der Maus oder dem Finger markieren. Dann erscheinen Veränderung in % und €, Rendite pro Jahr und größter Rückgang. Mit „Hineinzoomen“ wird nur dieser Zeitraum gezeigt, Doppelklick setzt zurück.

Für die Watchlist werden mehrmals täglich automatisch geladen:

- **Kurse** und **Rückgang vom Allzeithoch** mit Einstufung nach deinen Kaufstufen (‑10 / ‑20 / ‑30 % …)
- **Quartalszahlen**: Umsatz, Margen, Gewinn je Aktie, Free Cashflow, Wachstum, Trend-Ampel, Termin der nächsten Zahlen, Analysten-Kursziele
- **Insider-Trades** (US-Werte): Manager, die eigene Aktien kaufen oder verkaufen
- **13F-Filings großer Investoren**: Berkshire Hathaway, Pershing Square (Ackman), Duquesne (Druckenmiller) usw. Neu, aufgestockt, reduziert, verkauft
- **Unternehmensprofile**: Was macht die Firma, wie verdient sie Geld, Burggraben, Markt, Pläne, CEO, Management, Gegenargumente (`config/profiles/`)
- **Überblick** oben auf jeder Detailseite: vier Karten (Daten-Score mit Bausteinen und Platz in der Watchlist, Kaufstufe, letzte Zahlen, Bewertung), „Dafür spricht / Dagegen spricht“ und „Auf einen Blick“ (drei Sätze zu Geschäft, Bewertung und Kurs, immer mit Zahl und Vergleichswert). Abschnitte nach Wichtigkeit geordnet, die Chip-Leiste oben markiert beim Scrollen den aktuellen Abschnitt
- **Daten-Score** (0–100): vier Bausteine (Wachstum, Qualität, Bewertung, Bilanz), für Watchlist, Ideen und Index-Aktien gleich berechnet und damit vergleichbar, mit Rang unter den Index-Aktien. Punkte steigen gleichmäßig statt in Stufen. Kurstrend, letzte Zahlen und Kennzahlen-Check stehen daneben, zählen aber nicht mit (sonst sinkt der Score genau dann, wenn eine Kaufstufe erreicht wird)
- **Was ist eingepreist?** (umgekehrte DCF-Rechnung): Welches Gewinnwachstum der heutige Kurs voraussetzt, bei einstellbarer Wunschrendite, im Vergleich zum bisherigen Wachstum des Gewinns je Aktie
- **Geldfluss-Diagramm** (Detailseite → Geschäftszahlen): zeigt je Geschäftsjahr als Fluss-Diagramm, wie aus dem Umsatz über Herstellungs-, Forschungs-, Vertriebs- und Verwaltungskosten, Zinsen und Steuern der Nettogewinn wird, und wohin der operative Cashflow geht (Investitionen, Free Cashflow, Dividenden, Aktienrückkäufe, Rest). Die Breite jedes Bands entspricht dem Betrag.
- **Kennzahlen-Check**: Umsatz-/Gewinnwachstum, Margen, Free Cashflow, CapEx, Schulden, Verwässerung, Bewertung, Insider-Anteil, automatisch mit Ampel
- **Jahreszahlen** (ca. 4 Jahre) und **Management** (live)
- **SEC-Quartalszahlen** (US-Werte): zehn Jahre Umsatz und Gewinn je Aktie je Quartal, ergänzen fehlende Yahoo-Werte (Gewinn je Aktie, Vorjahresvergleich) und dienen zum Abgleich. **Datencheck** mit Plausibilitätsregeln: Abweichung Yahoo/SEC über 10 %, veraltete Zahlen, große Sprünge, auffälliges KGV, Bilanz in anderer Währung. Im Kaufstufen-Rückblick wird damit auch die Ampel-Sperre nachgebildet (nach den damals gemeldeten Zahlen)
- **Politiker-Trades** (US-Kongress, STOCK Act) über die freie Bargo-API
- **Überhitzungs-Hinweise** 🔥, wenn ein Wert weit über der 200-Tage-Linie liegt (Anlass zum Prüfen, kein Verkaufssignal)
- **Rückblick auf die Kaufstufen**: Was hätte Kaufen bei jeder Stufe in den letzten 20 Jahren gebracht, nach 1, 3, 6 und 12 Monaten, verglichen mit dem Index und mit „an irgendeinem Tag gekauft“. Auf der Seite „Kaufregeln“ ein ehrlicher Gesamt-Rückblick: Median statt nur Durchschnitt, Watchlist (selbst ausgewählt) getrennt von den rund 690 Index-Aktien, dazu die getestete Variante mit Stufen nach der Schwankung jeder Aktie (schnitt schlechter ab, deshalb bleiben feste Stufen)
- **Rückgang einordnen**: Ist bei einer Kaufstufe auch der Gewinn je Aktie gefallen (dann sinkt das KGV kaum)? Fällt der Kurs noch (unter der 200-Tage-Linie)?
- **Vergleich mit dem Index** (S&P 500 bzw. MSCI World, inkl. Dividenden): Zeiträume, Kalenderjahre, Rückgänge
- **Kurs und Gewinn**: Kurs gegen Gewinn je Aktie × eigenes Median-KGV (US-Werte über die SEC mit 15+ Jahren)
- **Prüfprofil**: sechs Bereiche mit je bis zu sechs Ja/Nein-Prüfungen als Netzdiagramm, dazu der **Piotroski F-Score**
- **Dividende**: Zahlungen je Jahr, Wachstum, Jahre ohne Kürzung, Ausschüttungsquote
- **Dividendenkalender** (Aktien → Dividenden): nächster Ex-Tag (angekündigt oder aus dem üblichen Abstand geschätzt), Zahltag, Betrag, Rhythmus, Rendite und eine Vorschau auf zwölf Monate. Ex-Tage und Zahltage stehen auch unter „Was ansteht“ auf der Startseite
- **Branchenvergleich**: Das erwartete KGV wird mit dem Median der Branche verglichen. Grundlage sind Watchlist, Ideen und die rund 690 Index-Aktien (mindestens 4 Werte je Branche, sonst der Sektor)
- **Offizielle Kurzbeschreibung** von Yahoo auf Deutsch: kostenlos automatisch übersetzt (Google-Übersetzer, ersatzweise MyMemory), jeder Text nur einmal, gemerkt in `state/uebersetzungen.json`. Das englische Original lässt sich aufklappen. Neue Werte sind nach ein, zwei Läufen übersetzt
- **Konkurrenzvergleich** und ein **Filter** über Watchlist, Ideen und rund 690 Aktien aus S&P 500, DAX, Euro Stoxx 50, SMI und FTSE 100 (die Index-Aktien werden pro Lauf in Stapeln aktualisiert, beim ersten Mal dauert es ein paar Läufe, bis alle da sind)
- **Regel-Check (Backtest)** im Hintergrund: Jede Woche wird festgehalten, welche Aktien welchen Daten-Score hatten und welche in einer Kaufstufe lagen. Nach 3, 6 und 12 Monaten wird mit dem Index verglichen. Das Ergebnis steht im Wochenbericht, das Protokoll in `state/backtest.json`
- **Werte selbst hinzufügen/entfernen** über die Webseite (öffnet ein vorausgefülltes GitHub-Issue, das automatisch verarbeitet wird)
- **Telegram**: sofort nur bei selbst gesetzten Preisalarmen, alles andere (neue Kaufstufen, überkaufte Werte, Insider, Politiker, 13F, Quartalszahlen, neue Ideen) gesammelt im Wochenbericht am Sonntag

Das Tool **kauft und verkauft nichts** und ist keine Anlageberatung. Es zeigt Daten und wendet deine eigenen Regeln an.

## Dateien

| Datei | Zweck |
|---|---|
| `config/watchlist.json` | Deine Werte (Yahoo-Ticker, Name, Typ, Kategorie) |
| `config/rules.json` | Kaufstufen und Grundbeträge |
| `config/berichte.json` | Berichtsrhythmus und nächster Termin, wenn Yahoo kein künftiges Datum kennt |
| `config/etfs.json` | ETF-Liste mit Kosten (TER), Ertragsverwendung und ungefähren Regionen |
| `config/investors.json` | Beobachtete Investoren (SEC-CIK-Nummer) |
| `scripts/update.py` | Lädt alle Daten und schickt Telegram-Nachrichten |
| `scripts/analyse.py` | Gewinnlinie, F-Score, Prüfprofil, Dividenden, Indexvergleich, Rückblick |
| `docs/` | Die Webseite (Dashboard) |
| `docs/rechner.js` | Alle Finanzrechner |
| `docs/rechner-mehr.js` | Rebalancing, Gesetzliche Rente, ETF oder Rentenversicherung, Haus leisten, Firmenwagen |
| `docs/rechner-kern.js` | Gemeinsamer Rechner-Aufbau: Formular, Ergebnis, Diagramm, Steuer- und Sparplan-Berechnung |
| `docs/wissen.js` | Bereich Wissen (Artikel) |
| `docs/merkliste.js` | Merkliste auf diesem Gerät (Index-Aktien und Ideen mit einem Klick merken) |
| `docs/diagramm.js` | Markieren, Auswerten und Zoomen in Diagrammen |
| `docs/ueberblick.js` | Detailseite: Überblick-Karten oben |
| `docs/watchlist.js` | Watchlist: Schnellfilter, Branchenauswahl, Kachelansicht |
| `docs/geldfluss.js` | Geldfluss-Diagramm (Umsatz → Gewinn, Cashflow → Verwendung) |
| `docs/start.js` | Startseite |
| `docs/etf.js` | ETF-Bereich |
| `docs/darstellung.js` | Einstellungen: Hell/Dunkel, Akzentfarbe, Schrift, Dichte, Startseite |
| `scripts/etfs.py` | Kennzahlen und Monatskurse der ETFs |
| `config/filter_universum.json` | Index-Aktien für den Filter |
| `scripts/uebersetzen.py` | Firmenbeschreibungen ins Deutsche übersetzen (mit Zwischenspeicher) |
| `scripts/backtest.py` | Regel-Check: Score und Kaufstufen gegen den Index |
| `.github/workflows/update.yml` | Automatischer Lauf 4× pro Werktag |

## Einrichtung (einmalig, ca. 15 Minuten)

### 1. GitHub-Repository anlegen
1. Auf [github.com](https://github.com) ein kostenloses Konto anlegen.
2. Oben rechts **+ → New repository**, Name z. B. `finanzen`, Sichtbarkeit **Public**, dann **Create repository**.
   (Die Seite ist kostenlos nur mit öffentlichem Repository. Jeder mit dem Link kann dann deine Watchlist sehen, aber keine Depotdaten, denn die gibt es hier nicht.)
3. Dateien hochladen, z. B. mit diesen Befehlen in diesem Ordner (Adresse anpassen):
   ```bash
   git init -b main
   git add .
   git commit -m "Finanzen"
   git remote add origin https://github.com/DEIN-NAME/finanzen.git
   git push -u origin main
   ```

### 2. Webseite aktivieren
Im Repository: **Settings → Pages → Source: „GitHub Actions“**.

### 3. Telegram-Bot (für Benachrichtigungen)
1. In Telegram **@BotFather** öffnen, `/newbot` senden, Namen vergeben. Du bekommst einen **Token**.
2. Deinem neuen Bot eine beliebige Nachricht schicken (z. B. „Hallo“).
3. Im Browser `https://api.telegram.org/bot<TOKEN>/getUpdates` öffnen. Bei `"chat":{"id":…}` steht deine **Chat-ID**.
4. Im Repository: **Settings → Secrets and variables → Actions → New repository secret**:
   - `TELEGRAM_BOT_TOKEN` = der Token
   - `TELEGRAM_CHAT_ID` = die Chat-ID
   - `SEC_USER_AGENT` = `AktienTracker deine@email.de` (die SEC verlangt eine Kontaktangabe für ihre Datenschnittstelle)

### 4. Erster Lauf
**Actions → „Daten aktualisieren“ → Run workflow.** Nach 2–4 Minuten ist die Seite erreichbar unter
`https://DEIN-NAME.github.io/finanzen/`. Auf dem Handy über „Zum Startbildschirm hinzufügen“ wie eine App nutzen.

Der erste Lauf merkt sich nur den Ausgangszustand und schickt keine Nachrichten. Ab dann meldet er nur **Neues**.

## Anpassen

- **Watchlist ändern:** `config/watchlist.json` auf GitHub öffnen → Stift-Symbol → bearbeiten → „Commit changes“. Die Seite aktualisiert sich automatisch.
  Ticker findest du auf [finance.yahoo.com](https://finance.yahoo.com) (z. B. `SAP.DE`, `ASML.AS`, `NVDA`).
- **Regeln ändern:** `config/rules.json`, Felder `ab_prozent`, `faktor`, `grundbetrag`.
- **Zeiten ändern:** `cron`-Zeilen in `.github/workflows/update.yml` (Zeiten in UTC).

## Lokal testen

```bash
pip install -r requirements.txt
python scripts/update.py
python -m http.server 8765 --directory docs
```
Dann `http://localhost:8765` öffnen.

## Grenzen

- Yahoo Finance ist eine inoffizielle, kostenlose Quelle. Gelegentlich fehlen Werte oder ein Lauf schlägt fehl. Der nächste Lauf holt das nach.
- Quartalszahlen gibt es für die letzten ~5 Quartale. Insider-Daten nur für US-Werte.
- 13F-Daten erscheinen bis zu 45 Tage nach Quartalsende und enthalten nur US-Aktien.
- Politiker-Trades: Dafür gibt es keine verlässliche kostenlose Schnittstelle. Auf jeder Unternehmensseite ist ein Link zu Capitol Trades.
