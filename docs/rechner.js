"use strict";

// Finanzrechner: Sparen, Entnahme, finanzielle Unabhängigkeit, Inflation, Rentenlücke, Dividende, Steuern,
// Baufinanzierung, Kaufnebenkosten, Mieten oder kaufen, Auto. Baukasten und Darstellung in rechner-kern.js.

const RECHNER_GRUPPEN = [
  ["sparen", "Sparen & Vermögen"],
  ["vorsorge", "Altersvorsorge"],
  ["steuern", "Dividenden & Steuern"],
  ["wohnen", "Wohnen"],
  ["auto", "Auto"],
];

// Inflationsraten Deutschland (Verbraucherpreisindex, Veränderung zum Vorjahr in %, gerundet). Quelle: Statistisches Bundesamt, ohne Gewähr.
const VPI = {
  1992: 5.0, 1993: 4.5, 1994: 2.7, 1995: 1.7, 1996: 1.4, 1997: 1.9, 1998: 0.9, 1999: 0.6, 2000: 1.4, 2001: 2.0, 2002: 1.4, 2003: 1.0,
  2004: 1.7, 2005: 1.5, 2006: 1.6, 2007: 2.3, 2008: 2.6, 2009: 0.3, 2010: 1.0, 2011: 2.2, 2012: 1.9, 2013: 1.5, 2014: 0.9, 2015: 0.7,
  2016: 0.4, 2017: 1.7, 2018: 1.9, 2019: 1.4, 2020: 0.5, 2021: 3.1, 2022: 6.9, 2023: 5.9, 2024: 2.2, 2025: 2.2,
};
const VPI_VON = 1991, VPI_BIS = 2025;

// Rentenwerte 2026 (Deutsche Rentenversicherung, ohne Gewähr)
const RENTENWERT = 42.52;          // € je Entgeltpunkt, ab 01.07.2026
const DURCHSCHNITTSENTGELT = 51944; // vorläufiges Durchschnittsentgelt 2026
const BBG_RENTE = 101400;          // Beitragsbemessungsgrenze 2026, Jahr

const steuerAn = (v) => v.steuerArt && v.steuerArt !== "keine";
const zielIst = (...z) => (v) => z.includes(v.ziel);
const zielNicht = (...z) => (v) => !z.includes(v.ziel);

// Restwert in % des Listenpreises nach Antrieb, Jahren und Fahrleistung. Angelehnt an DAT-Werte nach 3 Jahren
// (Benzin/Diesel etwa 61 %, Hybrid 57 %, Elektro 49 %, 2025/26), danach jährlich weniger Wertverlust.
// Je 5.000 km im Jahr über bzw. unter 15.000 km etwa 2 Prozentpunkte je Jahr weniger bzw. mehr.
function autoRestwert(antrieb, jahre, km) {
  const [a, d] = { benzin: [0.827, 0.859], diesel: [0.827, 0.859], hybrid: [0.78, 0.855], elektro: [0.70, 0.837] }[antrieb] || [0.827, 0.859];
  const basis = a * Math.pow(d, Math.max(0, jahre - 1)) * 100;
  const kmKorr = -((km - 15000) / 5000) * 2 * jahre;
  const mitte = Math.min(90, Math.max(8, basis + Math.max(-25, Math.min(10, kmKorr))));
  return { mitte, von: Math.max(5, mitte - 8), bis: Math.min(95, mitte + 8) };
}

