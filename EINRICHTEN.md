# Deine eigene Finanzen-Seite einrichten

Diese Anleitung ist für dich, wenn du die Finanzen-Seite (Aktien, ETFs, Rechner) **für dich selbst** haben willst. Am Ende hast du:

- eine eigene Webseite mit **deiner** Watchlist (auch auf dem Handy wie eine App)
- automatische Updates mehrmals pro Werktag
- Telegram-Nachrichten bei deinen Preisalarmen und sonntags einen Wochenbericht

Alles ist kostenlos und dauert etwa **20 Minuten**. Programmieren musst du nicht können, du klickst nur im Browser.

> Das Tool kauft und verkauft nichts und ist keine Anlageberatung. Es zeigt Daten und wendet deine eigenen Regeln an.

---

## Schritt 1: GitHub-Konto anlegen

1. Auf [github.com](https://github.com) gehen und auf **Sign up** klicken.
2. E-Mail, Passwort und einen Benutzernamen wählen. Den **Benutzernamen** brauchst du später, er steht nachher in der Adresse deiner Webseite.
3. Die E-Mail bestätigen.

## Schritt 2: Eigene Kopie erstellen

1. Den Link zur Vorlage öffnen, den du bekommen hast (`github.com/JanSchnell/AktienTracker`).
2. Oben rechts auf den grünen Knopf **Use this template → Create a new repository** klicken.
3. Einstellungen:
   - **Repository name:** z. B. `finanzen`
   - Sichtbarkeit: **Public** (nur so ist die Webseite kostenlos)
4. Auf **Create repository** klicken.

Jetzt hast du eine eigene Kopie. Was du darin änderst, betrifft nur dich.

> **Gut zu wissen:** Weil das Repository öffentlich ist, kann jeder mit dem Link deine Watchlist und deine Preisalarme sehen. Depotdaten, Kontostände oder Ähnliches gibt es im Tool nicht.

## Schritt 3: Alte Daten aus der Vorlage löschen

Die Kopie enthält noch den Zwischenstand und einen Preisalarm aus der Vorlage. Die setzt du einmal zurück:

**a) Zwischenstand leeren**
1. In deinem Repository auf den Ordner `state` und dann auf `state.json` klicken.
2. Oben rechts auf das **Stift-Symbol** (Bearbeiten) klicken.
3. Den gesamten Inhalt löschen (Strg+A, dann Entf) und nur das hier eintragen:
   ```
   {}
   ```
4. Oben rechts auf **Commit changes…** und nochmal **Commit changes** klicken.

**b) Preisalarme leeren**
1. Den Ordner `config` und dann `alarme.json` öffnen und wieder auf den Stift klicken.
2. Den gesamten Inhalt ersetzen durch:
   ```
   {
     "alarme": []
   }
   ```
3. **Commit changes** klicken.

## Schritt 4: Webseite einschalten

1. In deinem Repository oben auf **Settings** klicken.
2. Links im Menü auf **Pages** klicken.
3. Bei **Source** die Option **GitHub Actions** auswählen.

## Schritt 5: Telegram-Bot anlegen

Damit bekommst du die Nachrichten aufs Handy.

1. In Telegram nach **@BotFather** suchen und den Chat öffnen.
2. `/newbot` schicken und den Anweisungen folgen (Name und Benutzername für deinen Bot, der Benutzername muss auf `bot` enden).
3. BotFather schickt dir einen **Token**, das ist eine lange Zeichenkette wie `123456789:ABCdef…`. **Den Token niemandem zeigen**, damit kann jeder Nachrichten über deinen Bot verschicken.
4. Deinen neuen Bot in Telegram öffnen und ihm irgendeine Nachricht schicken, z. B. „Hallo“.
5. Im Browser diese Adresse öffnen, dabei `DEIN_TOKEN` durch deinen Token ersetzen:
   ```
   https://api.telegram.org/botDEIN_TOKEN/getUpdates
   ```
6. In dem Text, der erscheint, nach `"chat":{"id":` suchen. Die Zahl dahinter ist deine **Chat-ID** (z. B. `987654321`).
   Steht dort nur `"result":[]`, schick dem Bot noch eine Nachricht und lade die Seite neu.

