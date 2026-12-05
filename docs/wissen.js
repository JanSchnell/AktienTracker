"use strict";

// Bereich „Wissen“: kurze Artikel zu den wichtigsten Geldthemen, mit Beispielen und Links zu den Rechnern.
// Nutzt Hilfsfunktionen aus app.js und rechner-kern.js, die erst beim Aufruf gebraucht werden.

const pct2 = (x) => fmt(x * 100, 3) + " %";

const WISSEN = [
  {
    id: "steuern", icon: "🧾", titel: "Steuern auf Kapitalerträge", kurz: "Abgeltungsteuer, Pauschbetrag, Teilfreistellung, Vorabpauschale und Verlusttöpfe: wie viel Steuer auf Zinsen, Dividenden und Kursgewinne anfällt.",
    rechner: ["steuer", "sparplan", "dividende", "rebalancing"], lexikon: ["dividende"],
    inhalt: () => `
      <p class="lead">Auf Zinsen, Dividenden, Ausschüttungen und Kursgewinne zahlst du in Deutschland eine einheitliche Steuer. Die Bank zieht sie automatisch ab und führt sie ans Finanzamt ab. Fünf Bausteine bestimmen, wie viel es am Ende ist.</p>

      <h2 id="s1">1. Abgeltungsteuer: 26,375 %</h2>
      <p>Der Grundsatz ist einfach: <strong>25 % Abgeltungsteuer plus 5,5 % Solidaritätszuschlag darauf</strong>, zusammen 26,375 % auf den Ertrag. Wer in der Kirche ist, zahlt zusätzlich 8 % (Bayern, Baden-Württemberg) oder 9 % Kirchensteuer auf die Abgeltungsteuer. Weil die Kirchensteuer abziehbar ist, sinkt die Abgeltungsteuer dann leicht, zusammen sind es etwa ${pct2(steuerSatz(8))} bzw. ${pct2(steuerSatz(9))}.</p>
      <p>Anders als beim Gehalt spielt dein persönlicher Steuersatz keine Rolle. Ausnahme: Liegt er unter 25 %, kannst du in der Steuererklärung die <strong>Günstigerprüfung</strong> beantragen (Anlage KAP), dann gilt der niedrigere Satz.</p>

      <h2 id="s2">2. Sparer-Pauschbetrag: 1.000 € steuerfrei</h2>
      <p>Die ersten <strong>1.000 € Kapitalerträge im Jahr</strong> sind steuerfrei, für Ehepaare 2.000 €. Damit die Bank nichts abzieht, brauchst du einen <strong>Freistellungsauftrag</strong>. Hast du mehrere Banken, teilst du den Betrag auf, insgesamt höchstens 1.000 € bzw. 2.000 €. Ohne Freistellungsauftrag zieht die Bank Steuer ab, die du dir über die Steuererklärung zurückholen kannst.</p>

      <h2 id="s3">3. Teilfreistellung bei Fonds und ETFs</h2>
      <p>Fonds zahlen in Deutschland zum Teil schon selbst Steuern (z. B. auf Dividenden). Zum Ausgleich ist bei Anlegern ein Teil der Erträge steuerfrei:</p>
      <div class="tbl-wrap"><table class="wissen-tbl"><thead><tr><th>Fondsart</th><th>Steuerfrei</th><th>Steuer auf 1.000 € Gewinn*</th></tr></thead><tbody>
        ${TEILFREI.filter(([k]) => k !== "einzel").map(([, n, q]) => `<tr><td>${esc(n.replace(/ \(.*\)$/, ""))}</td><td>${fmt(q * 100, 0)} %</td><td>${eur(1000 * (1 - q) * STEUER, 2)}</td></tr>`).join("")}
        <tr><td>Einzelaktien, Zinsen, Anleihen direkt</td><td>0 %</td><td>${eur(1000 * STEUER, 2)}</td></tr>
      </tbody></table></div>
      <p class="small muted">* ohne Kirchensteuer, Pauschbetrag schon ausgeschöpft. Aktien-ETF heißt: mindestens 51 % Aktien.</p>

      <h2 id="s4">4. Vorabpauschale: Steuer, obwohl nichts ausgezahlt wird</h2>
      <p>Thesaurierende ETFs schütten nichts aus, sondern legen die Erträge wieder an. Damit trotzdem jedes Jahr etwas versteuert wird, gibt es die <strong>Vorabpauschale</strong>. Sie wird jeweils im Januar für das Vorjahr fällig, die Bank zieht sie vom Verrechnungskonto ab.</p>
      <div class="card wissen-formel"><strong>Vorabpauschale</strong> = Wert am 1. Januar × Basiszins × 0,7<br><span class="small muted">höchstens so viel, wie der Fonds im Jahr tatsächlich gestiegen ist (inklusive Ausschüttungen), bei Verlust 0. Basiszins 2026: ${fmt(BASISZINS, 2)} %.</span></div>
      <div class="card wissen-bsp"><strong>Beispiel:</strong> Ein Welt-ETF ist am 1. Januar 2026 genau 10.000 € wert und steigt im Jahr um 800 €.
        <ol><li>Basisertrag: 10.000 € × ${fmt(BASISZINS, 2)} % × 0,7 = <strong>${eur(10000 * BASISZINS / 100 * 0.7, 2)}</strong> (kleiner als 800 €, gilt also voll)</li>
        <li>Teilfreistellung 30 %: steuerpflichtig sind ${eur(10000 * BASISZINS / 100 * 0.7 * 0.7, 2)}</li>
        <li>Liegt das im Pauschbetrag, kostet es nichts. Sonst: ${eur(10000 * BASISZINS / 100 * 0.7 * 0.7, 2)} × 26,375 % = <strong>${eur(10000 * BASISZINS / 100 * 0.7 * 0.7 * STEUER, 2)}</strong>, abgezogen im Januar 2027.</li></ol>
        <span class="small">Wichtig: Die Vorabpauschale ist keine Extra-Steuer. Beim späteren Verkauf wird sie vom Gewinn abgezogen, du zahlst also nicht doppelt.</span></div>

      <h2 id="s5">5. Verlusttöpfe: Verluste mindern die Steuer</h2>
      <p>Verkaufst du mit Verlust, merkt sich die Bank das in einem <strong>Verlustverrechnungstopf</strong> und verrechnet es mit späteren Gewinnen:</p>
      <ul><li><strong>Aktientopf:</strong> Verluste aus dem Verkauf von Einzelaktien. Sie dürfen nur mit Gewinnen aus Aktienverkäufen verrechnet werden, nicht mit Dividenden oder ETF-Gewinnen.</li>
        <li><strong>Allgemeiner Topf:</strong> alle anderen Verluste, z. B. aus ETFs, Fonds, Anleihen oder Zertifikaten. Sie werden mit allen Kapitalerträgen verrechnet, auch mit Zinsen und Dividenden.</li></ul>
      <p>Die Töpfe werden ins nächste Jahr übertragen. Willst du Verluste bei einer Bank mit Gewinnen bei einer anderen verrechnen, beantragst du bis zum <strong>15. Dezember</strong> eine Verlustbescheinigung und gibst beides in der Steuererklärung an.</p>

      <h2 id="s6">Ausländische Dividenden und Broker</h2>
      <p>Viele Länder behalten auf Dividenden <strong>Quellensteuer</strong> ein, die USA z. B. 15 % (mit dem Formular W-8BEN, das deutsche Broker automatisch einreichen). Diese 15 % werden auf die deutsche Abgeltungsteuer angerechnet, es bleiben gut 10 % plus Soli zu zahlen. Höhere Quellensteuern (z. B. Schweiz 35 %) werden nur bis 15 % angerechnet, den Rest musst du im Ausland zurückfordern.</p>
      <p>Ausländische Broker ziehen keine deutsche Steuer ab. Dann musst du die Erträge selbst in der Steuererklärung angeben (Anlage KAP und KAP-INV).</p>

      <h2 id="s7">Dein Beispiel</h2>
      <div class="card wissen-rechner" id="wStRechner">
        <div class="wissen-rechner-felder">
          <label>Gewinn oder Ertrag<span class="r-eingabe"><input type="text" inputmode="decimal" id="wsGewinn" value="5.000"><span class="r-einheit">€</span></span></label>
          <label>Art<select id="wsArt">${TEILFREI.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select></label>
          <label>Pauschbetrag noch frei<span class="r-eingabe"><input type="text" inputmode="decimal" id="wsPausch" value="1.000"><span class="r-einheit">€</span></span></label>
          <label>Kirchensteuer<select id="wsKirche">${KIRCHE.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join("")}</select></label>
        </div>
        <ol id="wsSchritte" class="wissen-schritte"></ol>
      </div>`,
    nachher: () => {
      const neu = () => {
        const g = zahlDe(document.getElementById("wsGewinn").value) || 0, p = Math.max(0, zahlDe(document.getElementById("wsPausch").value) || 0);
        const art = document.getElementById("wsArt").value, k = document.getElementById("wsKirche").value;
        const tf = tfQuote(art), pfl = Math.max(0, g) * (1 - tf), rest = Math.max(0, pfl - p), satz = steuerSatz(k), st = rest * satz;
        document.getElementById("wsSchritte").innerHTML = g <= 0
          ? `<li>Ein Verlust kostet keine Steuer. Er kommt in den Verlusttopf und mindert spätere Steuern.</li>`
          : `<li>Ertrag: <strong>${eur(g, 2)}</strong></li>
            <li>Teilfreistellung ${fmt(tf * 100, 0)} %: steuerpflichtig ${eur(pfl, 2)}</li>
            <li>Pauschbetrag: ${eur(Math.min(p, pfl), 2)} bleiben steuerfrei, übrig ${eur(rest, 2)}</li>
            <li>× ${pct2(satz)} ${+k ? "(Abgeltungsteuer, Soli und Kirchensteuer)" : "(Abgeltungsteuer und Soli)"}</li>
            <li class="wissen-ergebnis">Steuer: <strong>${eur(st, 2)}</strong>, dir bleiben <strong>${eur(g - st, 2)}</strong> (${fmt(st / g * 100, 1)} % Steuer auf den Ertrag)</li>`;
      };
      document.getElementById("wStRechner").addEventListener("input", neu);
      neu();
    },
  },
  {
    id: "etf", icon: "🧺", titel: "ETFs in fünf Minuten", kurz: "Was ein ETF ist, worauf es bei der Auswahl ankommt und warum breit gestreute ETFs für viele die einfachste Geldanlage sind.",
    rechner: ["sparplan", "entnahme"], lexikon: [], links: [["#/etf", "ETF-Bereich: 21 ETFs im Vergleich"]],
    inhalt: () => `
      <p class="lead">Ein ETF (Exchange Traded Fund) ist ein Fonds, der einen Index nachbildet, zum Beispiel den MSCI World mit rund 1.300 großen Unternehmen aus 23 Industrieländern. Mit einer einzigen Order kaufst du ein kleines Stück von allen.</p>
      <h2>Warum ETFs?</h2>
      <ul><li><strong>Breite Streuung:</strong> Geht ein Unternehmen pleite, merkt man das im Depot kaum.</li>
        <li><strong>Niedrige Kosten:</strong> Die laufenden Kosten (TER) großer Welt-ETFs liegen bei etwa 0,1–0,3 % pro Jahr. Aktiv gemanagte Fonds kosten oft 1,5 % und mehr und schlagen ihren Vergleichsindex langfristig meist nicht.</li>
        <li><strong>Sondervermögen:</strong> Das Geld im Fonds ist vom Vermögen der Fondsgesellschaft getrennt und bei deren Pleite geschützt.</li></ul>
      <h2>Worauf achten?</h2>
      <ul><li><strong>Index:</strong> Welt (MSCI World, FTSE All-World, MSCI ACWI mit Schwellenländern) ist der übliche Kern. Einzelne Länder oder Branchen sind riskanter.</li>
        <li><strong>Ertragsverwendung:</strong> <em>Thesaurierend</em> legt die Erträge automatisch wieder an, <em>ausschüttend</em> zahlt sie aus. Für den Vermögensaufbau ist das steuerlich fast gleich, siehe <a href="#/wissen/steuern">Steuern</a>.</li>
        <li><strong>Größe:</strong> Fonds ab einigen hundert Millionen Euro werden selten geschlossen.</li>
        <li><strong>Nachbildung:</strong> physisch (kauft die Aktien) oder synthetisch (über ein Tauschgeschäft). Beides ist in der EU streng reguliert.</li></ul>
      <h2>Sparplan oder Einmalanlage?</h2>
      <p>Ein Sparplan kauft jeden Monat automatisch für einen festen Betrag. Bei niedrigen Kursen bekommst du mehr Anteile, bei hohen weniger. Liegt schon ein größerer Betrag bereit, war die Einmalanlage in der Vergangenheit im Schnitt meist besser, weil Märkte öfter steigen als fallen. Wer Schwankungen schlecht aushält, verteilt den Einstieg über einige Monate.</p>
      <div class="card wissen-bsp"><strong>Beispiel:</strong> 200 € im Monat, 30 Jahre, 6 % Rendite pro Jahr: eingezahlt ${eur(200 * 360)}, am Ende rund ${eur(sparSim({ rate: 200, jahre: 30, rendite: 6 }).wert)}. Mehr als die Hälfte sind Erträge, das ist der Zinseszins.</div>`,
  },
  {
    id: "zinseszins", icon: "📈", titel: "Zinseszins, Rendite und Inflation", kurz: "Warum Zeit der wichtigste Faktor ist, wie die 72er-Regel funktioniert und was nach der Inflation wirklich übrig bleibt.",
    rechner: ["sparplan", "inflation", "fire"], lexikon: [],
    inhalt: () => `
      <p class="lead">Zinseszins heißt: Auch die Erträge bringen wieder Erträge. Am Anfang wirkt das kaum, nach 20 oder 30 Jahren macht es den größten Teil des Vermögens aus.</p>
      <h2>Die 72er-Regel</h2>
      <p>72 ÷ Rendite = Jahre, bis sich das Geld verdoppelt. Bei 6 % sind das etwa 12 Jahre, bei 3 % etwa 24 Jahre, bei 9 % etwa 8 Jahre.</p>
      <div class="card wissen-bsp"><strong>Beispiel:</strong> 10.000 € einmal angelegt mit 6 % pro Jahr:
        <div class="tbl-wrap"><table class="wissen-tbl"><thead><tr><th>Nach</th><th>Wert</th><th>davon Erträge</th></tr></thead><tbody>
        ${[10, 20, 30, 40].map((j) => { const w = 10000 * Math.pow(1.06, j); return `<tr><td>${j} Jahren</td><td>${eur(w)}</td><td>${eur(w - 10000)}</td></tr>`; }).join("")}</tbody></table></div></div>
      <h2>Früh anfangen schlägt viel einzahlen</h2>
      <p>Wer mit 25 zehn Jahre lang 200 € im Monat spart und dann aufhört, hat mit 67 bei 6 % Rendite etwa ${eur(sparSim({ rate: 200, jahre: 10, rendite: 6 }).wert * Math.pow(1.06, 32))}. Wer erst mit 35 anfängt und 32 Jahre lang durchspart, also mehr als dreimal so viel einzahlt, kommt auf etwa ${eur(sparSim({ rate: 200, jahre: 32, rendite: 6 }).wert)}.</p>
      <h2>Real und nominal</h2>
      <p>Die Inflation frisst einen Teil der Rendite. Die <strong>Realrendite</strong> ist ungefähr Rendite minus Inflation, genauer (1 + Rendite) ÷ (1 + Inflation) − 1. Bei 6 % Rendite und 2 % Inflation sind das ${fmt(realZins(6, 2), 2)} % real. Ein Tagesgeld mit 2 % bringt bei 2 % Inflation real nichts, Geld auf dem Girokonto verliert jedes Jahr an Kaufkraft.</p>
      <div class="card wissen-bsp">Bei 2 % Inflation sind 1.000 € in 20 Jahren nur noch so viel wert wie heute ${eur(1000 / Math.pow(1.02, 20))}, in 35 Jahren wie ${eur(1000 / Math.pow(1.02, 35))}.</div>`,
  },
  {
    id: "vorsorge", icon: "🏛️", titel: "Altersvorsorge: die drei Schichten", kurz: "Gesetzliche Rente, Betriebsrente und private Vorsorge: was jede bringt, was sie kostet und wie die Rentenlücke entsteht.",
    rechner: ["grente", "rente", "etfrv", "entnahme"], lexikon: [],
    inhalt: () => `
      <p class="lead">Die Altersvorsorge in Deutschland ruht auf drei Schichten. Die gesetzliche Rente allein reicht bei den meisten nicht, um den gewohnten Lebensstandard zu halten.</p>
      <h2>1. Gesetzliche Rente</h2>
      <p>Pro Jahr bekommst du Rentenpunkte: dein Gehalt geteilt durch das Durchschnittsentgelt (2026 vorläufig ${eur(DURCHSCHNITTSENTGELT)}). Wer genau durchschnittlich verdient, bekommt einen Punkt, der ab Juli 2026 ${eur(RENTENWERT, 2)} Monatsrente wert ist. Nach 45 Jahren mit Durchschnittsverdienst sind das ${eur(45 * RENTENWERT)} brutto. Davon gehen Kranken- und Pflegeversicherung (gut 12 %) und je nach Höhe Einkommensteuer ab.</p>
      <p>Wer früher in Rente geht, bekommt für jeden Monat vor der Regelaltersgrenze 0,3 % weniger, dauerhaft. Wer später geht, bekommt 0,5 % pro Monat mehr.</p>
      <h2>2. Betriebliche Altersvorsorge</h2>
      <p>Über den Arbeitgeber wird ein Teil des Bruttogehalts angelegt, steuer- und sozialabgabenfrei bis zu Grenzen. Arbeitgeber müssen bei der Entgeltumwandlung mindestens 15 % dazugeben, wenn sie Sozialabgaben sparen. Später sind die Auszahlungen voll steuer- und meist krankenkassenpflichtig. Lohnend vor allem mit großzügigem Arbeitgeberzuschuss, die Kosten des Vertrags genau ansehen.</p>
      <h2>3. Private Vorsorge</h2>
      <p>Hier entscheidest du selbst: ETF-Sparplan, private Rentenversicherung, Riester, Immobilie. ETFs sind flexibel und günstig, das Geld bleibt verfügbar und vererbbar. Eine Rentenversicherung zahlt lebenslang, kostet aber meist deutlich mehr. Den Vergleich rechnet <a href="#/rechner/etfrv">ETF oder private Rentenversicherung</a>.</p>
      <h2>Die Rentenlücke</h2>
      <p>Die Lücke ist der Unterschied zwischen dem, was du im Alter netto brauchst, und dem, was die Renten netto bringen. Als Faustregel gelten 70–80 % des letzten Nettos als Bedarf. Je früher du die Lücke schließt, desto mehr erledigt der Zinseszins.</p>`,
  },
  {
    id: "risiko", icon: "⚖️", titel: "Risiko, Streuung und Rebalancing", kurz: "Wie stark Aktien schwanken können, wie Anleihen und Tagesgeld das Depot beruhigen und warum man die Aufteilung ab und zu zurücksetzt.",
    rechner: ["rebalancing", "entnahme"], lexikon: [], links: [["#/etf/mix", "ETF-Mix zweier ETFs"]],
    inhalt: () => `
      <p class="lead">Aktien bringen langfristig die höchste Rendite, aber unterwegs geht es auch mal 30–50 % nach unten. Entscheidend ist, dass du solche Phasen durchhältst, ohne in Panik zu verkaufen.</p>
      <h2>Wie tief kann es gehen?</h2>
      <p>Der MSCI World verlor in der Finanzkrise 2008/09 rund die Hälfte seines Werts und brauchte in Euro gerechnet einige Jahre bis zum alten Hoch. Im Corona-Crash 2020 ging es in wenigen Wochen um gut ein Drittel nach unten, danach schnell wieder hoch. Bei einzelnen Aktien sind Rückgänge von 70 % und mehr keine Seltenheit.</p>
      <h2>Die Aufteilung steuert das Risiko</h2>
      <p>Die wichtigste Entscheidung ist das Verhältnis von <strong>risikoreich</strong> (Aktien-ETFs) zu <strong>sicher</strong> (Tagesgeld, Festgeld, kurz laufende Staatsanleihen guter Bonität). Eine grobe Rechnung: Wenn Aktien um die Hälfte fallen, verliert ein Depot mit 60 % Aktien etwa 30 %. Wähle die Aufteilung so, dass du diesen Verlust aushalten könntest. Geld, das du in den nächsten Jahren brauchst, gehört nicht in Aktien.</p>
      <h2>Rebalancing</h2>
      <p>Mit der Zeit verschiebt sich die Aufteilung: Nach guten Börsenjahren ist der Aktienanteil höher als geplant, das Risiko auch. Rebalancing bringt sie zurück. Am einfachsten geht das, indem du neues Geld in den untergewichteten Teil steckst, dann fällt keine Steuer an. Verbreitete Regeln: einmal im Jahr prüfen, oder umschichten, sobald ein Teil mehr als 5 Prozentpunkte vom Ziel abweicht.</p>
      <div class="card wissen-bsp"><strong>Beispiel:</strong> Ziel 70 % Aktien, 30 % Tagesgeld bei 100.000 €. Nach einem guten Jahr sind die Aktien 84.000 € wert, das Tagesgeld 31.000 €, zusammen 115.000 €. Der Aktienanteil liegt bei 73 %. Verkaufst du Aktien für 3.500 € und legst das Geld aufs Tagesgeld, stimmt die Aufteilung wieder: 80.500 € zu 34.500 €. Ohne Verkauf bräuchte es 5.000 € neues Geld fürs Tagesgeld: 84.000 € zu 36.000 € bei 120.000 €.</div>`,
  },
  {
    id: "immobilie", icon: "🏠", titel: "Immobilie kaufen: die wichtigsten Zahlen", kurz: "Nebenkosten, Eigenkapital, Zins, Tilgung und Zinsbindung: worauf es bei der Finanzierung ankommt.",
    rechner: ["haus", "nebenkosten", "kredit", "mietenkaufen"], lexikon: [],
    inhalt: () => `
      <p class="lead">Beim Immobilienkauf entscheiden wenige Zahlen über Jahrzehnte: Kaufnebenkosten, Eigenkapital, Zins, Tilgung und Zinsbindung.</p>
      <h2>Kaufnebenkosten: 7–15 % obendrauf</h2>
      <p>Grunderwerbsteuer (je nach Bundesland 3,5–6,5 %), Notar und Grundbuch (etwa 1,5–2 %) und gegebenenfalls Makler (meist 3,57 % für den Käufer). Banken finanzieren diese Kosten meist nicht mit, sie sollten also aus Eigenkapital kommen.</p>
      <h2>Eigenkapital</h2>
      <p>Mindestens die Nebenkosten, besser zusätzlich 10–20 % des Kaufpreises. Je mehr Eigenkapital, desto niedriger meist der Zins. Eine Vollfinanzierung ist möglich, aber teurer und riskanter, weil die Schulden am Anfang höher sind als der Wert der Immobilie.</p>
      <h2>Zins, Tilgung, Rate</h2>
      <p>Die Monatsrate bleibt gleich, aber ihr Inhalt verschiebt sich: Am Anfang ist sie fast nur Zins, später fast nur Tilgung. Rate pro Jahr = Darlehen × (Zins + anfängliche Tilgung).</p>
      <div class="card wissen-bsp"><strong>Beispiel:</strong> 300.000 € Darlehen, 3,6 % Zins, 2 % Tilgung: Rate ${eur(300000 * 0.056 / 12)} im Monat. Mit 3 % Tilgung wären es ${eur(300000 * 0.066 / 12)}, dafür ist der Kredit Jahre früher abbezahlt und kostet viel weniger Zinsen.</div>
      <h2>Zinsbindung und Anschlussfinanzierung</h2>
      <p>Der Zins gilt nur für die Zinsbindung, meist 10–15 Jahre. Danach gilt der dann aktuelle Zins. Rechne vorsichtig mit einem höheren Anschlusszins. Sondertilgungen (oft 5 % pro Jahr kostenlos) geben Spielraum.</p>
      <h2>Faustregeln</h2>
      <ul><li>Die Rate sollte höchstens 30–40 % des Haushaltsnettos ausmachen, inklusive Rücklage.</li>
        <li>Für Instandhaltung etwa 1–1,5 € je m² und Monat zurücklegen.</li>
        <li>Kaufpreis ÷ Jahreskaltmiete einer vergleichbaren Wohnung: Je höher der Wert (über 25–30), desto eher lohnt sich Mieten und Anlegen der Differenz, siehe <a href="#/rechner/mietenkaufen">Mieten oder kaufen</a>.</li></ul>`,
  },
];