const RECHNER = [
  // ---------------------------------------------------------------- Sparen & Vermögen
  {
    id: "sparplan", gruppe: "sparen", titel: "Sparrechner", icon: "📈",
    kurz: "Endkapital, nötige Sparrate, Laufzeit, Rendite oder Startkapital: Sparplan mit Zinseszins, Kosten und Steuern. Mit Sparrate 0 auch Zins- und Renditerechner für Einmalanlagen.",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "endwert", [["endwert", "Endkapital"], ["rate", "Nötige Sparrate"], ["jahre", "Nötige Anlagedauer"], ["rendite", "Nötige Rendite"], ["start", "Nötiges Startkapital"]]),
      feld("zielwert", "Wunsch-Endkapital", 100000, "€", { wenn: zielNicht("endwert"), regler: [0, 2000000, 5000], hilfe: "Vor Steuer beim Verkauf" }),
      feld("start", "Startkapital", 5000, "€", { wenn: zielNicht("start"), regler: [0, 200000, 1000] }),
      feld("rate", "Sparrate", 200, "€", { wenn: zielNicht("rate"), regler: [0, 3000, 25] }),
      wahl("intervall", "Sparintervall", "12", INTERVALLE),
      feld("rendite", "Rendite pro Jahr", 6, "%", { wenn: zielNicht("rendite"), regler: [0, 12, 0.1], hilfe: "Weltweite Aktien-ETFs: langfristig historisch etwa 6–8 % pro Jahr, mit großen Schwankungen. Tagesgeld derzeit etwa 2–3 %" }),
      feld("jahre", "Anlagedauer", 25, "Jahre", { wenn: zielNicht("jahre"), regler: [1, 60, 1] }),
      wahl("steuerArt", "Steuern", "ende", [["keine", "nicht berücksichtigen"], ["ende", "beim Verkauf am Ende"], ["vorab", "thesaurierend, mit jährlicher Vorabpauschale"], ["aussch", "ausschüttend, Ausschüttungen versteuert und wieder angelegt"]]),
      feld("dynamik", "Sparrate steigt jährlich um", 0, "%", { erweitert: true, regler: [0, 10, 0.5], hilfe: "z. B. bei Gehaltserhöhungen" }),
      feld("kosten", "Laufende Kosten pro Jahr (TER)", 0.2, "%", { erweitert: true, hilfe: "Breite ETFs 0,1–0,3 %, aktive Fonds oft 1,5–2 %" }),
      feld("gebuehr", "Gebühr je Sparrate", 0, "€", { erweitert: true, hilfe: "Viele Broker: 0 €. Bei Banken oft 1–2 € oder ein Prozentsatz" }),
      wahl("zeitpunkt", "Einzahlung", "anfang", [["anfang", "am Anfang des Intervalls"], ["ende", "am Ende des Intervalls"]], { erweitert: true }),
      wahl("zinsGutschrift", "Zinsgutschrift", "monat", [["monat", "laufend (wie bei ETFs)"], ["jahr", "einmal im Jahr (wie bei vielen Sparkonten)"]], { erweitert: true }),
      feld("aussch", "Ausschüttungsrendite", 2, "%", { erweitert: true, wenn: (v) => v.steuerArt === "aussch", hilfe: "Breite Welt-ETFs etwa 1,5–2 %, Dividenden-ETFs 3–4 %" }),
      feld("basiszins", "Basiszins Vorabpauschale", BASISZINS, "%", { erweitert: true, wenn: (v) => v.steuerArt === "vorab", hilfe: "3,20 % für 2026, wird jedes Jahr neu festgelegt" }),
      ...steuerFelder(steuerAn),
      feld("inflation", "Inflation pro Jahr", 2, "%", { erweitert: true, regler: [0, 6, 0.1] }),
      spanneFeld(),
    ],
    rechnen(v) {
      const p = { ...v };
      const end = (patch) => sparSim({ ...p, ...patch }).wert;
      let geloest = null;
      if (v.ziel === "rate") { geloest = kleinsterWert((x) => end({ rate: x }) >= v.zielwert, 0, 1e6); if (geloest == null) return { fehler: "Dieses Ziel ist mit einer Sparrate bis 1 Mio. € nicht erreichbar." }; p.rate = geloest; }
      if (v.ziel === "start") { geloest = kleinsterWert((x) => end({ start: x }) >= v.zielwert, 0, 1e9); if (geloest == null) return { fehler: "Dieses Ziel ist nicht erreichbar." }; p.start = geloest; }
      if (v.ziel === "rendite") { geloest = kleinsterWert((x) => end({ rendite: x }) >= v.zielwert, -20, 60); if (geloest == null) return { fehler: "Dieses Ziel wäre nur mit über 60 % Rendite pro Jahr erreichbar." }; p.rendite = geloest; }
      if (v.ziel === "jahre") { const mon = kleinsterWert((x) => end({ jahre: Math.ceil(x) / 12 }) >= v.zielwert, 1, 1200); if (mon == null) return { fehler: "Dieses Ziel wird in 100 Jahren nicht erreicht." }; p.jahre = Math.ceil(mon) / 12; geloest = Math.ceil(mon); }
      if (p.jahre <= 0) return { fehler: "Die Anlagedauer muss größer als 0 sein." };
      const s = sparSim(p);
      const ertrag = s.wert - s.ein;
      const steuer = s.steuerEnde + s.steuerLaufend;
      const kaufkraft = s.netto / Math.pow(1 + v.inflation / 100, p.jahre);
      const n = +v.intervall, iw = intervallWort(n);
      const lo = v.spanne > 0 ? sparSim({ ...p, rendite: p.rendite - v.spanne }) : null, hi = v.spanne > 0 ? sparSim({ ...p, rendite: p.rendite + v.spanne }) : null;
      const kacheln = [];
      if (v.ziel === "rate") kacheln.push(["Nötige Sparrate", eur(geloest) + " " + proIntervall(n), `für ${eurKurz(v.zielwert)} in ${fmt(p.jahre, 0)} Jahren`, "stark"]);
      if (v.ziel === "start") kacheln.push(["Nötiges Startkapital", eurKurz(geloest), `für ${eurKurz(v.zielwert)} in ${fmt(p.jahre, 0)} Jahren`, "stark"]);
      if (v.ziel === "rendite") kacheln.push(["Nötige Rendite", fmt(geloest, 2) + " % pro Jahr", `vor Kosten, für ${eurKurz(v.zielwert)}`, "stark"]);
      if (v.ziel === "jahre") kacheln.push(["Nötige Anlagedauer", jahreMonate(geloest), `bis ${eurKurz(v.zielwert)}`, "stark"]);
      kacheln.push(
        ["Endkapital", eurKurz(s.wert), `nach ${jahreMonatenDat(p.jahre * 12)}${s.steuerLaufend ? ", nach laufender Steuer" : ""}`, v.ziel === "endwert" ? "stark" : ""],
        ["Eingezahlt", eurKurz(s.ein), s.gebuehren ? `davon Gebühren ${eurKurz(s.gebuehren)}` : ""],
        ["Erträge", eurKurz(ertrag), s.ein > 0 ? `${fmt(ertrag / s.ein * 100, 0)} % der Einzahlungen` : ""],
      );
      if (steuerAn(v)) kacheln.push(["Nach Steuer", eurKurz(s.netto), `Steuer gesamt ca. ${eurKurz(steuer)}${s.steuerLaufend ? `, davon laufend ${eurKurz(s.steuerLaufend)}` : ""}`]);
      kacheln.push(["Kaufkraft in heutigem Geld", eurKurz(kaufkraft), `${steuerAn(v) ? "nach Steuer, " : ""}bei ${fmt(v.inflation, 1)} % Inflation`]);
      if (lo) kacheln.push(["Bandbreite", `${eurKurz(lo.wert)} – ${eurKurz(hi.wert)}`, `bei ${fmt(p.rendite - v.spanne, 1)} % bis ${fmt(p.rendite + v.spanne, 1)} % Rendite`]);
      const L = s.jahre.map((x) => "J" + x.j);
      const satz = `Mit <strong>${eur(p.start)}</strong> Startkapital und <strong>${eur(p.rate)} ${iw}</strong>${v.dynamik ? ` (jährlich +${fmt(v.dynamik, 1)} %)` : ""} bei <strong>${fmt(p.rendite, 1)} %</strong> Rendite hast du nach <strong>${jahreMonatenDat(p.jahre * 12)}</strong> voraussichtlich <strong>${eur(s.wert)}</strong>.
        Davon hast du ${eur(s.ein)} eingezahlt, ${eur(ertrag)} sind Erträge.${steuerAn(v) ? ` Nach Steuer bleiben ${eur(s.netto)},` : ""} in heutiger Kaufkraft ${steuerAn(v) ? "" : "sind das "}${eur(kaufkraft)}.`;
      return {
        satz, kacheln,
        ansichten: [
          { name: "Zusammensetzung", chart: { typ: "bar", gestapelt: true, labels: L, reihen: [
            { name: "Eingezahlt", daten: s.jahre.map((x) => x.ein), farbe: "--muted" },
            { name: "Erträge", daten: s.jahre.map((x) => Math.max(0, x.wert - x.ein)), farbe: "--accent", haupt: true },
          ] } },
          { name: "Verlauf & Bandbreite", chart: { typ: "line", labels: L, reihen: [
            ...(lo ? [{ name: `Bandbreite ±${fmt(v.spanne, 1)} %`, daten: hi.jahre.map((x) => x.wert), unten: lo.jahre.map((x) => x.wert), farbe: "--accent" }] : []),
            { name: "Depotwert", daten: s.jahre.map((x) => x.wert), farbe: "--accent", haupt: true },
            { name: "Eingezahlt", daten: s.jahre.map((x) => x.ein), farbe: "--muted", gestrichelt: true, duenn: true },
          ] } },
        ],
        tabelle: {
          titel: "Tabelle Jahr für Jahr",
          kopf: ["Jahr", "Einzahlung im Jahr", "Eingezahlt gesamt", "Erträge", ...(s.steuerLaufend ? ["Steuer bisher"] : []), "Wert"],
          formate: ["jahr", "eur", "eur", "eur", ...(s.steuerLaufend ? ["eur"] : []), "eur"],
          zeilen: s.jahre.slice(1).map((x) => [x.j, x.einJahr, x.ein, x.wert - x.ein, ...(s.steuerLaufend ? [x.steuer] : []), x.wert]),
          monat: { kopf: ["Monat", "Eingezahlt", "Erträge", "Wert"], formate: ["text", "eur", "eur", "eur"], zeilen: s.monate.map((x) => [`${Math.ceil(x.m / 12)}/${((x.m - 1) % 12) + 1}`, x.ein, x.wert - x.ein, x.wert]) },
        },
      };
    },
    erklaerung: `<p>Gerechnet wird Monat für Monat. Die Sparrate wird im gewählten Intervall eingezahlt, das Vermögen wächst mit der Rendite abzüglich der laufenden Kosten. Bei „Zinsgutschrift einmal im Jahr“ werden die Zinsen gesammelt und am Jahresende gutgeschrieben, wie bei vielen Sparkonten. Eine Dynamik erhöht die Rate einmal pro Jahr.</p>
      <p>Bei „Was möchtest du berechnen?“ sucht der Rechner den Wert, mit dem das Wunsch-Endkapital (vor Steuer beim Verkauf) gerade erreicht wird.</p>
      <p><strong>Steuern:</strong> Beim Verkauf ist der Gewinn abzüglich Teilfreistellung (Aktien-ETF 30 %) und Sparer-Pauschbetrag steuerpflichtig, mit 26,375 % Abgeltungsteuer und Soli, auf Wunsch mit Kirchensteuer. Bei thesaurierenden Fonds fällt jedes Jahr die Vorabpauschale an: Wert am Jahresanfang × Basiszins × 0,7, höchstens der Wertzuwachs. Sie wird beim Verkauf angerechnet. Bei ausschüttenden Fonds werden die Ausschüttungen jedes Jahr versteuert und der Rest wieder angelegt. Die laufende Steuer wird vereinfacht aus dem Depot bezahlt.</p>`,
  },
  {
    id: "entnahme", gruppe: "sparen", titel: "Entnahmeplan", icon: "🏖️",
    kurz: "Wie lange reicht dein Vermögen, wie viel kannst du entnehmen oder wie viel brauchst du? Mit oder ohne Kapitalverzehr.",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "dauer", [["dauer", "Wie lange reicht das Geld?"], ["entnahme", "Wie viel kann ich entnehmen?"], ["vermoegen", "Wie viel Vermögen brauche ich?"]]),
      feld("verm", "Vermögen zu Beginn", 300000, "€", { wenn: zielNicht("vermoegen"), regler: [0, 2000000, 10000] }),
      feld("entnahme", "Entnahme je Auszahlung", 1200, "€", { wenn: zielNicht("entnahme"), regler: [0, 10000, 50] }),
      wahl("intervall", "Auszahlung", "12", INTERVALLE),
      feld("rendite", "Rendite pro Jahr", 4, "%", { regler: [0, 10, 0.1], hilfe: "Im Ruhestand oft vorsichtiger, z. B. mit einem Anteil Anleihen" }),
      feld("dauer", "Gewünschte Dauer", 30, "Jahre", { wenn: zielNicht("dauer"), regler: [1, 60, 1] }),
      wahl("verzehr", "Kapital", "ja", [["ja", "aufbrauchen (Kapitalverzehr)"], ["nein", "Betrag erhalten (nur Erträge entnehmen)"], ["real", "Kaufkraft erhalten"]], { wenn: zielNicht("dauer") }),
      feld("dynamik", "Entnahme steigt jährlich um", 2, "%", { regler: [0, 5, 0.1], hilfe: "Meist die Inflation, damit die Kaufkraft gleich bleibt" }),
      wahl("zeitpunkt", "Auszahlung", "anfang", [["anfang", "am Anfang des Intervalls"], ["ende", "am Ende des Intervalls"]], { erweitert: true }),
      haken("steuer", "Steuer auf die Gewinne in den Entnahmen abziehen", false, { erweitert: true }),
      feld("einstand", "Anteil eingezahltes Geld am Vermögen", 60, "%", { erweitert: true, wenn: (v) => v.steuer, hilfe: "Der Rest sind Kursgewinne, auf die beim Entnehmen Steuer anfällt" }),
      ...steuerFelder((v) => v.steuer),
      spanneFeld(),
    ],
    rechnen(v) {
      const sim = (verm, entnahme, rendite, monate) => {
        const schritt = 12 / +v.intervall, rm = monatsZins(rendite), tf = tfQuote(v.fonds), satz = steuerSatz(v.kirche), pausch = +v.pausch;
        let w = verm, basis = verm * v.einstand / 100, e = entnahme, pRest = pausch, jB = 0, jS = 0, leer = null, summeB = 0, summeS = 0;
        const jahre = [{ j: 0, wert: w, brutto: 0, steuer: 0, e }];
        const entnimm = (m) => {
          const b = Math.min(e, w); let st = 0;
          if (v.steuer && w > 0) { const pfl = b * Math.max(0, 1 - basis / w) * (1 - tf); st = Math.max(0, pfl - pRest) * satz; pRest = Math.max(0, pRest - pfl); basis -= b * (basis / w); }
          w -= b; jB += b; jS += st; summeB += b; summeS += st;
          if (b < e - 1e-6 || w <= 1e-6) { w = 0; if (leer == null) leer = m; }
        };
        for (let m = 1; m <= monate; m++) {
          const faellig = v.zeitpunkt === "ende" ? m % schritt === 0 : (m - 1) % schritt === 0;
          if (faellig && v.zeitpunkt !== "ende") entnimm(m);
          w *= 1 + rm;
          if (faellig && v.zeitpunkt === "ende") entnimm(m);
          if (m % 12 === 0 || (leer && m === leer)) {
            jahre.push({ j: Math.ceil(m / 12), wert: w, brutto: jB, steuer: jS, e });
            jB = 0; jS = 0;
            if (m % 12 === 0) { e *= 1 + v.dynamik / 100; pRest = pausch; }
          }
          if (leer) break;
        }
        return { jahre, leer, rest: w, summeB, summeS };
      };
      const n = v.dauer * 12;
      const zielRest = (verm) => (v.verzehr === "nein" ? verm : v.verzehr === "real" ? verm * Math.pow(1 + v.dynamik / 100, v.dauer) : 0);
      const haelt = (verm, ent) => { const s = sim(verm, ent, v.rendite, n); return s.leer == null && s.rest >= zielRest(verm) - 0.5; };
      let verm = v.verm, ent = v.entnahme, geloest = null;
      if (v.ziel === "entnahme") { geloest = groessterWert((x) => haelt(verm, x), 0, verm * 2); ent = geloest || 0; }
      if (v.ziel === "vermoegen") { geloest = kleinsterWert((x) => haelt(x, ent), 0, 1e9); if (geloest == null) return { fehler: "Mit dieser Rendite lässt sich das Ziel nicht erreichen." }; verm = geloest; }
      const horizont = v.ziel === "dauer" ? 1200 : Math.max(n, 12);
      const s = sim(verm, ent, v.rendite, horizont);
      const dauerTxt = (x) => (x.leer ? jahreMonate(x.leer) : "über 100 Jahre");
      const lo = v.spanne > 0 ? sim(verm, ent, v.rendite - v.spanne, horizont) : null, hi = v.spanne > 0 ? sim(verm, ent, v.rendite + v.spanne, horizont) : null;
      const pi = proIntervall(v.intervall);
      const kacheln = [];
      if (v.ziel === "dauer") kacheln.push(["Das Geld reicht", dauerTxt(s), s.leer ? "" : "Die Erträge decken die Entnahmen", (s.leer ? "neg" : "pos") + " stark"]);
      if (v.ziel === "entnahme") kacheln.push(["Mögliche Entnahme", eur(ent) + " " + pi, `im ersten Jahr, danach jährlich +${fmt(v.dynamik, 1)} %`, "stark"]);
      if (v.ziel === "vermoegen") kacheln.push(["Nötiges Vermögen", eurKurz(verm), `für ${eur(ent)} ${pi} über ${fmt(v.dauer, 0)} Jahre`, "stark"]);
      if (v.ziel !== "dauer") kacheln.push([`Rest nach ${fmt(v.dauer, 0)} Jahren`, eurKurz(s.rest), v.verzehr === "ja" ? "aufgebraucht wie gewünscht" : v.verzehr === "real" ? "Kaufkraft erhalten" : "Betrag erhalten"]);
      kacheln.push(["Entnommen gesamt", eurKurz(s.summeB), v.steuer ? `Steuer darauf ca. ${eurKurz(s.summeS)}` : "vor Steuer"]);
      if (v.steuer) kacheln.push(["Netto je Auszahlung (1. Jahr)", eur(ent - (s.jahre[1] ? s.jahre[1].steuer : 0) / +v.intervall), "nach Steuer, im Schnitt"]);
      if (lo) kacheln.push(["Bei weniger / mehr Rendite", v.ziel === "dauer" ? `${dauerTxt(lo)} / ${dauerTxt(hi)}` : `${eurKurz(lo.rest)} / ${eurKurz(hi.rest)}`, `${fmt(v.rendite - v.spanne, 1)} % bzw. ${fmt(v.rendite + v.spanne, 1)} % Rendite${v.ziel === "dauer" ? "" : ", Rest am Ende"}`]);
      const bis = s.jahre.length;
      const L = s.jahre.map((x) => "J" + x.j);
      const passend = (x) => x.jahre.slice(0, bis).map((p) => p.wert).concat(Array(Math.max(0, bis - x.jahre.length)).fill(0));
      const satz = v.ziel === "dauer"
        ? `Mit <strong>${eur(verm)}</strong> und einer Entnahme von <strong>${eur(ent)} ${pi}</strong>${v.dynamik ? `, jährlich um ${fmt(v.dynamik, 1)} % steigend,` : ""} reicht das Geld bei ${fmt(v.rendite, 1)} % Rendite <strong>${s.leer ? jahreMonate(s.leer) + " lang" : "dauerhaft"}</strong>.`
        : v.ziel === "entnahme"
          ? `Aus <strong>${eur(verm)}</strong> kannst du <strong>${eur(ent)} ${pi}</strong> entnehmen, ${v.verzehr === "ja" ? `bis das Geld nach ${fmt(v.dauer, 0)} Jahren aufgebraucht ist` : `ohne dass das Vermögen in ${fmt(v.dauer, 0)} Jahren ${v.verzehr === "real" ? "an Kaufkraft verliert" : "kleiner wird"}`}.`
          : `Für <strong>${eur(ent)} ${pi}</strong> über ${fmt(v.dauer, 0)} Jahre brauchst du zu Beginn <strong>${eur(verm)}</strong>.`;
      return {
        satz, kacheln,
        ansichten: [
          { name: "Vermögen", chart: { typ: "line", labels: L, reihen: [
            ...(lo ? [{ name: `Bandbreite ±${fmt(v.spanne, 1)} %`, daten: passend(hi), unten: passend(lo), farbe: "--accent" }] : []),
            { name: "Vermögen", daten: s.jahre.map((x) => x.wert), farbe: "--accent", flaeche: !lo, haupt: true },
          ] } },
          { name: "Entnahmen pro Jahr", chart: { typ: "bar", gestapelt: true, labels: L.slice(1), reihen: [
            { name: v.steuer ? "Netto" : "Entnahme", daten: s.jahre.slice(1).map((x) => x.brutto - x.steuer), farbe: "--accent", haupt: true },
            ...(v.steuer ? [{ name: "Steuer", daten: s.jahre.slice(1).map((x) => x.steuer), farbe: "--neg" }] : []),
          ] } },
        ],
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Jahr", "Entnahme je Auszahlung", "Entnommen im Jahr", ...(v.steuer ? ["Steuer"] : []), "Vermögen am Jahresende"], formate: ["jahr", "eur", "eur", ...(v.steuer ? ["eur"] : []), "eur"],
          zeilen: s.jahre.slice(1).map((x) => [x.j, x.e, x.brutto, ...(v.steuer ? [x.steuer] : []), x.wert]) },
      };
    },
    erklaerung: `<p>Das Vermögen wird jeden Monat verzinst, im gewählten Intervall wird die Entnahme abgezogen. Die Entnahme steigt einmal im Jahr, damit die Kaufkraft gleich bleibt.</p>
      <p>Genauer rechnet der Rechner <a href="#/rechner/grente">Gesetzliche Rente</a>: mit Abschlägen, Besteuerungsanteil und Steuertarif.</p>
      <p><strong>Kapital:</strong> „Aufbrauchen“ heißt, nach der gewünschten Dauer ist das Geld weg. „Betrag erhalten“ entnimmt nur so viel, dass am Ende noch das Startvermögen da ist. „Kaufkraft erhalten“ verlangt zusätzlich, dass das Vermögen mit der Inflation wächst.</p>
      <p><strong>Steuer:</strong> Jede Entnahme besteht anteilig aus eingezahltem Geld und Gewinn. Nur der Gewinnanteil ist steuerpflichtig, nach Teilfreistellung und Sparer-Pauschbetrag.</p>
      <p>Mit einer festen Rendite verläuft die Rechnung glatt. In Wirklichkeit schwanken die Kurse. Fallen sie gleich zu Beginn der Entnahme stark, reicht das Geld kürzer (Reihenfolge-Risiko). Die Bandbreite zeigt, wie empfindlich das Ergebnis ist.</p>`,
  },
  {
    id: "fire", gruppe: "sparen", titel: "Finanzielle Unabhängigkeit", icon: "🎯",
    kurz: "Ab wann deckt dein Vermögen deine Ausgaben, oder welche Sparrate brauchst du für dein Wunschalter (FIRE)?",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "wann", [["wann", "Wann bin ich finanziell unabhängig?"], ["rate", "Welche Sparrate brauche ich?"]]),
      feld("alter", "Alter heute", 30, "Jahre", { regler: [16, 70, 1] }),
      feld("wunschalter", "Unabhängig mit", 50, "Jahren", { wenn: zielIst("rate"), regler: [20, 80, 1] }),
      feld("verm", "Vermögen heute", 20000, "€", { regler: [0, 1000000, 5000] }),
      feld("rate", "Monatliche Sparrate", 800, "€", { wenn: zielIst("wann"), regler: [0, 5000, 50], hilfe: "Steigt im Modell mit der Inflation" }),
      feld("ausgaben", "Monatliche Ausgaben im Ruhestand", 2500, "€", { regler: [500, 10000, 50], hilfe: "In heutigem Geld" }),
      feld("rendite", "Rendite pro Jahr", 6, "%", { regler: [0, 12, 0.1] }),
      feld("inflation", "Inflation pro Jahr", 2, "%", { regler: [0, 6, 0.1] }),
      feld("quote", "Entnahmerate pro Jahr", 3.5, "%", { regler: [2, 6, 0.1], hilfe: "Die bekannte 4-%-Regel stammt aus US-Daten für 30 Jahre. Für längere Zeiträume rechnen viele mit 3–3,5 %" }),
      feld("steuer", "Steuern auf Entnahmen ca.", 10, "%", { erweitert: true, regler: [0, 26, 1], hilfe: "Bei ETF-Entnahmen ist nur der Gewinnanteil steuerpflichtig, oft 5–15 % der Entnahme" }),
      haken("renteAn", "Gesetzliche Rente berücksichtigen", false, { erweitert: true }),
      feld("renteAlter", "Rente ab", 67, "Jahren", { erweitert: true, wenn: (v) => v.renteAn }),
      feld("renteHoehe", "Rente netto (heutiges Geld)", 1200, "€ / Monat", { erweitert: true, wenn: (v) => v.renteAn }),
      feld("dynamik", "Sparrate steigt zusätzlich um", 0, "% pro Jahr", { erweitert: true, wenn: zielIst("wann") }),
      spanneFeld(),
    ],
    rechnen(v) {
      const brutto = v.ausgaben / (1 - Math.min(v.steuer, 90) / 100);
      const rente = v.renteAn ? v.renteHoehe : 0;
      // Zielvermögen in einem Alter: dauerhaft (Ausgaben − Rente) ÷ Entnahmerate, dazu die Rente als Überbrückung bis zum Rentenbeginn
      const zielBei = (alter, real) => Math.max(0, brutto - rente) * 12 / (v.quote / 100) + (v.renteAn ? rente * 12 * rentenBarwert(Math.max(0, v.renteAlter - alter), real) : 0);
      const lauf = (rate, rendite, monateMax) => {
        const real = realZins(rendite, v.inflation), rm = monatsZins(real);
        let w = v.verm, r = rate, erreicht = null;
        const verlauf = [{ j: 0, wert: w, ziel: zielBei(v.alter, real) }];
        for (let m = 1; m <= monateMax; m++) {
          if (erreicht == null && w >= zielBei(v.alter + (m - 1) / 12, real)) erreicht = m - 1;
          w = (w + r) * (1 + rm);
          if (m % 12 === 0) { r *= 1 + v.dynamik / 100; verlauf.push({ j: m / 12, wert: w, ziel: zielBei(v.alter + m / 12, real) }); }
        }
        return { erreicht, verlauf, real };
      };
      let rate = v.rate, geloest = null;
      if (v.ziel === "rate") {
        const mon = Math.max(0, (v.wunschalter - v.alter) * 12);
        geloest = kleinsterWert((x) => { const l = lauf(x, v.rendite, mon + 1); return l.erreicht != null && l.erreicht <= mon; }, 0, 1e5);
        if (geloest == null) return { fehler: "Dieses Ziel ist mit einer Sparrate bis 100.000 € im Monat nicht erreichbar." };
        rate = geloest;
      }
      const l0 = lauf(rate, v.rendite, 1200);
      const bis = Math.min(l0.erreicht != null ? Math.ceil(l0.erreicht / 12) + 5 : 60, 70);
      const l = lauf(rate, v.rendite, bis * 12);
      const lo = v.spanne > 0 ? lauf(rate, v.rendite - v.spanne, 1200) : null, hi = v.spanne > 0 ? lauf(rate, v.rendite + v.spanne, 1200) : null;
      const loK = lo && lauf(rate, v.rendite - v.spanne, bis * 12), hiK = hi && lauf(rate, v.rendite + v.spanne, bis * 12);
      const m = l0.erreicht;
      const zielHeute = zielBei(v.alter, l0.real);
      const zielDann = m != null ? zielBei(v.alter + m / 12, l0.real) : null;
      const altTxt = (x) => (x.erreicht != null ? `mit ${fmt(v.alter + x.erreicht / 12, 0)}` : "nie");
      const kacheln = [];
      if (v.ziel === "rate") kacheln.push(["Nötige Sparrate", eur(geloest) + " / Monat", `für Unabhängigkeit mit ${fmt(v.wunschalter, 0)} Jahren, in heutigem Geld`, "stark"]);
      kacheln.push(
        ["Erreicht in", m != null ? jahreMonate(m) : "über 100 Jahren", m != null ? `mit ${fmt(v.alter + m / 12, 0)} Jahren` : "", (m != null ? "pos" : "neg") + (v.ziel === "wann" ? " stark" : "")],
        ["Zielvermögen", eurKurz(zielDann ?? zielHeute), `in heutigem Geld${v.renteAn ? ", inklusive Überbrückung bis zur Rente" : `, ${fmt(brutto * 12, 0)} € ÷ ${fmt(v.quote, 1)} %`}`],
        ["Zielvermögen dann in Euro", m != null ? eurKurz((zielDann ?? zielHeute) * Math.pow(1 + v.inflation / 100, m / 12)) : "–", "durch die Inflation höher als heute"],
        ["Realrendite", fmtPct(l0.real, 1), "Rendite nach Inflation"],
      );
      if (lo) kacheln.push(["Bei weniger / mehr Rendite", `${altTxt(lo)} / ${altTxt(hi)}`, `${fmt(v.rendite - v.spanne, 1)} % bzw. ${fmt(v.rendite + v.spanne, 1)} % Rendite`]);
      const satz = m != null
        ? `Mit <strong>${eur(rate)} im Monat</strong> und ${eur(v.verm)} Startvermögen erreichst du dein Ziel von etwa <strong>${eurKurz(zielDann)}</strong> (heutiges Geld) in <strong>${jahreMonatenDat(m)}</strong>, also mit ${fmt(v.alter + m / 12, 0)} Jahren. Davon kannst du dann ${eur(v.ausgaben)} im Monat ausgeben.`
        : `Mit diesen Annahmen wird das Ziel nicht erreicht. Eine höhere Sparrate, geringere Ausgaben oder eine höhere Entnahmerate helfen.`;
      const L = l.verlauf.map((p) => fmt(v.alter + p.j, 0));
      return {
        satz, kacheln,
        chart: { typ: "line", labels: L, markierung: { art: "eur" }, reihen: [
          ...(loK ? [{ name: `Bandbreite ±${fmt(v.spanne, 1)} %`, daten: hiK.verlauf.map((p) => p.wert), unten: loK.verlauf.map((p) => p.wert), farbe: "--accent" }] : []),
          { name: "Vermögen (heutiges Geld)", daten: l.verlauf.map((p) => p.wert), farbe: "--accent", flaeche: !loK, haupt: true },
          { name: "Zielvermögen", daten: l.verlauf.map((p) => p.ziel), farbe: "--muted", gestrichelt: true },
        ] },
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Jahr", "Alter", "Vermögen (heutiges Geld)", "Zielvermögen", "Anteil am Ziel"], formate: ["jahr", "zahl0", "eur", "eur", "pct1"],
          zeilen: l.verlauf.map((p) => [p.j, v.alter + p.j, p.wert, p.ziel, p.ziel ? p.wert / p.ziel * 100 : 0]) },
      };
    },
    erklaerung: `<p>Das Zielvermögen ist der Betrag, von dem du jedes Jahr die gewählte Entnahmerate nehmen kannst, um deine Ausgaben zu decken: Jahresausgaben (vor Steuer) geteilt durch die Entnahmerate. Bei 3,5 % sind das etwa das 29-Fache der Jahresausgaben.</p>
      <p>Mit Rente sinkt der dauerhafte Bedarf ab Rentenbeginn. Bis dahin muss das Vermögen die Rente zusätzlich überbrücken, deshalb ist das Ziel umso höher, je früher du aufhörst.</p>
      <p>Gerechnet wird in heutigem Geld mit der Realrendite (Rendite nach Inflation). So bleiben Sparrate, Ausgaben und Ziel vergleichbar. Wer früh aufhört zu arbeiten, muss außerdem die Krankenversicherung selbst bezahlen.</p>`,
  },
  {
    id: "inflation", gruppe: "sparen", titel: "Inflationsrechner", icon: "🛒",
    kurz: "Kaufkraft in der Zukunft oder mit echten Inflationsraten seit 1991: Was ist ein Betrag wert?",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "zukunft", [["zukunft", "Kaufkraft in der Zukunft"], ["historisch", "Echte Inflation zwischen zwei Jahren"]]),
      feld("betrag", "Betrag", 1000, "€", { regler: [0, 100000, 100] }),
      feld("inflation", "Inflation pro Jahr", 2.5, "%", { wenn: zielIst("zukunft"), regler: [0, 10, 0.1], hilfe: "Ziel der Europäischen Zentralbank: 2 %" }),
      feld("jahre", "Zeitraum", 20, "Jahre", { wenn: zielIst("zukunft"), regler: [1, 60, 1] }),
      feld("von", "Von Jahr", 2000, "", { wenn: zielIst("historisch"), regler: [VPI_VON, VPI_BIS - 1, 1] }),
      feld("bis", "Bis Jahr", VPI_BIS, "", { wenn: zielIst("historisch"), regler: [VPI_VON + 1, VPI_BIS, 1] }),
    ],
    rechnen(v) {
      if (v.ziel === "historisch") {
        const von = Math.round(v.von), bis = Math.round(v.bis);
        if (von < VPI_VON || bis > VPI_BIS || bis <= von) return { fehler: `Bitte Jahre zwischen ${VPI_VON} und ${VPI_BIS} wählen, „Bis“ nach „Von“.` };
        let f = 1; const verlauf = [{ j: von, f: 1, rate: null }];
        for (let y = von + 1; y <= bis; y++) { f *= 1 + VPI[y] / 100; verlauf.push({ j: y, f, rate: VPI[y] }); }
        const pa = (Math.pow(f, 1 / (bis - von)) - 1) * 100;
        const maxJ = verlauf.slice(1).reduce((a, b) => (b.rate > a.rate ? b : a));
        return {
          satz: `Was ${von} <strong>${eur(v.betrag)}</strong> gekostet hat, kostete ${bis} etwa <strong>${eur(v.betrag * f)}</strong>. Die Preise sind um ${fmt((f - 1) * 100, 0)} % gestiegen, im Schnitt ${fmt(pa, 1)} % pro Jahr.`,
          kacheln: [
            [`${eur(v.betrag)} von ${von} entsprechen ${bis}`, eur(v.betrag * f), "gleiche Kaufkraft", "stark"],
            [`Kaufkraft von ${eur(v.betrag)} aus ${bis} im Jahr ${von}`, eur(v.betrag / f)],
            ["Preisanstieg gesamt", fmtPct((f - 1) * 100, 1), `Kaufkraftverlust ${fmtPct((1 / f - 1) * 100, 1)}`, "neg"],
            ["Durchschnitt pro Jahr", fmt(pa, 2) + " %", `höchster Wert ${fmt(maxJ.rate, 1)} % (${maxJ.j})`],
          ],
          ansichten: [
            { name: "Preisniveau", chart: { typ: "line", labels: verlauf.map((p) => String(p.j)), reihen: [{ name: `Preis für ${eur(v.betrag)} aus ${von}`, daten: verlauf.map((p) => v.betrag * p.f), farbe: "--accent", flaeche: true, haupt: true }], nullbasis: false } },
            { name: "Inflation je Jahr", chart: { typ: "bar", labels: verlauf.slice(1).map((p) => String(p.j)), format: "pct", markierung: false, reihen: [{ name: "Inflation", daten: verlauf.slice(1).map((p) => p.rate), farbe: "--bar" }] } },
          ],
          tabelle: { titel: "Inflation Jahr für Jahr", kopf: ["Jahr", "Inflation", "Preis des Betrags"], formate: ["jahr", "pct1", "eur"], zeilen: verlauf.slice(1).map((p) => [p.j, p.rate, v.betrag * p.f]) },
        };
      }
      const verlauf = Array.from({ length: Math.round(v.jahre) + 1 }, (_, j) => ({ j, wert: v.betrag / Math.pow(1 + v.inflation / 100, j), noetig: v.betrag * Math.pow(1 + v.inflation / 100, j) }));
      const e = verlauf[verlauf.length - 1];
      const halb = v.inflation > 0 ? Math.log(2) / Math.log(1 + v.inflation / 100) : null;
      return {
        satz: `Bei ${fmt(v.inflation, 1)} % Inflation sind <strong>${eur(v.betrag)}</strong> in ${fmt(v.jahre, 0)} Jahren nur noch so viel wert wie heute <strong>${eur(e.wert)}</strong>. Für dieselben Dinge brauchst du dann <strong>${eur(e.noetig)}</strong>.`,
        kacheln: [
          [`Kaufkraft in ${fmt(v.jahre, 0)} Jahren`, eur(e.wert), "so viel ist der heutige Betrag dann noch wert", "stark"],
          ["Nötig für gleiche Kaufkraft", eur(e.noetig)],
          ["Kaufkraftverlust", fmtPct((e.wert / v.betrag - 1) * 100, 0), "", "neg"],
          ["Kaufkraft halbiert nach", halb ? fmt(halb, 1) + " Jahren" : "–", "Faustregel: 72 ÷ Inflationsrate"],
        ],
        chart: { typ: "line", labels: verlauf.map((p) => "J" + p.j), reihen: [
          { name: "Kaufkraft des Betrags", daten: verlauf.map((p) => p.wert), farbe: "--neg", haupt: true },
          { name: "Nötiger Betrag", daten: verlauf.map((p) => p.noetig), farbe: "--accent" },
        ] },
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Jahr", "Kaufkraft", "Nötiger Betrag"], formate: ["jahr", "eur", "eur"], zeilen: verlauf.slice(1).map((p) => [p.j, p.wert, p.noetig]) },
      };
    },
    erklaerung: `<p>Bei einer Inflation von i % pro Jahr ist ein Betrag nach n Jahren nur noch Betrag ÷ (1 + i)ⁿ wert. Umgekehrt brauchst du Betrag × (1 + i)ⁿ, um dasselbe zu kaufen. Faustregel: 72 geteilt durch die Inflationsrate ergibt die Jahre, bis sich die Kaufkraft halbiert.</p>
      <p>Die echten Inflationsraten sind die Jahresdurchschnitte des Verbraucherpreisindex für Deutschland vom Statistischen Bundesamt, gerundet und ohne Gewähr. Deine persönliche Inflation kann abweichen, je nachdem, wofür du dein Geld ausgibst.</p>`,
  },

  // ---------------------------------------------------------------- Altersvorsorge
  {
    id: "rente", gruppe: "vorsorge", titel: "Rentenlücke", icon: "👵",
    kurz: "Wie groß ist die Lücke zwischen Rente und Bedarf, wie viel Kapital brauchst du und welche Sparrate schließt sie?",
    felder: [
      feld("alter", "Alter heute", 30, "Jahre", { regler: [16, 66, 1] }),
      feld("rentenalter", "Rentenbeginn mit", 67, "Jahren", { regler: [60, 70, 1] }),
      feld("bedarf", "Gewünschtes Netto-Einkommen im Alter", 2500, "€ / Monat", { regler: [500, 8000, 50], hilfe: "In heutigem Geld. Oft genannt: 70–80 % des heutigen Nettos" }),
      wahl("quelle", "Gesetzliche Rente", "info", [["info", "aus meiner Renteninformation"], ["schaetzen", "aus meinem Gehalt schätzen"]]),
      feld("rente", "Rente laut Renteninformation (brutto)", 1600, "€ / Monat", { wenn: (v) => v.quelle === "info", hilfe: "Die Zahl „Höhe Ihrer künftigen Regelaltersrente“, ohne künftige Rentenerhöhungen, also ungefähr in heutigem Geld" }),
      feld("brutto", "Jahresbrutto heute", 50000, "€", { wenn: (v) => v.quelle === "schaetzen", regler: [0, 150000, 1000] }),
      feld("start", "Berufsbeginn mit", 22, "Jahren", { wenn: (v) => v.quelle === "schaetzen" }),
      wahl("abzugArt", "Abzüge von der Rente", "berechnen", [["berechnen", "Kranken- und Pflegeversicherung berechnen"], ["pauschal", "pauschal in Prozent"]]),
      feld("abzug", "Abzüge gesamt", 20, "%", { wenn: (v) => v.abzugArt === "pauschal", hilfe: "Grobe Annahme, je nach Höhe etwa 15–25 %" }),
      feld("zusatz", "Zusatzbeitrag der Krankenkasse", 2.9, "%", { wenn: (v) => v.abzugArt === "berechnen", erweitert: true, hilfe: "Durchschnitt 2026: 2,9 %. Rentner zahlen die Hälfte" }),
      haken("kinder", "Ich habe Kinder (niedrigerer Pflegebeitrag)", true, { wenn: (v) => v.abzugArt === "berechnen" }),
      feld("steuerRente", "Einkommensteuer auf die Rente ca.", 8, "%", { wenn: (v) => v.abzugArt === "berechnen", erweitert: true, hilfe: "Hängt von der Höhe und weiteren Einkünften ab, oft 0–15 % der Rente" }),
      feld("weitere", "Weitere Renten netto (Betriebsrente, Riester …)", 0, "€ / Monat"),
      feld("verm", "Bereits gespartes Vermögen für das Alter", 10000, "€"),
      feld("rendite", "Rendite bis zur Rente", 6, "%", { regler: [0, 10, 0.1] }),
      feld("renditeAlter", "Rendite im Ruhestand", 3.5, "%", { erweitert: true }),
      feld("bis", "Geld soll reichen bis zum Alter von", 95, "Jahren", { erweitert: true }),
      feld("inflation", "Inflation pro Jahr", 2, "%", { erweitert: true }),
    ],
    rechnen(v) {
      const jahre = Math.max(0, v.rentenalter - v.alter), dauer = Math.max(1, v.bis - v.rentenalter);
      const punkte = v.quelle === "schaetzen" ? Math.min(v.brutto, BBG_RENTE) / DURCHSCHNITTSENTGELT * Math.max(0, v.rentenalter - v.start) : null;
      const bruttoRente = v.quelle === "schaetzen" ? punkte * RENTENWERT : v.rente;
      const sv = v.abzugArt === "berechnen" ? (7.3 + v.zusatz / 2 + (v.kinder ? 3.6 : 4.2)) / 100 : 0;
      const nettoGesetz = v.abzugArt === "berechnen" ? bruttoRente * (1 - sv) * (1 - v.steuerRente / 100) : bruttoRente * (1 - v.abzug / 100);
      const netto = nettoGesetz + v.weitere;
      const luecke = Math.max(0, v.bedarf - netto);
      const realA = realZins(v.rendite, v.inflation), realR = realZins(v.renditeAlter, v.inflation);
      const rmA = monatsZins(realA), rmR = monatsZins(realR);
      const n = dauer * 12;
      const kapital = rmR === 0 ? luecke * n : luecke * (1 - Math.pow(1 + rmR, -n)) / rmR;
      const kapitalEwig = realR > 0 ? luecke * 12 / (realR / 100) : null;
      const vorhanden = v.verm * Math.pow(1 + rmA, jahre * 12);
      const m = jahre * 12;
      const faktor = rmA === 0 ? m : (Math.pow(1 + rmA, m) - 1) / rmA * (1 + rmA);
      const rateFuer = (k) => (m > 0 ? Math.max(0, k - vorhanden) / faktor : null);
      const sparrate = rateFuer(kapital), sparrateEwig = kapitalEwig != null ? rateFuer(kapitalEwig) : null;
      const preis = Math.pow(1 + v.inflation / 100, jahre);
      const verlauf = [];
      let w = v.verm;
      for (let i = 0; i <= (jahre + dauer) * 12; i++) {
        if (i % 12 === 0) verlauf.push({ alter: v.alter + i / 12, wert: Math.max(0, w) });
        w = i < m ? (w + (sparrate || 0)) * (1 + rmA) : w * (1 + rmR) - luecke;
      }
      const kacheln = [
        ["Gesetzliche Rente brutto", eur(bruttoRente) + " / Monat", punkte != null ? `geschätzt: ${fmt(punkte, 1)} Rentenpunkte × ${fmt(RENTENWERT, 2)} €` : "in heutigem Geld"],
        ["Renten netto", eur(netto) + " / Monat", v.abzugArt === "berechnen" ? `Kranken- und Pflegeversicherung ${fmt(sv * 100, 1)} %, Steuer ca. ${fmt(v.steuerRente, 0)} %` : "in heutigem Geld"],
        ["Monatliche Lücke", eur(luecke), `in heutigem Geld, zum Rentenbeginn ca. ${eur(luecke * preis)}`, (luecke > 0 ? "neg" : "pos") + " stark"],
        ["Nötiges Kapital (aufbrauchen)", eurKurz(kapital), `reicht bis ${fmt(v.bis, 0)}, in Euro dann ca. ${eurKurz(kapital * preis)}`],
        ["Nötiges Kapital (erhalten)", kapitalEwig != null ? eurKurz(kapitalEwig) : "–", "nur die Erträge werden entnommen, das Kapital bleibt"],
        ["Sparrate (aufbrauchen)", sparrate == null ? "–" : eur(sparrate) + " / Monat", "ab heute, steigt jährlich mit der Inflation", luecke > 0 ? "stark" : "pos"],
        ["Sparrate (erhalten)", sparrateEwig == null ? "–" : eur(sparrateEwig) + " / Monat", "ab heute, steigt jährlich mit der Inflation"],
      ];
      return {
        satz: luecke > 0
          ? `Dir fehlen im Alter voraussichtlich <strong>${eur(luecke)} im Monat</strong> (heutiges Geld). Um sie bis ${fmt(v.bis, 0)} zu schließen, brauchst du zum Rentenbeginn etwa <strong>${eurKurz(kapital)}</strong>. Das schaffst du mit rund <strong>${eur(sparrate)} im Monat</strong> ab heute.`
          : `Nach diesen Annahmen decken deine Renten deinen Bedarf. Ein Puffer schadet trotzdem nicht.`,
        kacheln,
        chart: { typ: "line", labels: verlauf.map((p) => fmt(p.alter, 0)), reihen: [{ name: "Vorsorgevermögen (heutiges Geld)", daten: verlauf.map((p) => p.wert), farbe: "--accent", flaeche: true, haupt: true }] },
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Alter", "Vorsorgevermögen (heutiges Geld)"], formate: ["zahl0", "eur"], zeilen: verlauf.map((p) => [p.alter, p.wert]) },
      };
    },
    erklaerung: `<p>Die Renteninformation nennt die Rente ohne künftige Erhöhungen. Das entspricht grob heutigem Geld, deshalb rechnet dieser Rechner durchgehend in heutiger Kaufkraft mit Realrenditen (Rendite nach Inflation).</p>
      <p><strong>Schätzung aus dem Gehalt:</strong> Pro Jahr gibt es Gehalt ÷ Durchschnittsentgelt (2026 vorläufig 51.944 €) Rentenpunkte, höchstens bis zur Beitragsbemessungsgrenze. Ein Punkt bringt 42,52 € Monatsrente (ab Juli 2026). Angenommen wird, dass du von Berufsbeginn bis Rente durchgehend so verdienst wie heute, im Verhältnis zum Durchschnitt.</p>
      <p><strong>Abzüge:</strong> Rentner zahlen 7,3 % Krankenversicherung plus den halben Zusatzbeitrag, dazu die Pflegeversicherung voll (3,6 %, kinderlos 4,2 %). Dazu kommt je nach Höhe Einkommensteuer.</p>
      <p><strong>Kapital:</strong> „Aufbrauchen“ ist der Betrag, aus dem sich die Lücke bis zum gewählten Alter zahlen lässt. „Erhalten“ ist der Betrag, dessen Realrendite allein die Lücke deckt. Steuern auf die Erträge des eigenen Vermögens sind nicht berücksichtigt.</p>`,
  },

  // ---------------------------------------------------------------- Dividenden & Steuern
  {
    id: "dividende", gruppe: "steuern", titel: "Dividendenrechner", icon: "💶",
    kurz: "Wie viel Dividende kommt pro Monat zusammen, und wann erreichst du deine Wunsch-Dividende?",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "verlauf", [["verlauf", "Dividende nach einer Anlagedauer"], ["ziel", "Wann erreiche ich meine Wunsch-Dividende?"]]),
      feld("zielDiv", "Wunsch-Dividende netto", 500, "€ / Monat", { wenn: zielIst("ziel"), regler: [50, 5000, 50] }),
      feld("start", "Startbetrag", 10000, "€", { regler: [0, 500000, 1000] }),
      feld("rate", "Monatliche Sparrate", 300, "€", { regler: [0, 3000, 25] }),
      feld("rendite", "Dividendenrendite heute", 3, "%", { regler: [0, 10, 0.1] }),
      feld("divWachstum", "Dividendenwachstum pro Jahr", 5, "%", { regler: [0, 15, 0.5] }),
      feld("kurs", "Kurswachstum pro Jahr", 4, "%", { regler: [-2, 12, 0.5] }),
      feld("jahre", "Anlagedauer", 20, "Jahre", { wenn: zielIst("verlauf"), regler: [1, 60, 1] }),
      haken("wieder", "Dividenden wieder anlegen", true),
      wahl("intervall", "Ausschüttung", "4", INTERVALLE, { erweitert: true, hilfe: "US-Aktien meist vierteljährlich, deutsche Aktien jährlich" }),
      wahl("anlage", "Anlage in", "einzel", [["einzel", "Einzelaktien"], ["aktien", "Aktien-ETF (30 % Teilfreistellung)"]], { erweitert: true }),
      feld("quelle", "Nicht anrechenbare Quellensteuer", 0, "%", { erweitert: true, hilfe: "Viele Länder behalten mehr als die anrechenbaren 15 % ein, z. B. Schweiz 35 %: 20 % gehen dann verloren, wenn du sie nicht zurückforderst" }),
      wahl("pausch", "Sparer-Pauschbetrag", "1000", PAUSCH, { erweitert: true }),
      wahl("kirche", "Kirchensteuer", "0", KIRCHE, { erweitert: true }),
    ],
    rechnen(v) {
      const tf = tfQuote(v.anlage), satz = steuerSatz(v.kirche), pausch = +v.pausch, n = +v.intervall, schritt = 12 / n;
      const sim = (jahreMax, stopp) => {
        let preis = 100, div = 100 * v.rendite / 100, stueck = v.start / preis, ein = v.start, summe = 0, pRest = pausch;
        const verlauf = [];
        let jB = 0, jN = 0;
        for (let m = 1; m <= jahreMax * 12; m++) {
          stueck += v.rate / preis; ein += v.rate;
          preis *= Math.pow(1 + v.kurs / 100, 1 / 12);
          if (m % schritt === 0) {
            const b = stueck * div / n;
            const pfl = b * (1 - tf), st = Math.max(0, pfl - pRest) * satz + b * v.quelle / 100;
            pRest = Math.max(0, pRest - pfl);
            const net = b - st; jB += b; jN += net; summe += net;
            if (v.wieder) stueck += net / preis;
          }
          if (m % 12 === 0) {
            verlauf.push({ j: m / 12, brutto: jB, netto: jN, steuer: jB - jN, wert: stueck * preis, ein, yoc: jB / ein * 100 });
            div *= 1 + v.divWachstum / 100; pRest = pausch; jB = 0; jN = 0;
            if (stopp && stopp(verlauf[verlauf.length - 1])) break;
          }
        }
        return { verlauf, summe };
      };
      let s, erreicht = null;
      if (v.ziel === "ziel") {
        s = sim(80, (x) => x.netto / 12 >= v.zielDiv);
        const l = s.verlauf[s.verlauf.length - 1];
        erreicht = l && l.netto / 12 >= v.zielDiv ? l.j : null;
      } else s = sim(v.jahre);
      const e = s.verlauf[s.verlauf.length - 1] || { netto: 0, brutto: 0, wert: v.start, ein: v.start, yoc: v.rendite };
      const kacheln = [];
      if (v.ziel === "ziel") kacheln.push(["Wunsch-Dividende erreicht nach", erreicht ? `${erreicht} Jahren` : "über 80 Jahren", erreicht ? `${eur(e.netto / 12)} netto im Monat` : "", (erreicht ? "pos" : "neg") + " stark"]);
      kacheln.push(
        [`Netto-Dividende im Jahr ${e.j || 0}`, eur(e.netto / 12) + " / Monat", eur(e.netto) + " im Jahr", v.ziel === "verlauf" ? "stark" : ""],
        ["Depotwert", eurKurz(e.wert), "Eingezahlt " + eurKurz(e.ein)],
        ["Dividenden netto gesamt", eurKurz(s.summe), `Steuer im letzten Jahr ${eur(e.steuer)}`],
        ["Rendite auf Einzahlungen", fmt(e.yoc, 1) + " %", "Bruttodividende ÷ eingezahltes Geld"],
      );
      const L = s.verlauf.map((p) => "J" + p.j);
      return {
        satz: `Nach <strong>${e.j || 0} Jahren</strong> bekommst du etwa <strong>${eur(e.netto / 12)} Dividende netto im Monat</strong>, bei ${eurKurz(e.ein)} eingezahltem Geld und einem Depotwert von ${eurKurz(e.wert)}.`,
        kacheln,
        ansichten: [
          { name: "Dividende pro Jahr", chart: { typ: "bar", gestapelt: true, labels: L, reihen: [
            { name: "Netto", daten: s.verlauf.map((p) => p.netto), farbe: "--accent", haupt: true },
            { name: "Steuer", daten: s.verlauf.map((p) => p.steuer), farbe: "--neg" },
          ] } },
          { name: "Depotwert", chart: { typ: "line", labels: L, reihen: [
            { name: "Depotwert", daten: s.verlauf.map((p) => p.wert), farbe: "--accent", flaeche: true, haupt: true },
            { name: "Eingezahlt", daten: s.verlauf.map((p) => p.ein), farbe: "--muted", gestrichelt: true, duenn: true },
          ] } },
        ],
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Jahr", "Brutto", "Steuer", "Netto", "Netto / Monat", "Depotwert"], formate: ["jahr", "eur", "eur", "eur", "eur", "eur"],
          zeilen: s.verlauf.map((p) => [p.j, p.brutto, p.steuer, p.netto, p.netto / 12, p.wert]) },
      };
    },
    erklaerung: `<p>Gerechnet wird mit Anteilen: Der Kurs steigt mit dem Kurswachstum, die Dividende je Anteil einmal im Jahr mit dem Dividendenwachstum. Die Sparrate kauft jeden Monat neue Anteile. Die Dividende wird im gewählten Rhythmus gezahlt und auf Wunsch wieder angelegt.</p>
      <p>Steuer: 26,375 % Abgeltungsteuer und Soli auf alles über dem Sparer-Pauschbetrag, auf Wunsch mit Kirchensteuer. Bei Aktien-ETFs sind 30 % steuerfrei. Nicht anrechenbare Quellensteuer geht zusätzlich verloren.</p>
      <p>Wichtig: Eine Dividende ist kein Geschenk. Der Kurs sinkt am Tag der Ausschüttung ungefähr um den gezahlten Betrag.</p>`,
  },
  {
    id: "steuer", gruppe: "steuern", titel: "Abgeltungsteuer & Vorabpauschale", icon: "🧾",
    kurz: "Wie viel Steuer fällt auf Kapitalerträge an, mit Pauschbetrag, Teilfreistellung, Verlusten und Kirchensteuer?",
    felder: [
      feld("aktien", "Erträge aus Aktien, Zinsen, Anleihen", 800, "€ / Jahr", { hilfe: "Dividenden, Zinsen und Verkaufsgewinne" }),
      feld("etf", "Erträge aus Fonds und ETFs", 1500, "€ / Jahr", { hilfe: "Ausschüttungen und Verkaufsgewinne" }),
      wahl("fonds", "Art der Fonds", "aktien", TEILFREI.filter(([k]) => k !== "einzel").map(([k, n]) => [k, n])),
      feld("thesWert", "Thesaurierende Fonds: Wert am Jahresanfang", 20000, "€", { hilfe: "Für die Vorabpauschale" }),
      feld("thesPlus", "Wertzuwachs dieser Fonds im Jahr", 1500, "€"),
      feld("basis", "Basiszins für die Vorabpauschale", BASISZINS, "%", { hilfe: "3,20 % für 2026 (BMF-Schreiben vom 13.01.2026), 2,53 % für 2025, 2,29 % für 2024" }),
      wahl("pausch", "Sparer-Pauschbetrag", "1000", PAUSCH),
      wahl("kirche", "Kirchensteuer", "0", KIRCHE),
      feld("verlustAktien", "Verlustvortrag aus Aktienverkäufen", 0, "€", { erweitert: true, hilfe: "Darf nur mit Gewinnen aus Aktienverkäufen verrechnet werden (hier vereinfacht mit den Aktienerträgen)" }),
      feld("verlustSonst", "Verlustvortrag sonstige (Fonds, Anleihen …)", 0, "€", { erweitert: true }),
      haken("guenstiger", "Günstigerprüfung (persönlicher Steuersatz unter 25 %)", false, { erweitert: true }),
      feld("persSatz", "Persönlicher Grenzsteuersatz", 20, "%", { erweitert: true, wenn: (v) => v.guenstiger, hilfe: "Lohnt sich bei niedrigem Einkommen, wird über die Steuererklärung beantragt" }),
    ],
    rechnen(v) {
      const tf = tfQuote(v.fonds);
      const vorab = Math.max(0, Math.min(v.thesWert * v.basis / 100 * 0.7, v.thesPlus));
      const aktienPfl = Math.max(0, v.aktien - v.verlustAktien);
      const fondsPfl = v.etf * (1 - tf) + vorab * (1 - tf);
      const vorVerlust = aktienPfl + fondsPfl;
      const pflichtig = Math.max(0, vorVerlust - v.verlustSonst);
      const basis = Math.max(0, pflichtig - +v.pausch);
      const k = +v.kirche / 100;
      const satzAbg = v.guenstiger && v.persSatz < 25 ? v.persSatz / 100 : 0.25;
      const abg = basis * satzAbg / (1 + satzAbg * k);
      const soli = abg * 0.055, kist = abg * k;
      const gesamt = abg + soli + kist;
      const ertraege = v.aktien + v.etf + vorab;
      return {
        satz: `Von <strong>${eur(ertraege)}</strong> Erträgen sind nach Teilfreistellung${v.verlustAktien || v.verlustSonst ? " und Verlusten" : ""} <strong>${eur(pflichtig)}</strong> steuerpflichtig. Nach dem Sparer-Pauschbetrag von ${eur(+v.pausch)} zahlst du <strong>${eur(gesamt, 2)}</strong> Steuer${ertraege ? `, das sind ${fmt(gesamt / ertraege * 100, 1)} % der Erträge` : ""}.`,
        kacheln: [
          ["Steuer gesamt", eur(gesamt, 2), ertraege ? `${fmt(gesamt / ertraege * 100, 1)} % der Erträge` : "", (gesamt ? "neg" : "pos") + " stark"],
          ["Vorabpauschale", eur(vorab), vorab ? "wird im Januar des Folgejahres versteuert" : "kein Wertzuwachs oder Basiszins 0"],
          ["Steuerpflichtig", eur(pflichtig), `nach Teilfreistellung (${fmt(tf * 100, 0)} %)`],
          ["Über dem Pauschbetrag", eur(basis)],
          ["Netto-Erträge", eur(ertraege - gesamt)],
        ],
        chart: { typ: "bar", horizontal: true, markierung: false, labels: ["Steuerfrei (Teilfreistellung)", "Pauschbetrag genutzt", "Verluste verrechnet", "Abgeltungsteuer", "Soli", "Kirchensteuer"],
          reihen: [{ name: "Euro", daten: [v.etf * tf + vorab * tf, Math.min(+v.pausch, pflichtig), Math.min(v.verlustAktien, v.aktien) + Math.min(v.verlustSonst, vorVerlust), abg, soli, kist], farbe: "--accent" }] },
        tabelle: { titel: "Aufstellung", offen: true, kopf: ["Posten", "Betrag"], formate: ["text", "eur2"],
          zeilen: [["Abgeltungsteuer" + (satzAbg < 0.25 ? ` (${fmt(satzAbg * 100, 0)} %)` : ""), abg], ["Solidaritätszuschlag (5,5 %)", soli], ["Kirchensteuer", kist], ["Summe", gesamt]] },
      };
    },
    erklaerung: `<p>Ausführlich mit Beispielen: <a href="#/wissen/steuern">Wissen: Steuern auf Kapitalerträge</a>.</p><p><strong>Abgeltungsteuer:</strong> 25 % auf Kapitalerträge, dazu 5,5 % Soli auf die Steuer, zusammen 26,375 %. Mit Kirchensteuer sinkt die Abgeltungsteuer etwas, weil die Kirchensteuer abziehbar ist. Der Sparer-Pauschbetrag (1.000 €, verheiratet 2.000 €) bleibt steuerfrei, wenn ein Freistellungsauftrag bei der Bank liegt.</p>
      <p><strong>Teilfreistellung:</strong> Bei Aktienfonds (mindestens 51 % Aktien) sind 30 % der Erträge steuerfrei, bei Mischfonds 15 %, bei Immobilienfonds 60 % oder 80 %.</p>
      <p><strong>Vorabpauschale:</strong> Thesaurierende Fonds schütten nichts aus. Damit trotzdem jährlich Steuer anfällt, gilt ein Mindestertrag: Wert am Jahresanfang × Basiszins × 0,7, höchstens der tatsächliche Wertzuwachs. Sie wird beim späteren Verkauf vom Gewinn abgezogen, du zahlst also nicht doppelt.</p>
      <p><strong>Verluste:</strong> Verluste aus Aktienverkäufen dürfen nur mit Gewinnen aus Aktienverkäufen verrechnet werden, andere Verluste mit allen Kapitalerträgen. <strong>Günstigerprüfung:</strong> Liegt dein persönlicher Steuersatz unter 25 %, kannst du über die Steuererklärung den niedrigeren Satz bekommen.</p>`,
  },

  // ---------------------------------------------------------------- Wohnen
  {
    id: "kredit", gruppe: "wohnen", titel: "Baufinanzierung", icon: "🏦",
    kurz: "Rate, Tilgung oder Laufzeit berechnen, mit Sondertilgung, Anschlusszins und Tilgungsplan.",
    felder: [
      wahl("ziel", "Was möchtest du berechnen?", "tilgung", [["tilgung", "Rate aus Zins und Tilgung"], ["rate", "Laufzeit aus meiner Wunschrate"], ["laufzeit", "Rate für eine Wunschlaufzeit"]]),
      feld("betrag", "Darlehensbetrag", 300000, "€", { regler: [10000, 1500000, 5000] }),
      feld("zins", "Sollzins pro Jahr", 3.6, "%", { regler: [0.5, 8, 0.05] }),
      feld("tilgung", "Anfängliche Tilgung", 2, "%", { wenn: zielIst("tilgung"), regler: [0.5, 10, 0.1], hilfe: "Üblich sind 2–3 %. Mehr Tilgung heißt schneller schuldenfrei" }),
      feld("wunschrate", "Monatliche Rate", 1400, "€", { wenn: zielIst("rate"), regler: [100, 10000, 25] }),
      feld("laufzeit", "Wunschlaufzeit", 25, "Jahre", { wenn: zielIst("laufzeit"), regler: [5, 40, 1] }),
      feld("bindung", "Zinsbindung", 10, "Jahre", { regler: [1, 30, 1] }),
      feld("sonder", "Sondertilgung pro Jahr", 0, "€", { regler: [0, 50000, 500] }),
      feld("anschluss", "Anschlusszins nach der Zinsbindung", 4, "%", { erweitert: true, regler: [0.5, 10, 0.1], hilfe: "Niemand kennt die Zinsen in 10 Jahren. Probiere ruhig ein paar Werte aus" }),
    ],
    rechnen(v) {
      let rate;
      if (v.ziel === "rate") rate = v.wunschrate;
      else if (v.ziel === "laufzeit") rate = annuitaet(v.betrag, v.zins, Math.round(v.laufzeit * 12));
      else rate = v.betrag * (v.zins + v.tilgung) / 100 / 12;
      if (rate <= v.betrag * v.zins / 100 / 12 && v.sonder <= 0) return { fehler: "Mit dieser Rate werden nicht einmal die Zinsen bezahlt, der Kredit wird nie zurückgezahlt." };
      const tilgAnf = (rate * 12 / v.betrag) * 100 - v.zins;
      let rest = v.betrag, zinsen = 0, m = 0, restBindung = null, zinsenBindung = 0, jz = 0, jt = 0, js = 0;
      const jahre = [], monate = [];
      while (rest > 0.005 && m < 100 * 12) {
        m++;
        const zs = m <= v.bindung * 12 ? v.zins : v.anschluss;
        const z = rest * zs / 100 / 12;
        if (rate <= z && v.sonder <= 0) return { fehler: `Beim Anschlusszins von ${fmt(v.anschluss, 1)} % reicht die Rate nicht mehr für die Zinsen.` };
        const t = Math.max(0, Math.min(rate - z, rest));
        rest -= t; zinsen += z; jz += z; jt += t;
        if (m % 12 === 0 && rest > 0) { const s = Math.min(v.sonder, rest); rest -= s; js += s; }
        if (m === v.bindung * 12) { restBindung = rest; zinsenBindung = zinsen; }
        monate.push({ m, zins: z, tilgung: t, rest: Math.max(0, rest) });
        if (m % 12 === 0 || rest <= 0.005) { jahre.push({ j: Math.ceil(m / 12), zinsen: jz, tilgung: jt + js, sonder: js, rest: Math.max(0, rest) }); jz = 0; jt = 0; js = 0; }
      }
      if (restBindung == null) { restBindung = 0; zinsenBindung = zinsen; }
      const kacheln = [
        ["Monatliche Rate", eur(rate, 2), `anfängliche Tilgung ${fmt(tilgAnf, 2)} %`, v.ziel !== "rate" ? "stark" : ""],
        ["Schuldenfrei nach", jahreMonate(m), v.anschluss !== v.zins ? `mit ${fmt(v.anschluss, 1)} % Anschlusszins` : "wenn der Zins gleich bliebe", v.ziel === "rate" ? "stark" : ""],
        [`Restschuld nach ${fmt(v.bindung, 0)} Jahren`, eurKurz(restBindung), "muss danach neu finanziert werden"],
        ["Zinsen gesamt", eurKurz(zinsen), `davon in der Zinsbindung ${eurKurz(zinsenBindung)}`],
        ["Gesamtkosten", eurKurz(v.betrag + zinsen), "Darlehen plus Zinsen"],
      ];
      return {
        satz: `Für <strong>${eur(v.betrag)}</strong> zu ${fmt(v.zins, 2)} % zahlst du <strong>${eur(rate, 2)} im Monat</strong>. Nach ${fmt(v.bindung, 0)} Jahren sind noch <strong>${eur(restBindung)}</strong> offen, schuldenfrei bist du nach <strong>${jahreMonatenDat(m)}</strong>. Insgesamt zahlst du ${eur(zinsen)} Zinsen.`,
        kacheln,
        chart: { typ: "bar", gestapelt: true, labels: jahre.map((p) => "J" + p.j), markierung: { art: "eur", summe: false }, reihen: [
          { name: "Zinsen", daten: jahre.map((p) => p.zinsen), farbe: "--neg" },
          { name: "Tilgung", daten: jahre.map((p) => p.tilgung), farbe: "--accent" },
          { name: "Restschuld", daten: jahre.map((p) => p.rest), farbe: "--bar", typ: "line", achse: "y2", haupt: true },
        ] },
        tabelle: { titel: "Tilgungsplan", kopf: ["Jahr", "Zinsen", "Tilgung", "davon Sondertilgung", "Restschuld"], formate: ["jahr", "eur", "eur", "eur", "eur"],
          zeilen: jahre.map((p) => [p.j, p.zinsen, p.tilgung, p.sonder, p.rest]),
          monat: { kopf: ["Monat", "Zinsen", "Tilgung", "Restschuld"], formate: ["text", "eur2", "eur2", "eur"], zeilen: monate.map((x) => [`${Math.ceil(x.m / 12)}/${((x.m - 1) % 12) + 1}`, x.zins, x.tilgung, x.rest]) } },
      };
    },
    erklaerung: `<p>Bei einem Annuitätendarlehen bleibt die Rate gleich. Am Anfang besteht sie vor allem aus Zinsen, mit jeder Zahlung wird der Zinsanteil kleiner und der Tilgungsanteil größer. Die Rate ist Darlehen × (Sollzins + anfängliche Tilgung) ÷ 12.</p>
      <p>Nach der Zinsbindung wird die Restschuld mit dem Anschlusszins und derselben Rate weitergerechnet. Steigt der Zins, dauert es länger, sinkt er, geht es schneller. Sondertilgungen werden einmal pro Jahr am Jahresende abgezogen.</p>`,
  },
  {
    id: "nebenkosten", gruppe: "wohnen", titel: "Kaufnebenkosten", icon: "🧮",
    kurz: "Grunderwerbsteuer, Notar, Grundbuch und Makler beim Immobilienkauf, und wie viel du finanzieren musst.",
    felder: [
      feld("preis", "Kaufpreis", 400000, "€", { regler: [50000, 2000000, 5000] }),
      wahl("land", "Bundesland", "Nordrhein-Westfalen", GRUNDERWERB.map(([l, p]) => [l, `${l} (${p.toFixed(1).replace(".", ",")} %)`])),
      haken("maklerAn", "Mit Makler", true),
      feld("makler", "Maklerprovision (Käuferanteil)", 3.57, "%", { wenn: (v) => v.maklerAn, hilfe: "Meist 3,57 % inkl. Mehrwertsteuer" }),
      feld("notar", "Notar", 1.5, "%", { erweitert: true, hilfe: "Etwa 1–1,5 % des Kaufpreises" }),
      feld("grundbuch", "Grundbuch", 0.5, "%", { erweitert: true }),
      feld("ek", "Eigenkapital", 100000, "€", { regler: [0, 1000000, 5000] }),
    ],
    rechnen(v) {
      const satz = grunderwerbSatz(v.land);
      const gst = v.preis * satz / 100, mak = v.maklerAn ? v.preis * v.makler / 100 : 0, not = v.preis * v.notar / 100, gb = v.preis * v.grundbuch / 100;
      const summe = gst + mak + not + gb;
      const darlehen = Math.max(0, v.preis + summe - v.ek);
      const quote = v.ek / v.preis * 100;
      return {
        satz: `Zum Kaufpreis von ${eur(v.preis)} kommen in ${esc(v.land)} etwa <strong>${eur(summe)}</strong> Nebenkosten (${fmt(summe / v.preis * 100, 1)} %). Mit ${eur(v.ek)} Eigenkapital musst du <strong>${eur(darlehen)}</strong> finanzieren.`,
        kacheln: [
          ["Nebenkosten gesamt", eur(summe), `${fmt(summe / v.preis * 100, 1)} % des Kaufpreises`, "stark"],
          [`Grunderwerbsteuer (${fmt(satz, 1)} %)`, eur(gst)],
          ["Makler", eur(mak)],
          ["Notar und Grundbuch", eur(not + gb)],
          ["Gesamtkosten", eur(v.preis + summe)],
          ["Nötiges Darlehen", eur(darlehen), `Eigenkapital ${fmt(quote, 0)} % des Kaufpreises`, v.ek < summe ? "neg" : ""],
        ],
        chart: { typ: "bar", horizontal: true, markierung: false, labels: ["Grunderwerbsteuer", "Makler", "Notar", "Grundbuch"], reihen: [{ name: "Betrag", daten: [gst, mak, not, gb], farbe: "--accent" }] },
        text: `<p class="small ${v.ek < summe ? "neg" : "muted"}">${v.ek < summe ? "Das Eigenkapital deckt nicht einmal die Nebenkosten. Banken finanzieren die Nebenkosten meist nicht mit, eine Vollfinanzierung ist deutlich teurer." : "Banken finanzieren die Nebenkosten meist nicht mit. Günstige Zinsen gibt es oft ab 20 % Eigenkapital plus Nebenkosten."}</p>`,
      };
    },
    erklaerung: `<p>Die Grunderwerbsteuer legt jedes Bundesland selbst fest, die Sätze hier sind ohne Gewähr. Seit Ende 2020 teilen sich Käufer und Verkäufer die Maklerprovision bei Wohnungen und Einfamilienhäusern meist hälftig. Notar- und Grundbuchkosten sind gesetzlich geregelt und liegen zusammen bei etwa 1,5–2 %.</p>`,
  },
  {
    id: "mietenkaufen", gruppe: "wohnen", titel: "Mieten oder kaufen", icon: "🏠",
    kurz: "Wer hat nach Jahren mehr Vermögen: der Käufer mit abbezahlter Immobilie oder der Mieter, der die Differenz anlegt?",
    felder: [
      feld("preis", "Kaufpreis", 400000, "€", { regler: [50000, 2000000, 5000] }),
      wahl("land", "Bundesland (für die Nebenkosten)", "Nordrhein-Westfalen", GRUNDERWERB.map(([l, p]) => [l, `${l} (${p.toFixed(1).replace(".", ",")} %)`])),
      feld("ek", "Eigenkapital", 100000, "€", { regler: [0, 1000000, 5000] }),
      feld("zins", "Sollzins", 3.6, "%", { regler: [0.5, 8, 0.05] }),
      feld("tilgung", "Anfängliche Tilgung", 2.5, "%", { regler: [1, 8, 0.1] }),
      feld("miete", "Kaltmiete für vergleichbare Wohnung", 1400, "€ / Monat", { regler: [300, 5000, 25] }),
      feld("rendite", "Rendite des angelegten Geldes", 6, "%", { regler: [0, 10, 0.1] }),
      feld("jahre", "Zeitraum", 30, "Jahre", { regler: [5, 50, 1] }),
      feld("wert", "Wertsteigerung der Immobilie pro Jahr", 2, "%", { erweitert: true, regler: [-2, 6, 0.1] }),
      feld("mietPlus", "Mietsteigerung pro Jahr", 2, "%", { erweitert: true }),
      feld("instand", "Instandhaltung und Kosten pro Jahr", 1, "% des Hauswerts", { erweitert: true, hilfe: "Rücklagen für Reparaturen, nicht umlegbare Kosten. Oft 1–1,5 %" }),
      feld("maklerNk", "Makler, Notar, Grundbuch", 5.6, "%", { erweitert: true }),
      feld("anschluss", "Anschlusszins nach 10 Jahren", 4, "%", { erweitert: true }),
      feld("verkauf", "Verkaufskosten am Ende", 0, "% des Hauswerts", { erweitert: true, hilfe: "Nur wenn du am Ende verkaufen würdest, z. B. Makler 3–6 %" }),
    ],
    rechnen(v) {
      const nk = grunderwerbSatz(v.land) + v.maklerNk;
      const darlehen = Math.max(0, v.preis * (1 + nk / 100) - v.ek);
      const rate = darlehen * (v.zins + v.tilgung) / 100 / 12;
      const rm = monatsZins(v.rendite);
      let rest = darlehen, haus = v.preis, miete = v.miete;
      let depotM = v.ek, depotK = Math.max(0, v.ek - v.preis * (1 + nk / 100));
      let einM = depotM, einK = depotK;
      const nachSteuer = (depot, ein) => depot - Math.max(0, depot - ein) * STEUER_AKTIEN_ETF;
      const verlauf = [{ j: 0, kaeufer: haus * (1 - v.verkauf / 100) - rest + depotK, mieter: depotM, rest }];
      let gleichstand = null, startKosten = null;
      for (let m = 1; m <= v.jahre * 12; m++) {
        const zs = m <= 120 ? v.zins : v.anschluss;
        const z = rest * zs / 100 / 12;
        const zahlung = rest > 0 ? Math.min(Math.max(rate, z), rest + z) : 0;
        rest = Math.max(0, rest + z - zahlung);
        const kostenK = zahlung + haus * v.instand / 100 / 12;
        if (startKosten == null) startKosten = kostenK;
        const diff = kostenK - miete;
        depotM *= 1 + rm; depotK *= 1 + rm;
        if (diff > 0) { depotM += diff; einM += diff; } else { depotK -= diff; einK -= diff; }
        haus *= Math.pow(1 + v.wert / 100, 1 / 12);
        if (m % 12 === 0) {
          miete *= 1 + v.mietPlus / 100;
          const k = haus * (1 - v.verkauf / 100) - rest + nachSteuer(depotK, einK), mi = nachSteuer(depotM, einM);
          verlauf.push({ j: m / 12, kaeufer: k, mieter: mi, rest });
          if (gleichstand == null && k > mi) gleichstand = m / 12;
        }
      }
      const e = verlauf[verlauf.length - 1];
      const k = e.kaeufer, mi = e.mieter;
      const vorne = k >= mi ? "Käufer" : "Mieter";
      return {
        satz: `Nach ${fmt(v.jahre, 0)} Jahren liegt der <strong>${vorne}</strong> vorne, mit <strong>${eurKurz(Math.abs(k - mi))}</strong> mehr Vermögen. ${gleichstand != null ? `Der Käufer überholt den Mieter im Jahr ${gleichstand}.` : "Der Käufer holt den Mieter im Zeitraum nicht ein."}`,
        kacheln: [
          ["Vorne nach " + fmt(v.jahre, 0) + " Jahren", vorne, `Unterschied ${eurKurz(Math.abs(k - mi))}`, "stark"],
          ["Vermögen Käufer", eurKurz(k), `Immobilie ${eurKurz(haus)}, Restschuld ${eurKurz(e.rest)}`],
          ["Vermögen Mieter", eurKurz(mi), "Depot nach Steuer"],
          ["Monatliche Kosten am Anfang", eur(startKosten) + " Kauf", `gegenüber ${eur(v.miete)} Miete`],
          ["Käufer liegt vorne ab", gleichstand != null ? `Jahr ${gleichstand}` : "nie im Zeitraum", "Vermögen jeweils nach Steuer auf Depotgewinne"],
          ["Darlehen", eurKurz(darlehen), `Nebenkosten ${fmt(nk, 1)} %`],
        ],
        chart: { typ: "line", labels: verlauf.map((p) => "J" + p.j), reihen: [
          { name: "Käufer", daten: verlauf.map((p) => p.kaeufer), farbe: "--accent", haupt: true },
          { name: "Mieter", daten: verlauf.map((p) => p.mieter), farbe: "--bar" },
        ] },
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Jahr", "Vermögen Käufer", "Vermögen Mieter", "Restschuld"], formate: ["jahr", "eur", "eur", "eur"], zeilen: verlauf.slice(1).map((p) => [p.j, p.kaeufer, p.mieter, p.rest]) },
      };
    },
    erklaerung: `<p>Beide starten mit demselben Eigenkapital und haben jeden Monat dasselbe Budget. Der Käufer zahlt Kreditrate und Instandhaltung, der Mieter die Miete. Wer weniger zahlt, legt die Differenz zur angegebenen Rendite an. Der Mieter legt außerdem sein Eigenkapital von Anfang an an.</p>
      <p>Am Ende zählt für den Käufer der Wert der Immobilie (abzüglich Verkaufskosten) minus Restschuld plus sein Depot, für den Mieter sein Depot. Auf Depotgewinne wird die Steuer für Aktien-ETFs abgezogen (rund 18,5 %). Eine selbst genutzte Immobilie ist steuerfrei. Nach 10 Jahren gilt der Anschlusszins.</p>
      <p>Das Ergebnis hängt stark an Wertsteigerung, Zins und Rendite. Wichtig in der Praxis: Der Mieter muss die Differenz auch wirklich jeden Monat anlegen. Der Käufer ist durch die Rate zum Sparen gezwungen.</p>`,
  },

  // ---------------------------------------------------------------- Auto
  {
    id: "autokauf", gruppe: "auto", titel: "Auto: kaufen, finanzieren oder leasen", icon: "🚗",
    kurz: "Was kostet dasselbe Auto über die Haltedauer bar bezahlt, finanziert (auch mit Schlussrate) oder geleast?",
    felder: [
      feld("preis", "Listenpreis (brutto)", 40000, "€", { regler: [5000, 150000, 500], hilfe: "Neupreis laut Konfigurator, inkl. Ausstattung" }),
      wahl("antrieb", "Antrieb", "benzin", [["benzin", "Benzin"], ["diesel", "Diesel"], ["hybrid", "Hybrid"], ["elektro", "Elektro"]]),
      feld("jahre", "Haltedauer bzw. Laufzeit", 4, "Jahre", { regler: [1, 10, 1] }),
      feld("kmIst", "Fahrleistung pro Jahr", 15000, "km", { regler: [5000, 50000, 1000] }),
      feld("rabatt", "Nachlass beim Kauf", 8, "%", { regler: [0, 25, 1], hilfe: "Bei Bar- und Finanzierungskauf oft 5–15 % auf den Listenpreis" }),
      wahl("restwertArt", "Restwert", "schaetzen", [["schaetzen", "schätzen"], ["eigen", "selbst eintragen"]]),
      feld("restwert", "Restwert nach der Haltedauer", 50, "% des Listenpreises", { regler: [10, 90, 1], wenn: (v) => v.restwertArt === "eigen", hilfe: "Nach 3 Jahren laut DAT etwa: Benziner 59–64 %, E-Autos 47–52 %" }),
      feld("anzahlung", "Finanzierung: Anzahlung", 8000, "€"),
      feld("zinsF", "Finanzierung: effektiver Zins", 5.9, "%", { regler: [0, 12, 0.1], hilfe: "Bankkredit meist 4–7 %, Aktionen der Hersteller oft 0–4 %" }),
      feld("schluss", "Finanzierung: Schlussrate", 0, "% des Kaufpreises", { erweitert: true, hilfe: "Ballon- oder Drei-Wege-Finanzierung: niedrigere Raten, am Ende ein großer Betrag" }),
      wahl("leasingArt", "Leasing: Monatsrate", "schaetzen", [["schaetzen", "aus Leasingfaktor schätzen"], ["eigen", "Angebot eintragen"]]),
      feld("leasingFaktor", "Leasing: Gesamt-Leasingfaktor", 0.75, "", { regler: [0.3, 1.5, 0.05], wenn: (v) => v.leasingArt === "schaetzen", hilfe: "(Rate + Sonderzahlung ÷ Monate) ÷ Listenpreis × 100. Durchschnitt 2025 auf Leasingportalen rund 0,6; unter 0,7 sehr gut, bis 1,0 üblich beim Händler" }),
      feld("leasingRate", "Leasing: Monatsrate laut Angebot", 450, "€", { regler: [50, 2000, 10], wenn: (v) => v.leasingArt === "eigen" }),
      feld("sonder", "Leasing: Sonderzahlung", 0, "€", { hilfe: "Wird beim Gesamt-Leasingfaktor auf die Monate verteilt, senkt die geschätzte Rate also entsprechend" }),
      feld("ueberf", "Leasing: Überführung und Zulassung", 1100, "€", { erweitert: true, hilfe: "Meist 900–1.300 €" }),
      feld("leasingExtra", "Leasing: Zusatzkosten pro Monat", 0, "€", { erweitert: true, hilfe: "z. B. Vollkasko-Pflicht, GAP-Versicherung, Wartungspaket" }),
      feld("kmFrei", "Leasing: Freikilometer pro Jahr", 15000, "km", { erweitert: true }),
      feld("kmSatz", "Leasing: Preis je Mehrkilometer", 0.1, "€", { erweitert: true, hilfe: "Meist 5–15 Cent" }),
      feld("rendite", "Rendite für nicht ausgegebenes Geld", 3, "%", { regler: [0, 8, 0.1], hilfe: "Was das Geld sonst bringen würde, z. B. Tagesgeld oder ETF" }),
    ],
    rechnen(v) {
      const n = Math.round(v.jahre * 12), rm = monatsZins(v.rendite), wachs = Math.pow(1 + rm, n);
      const kaufpreis = v.preis * (1 - (v.rabatt || 0) / 100);
      const rwSchaetz = autoRestwert(v.antrieb, v.jahre, v.kmIst);
      const rwPct = v.restwertArt === "eigen" ? v.restwert : rwSchaetz.mitte;
      const restwert = v.preis * rwPct / 100, schluss = kaufpreis * v.schluss / 100;
      const kredit = Math.max(0, kaufpreis - v.anzahlung);
      const leasingRate = v.leasingArt === "eigen" ? v.leasingRate : Math.max(0, v.preis * v.leasingFaktor / 100 - v.sonder / n);
      const rateBei = (fk) => Math.max(0, v.preis * fk / 100 - v.sonder / n);
      // Rate mit Schlussrate: Barwert der Schlussrate abziehen
      const rz = v.zinsF / 100 / 12;
      const rateF = rz === 0 ? (kredit - schluss) / n : (kredit - schluss / Math.pow(1 + rz, n)) * rz / (1 - Math.pow(1 + rz, -n));
      const mehrKm = Math.max(0, v.kmIst - v.kmFrei) * v.jahre * v.kmSatz;
      const ende = (start, rate) => { let w = start; for (let m = 0; m < n; m++) w = w * (1 + rm) - rate; return w; };
      // Ausgangspunkt für alle drei: der Listenpreis als Geld; beim Kauf mit Nachlass bleibt die Differenz angelegt
      const ohneAuto = v.preis * wachs;
      const bar = ohneAuto - ((v.preis - kaufpreis) * wachs + restwert);
      const fin = ohneAuto - (ende(v.preis - v.anzahlung, rateF) - schluss + restwert);
      const lea = ohneAuto - (ende(v.preis - v.sonder - v.ueberf, leasingRate + v.leasingExtra) - mehrKm);
      const faktorIst = v.preis ? (leasingRate + v.sonder / n) / v.preis * 100 : null;
      const liste = [["Bar kaufen", bar], ["Finanzieren", fin], ["Leasen", lea]];
      const best = liste.reduce((a, b) => (b[1] < a[1] ? b : a));
      return {
        satz: `Über ${fmt(v.jahre, 0)} Jahre hat <strong>${best[0].toLowerCase()}</strong> die niedrigsten Kosten: <strong>${eur(best[1])}</strong>, also ${eur(best[1] / n)} im Monat. Die Variante mit den höchsten Kosten liegt ${eur(Math.max(...liste.map((x) => x[1])) - best[1])} darüber.`,
        kacheln: [
          ["Bar kaufen", eur(bar), `${eur(bar / n)} pro Monat`, best[0] === "Bar kaufen" ? "pos stark" : ""],
          ["Finanzieren", eur(fin), `Rate ${eur(rateF)}${schluss ? `, Schlussrate ${eur(schluss)}` : ""}`, best[0] === "Finanzieren" ? "pos stark" : ""],
          ["Leasen", eur(lea), `Rate ${eur(leasingRate)}${v.leasingArt === "eigen" ? "" : " (geschätzt)"}${mehrKm ? `, Mehrkilometer ${eur(mehrKm)}` : ""}`, best[0] === "Leasen" ? "pos stark" : ""],
          ["Niedrigste Kosten", best[0], `${eur(Math.max(...liste.map((x) => x[1])) - best[1])} weniger als die Variante mit den höchsten Kosten`],
        ],
        text: `<div class="card r-richtwerte"><h3>Richtwerte für ${eur(v.preis)} Listenpreis</h3><ul class="clean small">
          <li><strong>Leasingrate</strong> bei ${eur(v.sonder)} Sonderzahlung und ${fmt(v.jahre * 12, 0)} Monaten: sehr gutes Angebot (Faktor 0,6) ca. <strong>${eur(rateBei(0.6))}</strong>, üblich (0,8) ca. <strong>${eur(rateBei(0.8))}</strong>, oberes Ende des Üblichen (1,1) ca. ${eur(rateBei(1.1))}.${v.leasingArt === "eigen" ? ` Dein Angebot entspricht einem Gesamt-Leasingfaktor von <strong>${fmt(faktorIst, 2)}</strong>.` : ""}</li>
          <li><strong>Restwert</strong> nach ${fmt(v.jahre, 0)} Jahren (${{ benzin: "Benzin", diesel: "Diesel", hybrid: "Hybrid", elektro: "Elektro" }[v.antrieb]}, ${fmt(v.kmIst, 0)} km im Jahr): etwa <strong>${fmt(rwSchaetz.mitte, 0)} %</strong> des Listenpreises, Spanne ${fmt(rwSchaetz.von, 0)}–${fmt(rwSchaetz.bis, 0)} % (${eur(v.preis * rwSchaetz.von / 100)} bis ${eur(v.preis * rwSchaetz.bis / 100)}).${v.restwertArt === "eigen" ? ` Eingetragen: ${fmt(v.restwert, 0)} %.` : ""}</li>
          <li><strong>Finanzierungsrate</strong> für ${eur(kredit)} über ${fmt(n, 0)} Monate: bei 3 % ca. ${eur(annuitaet(kredit, 3, n))}, bei 6 % ca. ${eur(annuitaet(kredit, 6, n))}, bei 9 % ca. ${eur(annuitaet(kredit, 9, n))}.</li>
        </ul><p class="muted small">Grobe Orientierung nach Marktdaten 2025/26 (Leasing-Durchschnitt auf Portalen, DAT-Restwerte nach 3 Jahren). Einzelne Modelle weichen deutlich ab, ein echtes Angebot ersetzt das nicht.</p></div>`,
        chart: { typ: "bar", labels: liste.map((x) => x[0]), markierung: false, reihen: [{ name: "Kosten über die Haltedauer", daten: liste.map((x) => x[1]), farbe: "--accent" }] },
        tabelle: {
          titel: "Aufstellung", offen: true, kopf: ["", "Bar", "Finanzierung", "Leasing"], formate: ["text", "eur", "eur", "eur"],
          zeilen: [
            ["Kaufpreis nach Nachlass", kaufpreis, kaufpreis, v.preis],
            ["Zahlung zu Beginn", kaufpreis, v.anzahlung, v.sonder + v.ueberf],
            ["Monatliche Rate", 0, rateF, leasingRate + v.leasingExtra],
            ["Schlussrate / Mehrkilometer", 0, schluss, mehrKm],
            ["Summe aller Zahlungen", kaufpreis, v.anzahlung + rateF * n + schluss, v.sonder + v.ueberf + (leasingRate + v.leasingExtra) * n + mehrKm],
            ["Auto am Ende (Restwert)", restwert, restwert, 0],
          ],
        },
      };
    },
    erklaerung: `<p>Alle drei Varianten starten mit dem Kaufpreis als Geld. Was nicht sofort ausgegeben wird, liegt zur angegebenen Rendite angelegt, Raten werden daraus bezahlt. Am Ende zählt, was übrig ist, beim Kauf zusätzlich der Restwert des Autos. Die Kosten sind die Differenz zu „gar kein Auto, Geld angelegt“. So sind auch Zinsen und entgangene Erträge enthalten.</p>
      <p>Bei einer Finanzierung mit Schlussrate sind die Raten niedriger, am Ende wird der Restbetrag fällig. Nicht enthalten: Versicherung, Steuer, Sprit und Wartung (für alle Varianten etwa gleich) sowie mögliche Nachzahlungen beim Leasing für Schäden.</p>`,
  },
  {
    id: "autokosten", gruppe: "auto", titel: "Auto-Gesamtkosten", icon: "⛽",
    kurz: "Was kostet ein Auto wirklich pro Monat und pro Kilometer, mit Wertverlust, entgangenen Zinsen und allen laufenden Kosten?",
    felder: [
      wahl("antrieb", "Antrieb", "benzin", [["benzin", "Benzin"], ["diesel", "Diesel"], ["elektro", "Elektro"], ["hybrid", "Hybrid"]]),
      feld("preis", "Kaufpreis", 30000, "€", { regler: [3000, 120000, 500] }),
      feld("restwert", "Restwert beim Verkauf", 15000, "€"),
      feld("jahre", "Haltedauer", 5, "Jahre", { regler: [1, 15, 1] }),
      feld("km", "Fahrleistung pro Jahr", 12000, "km", { regler: [1000, 50000, 500] }),
      feld("verbrauch", "Verbrauch auf 100 km", 6.5, "l oder kWh", { hilfe: "Benziner oft 6–8 l, E-Autos 15–20 kWh" }),
      feld("energie", "Preis pro Liter oder kWh", 1.75, "€", { hilfe: "Zu Hause laden kostet meist deutlich weniger als am Schnelllader" }),
      feld("versicherung", "Versicherung pro Jahr", 700, "€"),
      feld("kfz", "Kfz-Steuer pro Jahr", 150, "€", { hilfe: "E-Autos sind bis 2030 befreit" }),
      feld("wartung", "Wartung und Reparaturen pro Jahr", 600, "€"),
      feld("reifen", "Reifen, TÜV, Pflege pro Jahr", 300, "€", { erweitert: true }),
      feld("sonst", "Parken, Maut und Sonstiges pro Monat", 30, "€", { erweitert: true }),
      haken("zinsen", "Entgangene Zinsen auf den Kaufpreis mitrechnen", false, { erweitert: true }),
      feld("rendite", "Rendite, die das Geld sonst bringen würde", 3, "%", { erweitert: true, wenn: (v) => v.zinsen }),
      feld("alternative", "Alternative pro Monat (ÖPNV, Carsharing)", 0, "€", { erweitert: true, hilfe: "Zum Vergleich: Was würde es dich ohne eigenes Auto kosten?" }),
    ],
    rechnen(v) {
      const posten = [
        ["Wertverlust", (v.preis - v.restwert) / v.jahre],
        [v.antrieb === "elektro" ? "Strom" : "Sprit", v.km / 100 * v.verbrauch * v.energie],
        ["Versicherung", v.versicherung],
        ["Kfz-Steuer", v.kfz],
        ["Wartung & Reparaturen", v.wartung],
        ["Reifen, TÜV, Pflege", v.reifen],
        ["Parken & Sonstiges", v.sonst * 12],
      ];
      if (v.zinsen) posten.push(["Entgangene Zinsen", (v.preis + v.restwert) / 2 * v.rendite / 100]);
      const jahr = posten.reduce((a, [, b]) => a + b, 0);
      const groesster = posten.reduce((a, b) => (b[1] > a[1] ? b : a));
      return {
        satz: `Dein Auto kostet dich etwa <strong>${eur(jahr / 12)} im Monat</strong>, das sind <strong>${fmt(jahr / v.km, 2)} € pro Kilometer</strong>. Größter Posten: ${groesster[0]} mit ${fmt(groesster[1] / jahr * 100, 0)} %.${v.alternative ? ` Gegenüber der Alternative für ${eur(v.alternative)} sind das ${eur(jahr / 12 - v.alternative)} ${jahr / 12 > v.alternative ? "mehr" : "weniger"} im Monat.` : ""}`,
        kacheln: [
          ["Kosten pro Monat", eur(jahr / 12), "", "stark"],
          ["Kosten pro Kilometer", v.km ? fmt(jahr / v.km, 2) + " €" : "–"],
          ["Kosten pro Jahr", eur(jahr), `über ${fmt(v.jahre, 0)} Jahre ${eurKurz(jahr * v.jahre)}`],
          ["Größter Posten", groesster[0], `${fmt(groesster[1] / jahr * 100, 0)} % der Kosten`],
          ...(v.alternative ? [["Mehrkosten gegenüber Alternative", eur(jahr / 12 - v.alternative) + " / Monat", "", jahr / 12 > v.alternative ? "neg" : "pos"]] : []),
        ],
        chart: { typ: "bar", horizontal: true, markierung: false, labels: posten.map((p) => p[0]), reihen: [{ name: "Euro pro Monat", daten: posten.map((p) => p[1] / 12), farbe: "--accent" }] },
        tabelle: { titel: "Aufstellung", kopf: ["Posten", "pro Jahr", "pro Monat", "Anteil"], formate: ["text", "eur", "eur", "pct1"], zeilen: posten.map(([n, b]) => [n, b, b / 12, b / jahr * 100]) },
      };
    },
    erklaerung: `<p>Der Wertverlust wird gleichmäßig auf die Haltedauer verteilt: (Kaufpreis − Restwert) ÷ Jahre. Er ist bei neuen Autos oft der größte Posten, wird aber leicht vergessen, weil er nicht monatlich vom Konto geht. Entgangene Zinsen werden auf das im Auto gebundene Geld gerechnet, im Schnitt (Kaufpreis + Restwert) ÷ 2.</p>`,
  },
];