## Schritt 6: Geheime Daten hinterlegen

Token und Chat-ID kommen nicht in eine Datei, sondern in einen geschützten Bereich, den niemand sehen kann.

1. In deinem Repository auf **Settings → Secrets and variables → Actions** gehen.
2. Auf **New repository secret** klicken und diese drei Einträge anlegen (jeweils **Name** und **Secret** ausfüllen, dann **Add secret**):

| Name | Was du einträgst |
|---|---|
| `TELEGRAM_BOT_TOKEN` | den Token von BotFather |
| `TELEGRAM_CHAT_ID` | deine Chat-ID |
| `SEC_USER_AGENT` | `AktienTracker` und deine E-Mail, z. B. `AktienTracker max@beispiel.de` |

Den letzten Eintrag verlangt die US-Börsenaufsicht SEC, damit das Tool ihre Daten zu Insider-Käufen und großen Investoren abrufen darf.

## Schritt 7: Erster Lauf

1. In deinem Repository oben auf **Actions** klicken.
2. Falls ein Hinweis kommt, dass Workflows deaktiviert sind: auf **I understand my workflows, go ahead and enable them** klicken.
3. Links auf **Daten aktualisieren** und rechts auf **Run workflow → Run workflow** klicken.
4. 2–4 Minuten warten, bis der Lauf einen grünen Haken hat.

Deine Webseite ist dann erreichbar unter:

```
https://DEIN-BENUTZERNAME.github.io/finanzen/
```

(Den Teil `finanzen` ersetzen, falls du in Schritt 2 einen anderen Namen gewählt hast.)

Der erste Lauf merkt sich nur den Ausgangszustand und schickt noch keine Nachrichten. Ab dann meldet er nur **Neues**.

**Auf dem Handy:** Die Seite im Browser öffnen und **Zum Startbildschirm hinzufügen** wählen. Dann startet sie wie eine App.

## Schritt 8: Deine eigenen Werte eintragen

Die Kopie startet mit einer Beispiel-Watchlist. Am einfachsten passt du sie direkt auf der Webseite an: Werte hinzufügen oder entfernen öffnet ein vorausgefülltes GitHub-Formular. Das schickst du ab, und beim nächsten Lauf ist der Wert drin oder weg.

Alternativ direkt in der Datei:

1. `config/watchlist.json` öffnen und auf den Stift klicken.
2. Werte nach diesem Muster ergänzen oder löschen:
   ```
   { "symbol": "SAP.DE", "name": "SAP", "typ": "aktie", "kategorie": "Software" },
   ```
   Das **Symbol** findest du auf [finance.yahoo.com](https://finance.yahoo.com). Deutsche Börse endet auf `.DE`, Amsterdam auf `.AS`, US-Aktien haben keine Endung (z. B. `NVDA`). Bei `typ` steht `aktie` oder `etf`.
3. **Commit changes** klicken.

**Kaufstufen anpassen:** In `config/rules.json` legst du fest, ab welchem Rückgang vom Allzeithoch eine Stufe erreicht ist (`ab_prozent`) und mit welchen Beträgen du rechnest (`grundbetrag`, `faktor`). Die Werte dort sind nur Beispiele.

---

## Wenn etwas nicht klappt

- **Lauf mit rotem Kreuz unter Actions:** Draufklicken, dann siehst du, an welchem Schritt es hängt. Oft ist es ein Tippfehler bei den Secrets oder in einer JSON-Datei, z. B. ein fehlendes Komma oder Anführungszeichen. Ab und zu liefert Yahoo auch einfach keine Daten, dann klappt es beim nächsten Lauf.
- **Webseite zeigt 404:** Prüfen, ob in Schritt 4 wirklich **GitHub Actions** ausgewählt ist, und ob der erste Lauf grün durchgelaufen ist.
- **Keine Telegram-Nachrichten:** Normal nach dem ersten Lauf. Danach Token und Chat-ID prüfen, und ob du dem Bot schon einmal geschrieben hast.

## Updates

Deine Kopie ist unabhängig vom Original. Verbesserungen am Original kommen nicht automatisch bei dir an. Wenn es etwas Neues gibt, melde dich einfach.