function renderWissen(id) {
  const a = WISSEN.find((x) => x.id === id);
  if (!a) {
    $app.innerHTML = `<div class="prose"><h1>Wissen</h1>
      <p class="muted">Die wichtigsten Geldthemen kurz und verständlich erklärt, mit Beispielen und dem passenden Rechner. Einzelne Begriffe stehen im <a href="#/lexikon">Lexikon</a>.</p></div>
      <div class="wissen-grid">${WISSEN.map((x) => `<a class="card wissen-karte" href="#/wissen/${x.id}"><span class="r-icon" aria-hidden="true">${x.icon}</span>
        <span><strong>${esc(x.titel)}</strong><span class="muted small">${esc(x.kurz)}</span></span></a>`).join("")}</div>
      <p class="muted small" style="margin-top:20px">Allgemeine Informationen, Stand 2026, ohne Gewähr. Keine Steuer- oder Anlageberatung.</p>`;
    return;
  }
  const kapitel = [...a.inhalt().matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => m[1]);
  const rechner = (a.rechner || []).map(rechnerNach).filter(Boolean);
  const html = a.inhalt().replace(/<h2(?: id="[^"]*")?>/g, (() => { let i = 0; return () => `<h2 id="k${i++}">`; })());
  $app.innerHTML = `
    <div class="wissen-seite">
      <article class="prose wissen-text">
        <h1>${a.icon} ${esc(a.titel)}</h1>
        ${html}
        <p class="muted small" style="margin-top:24px">Stand 2026, ohne Gewähr. Keine Steuer- oder Anlageberatung.</p>
      </article>
      <aside class="wissen-seite-rand">
        ${kapitel.length > 2 ? `<nav class="card wissen-inhalt"><strong class="small">Inhalt</strong>${kapitel.map((k, i) => `<a href="#" data-k="k${i}">${k}</a>`).join("")}</nav>` : ""}
        ${rechner.length || a.links ? `<div class="card"><strong class="small">Passende Rechner</strong>
          ${rechner.map((r) => `<a class="wissen-link" href="#/rechner/${r.id}"><span aria-hidden="true">${r.icon}</span> ${esc(r.titel)}</a>`).join("")}
          ${(a.links || []).map(([h, t]) => `<a class="wissen-link" href="${h}">→ ${esc(t)}</a>`).join("")}</div>` : ""}
        <div class="card"><strong class="small">Weitere Themen</strong>${WISSEN.filter((x) => x.id !== a.id).map((x) => `<a class="wissen-link" href="#/wissen/${x.id}"><span aria-hidden="true">${x.icon}</span> ${esc(x.titel)}</a>`).join("")}</div>
      </aside>
    </div>`;
  $app.querySelectorAll("[data-k]").forEach((l) => l.addEventListener("click", (ev) => { ev.preventDefault(); document.getElementById(l.dataset.k).scrollIntoView({ behavior: "smooth", block: "start" }); }));
  if (a.nachher) a.nachher();
}
