"use strict";

// Finanzrechner: Sparen, Entnahme, finanzielle Unabhängigkeit, Dividende, Inflation, Rentenlücke, Steuern,
// Kredit, Kaufnebenkosten, Mieten oder kaufen, Auto. Alles läuft nur im Browser, die Eingaben bleiben auf diesem Gerät.
// Nutzt Hilfsfunktionen aus app.js (fmt, fmtPct, esc, css, store, charts, chartDefaults), die erst beim Aufruf gebraucht werden.

const RECHNER_GRUPPEN = [
  ["sparen", "Sparen & Vermögen"],
  ["vorsorge", "Altersvorsorge"],
  ["steuern", "Dividenden & Steuern"],
  ["wohnen", "Wohnen"],
  ["auto", "Auto"],
];

// ------------------------------------------------------------ Hilfen

const eur = (v, d = 0) => (v == null || !isFinite(v) ? "–" : fmt(v, d) + " €");
const eurKurz = (v) => (v == null || !isFinite(v) ? "–" : Math.abs(v) >= 1e6 ? fmt(v / 1e6, 2) + " Mio. €" : fmt(v, 0) + " €");
const monatsZins = (pa) => Math.pow(1 + pa / 100, 1 / 12) - 1;
const jahreMonate = (m) => { const j = Math.floor(m / 12), r = m % 12; return `${j} Jahre${r ? ` ${r} Monat${r > 1 ? "e" : ""}` : ""}`; };
const STEUER = 0.26375;            // Abgeltungsteuer 25 % + Soli 5,5 % darauf, ohne Kirchensteuer
const STEUER_AKTIEN_ETF = STEUER * 0.7; // Aktien-ETF: 30 % Teilfreistellung
// Deutsche Schreibweise: „300.000“ und „2,5“. Ein Punkt mit genau drei Ziffern danach gilt als Tausenderpunkt.
const zahlDe = (v) => {
  let t = String(v ?? "").replace(/[\s€%]/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d*)?$/.test(t)) t = t.replace(/\./g, "");
  return zahl(t);
};
const zahlText = (v) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 }).format(v);
const hinweisText = (t) => `<p class="muted small r-hinweis">${t}</p>`;

// Feldtypen: Einheit steht hinter dem Feld, Werte werden mit Komma eingegeben
const feld = (id, label, wert, einheit, extra = {}) => ({ id, label, wert, einheit, ...extra });
const wahl = (id, label, wert, optionen, extra = {}) => ({ id, label, wert, optionen, typ: "wahl", ...extra });
const haken = (id, label, wert, extra = {}) => ({ id, label, wert, typ: "haken", ...extra });

// Grunderwerbsteuer je Bundesland in %, Stand 2025 (ohne Gewähr, Länder ändern die Sätze gelegentlich)
const GRUNDERWERB = [
  ["Baden-Württemberg", 5.0], ["Bayern", 3.5], ["Berlin", 6.0], ["Brandenburg", 6.5], ["Bremen", 5.5], ["Hamburg", 5.5],
  ["Hessen", 6.0], ["Mecklenburg-Vorpommern", 6.0], ["Niedersachsen", 5.0], ["Nordrhein-Westfalen", 6.5], ["Rheinland-Pfalz", 5.0],
  ["Saarland", 6.5], ["Sachsen", 5.5], ["Sachsen-Anhalt", 5.0], ["Schleswig-Holstein", 6.5], ["Thüringen", 5.0],
];

// Endwert eines Sparplans, Monat für Monat: Einzahlung am Monatsanfang, dann Verzinsung
function sparVerlauf({ start, rate, dynamik = 0, rendite, kosten = 0, jahre }) {
  const rm = monatsZins(rendite - kosten);
  let wert = start, ein = start, r = rate;
  const jahr = [{ j: 0, wert, ein }];
  for (let m = 1; m <= jahre * 12; m++) {
    wert = (wert + r) * (1 + rm);
    ein += r;
    if (m % 12 === 0) { jahr.push({ j: m / 12, wert, ein }); r *= 1 + dynamik / 100; }
  }
  return jahr;
}

// Vermögen nach einer festen Zahl Monate bei monatlicher Entnahme, die jährlich mit der Inflation steigt
function entnahmeRest(verm, entnahme, rendite, inflation, monate) {
  const rm = monatsZins(rendite);
  let w = verm, e = entnahme;
  for (let m = 1; m <= monate; m++) {
    w = w * (1 + rm) - e;
    if (w <= 0) return { rest: 0, monate: m };
    if (m % 12 === 0) e *= 1 + inflation / 100;
  }
  return { rest: w, monate: null };
}

// Monatliche Rate eines Annuitätenkredits
const annuitaet = (betrag, zinsPa, monate) => {
  const r = zinsPa / 100 / 12;
  return r === 0 ? betrag / monate : (betrag * r) / (1 - Math.pow(1 + r, -monate));
};

// ------------------------------------------------------------ Die Rechner

const RECHNER = [
  // ---------------------------------------------------------------- Sparen & Vermögen
  {
    id: "sparplan", gruppe: "sparen", titel: "Sparrechner", icon: "📈",
    kurz: "Was wird aus einer Einmalanlage und einer monatlichen Sparrate mit Zinseszins?",
    felder: [
      feld("start", "Startbetrag", 5000, "€"),
      feld("rate", "Monatliche Sparrate", 200, "€"),
      feld("dynamik", "Sparrate steigt jährlich um", 0, "%", { hilfe: "z. B. bei Gehaltserhöhungen" }),
      feld("rendite", "Rendite pro Jahr", 6, "%", { hilfe: "Weltweite Aktien-ETFs: langfristig historisch etwa 6–8 % pro Jahr, mit großen Schwankungen" }),
      feld("kosten", "Laufende Kosten pro Jahr (TER)", 0.2, "%"),
      feld("jahre", "Anlagedauer", 25, "Jahre"),
      feld("inflation", "Inflation pro Jahr", 2, "%"),
      haken("steuer", "Steuer beim Verkauf am Ende abziehen (Aktien-ETF)", true),
    ],
    rechnen(v) {
      const verlauf = sparVerlauf(v);
      const ende = verlauf[verlauf.length - 1];
      const ertrag = ende.wert - ende.ein;
      const steuer = v.steuer ? Math.max(0, ertrag * 0.7 - 1000) * STEUER : 0;
      const netto = ende.wert - steuer;
      const kaufkraft = netto / Math.pow(1 + v.inflation / 100, v.jahre);
      return {
        kacheln: [
          ["Endwert", eurKurz(ende.wert), `nach ${fmt(v.jahre, 0)} Jahren`],
          ["Eingezahlt", eurKurz(ende.ein)],
          ["Erträge", eurKurz(ertrag), ende.ein > 0 ? `${fmt(ertrag / ende.ein * 100, 0)} % der Einzahlungen` : ""],
          ...(v.steuer ? [["Nach Steuer", eurKurz(netto), `Steuer ca. ${eurKurz(steuer)}`]] : []),
          ["Kaufkraft in heutigem Geld", eurKurz(kaufkraft), `${v.steuer ? "nach Steuer, " : ""}bei ${fmt(v.inflation, 1)} % Inflation`],
        ],
        chart: {
          typ: "bar", gestapelt: true, labels: verlauf.map((p) => "J" + p.j),
          reihen: [
            { name: "Eingezahlt", daten: verlauf.map((p) => p.ein), farbe: "--muted" },
            { name: "Erträge", daten: verlauf.map((p) => Math.max(0, p.wert - p.ein)), farbe: "--accent" },
          ],
        },
        tabelle: {
          kopf: ["Jahr", "Eingezahlt", "Erträge", "Wert"],
          zeilen: verlauf.slice(1).map((p) => [p.j, eur(p.ein), eur(p.wert - p.ein), eur(p.wert)]),
        },
      };
    },
    erklaerung: `<p>Jeden Monat wird die Sparrate eingezahlt und danach mit dem Monatszins verzinst. Der Monatszins entspricht der Jahresrendite abzüglich der laufenden Kosten. Eine Dynamik erhöht die Rate einmal pro Jahr.</p>
      <p>Die Steuer ist vereinfacht: Bei einem Verkauf am Ende sind 70 % des Gewinns steuerpflichtig (30 % Teilfreistellung bei Aktien-ETFs), abzüglich 1.000 € Sparer-Pauschbetrag, mit 26,375 % Abgeltungsteuer und Soli. Die jährliche Vorabpauschale und die Kirchensteuer sind nicht berücksichtigt.</p>`,
  },
  {
    id: "entnahme", gruppe: "sparen", titel: "Entnahmeplan", icon: "🏖️",
    kurz: "Wie lange reicht ein Vermögen, wenn du jeden Monat etwas entnimmst?",
    felder: [
      feld("verm", "Vermögen zu Beginn", 300000, "€"),
      feld("entnahme", "Monatliche Entnahme", 1200, "€"),
      feld("rendite", "Rendite pro Jahr", 4, "%", { hilfe: "Im Ruhestand oft vorsichtiger, z. B. mit einem Anteil Anleihen" }),
      feld("inflation", "Entnahme steigt jährlich um (Inflation)", 2, "%"),
      feld("dauer", "Gewünschte Dauer", 30, "Jahre"),
    ],
    rechnen(v) {
      const monate = v.dauer * 12;
      const r = entnahmeRest(v.verm, v.entnahme, v.rendite, v.inflation, 1200);
      // Höchste Startentnahme, mit der das Geld genau die gewünschte Dauer reicht (Intervallhalbierung)
      let lo = 0, hi = v.verm;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (entnahmeRest(v.verm, mid, v.rendite, v.inflation, monate).rest > 0) lo = mid; else hi = mid; }
      const nachDauer = entnahmeRest(v.verm, v.entnahme, v.rendite, v.inflation, monate);
      const rm = monatsZins(v.rendite);
      // Verlauf Jahr für Jahr, bis zur gewünschten Dauer oder bis das Geld aufgebraucht ist (höchstens 60 Jahre)
      const horizont = Math.min(720, Math.max(monate, r.monate || 0));
      let w = v.verm, e = v.entnahme;
      const verlauf = [{ j: 0, wert: w, entnahme: e }];
      for (let m = 1; m <= horizont; m++) {
        w = w * (1 + rm) - e;
        if (w <= 0) { verlauf.push({ j: Math.ceil(m / 12), wert: 0, entnahme: e }); break; }
        if (m % 12 === 0) { e *= 1 + v.inflation / 100; verlauf.push({ j: m / 12, wert: w, entnahme: e }); }
      }
      return {
        kacheln: [
          ["Das Geld reicht", r.monate ? jahreMonate(r.monate) : "über 100 Jahre", r.monate ? "" : "Die Erträge decken die Entnahmen", r.monate && r.monate < monate ? "neg" : "pos"],
          [`Rest nach ${fmt(v.dauer, 0)} Jahren`, eurKurz(nachDauer.rest)],
          [`Höchste Entnahme für ${fmt(v.dauer, 0)} Jahre`, eur(lo) + " / Monat", "im ersten Jahr, danach mit Inflation steigend"],
          ["Entnahme im letzten Jahr", eur(v.entnahme * Math.pow(1 + v.inflation / 100, v.dauer - 1)) + " / Monat"],
        ],
        chart: { typ: "line", labels: verlauf.map((p) => "J" + p.j), reihen: [{ name: "Vermögen", daten: verlauf.map((p) => p.wert), farbe: "--accent", flaeche: true }] },
        tabelle: { kopf: ["Jahr", "Entnahme / Monat", "Vermögen am Jahresanfang"], zeilen: verlauf.map((p) => [p.j, eur(p.entnahme), eur(p.wert)]) },
      };
    },
    erklaerung: `<p>Das Vermögen wird jeden Monat verzinst, dann wird die Entnahme abgezogen. Die Entnahme steigt einmal im Jahr um die Inflation, damit die Kaufkraft gleich bleibt. Steuern auf die Erträge sind nicht berücksichtigt.</p>
      <p>Mit einer festen Rendite verläuft die Rechnung glatt. In Wirklichkeit schwanken die Kurse. Fallen sie gleich zu Beginn der Entnahme stark, reicht das Geld kürzer (Fachbegriff: Reihenfolge-Risiko). Etwas Puffer ist deshalb sinnvoll.</p>`,
  },
  {
    id: "fire", gruppe: "sparen", titel: "Finanzielle Unabhängigkeit", icon: "🎯",
    kurz: "Ab wann könnte dein Vermögen deine Ausgaben dauerhaft decken (FIRE)?",
    felder: [
      feld("alter", "Alter heute", 30, "Jahre"),
      feld("verm", "Vermögen heute", 20000, "€"),
      feld("rate", "Monatliche Sparrate", 800, "€", { hilfe: "Steigt im Modell mit der Inflation" }),
      feld("ausgaben", "Monatliche Ausgaben, die das Vermögen decken soll", 2500, "€", { hilfe: "In heutigem Geld, nach Abzug einer möglichen Rente" }),
      feld("rendite", "Rendite pro Jahr", 6, "%"),
      feld("inflation", "Inflation pro Jahr", 2, "%"),
      feld("quote", "Entnahmerate pro Jahr", 3.5, "%", { hilfe: "Die bekannte 4-%-Regel stammt aus US-Daten für 30 Jahre. Für längere Zeiträume rechnen viele mit 3–3,5 %" }),
    ],
    rechnen(v) {
      const ziel = (v.ausgaben * 12) / (v.quote / 100);
      const real = (1 + v.rendite / 100) / (1 + v.inflation / 100) - 1;
      const rm = monatsZins(real * 100);
      let w = v.verm, m = 0;
      while (w < ziel && m < 100 * 12) { w = (w + v.rate) * (1 + rm); m++; }
      const erreicht = w >= ziel;
      // Diagramm bis einige Jahre nach dem Ziel (höchstens 60 Jahre), bei weiterem Sparen
      const bis = Math.min(erreicht ? Math.ceil(m / 12) + 5 : 60, 60);
      const verlauf = [{ j: 0, wert: v.verm }];
      for (let i = 1, x = v.verm; i <= bis * 12; i++) { x = (x + v.rate) * (1 + rm); if (i % 12 === 0) verlauf.push({ j: i / 12, wert: x }); }
      const nominal = ziel * Math.pow(1 + v.inflation / 100, m / 12);
      return {
        kacheln: [
          ["Zielvermögen", eurKurz(ziel), `in heutigem Geld, ${fmt(v.ausgaben * 12, 0)} € ÷ ${fmt(v.quote, 1)} %`],
          ["Erreicht in", erreicht ? jahreMonate(m) : "über 100 Jahren", erreicht ? `mit ${fmt(v.alter + m / 12, 0)} Jahren` : "", erreicht ? "pos" : "neg"],
          ["Zielvermögen dann in Euro", erreicht ? eurKurz(nominal) : "–", "durch die Inflation höher als heute"],
          ["Realrendite", fmtPct(real * 100, 1), "Rendite nach Inflation"],
        ],
        chart: {
          typ: "line", labels: verlauf.map((p) => "J" + p.j),
          reihen: [
            { name: "Vermögen (heutiges Geld)", daten: verlauf.map((p) => p.wert), farbe: "--accent", flaeche: true },
            { name: "Zielvermögen", daten: verlauf.map(() => ziel), farbe: "--muted", gestrichelt: true },
          ],
        },
        tabelle: { kopf: ["Jahr", "Alter", "Vermögen (heutiges Geld)", "Anteil am Ziel"], zeilen: verlauf.map((p) => [p.j, fmt(v.alter + p.j, 0), eur(p.wert), fmt(p.wert / ziel * 100, 0) + " %"]) },
      };
    },
    erklaerung: `<p>Das Zielvermögen ist der Betrag, von dem du jedes Jahr die gewählte Entnahmerate nehmen kannst, um deine Ausgaben zu decken: Jahresausgaben geteilt durch die Entnahmerate. Bei 3,5 % sind das etwa das 29-Fache der Jahresausgaben.</p>
      <p>Gerechnet wird in heutigem Geld mit der Realrendite (Rendite nach Inflation). So bleiben Sparrate, Ausgaben und Ziel vergleichbar. Steuern sind nicht berücksichtigt. Wer früh aufhört zu arbeiten, muss außerdem die Krankenversicherung selbst bezahlen.</p>`,
  },
  {
    id: "inflation", gruppe: "sparen", titel: "Inflationsrechner", icon: "🛒",
    kurz: "Wie viel ist ein Betrag in einigen Jahren noch wert, und wie viel brauchst du dann für dieselbe Kaufkraft?",
    felder: [
      feld("betrag", "Betrag heute", 1000, "€"),
      feld("inflation", "Inflation pro Jahr", 2.5, "%", { hilfe: "Ziel der Europäischen Zentralbank: 2 %" }),
      feld("jahre", "Zeitraum", 20, "Jahre"),
    ],
    rechnen(v) {
      const verlauf = Array.from({ length: Math.round(v.jahre) + 1 }, (_, j) => ({ j, wert: v.betrag / Math.pow(1 + v.inflation / 100, j), noetig: v.betrag * Math.pow(1 + v.inflation / 100, j) }));
      const e = verlauf[verlauf.length - 1];
      return {
        kacheln: [
          [`Kaufkraft in ${fmt(v.jahre, 0)} Jahren`, eur(e.wert), "so viel ist der heutige Betrag dann noch wert"],
          ["Nötig für gleiche Kaufkraft", eur(e.noetig)],
          ["Kaufkraftverlust", fmtPct((e.wert / v.betrag - 1) * 100, 0), "", "neg"],
        ],
        chart: {
          typ: "line", labels: verlauf.map((p) => "J" + p.j),
          reihen: [
            { name: "Kaufkraft des Betrags", daten: verlauf.map((p) => p.wert), farbe: "--neg" },
            { name: "Nötiger Betrag", daten: verlauf.map((p) => p.noetig), farbe: "--accent" },
          ],
        },
      };
    },
    erklaerung: `<p>Bei einer Inflation von i % pro Jahr ist ein Betrag nach n Jahren nur noch Betrag ÷ (1 + i)ⁿ wert. Umgekehrt brauchst du Betrag × (1 + i)ⁿ, um dasselbe zu kaufen. Faustregel: 72 geteilt durch die Inflationsrate ergibt die Jahre, bis sich die Kaufkraft halbiert, bei 2 % also etwa 36 Jahre.</p>`,
  },

  // ---------------------------------------------------------------- Altersvorsorge
  {
    id: "rente", gruppe: "vorsorge", titel: "Rentenlücke", icon: "👵",
    kurz: "Wie groß ist die Lücke zwischen gesetzlicher Rente und deinem Bedarf, und welche Sparrate schließt sie?",
    felder: [
      feld("alter", "Alter heute", 30, "Jahre"),
      feld("rentenalter", "Rentenbeginn mit", 67, "Jahren"),
      feld("bedarf", "Gewünschtes Netto-Einkommen im Alter", 2500, "€ / Monat", { hilfe: "In heutigem Geld. Oft genannt: 70–80 % des heutigen Nettos" }),
      feld("rente", "Gesetzliche Rente laut Renteninformation", 1600, "€ / Monat", { hilfe: "Steht in der jährlichen Renteninformation, ohne künftige Rentenerhöhungen, also ungefähr in heutigem Geld" }),
      feld("abzug", "Abzüge von der Rente (Kranken-, Pflegeversicherung, Steuer)", 20, "%", { hilfe: "Grobe Annahme, je nach Höhe etwa 15–25 %" }),
      feld("weitere", "Weitere Renten netto (Betriebsrente, Riester …)", 0, "€ / Monat"),
      feld("verm", "Bereits gespartes Vermögen für das Alter", 10000, "€"),
      feld("rendite", "Rendite bis zur Rente", 6, "%"),
      feld("renditeAlter", "Rendite im Ruhestand", 3.5, "%"),
      feld("bis", "Geld soll reichen bis zum Alter von", 95, "Jahren"),
      feld("inflation", "Inflation pro Jahr", 2, "%"),
    ],
    rechnen(v) {
      const jahre = Math.max(0, v.rentenalter - v.alter), dauer = Math.max(1, v.bis - v.rentenalter);
      const netto = v.rente * (1 - v.abzug / 100) + v.weitere;
      const luecke = Math.max(0, v.bedarf - netto);
      const realA = (1 + v.rendite / 100) / (1 + v.inflation / 100) - 1, realR = (1 + v.renditeAlter / 100) / (1 + v.inflation / 100) - 1;
      const rmA = monatsZins(realA * 100), rmR = monatsZins(realR * 100);
      // Kapital, das zum Rentenbeginn nötig ist, um die Lücke über die gesamte Dauer zu zahlen (Barwert einer Rente)
      const n = dauer * 12;
      const kapital = rmR === 0 ? luecke * n : luecke * (1 - Math.pow(1 + rmR, -n)) / rmR;
      const vorhanden = v.verm * Math.pow(1 + rmA, jahre * 12);
      const fehlt = Math.max(0, kapital - vorhanden);
      const m = jahre * 12;
      const faktor = rmA === 0 ? m : (Math.pow(1 + rmA, m) - 1) / rmA * (1 + rmA);
      const sparrate = m > 0 ? fehlt / faktor : null;
      const preis = Math.pow(1 + v.inflation / 100, jahre);
      // Verlauf in heutigem Geld: Ansparen bis zur Rente, danach Entnahme der Lücke
      const verlauf = [];
      let w = v.verm;
      for (let i = 0; i <= (jahre + dauer) * 12; i++) {
        if (i % 12 === 0) verlauf.push({ alter: v.alter + i / 12, wert: Math.max(0, w) });
        w = i < m ? (w + (sparrate || 0)) * (1 + rmA) : w * (1 + rmR) - luecke;
      }
      return {
        kacheln: [
          ["Rente netto (geschätzt)", eur(netto) + " / Monat", "in heutigem Geld"],
          ["Monatliche Lücke", eur(luecke), `in heutigem Geld, zum Rentenbeginn ca. ${eur(luecke * preis)}`, luecke > 0 ? "neg" : "pos"],
          ["Nötiges Kapital zum Rentenbeginn", eurKurz(kapital), `in heutigem Geld, in Euro dann ca. ${eurKurz(kapital * preis)}`],
          ["Nötige Sparrate ab heute", sparrate == null ? "–" : eur(sparrate) + " / Monat", "steigt jedes Jahr mit der Inflation", luecke > 0 ? "" : "pos"],
        ],
        chart: { typ: "line", labels: verlauf.map((p) => fmt(p.alter, 0)), reihen: [{ name: "Vorsorgevermögen (heutiges Geld)", daten: verlauf.map((p) => p.wert), farbe: "--accent", flaeche: true }] },
        text: luecke === 0 ? `<p class="small">Nach diesen Annahmen decken die Renten deinen Bedarf. Ein Puffer schadet trotzdem nicht.</p>` : "",
      };
    },
    erklaerung: `<p>Die Renteninformation nennt die Rente ohne künftige Erhöhungen. Das entspricht grob heutigem Geld, deshalb rechnet dieser Rechner durchgehend in heutiger Kaufkraft mit Realrenditen (Rendite nach Inflation).</p>
      <p>Von der Bruttorente gehen Kranken- und Pflegeversicherung (zusammen etwa 11–12 %) und je nach Höhe Einkommensteuer ab. Das nötige Kapital ist der Betrag, aus dem sich die Lücke bis zum gewählten Alter zahlen lässt, danach ist es aufgebraucht. Steuern auf die Erträge des eigenen Vermögens sind nicht berücksichtigt.</p>`,
  },

  // ---------------------------------------------------------------- Dividenden & Steuern
  {
    id: "dividende", gruppe: "steuern", titel: "Dividendenrechner", icon: "💶",
    kurz: "Wie viel Dividende kommt pro Monat und Jahr zusammen, mit oder ohne Wiederanlage?",
    felder: [
      feld("start", "Startbetrag", 10000, "€"),
      feld("rate", "Monatliche Sparrate", 300, "€"),
      feld("rendite", "Dividendenrendite heute", 3, "%"),
      feld("divWachstum", "Dividendenwachstum pro Jahr", 5, "%"),
      feld("kurs", "Kurswachstum pro Jahr", 4, "%"),
      feld("jahre", "Anlagedauer", 20, "Jahre"),
      haken("wieder", "Dividenden wieder anlegen", true),
      wahl("pausch", "Sparer-Pauschbetrag", "1000", [["1000", "1.000 € (ledig)"], ["2000", "2.000 € (verheiratet)"], ["0", "schon ausgeschöpft"]]),
    ],
    rechnen(v) {
      let preis = 100, div = 100 * v.rendite / 100, stueck = v.start / preis, ein = v.start, summe = 0;
      const pausch = +v.pausch;
      const verlauf = [];
      for (let j = 1; j <= v.jahre; j++) {
        const kaufBetrag = v.rate * 12;
        stueck += kaufBetrag / (preis * (1 + v.kurs / 200)); // Sparrate über das Jahr verteilt, grob zum mittleren Kurs
        ein += kaufBetrag;
        const brutto = stueck * div;
        const netto = brutto - Math.max(0, brutto - pausch) * STEUER;
        summe += netto;
        preis *= 1 + v.kurs / 100;
        if (v.wieder) stueck += netto / preis;
        verlauf.push({ j, brutto, netto, wert: stueck * preis, ein, yoc: brutto / ein * 100 });
        div *= 1 + v.divWachstum / 100;
      }
      const e = verlauf[verlauf.length - 1] || { netto: 0, wert: v.start, ein: v.start, yoc: v.rendite };
      return {
        kacheln: [
          [`Netto-Dividende im Jahr ${fmt(v.jahre, 0)}`, eur(e.netto / 12) + " / Monat", eur(e.netto) + " im Jahr"],
          ["Depotwert", eurKurz(e.wert), "Eingezahlt " + eurKurz(e.ein)],
          ["Dividenden netto gesamt", eurKurz(summe)],
          ["Rendite auf Einzahlungen", fmt(e.yoc, 1) + " %", "Bruttodividende ÷ eingezahltes Geld"],
        ],
        chart: { typ: "bar", labels: verlauf.map((p) => "J" + p.j), reihen: [{ name: "Netto-Dividende pro Jahr", daten: verlauf.map((p) => p.netto), farbe: "--accent" }] },
        tabelle: { kopf: ["Jahr", "Brutto", "Netto", "Netto / Monat", "Depotwert"], zeilen: verlauf.map((p) => [p.j, eur(p.brutto), eur(p.netto), eur(p.netto / 12), eur(p.wert)]) },
      };
    },
    erklaerung: `<p>Gerechnet wird mit Anteilen: Der Kurs steigt mit dem Kurswachstum, die Dividende je Anteil mit dem Dividendenwachstum. Die Sparrate kauft über das Jahr verteilt neue Anteile. Einmal im Jahr wird die Dividende gezahlt und auf Wunsch wieder angelegt.</p>
      <p>Steuer: 26,375 % Abgeltungsteuer und Soli auf alles über dem Sparer-Pauschbetrag, ohne Kirchensteuer. Der Pauschbetrag gilt für alle Kapitalerträge zusammen. Bei ausländischen Aktien wird oft Quellensteuer einbehalten, die nur teilweise angerechnet wird. Das ist hier nicht berücksichtigt.</p>
      <p>Wichtig: Eine Dividende ist kein Geschenk. Der Kurs sinkt am Tag der Ausschüttung ungefähr um den gezahlten Betrag.</p>`,
  },
  {
    id: "steuer", gruppe: "steuern", titel: "Abgeltungsteuer & Vorabpauschale", icon: "🧾",
    kurz: "Wie viel Steuer fällt auf Kapitalerträge an, mit Pauschbetrag, Teilfreistellung und Kirchensteuer?",
    felder: [
      feld("aktien", "Erträge aus Aktien, Zinsen, Anleihen", 800, "€ / Jahr", { hilfe: "Dividenden, Zinsen und Verkaufsgewinne" }),
      feld("etf", "Erträge aus Aktien-ETFs", 1500, "€ / Jahr", { hilfe: "Ausschüttungen und Verkaufsgewinne. 30 % davon sind steuerfrei" }),
      feld("thesWert", "Thesaurierende Aktien-ETFs: Wert am Jahresanfang", 20000, "€", { hilfe: "Für die Vorabpauschale" }),
      feld("thesPlus", "Wertzuwachs dieser ETFs im Jahr", 1500, "€"),
      feld("basis", "Basiszins für die Vorabpauschale", 3.2, "%", { hilfe: "Legt das Finanzministerium jedes Jahr im Januar fest: 3,20 % für 2026 (BMF-Schreiben vom 13.01.2026), 2,53 % für 2025, 2,29 % für 2024" }),
      wahl("pausch", "Sparer-Pauschbetrag", "1000", [["1000", "1.000 € (ledig)"], ["2000", "2.000 € (verheiratet)"], ["0", "schon ausgeschöpft"]]),
      wahl("kirche", "Kirchensteuer", "0", [["0", "keine"], ["8", "8 % (Bayern, Baden-Württemberg)"], ["9", "9 % (übrige Länder)"]]),
    ],
    rechnen(v) {
      const vorab = Math.max(0, Math.min(v.thesWert * v.basis / 100 * 0.7, v.thesPlus));
      const pflichtig = v.aktien + v.etf * 0.7 + vorab * 0.7;
      const basis = Math.max(0, pflichtig - +v.pausch);
      const k = +v.kirche / 100;
      // Mit Kirchensteuer sinkt die Abgeltungsteuer, weil die Kirchensteuer abziehbar ist: Satz = 25 % ÷ (1 + 0,25 × k)
      const abg = basis * 0.25 / (1 + 0.25 * k);
      const soli = abg * 0.055, kist = abg * k;
      const gesamt = abg + soli + kist;
      const ertraege = v.aktien + v.etf + vorab;
      return {
        kacheln: [
          ["Vorabpauschale", eur(vorab), vorab ? "wird im Januar des Folgejahres versteuert" : "kein Wertzuwachs oder Basiszins 0"],
          ["Steuerpflichtig", eur(pflichtig), "nach Teilfreistellung"],
          ["Über dem Pauschbetrag", eur(basis)],
          ["Steuer gesamt", eur(gesamt), ertraege ? `${fmt(gesamt / ertraege * 100, 1)} % der Erträge` : "", gesamt ? "neg" : "pos"],
        ],
        tabelle: {
          kopf: ["Posten", "Betrag"],
          zeilen: [["Abgeltungsteuer", eur(abg, 2)], ["Solidaritätszuschlag (5,5 %)", eur(soli, 2)], ["Kirchensteuer", eur(kist, 2)], ["Summe", eur(gesamt, 2)]],
          offen: true,
        },
      };
    },
    erklaerung: `<p><strong>Abgeltungsteuer:</strong> 25 % auf Kapitalerträge, dazu 5,5 % Soli auf die Steuer, zusammen 26,375 %. Mit Kirchensteuer sinkt die Abgeltungsteuer etwas, weil die Kirchensteuer abziehbar ist. Der Sparer-Pauschbetrag (1.000 €, verheiratet 2.000 €) bleibt steuerfrei, wenn ein Freistellungsauftrag bei der Bank liegt.</p>
      <p><strong>Teilfreistellung:</strong> Bei Aktien-ETFs (mindestens 51 % Aktien) sind 30 % der Erträge steuerfrei. Das gleicht aus, dass der Fonds intern schon Steuern zahlt.</p>
      <p><strong>Vorabpauschale:</strong> Thesaurierende ETFs schütten nichts aus. Damit trotzdem jährlich Steuer anfällt, gilt ein Mindestertrag: Wert am Jahresanfang × Basiszins × 0,7, höchstens der tatsächliche Wertzuwachs. Die gezahlte Vorabpauschale wird beim späteren Verkauf vom Gewinn abgezogen, du zahlst also nicht doppelt.</p>`,
  },

  // ---------------------------------------------------------------- Wohnen
  {
    id: "kredit", gruppe: "wohnen", titel: "Baufinanzierung", icon: "🏦",
    kurz: "Monatliche Rate, Restschuld nach der Zinsbindung und Tilgungsplan für ein Annuitätendarlehen.",
    felder: [
      feld("betrag", "Darlehensbetrag", 300000, "€"),
      feld("zins", "Sollzins pro Jahr", 3.6, "%"),
      feld("tilgung", "Anfängliche Tilgung", 2, "%", { hilfe: "Üblich sind 2–3 %. Mehr Tilgung heißt schneller schuldenfrei" }),
      feld("sonder", "Sondertilgung pro Jahr", 0, "€"),
      feld("bindung", "Zinsbindung", 10, "Jahre"),
    ],
    rechnen(v) {
      const rate = v.betrag * (v.zins + v.tilgung) / 100 / 12;
      let rest = v.betrag, zinsen = 0, m = 0, restBindung = null, zinsenBindung = 0;
      const jahre = [];
      let jz = 0, jt = 0;
      if (rate <= v.betrag * v.zins / 100 / 12 && v.sonder <= 0) return { fehler: "Mit dieser Tilgung wird der Kredit nie zurückgezahlt." };
      while (rest > 0.005 && m < 100 * 12) {
        m++;
        const z = rest * v.zins / 100 / 12;
        const t = Math.min(rate - z, rest);
        rest -= t; zinsen += z; jz += z; jt += t;
        if (m % 12 === 0 && rest > 0) { const s = Math.min(v.sonder, rest); rest -= s; jt += s; }
        if (m === v.bindung * 12) { restBindung = rest; zinsenBindung = zinsen; }
        if (m % 12 === 0 || rest <= 0.005) { jahre.push({ j: Math.ceil(m / 12), zinsen: jz, tilgung: jt, rest: Math.max(0, rest) }); jz = 0; jt = 0; }
      }
      if (restBindung == null) { restBindung = 0; zinsenBindung = zinsen; }
      return {
        kacheln: [
          ["Monatliche Rate", eur(rate, 2)],
          [`Restschuld nach ${fmt(v.bindung, 0)} Jahren`, eurKurz(restBindung), "muss danach neu finanziert werden"],
          ["Schuldenfrei nach", jahreMonate(m), "wenn der Zins gleich bliebe"],
          ["Zinsen gesamt", eurKurz(zinsen), `davon in der Zinsbindung ${eurKurz(zinsenBindung)}`],
        ],
        chart: {
          typ: "bar", gestapelt: true, labels: jahre.map((p) => "J" + p.j),
          reihen: [
            { name: "Zinsen", daten: jahre.map((p) => p.zinsen), farbe: "--neg" },
            { name: "Tilgung", daten: jahre.map((p) => p.tilgung), farbe: "--accent" },
          ],
        },
        tabelle: { kopf: ["Jahr", "Zinsen", "Tilgung", "Restschuld"], zeilen: jahre.map((p) => [p.j, eur(p.zinsen), eur(p.tilgung), eur(p.rest)]) },
      };
    },
    erklaerung: `<p>Bei einem Annuitätendarlehen bleibt die Rate gleich. Am Anfang besteht sie vor allem aus Zinsen, mit jeder Zahlung wird der Zinsanteil kleiner und der Tilgungsanteil größer. Die Rate ist Darlehen × (Sollzins + anfängliche Tilgung) ÷ 12.</p>
      <p>Nach der Zinsbindung muss die Restschuld zu dann gültigen Zinsen weiterfinanziert werden. Die Laufzeit bis „schuldenfrei“ gilt nur, wenn der Zins gleich bliebe. Sondertilgungen werden einmal pro Jahr am Jahresende abgezogen.</p>`,
  },
  {
    id: "nebenkosten", gruppe: "wohnen", titel: "Kaufnebenkosten", icon: "🧮",
    kurz: "Grunderwerbsteuer, Notar, Grundbuch und Makler beim Kauf einer Immobilie.",
    felder: [
      feld("preis", "Kaufpreis", 400000, "€"),
      wahl("land", "Bundesland", "Nordrhein-Westfalen", GRUNDERWERB.map(([l, p]) => [l, `${l} (${p.toFixed(1).replace(".", ",")} %)`])),
      feld("makler", "Maklerprovision (Käuferanteil)", 3.57, "%", { hilfe: "Meist 3,57 % inkl. Mehrwertsteuer. 0, wenn ohne Makler" }),
      feld("notar", "Notar und Grundbuch", 2, "%", { hilfe: "Etwa 1,5–2 % des Kaufpreises" }),
    ],
    rechnen(v) {
      const satz = (GRUNDERWERB.find(([l]) => l === v.land) || GRUNDERWERB[9])[1];
      const gst = v.preis * satz / 100, mak = v.preis * v.makler / 100, not = v.preis * v.notar / 100;
      const summe = gst + mak + not;
      return {
        kacheln: [
          ["Nebenkosten gesamt", eur(summe), `${fmt(summe / v.preis * 100, 1)} % des Kaufpreises`],
          [`Grunderwerbsteuer (${fmt(satz, 1)} %)`, eur(gst)],
          ["Makler", eur(mak)],
          ["Notar und Grundbuch", eur(not)],
          ["Gesamtkosten", eur(v.preis + summe)],
        ],
        chart: { typ: "bar", horizontal: true, labels: ["Grunderwerbsteuer", "Makler", "Notar & Grundbuch"], reihen: [{ name: "Betrag", daten: [gst, mak, not], farbe: "--accent" }] },
        text: `<p class="small">Banken finanzieren die Nebenkosten meist nicht mit. Sie sollten aus dem Eigenkapital bezahlt werden.</p>`,
      };
    },
    erklaerung: `<p>Die Grunderwerbsteuer legt jedes Bundesland selbst fest, die Sätze hier sind Stand 2025 und ohne Gewähr. Seit Ende 2020 teilen sich Käufer und Verkäufer die Maklerprovision bei Wohnungen und Einfamilienhäusern meist hälftig. Notar- und Grundbuchkosten sind gesetzlich geregelt und liegen zusammen bei etwa 1,5–2 %.</p>`,
  },
  {
    id: "mietenkaufen", gruppe: "wohnen", titel: "Mieten oder kaufen", icon: "🏠",
    kurz: "Wer hat nach Jahren mehr Vermögen: der Käufer mit abbezahlter Immobilie oder der Mieter, der die Differenz anlegt?",
    felder: [
      feld("preis", "Kaufpreis", 400000, "€"),
      feld("nk", "Kaufnebenkosten", 10, "%"),
      feld("ek", "Eigenkapital", 100000, "€"),
      feld("zins", "Sollzins", 3.6, "%"),
      feld("tilgung", "Anfängliche Tilgung", 2.5, "%"),
      feld("instand", "Instandhaltung und Kosten pro Jahr", 1, "% des Hauswerts", { hilfe: "Rücklagen für Reparaturen, nicht umlegbare Kosten. Oft 1–1,5 %" }),
      feld("wert", "Wertsteigerung der Immobilie pro Jahr", 2, "%"),
      feld("miete", "Kaltmiete für vergleichbare Wohnung", 1400, "€ / Monat"),
      feld("mietPlus", "Mietsteigerung pro Jahr", 2, "%"),
      feld("rendite", "Rendite des angelegten Geldes", 6, "%"),
      feld("jahre", "Zeitraum", 30, "Jahre"),
    ],
    rechnen(v) {
      const darlehen = Math.max(0, v.preis * (1 + v.nk / 100) - v.ek);
      const rate = darlehen * (v.zins + v.tilgung) / 100 / 12;
      const rm = monatsZins(v.rendite);
      let rest = darlehen, haus = v.preis, miete = v.miete;
      // Der Mieter legt sein Eigenkapital an, der Käufer nur, was nach dem Kauf übrig bleibt
      let depotM = v.ek, depotK = Math.max(0, v.ek - v.preis * (1 + v.nk / 100));
      let einM = depotM, einK = depotK;
      // Steuer auf die Depotgewinne bei einem Verkauf (Aktien-ETF), die selbst genutzte Immobilie ist nach 10 Jahren steuerfrei
      const nachSteuer = (depot, ein) => depot - Math.max(0, depot - ein) * STEUER_AKTIEN_ETF;
      const verlauf = [{ j: 0, kaeufer: haus - rest + depotK, mieter: depotM, rest }];
      let gleichstand = null, startKosten = null;
      for (let m = 1; m <= v.jahre * 12; m++) {
        const z = rest * v.zins / 100 / 12;
        const zahlung = rest > 0 ? Math.min(rate, rest + z) : 0;
        rest = Math.max(0, rest + z - zahlung);
        const kostenK = zahlung + haus * v.instand / 100 / 12;
        if (startKosten == null) startKosten = kostenK;
        const diff = kostenK - miete;
        depotM *= 1 + rm; depotK *= 1 + rm;
        if (diff > 0) { depotM += diff; einM += diff; } else { depotK -= diff; einK -= diff; }
        haus *= Math.pow(1 + v.wert / 100, 1 / 12);
        if (m % 12 === 0) {
          miete *= 1 + v.mietPlus / 100;
          const k = haus - rest + nachSteuer(depotK, einK), mi = nachSteuer(depotM, einM);
          verlauf.push({ j: m / 12, kaeufer: k, mieter: mi, rest });
          if (gleichstand == null && k > mi) gleichstand = m / 12;
        }
      }
      const e = verlauf[verlauf.length - 1];
      const k = e.kaeufer, mi = e.mieter;
      const vorne = k >= mi ? "Käufer" : "Mieter";
      return {
        kacheln: [
          ["Vermögen Käufer", eurKurz(k), `Immobilie ${eurKurz(haus)}, Restschuld ${eurKurz(e.rest)}`],
          ["Vermögen Mieter", eurKurz(mi), "Depot nach Steuer"],
          ["Vorne nach " + fmt(v.jahre, 0) + " Jahren", vorne, `Unterschied ${eurKurz(Math.abs(k - mi))}`],
          ["Monatliche Kosten am Anfang", eur(startKosten) + " Kauf", `gegenüber ${eur(v.miete)} Miete`],
          ["Käufer liegt vorne ab", gleichstand != null ? `Jahr ${gleichstand}` : "nie im Zeitraum", "Vermögen jeweils nach Steuer auf Depotgewinne"],
        ],
        chart: {
          typ: "line", labels: verlauf.map((p) => "J" + p.j),
          reihen: [
            { name: "Käufer", daten: verlauf.map((p) => p.kaeufer), farbe: "--accent" },
            { name: "Mieter", daten: verlauf.map((p) => p.mieter), farbe: "--bar" },
          ],
        },
        tabelle: { kopf: ["Jahr", "Vermögen Käufer", "Vermögen Mieter", "Restschuld"], zeilen: verlauf.slice(1).map((p) => [p.j, eur(p.kaeufer), eur(p.mieter), eur(p.rest)]) },
      };
    },
    erklaerung: `<p>Beide starten mit demselben Eigenkapital und haben jeden Monat dasselbe Budget. Der Käufer zahlt Kreditrate und Instandhaltung, der Mieter die Miete. Wer weniger zahlt, legt die Differenz zur angegebenen Rendite an. Der Mieter legt außerdem sein Eigenkapital von Anfang an an.</p>
      <p>Am Ende zählt für den Käufer der Wert der Immobilie minus Restschuld plus sein Depot, für den Mieter sein Depot. Auf Depotgewinne wird die Steuer für Aktien-ETFs abgezogen (rund 18,5 %). Eine selbst genutzte Immobilie ist steuerfrei.</p>
      <p>Das Ergebnis hängt stark an Wertsteigerung, Zins und Rendite. Wichtig in der Praxis: Der Mieter muss die Differenz auch wirklich jeden Monat anlegen. Der Käufer ist durch die Rate zum Sparen gezwungen.</p>`,
  },

  // ---------------------------------------------------------------- Auto
  {
    id: "autokauf", gruppe: "auto", titel: "Auto: kaufen, finanzieren oder leasen", icon: "🚗",
    kurz: "Was kostet dasselbe Auto über die Haltedauer bar bezahlt, finanziert oder geleast?",
    felder: [
      feld("preis", "Kaufpreis", 40000, "€"),
      feld("jahre", "Haltedauer", 4, "Jahre"),
      feld("restwert", "Restwert nach der Haltedauer", 50, "% des Kaufpreises", { hilfe: "Neuwagen verlieren in 4 Jahren oft 40–55 % ihres Werts" }),
      feld("anzahlung", "Finanzierung: Anzahlung", 8000, "€"),
      feld("zinsF", "Finanzierung: effektiver Zins", 5.9, "%"),
      feld("leasingRate", "Leasing: Monatsrate", 450, "€"),
      feld("sonder", "Leasing: Sonderzahlung", 3000, "€"),
      feld("ueberf", "Leasing: Überführung und Zulassung", 1000, "€"),
      feld("rendite", "Rendite für nicht ausgegebenes Geld", 4, "%", { hilfe: "Was das Geld sonst bringen würde, z. B. Tagesgeld oder ETF" }),
    ],
    rechnen(v) {
      const n = Math.round(v.jahre * 12), rm = monatsZins(v.rendite), wachs = Math.pow(1 + rm, n);
      const restwert = v.preis * v.restwert / 100;
      // Vergleich über das Vermögen am Ende: Jede Variante startet mit dem Kaufpreis, was nicht ausgegeben wird, liegt angelegt
      const rateF = annuitaet(Math.max(0, v.preis - v.anzahlung), v.zinsF, n);
      const ende = (start, rate) => { let w = start; for (let m = 0; m < n; m++) w = w * (1 + rm) - rate; return w; };
      const ohneAuto = v.preis * wachs;
      const bar = ohneAuto - restwert;
      const fin = ohneAuto - (ende(v.preis - v.anzahlung, rateF) + restwert);
      const lea = ohneAuto - ende(v.preis - v.sonder - v.ueberf, v.leasingRate);
      const liste = [["Bar kaufen", bar], ["Finanzieren", fin], ["Leasen", lea]];
      const best = liste.reduce((a, b) => (b[1] < a[1] ? b : a));
      return {
        kacheln: [
          ["Bar kaufen", eur(bar), `${eur(bar / n)} pro Monat`, best[0] === "Bar kaufen" ? "pos" : ""],
          ["Finanzieren", eur(fin), `Rate ${eur(rateF)}, ${eur(fin / n)} pro Monat`, best[0] === "Finanzieren" ? "pos" : ""],
          ["Leasen", eur(lea), `${eur(lea / n)} pro Monat`, best[0] === "Leasen" ? "pos" : ""],
          ["Am günstigsten", best[0], `${eur(Math.max(...liste.map((x) => x[1])) - best[1])} weniger als die teuerste Variante`],
        ],
        chart: { typ: "bar", labels: liste.map((x) => x[0]), reihen: [{ name: "Kosten über die Haltedauer", daten: liste.map((x) => x[1]), farbe: "--accent" }] },
        tabelle: {
          kopf: ["", "Bar", "Finanzierung", "Leasing"],
          zeilen: [
            ["Zahlung zu Beginn", eur(v.preis), eur(v.anzahlung), eur(v.sonder + v.ueberf)],
            ["Monatliche Rate", "–", eur(rateF, 2), eur(v.leasingRate, 2)],
            ["Summe aller Zahlungen", eur(v.preis), eur(v.anzahlung + rateF * n), eur(v.sonder + v.ueberf + v.leasingRate * n)],
            ["Auto am Ende (Restwert)", eur(restwert), eur(restwert), "–"],
          ],
          offen: true,
        },
      };
    },
    erklaerung: `<p>Alle drei Varianten starten mit dem Kaufpreis als Geld. Was nicht sofort ausgegeben wird, liegt zur angegebenen Rendite angelegt, Raten werden daraus bezahlt. Am Ende zählt, was übrig ist, beim Kauf zusätzlich der Restwert des Autos. Die Kosten sind die Differenz zu „gar kein Auto, Geld angelegt“. So sind auch Zinsen und entgangene Erträge enthalten.</p>
      <p>Nicht enthalten: Versicherung, Steuer, Sprit, Wartung (für alle Varianten etwa gleich) sowie mögliche Nachzahlungen beim Leasing für Mehrkilometer oder Schäden. Leasing mit Restwert-Vertrag oder eine Ballonfinanzierung rechnen sich anders.</p>`,
  },
  {
    id: "autokosten", gruppe: "auto", titel: "Auto-Gesamtkosten", icon: "⛽",
    kurz: "Was kostet ein Auto wirklich pro Monat und pro Kilometer, mit Wertverlust und allen laufenden Kosten?",
    felder: [
      feld("preis", "Kaufpreis", 30000, "€"),
      feld("restwert", "Restwert beim Verkauf", 15000, "€"),
      feld("jahre", "Haltedauer", 5, "Jahre"),
      feld("km", "Fahrleistung pro Jahr", 12000, "km"),
      feld("verbrauch", "Verbrauch auf 100 km", 6.5, "l oder kWh"),
      feld("energie", "Preis pro Liter oder kWh", 1.75, "€"),
      feld("versicherung", "Versicherung pro Jahr", 700, "€"),
      feld("kfz", "Kfz-Steuer pro Jahr", 150, "€"),
      feld("wartung", "Wartung und Reparaturen pro Jahr", 600, "€"),
      feld("reifen", "Reifen, TÜV, Pflege pro Jahr", 300, "€"),
      feld("sonst", "Parken, Maut und Sonstiges pro Monat", 30, "€"),
    ],
    rechnen(v) {
      const posten = [
        ["Wertverlust", (v.preis - v.restwert) / v.jahre],
        ["Sprit / Strom", v.km / 100 * v.verbrauch * v.energie],
        ["Versicherung", v.versicherung],
        ["Kfz-Steuer", v.kfz],
        ["Wartung & Reparaturen", v.wartung],
        ["Reifen, TÜV, Pflege", v.reifen],
        ["Parken & Sonstiges", v.sonst * 12],
      ];
      const jahr = posten.reduce((a, [, b]) => a + b, 0);
      return {
        kacheln: [
          ["Kosten pro Monat", eur(jahr / 12)],
          ["Kosten pro Kilometer", v.km ? fmt(jahr / v.km, 2) + " €" : "–"],
          ["Kosten pro Jahr", eur(jahr)],
          ["Größter Posten", posten.reduce((a, b) => (b[1] > a[1] ? b : a))[0], `${fmt(posten.reduce((a, b) => (b[1] > a[1] ? b : a))[1] / jahr * 100, 0)} % der Kosten`],
        ],
        chart: { typ: "bar", horizontal: true, labels: posten.map((p) => p[0]), reihen: [{ name: "Euro pro Monat", daten: posten.map((p) => p[1] / 12), farbe: "--accent" }] },
        tabelle: { kopf: ["Posten", "pro Jahr", "pro Monat"], zeilen: posten.map(([n, b]) => [n, eur(b), eur(b / 12)]) },
      };
    },
    erklaerung: `<p>Der Wertverlust wird gleichmäßig auf die Haltedauer verteilt: (Kaufpreis − Restwert) ÷ Jahre. Er ist bei neuen Autos oft der größte Posten, wird aber leicht vergessen, weil er nicht monatlich vom Konto geht. Entgangene Zinsen auf das Kaufgeld sind nicht enthalten.</p>`,
  },
];

const rechnerNach = (id) => RECHNER.find((r) => r.id === id);

// ------------------------------------------------------------ Seiten

function renderRechner(id) {
  const gruppe = RECHNER_GRUPPEN.find(([g]) => g === id);
  if (id && !gruppe) { const r = rechnerNach(id); if (r) return renderEinRechner(r); }
  const gruppen = gruppe ? [gruppe] : RECHNER_GRUPPEN;
  $app.innerHTML = `
    <h1>${gruppe ? esc(gruppe[1]) : "Rechner"}</h1>
    ${gruppe ? "" : `<p class="muted prose">Klassische Finanzrechner an einem Ort. Alles wird direkt in deinem Browser gerechnet, deine Eingaben bleiben nur auf diesem Gerät gespeichert.</p>`}
    ${gruppen.map(([g, name]) => `
      ${gruppe ? "" : `<h2>${esc(name)}</h2>`}
      <div class="rechner-grid">${RECHNER.filter((r) => r.gruppe === g).map((r) => `
        <a class="card rechner-karte" href="#/rechner/${r.id}"><span class="r-icon" aria-hidden="true">${r.icon}</span>
          <span><strong>${esc(r.titel)}</strong><span class="muted small">${esc(r.kurz)}</span></span></a>`).join("")}</div>`).join("")}
    <p class="muted small" style="margin-top:20px">Alle Rechner sind Modellrechnungen mit festen Annahmen. Echte Renditen, Zinsen und Preise schwanken. Keine Anlage-, Steuer- oder Finanzierungsberatung.</p>`;
}

function rechnerWerte(r) {
  const gespeichert = store.get("rechner_" + r.id, {}) || {};
  const roh = {}, werte = {}, fehlt = [];
  r.felder.forEach((f) => {
    const g = gespeichert[f.id];
    if (f.typ === "haken") { roh[f.id] = werte[f.id] = typeof g === "boolean" ? g : f.wert; return; }
    if (f.typ === "wahl") { roh[f.id] = werte[f.id] = f.optionen.some(([v]) => v === g) ? g : f.wert; return; }
    roh[f.id] = g != null ? g : zahlText(f.wert);
    const z = zahlDe(roh[f.id]);
    if (z == null) fehlt.push(f.label); else werte[f.id] = z;
  });
  return { roh, werte, fehlt };
}

function renderEinRechner(r) {
  rechnerChart = null; // ein altes Diagramm hat route() beim Seitenwechsel schon entfernt
  const { roh } = rechnerWerte(r);
  const feldHtml = (f) => {
    if (f.typ === "haken") return `<label class="r-haken"><input type="checkbox" data-r="${f.id}" ${roh[f.id] ? "checked" : ""}> ${esc(f.label)}</label>`;
    if (f.typ === "wahl") return `<label>${esc(f.label)}<select data-r="${f.id}">${f.optionen.map(([v, l]) => `<option value="${esc(v)}" ${v === roh[f.id] ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    return `<label>${esc(f.label)}<span class="r-eingabe"><input type="text" inputmode="decimal" data-r="${f.id}" value="${esc(roh[f.id])}" autocomplete="off"><span class="r-einheit">${esc(f.einheit)}</span></span>
      ${f.hilfe ? `<span class="r-hilfe">${esc(f.hilfe)}</span>` : ""}</label>`;
  };
  $app.innerHTML = `
    <h1>${r.icon} ${esc(r.titel)}</h1>
    <p class="muted prose">${esc(r.kurz)}</p>
    <div class="rechner">
      <form class="card r-form" id="rForm" onsubmit="return false">
        ${r.felder.map(feldHtml).join("")}
        <button type="button" class="chip" id="rReset">Beispielwerte wiederherstellen</button>
      </form>
      <div class="r-ergebnis" id="rErgebnis" aria-live="polite"></div>
    </div>
    <details class="card r-erklaerung"><summary><strong>So wird gerechnet</strong></summary><div class="prose small">${r.erklaerung}</div></details>
    ${hinweisText("Modellrechnung mit festen Annahmen. Echte Renditen, Zinsen und Preise schwanken. Keine Anlage-, Steuer- oder Finanzierungsberatung.")}`;
  const form = document.getElementById("rForm");
  let timer = null;
  form.addEventListener("input", (ev) => {
    const el = ev.target.closest("[data-r]");
    if (!el) return;
    const g = store.get("rechner_" + r.id, {}) || {};
    g[el.dataset.r] = el.type === "checkbox" ? el.checked : el.value;
    store.set("rechner_" + r.id, g);
    clearTimeout(timer);
    timer = setTimeout(() => rechnerAusgabe(r), 120);
  });
  document.getElementById("rReset").addEventListener("click", () => { store.set("rechner_" + r.id, {}); renderEinRechner(r); });
  rechnerAusgabe(r);
}

let rechnerChart = null;
function rechnerAusgabe(r) {
  const box = document.getElementById("rErgebnis");
  if (!box) return;
  const { werte, fehlt } = rechnerWerte(r);
  document.querySelectorAll("#rForm input[type=text]").forEach((i) => i.classList.toggle("ungueltig", zahlDe(i.value) == null));
  if (rechnerChart) { rechnerChart.destroy(); charts = charts.filter((c) => c !== rechnerChart); rechnerChart = null; }
  if (fehlt.length) { box.innerHTML = `<div class="card muted">Bitte eine Zahl eintragen bei: ${fehlt.map(esc).join(", ")}</div>`; return; }
  let e;
  try { e = r.rechnen(werte); } catch (err) { e = { fehler: "Mit diesen Werten lässt sich nicht rechnen." }; }
  if (e.fehler) { box.innerHTML = `<div class="card">${esc(e.fehler)}</div>`; return; }
  box.innerHTML = `
    <div class="grid r-kacheln">${e.kacheln.map(([k, v, s, c]) => `<div class="card"><div class="k">${k}</div><div class="v ${c || ""}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`).join("")}</div>
    ${e.text || ""}
    ${e.chart ? `<div class="card r-chart ${e.chart.horizontal ? "r-chart-quer" : ""}"><canvas id="rChart" aria-label="Diagramm zum Ergebnis" role="img"></canvas></div>` : ""}
    ${e.tabelle ? `<details class="card r-tabelle" ${e.tabelle.offen ? "open" : ""}><summary><strong>${e.tabelle.offen ? "Aufstellung" : "Tabelle Jahr für Jahr"}</strong></summary>
      <div class="tbl-wrap flach"><table><thead><tr>${e.tabelle.kopf.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead>
      <tbody>${e.tabelle.zeilen.map((z) => `<tr>${z.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>` : ""}`;
  if (e.chart) zeichneRechnerChart(e.chart);
}

function zeichneRechnerChart(c) {
  chartDefaults();
  const farbe = (v) => css(v) || v;
  const quer = !!c.horizontal;
  const achse = { ticks: { callback: (v) => (Math.abs(v) >= 1e6 ? fmt(v / 1e6, 1) + " Mio." : Math.abs(v) >= 1e4 ? fmt(v / 1e3, 0) + " Tsd." : fmt(v, 0)) } };
  rechnerChart = new Chart(document.getElementById("rChart"), {
    type: c.typ,
    data: {
      labels: c.labels,
      datasets: c.reihen.map((s) => ({
        label: s.name, data: s.daten,
        borderColor: farbe(s.farbe), backgroundColor: c.typ === "bar" ? farbe(s.farbe) + (s.farbe === "--muted" ? "66" : "cc") : farbe(s.farbe) + "1f",
        borderWidth: c.typ === "bar" ? 0 : 2, borderDash: s.gestrichelt ? [6, 4] : [], pointRadius: 0, fill: !!s.flaeche, tension: 0.15,
        borderRadius: c.typ === "bar" ? 3 : 0, maxBarThickness: 48, stack: c.gestapelt ? "a" : undefined,
      })),
    },
    options: {
      maintainAspectRatio: false, animation: false, indexAxis: quer ? "y" : "x",
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: c.reihen.length > 1, position: "bottom", labels: { boxWidth: 12, boxHeight: 12 } },
        tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${eur(quer ? it.parsed.x : it.parsed.y)}` } },
      },
      scales: quer
        ? { x: { ...achse, stacked: !!c.gestapelt }, y: { grid: { display: false } } }
        : { x: { grid: { display: false }, stacked: !!c.gestapelt, ticks: { maxTicksLimit: 12, autoSkip: true } }, y: { ...achse, stacked: !!c.gestapelt, beginAtZero: true } },
    },
  });
  charts.push(rechnerChart);
}
