"use strict";

// Eigenes Depot, nur in diesem Browser (localStorage „depot“), nie auf GitHub.
// Buchungen von Hand oder per CSV-Datei, daraus Bestand, Einstand (Durchschnittsmethode), Gewinn, Dividenden
// und ein Vergleich der Käufe in einer Kaufstufe mit den übrigen Käufen.
// Kurse kommen aus Watchlist, Ideen, Index-Aktien und ETF-Liste; fehlt ein Wert, lässt sich der Kurs selbst eintragen.

const DEPOT_LEER = { tx: [], kurse: {}, isin: {} };
const depotDaten = () => ({ ...DEPOT_LEER, ...(store.get("depot", null) || {}) });
const depotSpeichern = (d) => store.set("depot", d);
const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fxNach = (c) => (!c || c === "EUR" ? 1 : OV.fx && OV.fx[c] ? OV.fx[c] : null);

// Aktueller Kurs und Name zu einem Symbol
function depotQuelle(sym) {
  const w = (OV.werte || []).find((x) => x.symbol === sym);
  if (w) return { name: w.name, kurs: w.kurs, waehrung: w.waehrung || "EUR", link: "#/wert/" + encodeURIComponent(sym), w };
  const x = typeof filterBestand === "function" ? filterBestand().find((y) => y.symbol === sym) : null;
  if (x) return { name: x.name, kurs: x.kurs, waehrung: x.waehrung || "EUR", link: filterLink(x), w: x };
  const e = typeof etfNach === "function" ? etfNach(sym) : null;
  if (e) return { name: e.name, kurs: e.kurs, waehrung: "EUR", link: "#/etf/x/" + encodeURIComponent(sym) };
  return null;
}

// Bestand je Wert aus allen Buchungen (Durchschnittsmethode wie bei deutschen Banken)
function depotPositionen(d = depotDaten()) {
  const pos = {};
  [...d.tx].sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0)).forEach((t) => {
    const p = pos[t.symbol] || (pos[t.symbol] = { symbol: t.symbol, name: t.name, stueck: 0, einstand: 0, realisiert: 0, dividenden: 0, dividenden12: 0, kaeufe: [] });
    if (t.name && !p.name) p.name = t.name;
    const fx = fxNach(t.waehrung) || 1;
    if (t.art === "kauf") {
      p.stueck += t.stueck;
      p.einstand += t.stueck * t.kurs * fx + (t.gebuehren || 0);
      p.kaeufe.push(t);
    } else if (t.art === "verkauf") {
      const n = Math.min(t.stueck, p.stueck);
      const schnitt = p.stueck ? p.einstand / p.stueck : 0;
      p.realisiert += n * t.kurs * fx - (t.gebuehren || 0) - schnitt * n;
      p.einstand -= schnitt * n;
      p.stueck -= n;
    } else if (t.art === "dividende") {
      p.dividenden += t.betrag * fx;
      if (daysUntil(t.datum) >= -365) p.dividenden12 += t.betrag * fx;
    }
  });
  return Object.values(pos).map((p) => {
    const q = depotQuelle(p.symbol);
    const manuell = d.kurse[p.symbol];
    const kurs = q && q.kurs != null ? q.kurs : manuell ? manuell.kurs : null;
    const waehrung = q && q.kurs != null ? q.waehrung : manuell ? manuell.waehrung || "EUR" : "EUR";
    const fx = fxNach(waehrung);
    const wert = kurs != null && fx ? p.stueck * kurs * fx : null;
    const dt = q && q.w && q.w.div_termine;
    return { ...p, q, name: (q && q.name) || p.name || p.symbol, kurs, waehrung, wert, manuell: !q && !!manuell,
      gewinn: wert != null ? wert - p.einstand : null, gewinn_pct: wert != null && p.einstand > 0 ? (wert / p.einstand - 1) * 100 : null,
      div_erwartet: dt && fxNach(dt.waehrung) ? p.stueck * dt.betrag * dt.pro_jahr * fxNach(dt.waehrung) : null };
  });
}

// Stückzahl für Dividendenkalender und Detailseite
function depotStueck(sym) {
  const d = depotDaten();
  if (!d.tx.some((t) => t.symbol === sym)) return null;
  const p = depotPositionen(d).find((x) => x.symbol === sym);
  return p && p.stueck > 0 ? p.stueck : null;
}
function depotPosition(sym) {
  const d = depotDaten();
  if (!d.tx.some((t) => t.symbol === sym)) return null;
  const p = depotPositionen(d).find((x) => x.symbol === sym);
  return p && p.stueck > 0 ? p : null;
}

// Kurzangabe für die Startseite: Depotwert und Gewinn in %
function depotKurz() {
  const d = depotDaten();
  if (!d.tx.length) return "";
  const offen = depotPositionen(d).filter((p) => p.stueck > 1e-9 && p.wert != null);
  const wert = offen.reduce((a, p) => a + p.wert, 0), einstand = offen.reduce((a, p) => a + p.einstand, 0);
  if (!wert) return "";
  return `<a href="#/depot"><strong class="${cls(wert - einstand)}">${fmtPct(einstand ? (wert / einstand - 1) * 100 : null, 1)}</strong><span>Depot ${fmt(wert, 0)} €</span></a>`;
}

// Käufe in einer Kaufstufe gegen übrige Käufe: Rendite je Kauf seitdem (Kurs heute ÷ Kaufkurs, in Euro)
function stufenVergleich(positionen) {
  const gruppen = { stufe: [], sonst: [] };
  positionen.forEach((p) => {
    if (p.kurs == null || !fxNach(p.waehrung)) return;
    const jetzt = p.kurs * fxNach(p.waehrung);
    p.kaeufe.forEach((t) => {
      const kauf = t.kurs * (fxNach(t.waehrung) || 1);
      if (kauf > 0) gruppen[t.stufe ? "stufe" : "sonst"].push((jetzt / kauf - 1) * 100);
    });
  });
  const auswerten = (r) => (r.length ? { n: r.length, mittel: r.reduce((a, b) => a + b, 0) / r.length, median: [...r].sort((a, b) => a - b)[Math.floor(r.length / 2)] } : null);
  return { stufe: auswerten(gruppen.stufe), sonst: auswerten(gruppen.sonst) };
}

// ------------------------------------------------------------ CSV einlesen

function csvZeilen(text) {
  text = text.replace(/^﻿/, "");
  const erste = text.split(/\r?\n/)[0] || "";
  const trenner = [";", "\t", ","].map((t) => [t, erste.split(t).length]).sort((a, b) => b[1] - a[1])[0][0];
  const zeilen = [];
  let feld = "", zeile = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { feld += '"'; i++; } else if (c === '"') inQ = false; else feld += c;
    } else if (c === '"') inQ = true;
    else if (c === trenner) { zeile.push(feld); feld = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; zeile.push(feld); if (zeile.some((x) => x.trim())) zeilen.push(zeile); zeile = []; feld = ""; }
    else feld += c;
  }
  zeile.push(feld);
  if (zeile.some((x) => x.trim())) zeilen.push(zeile);
  return zeilen;
}

// „1.234,56 €“, „1,234.56“, „-12,5“ -> Zahl
function csvZahl(s) {
  if (s == null) return null;
  s = String(s).replace(/[^\d,.\-]/g, "");
  if (!s || s === "-") return null;
  const k = s.lastIndexOf(","), p = s.lastIndexOf(".");
  if (k > p) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const v = parseFloat(s);
  return isNaN(v) ? null : v;
}

function csvDatum(s) {
  s = String(s || "").trim();
  let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

const CSV_SPALTEN = {
  datum: /datum|date|valuta|buchungstag|handelstag|ausf/i,
  symbol: /symbol|ticker/i,
  isin: /isin/i,
  name: /^name|bezeichnung|wertpapier|titel|instrument/i,
  art: /^art$|typ|type|transaktion|vorgang|aktion|richtung|buchungsart/i,
  stueck: /st(ü|ue)ck|anzahl|menge|quantity|shares|nominal/i,
  kurs: /kurs|preis|price/i,
  betrag: /betrag|amount|summe|total|gesamt/i,
  gebuehren: /geb(ü|ue)hr|fee|provision|entgelt/i,
  waehrung: /w(ä|ae)hrung|currency/i,
  stufe: /kaufstufe|stufe/i,
};

function csvLesen(text) {
  const zeilen = csvZeilen(text);
  if (zeilen.length < 2) return { fehler: "Die Datei enthält keine Zeilen." };
  const kopf = zeilen[0].map((x) => x.trim());
  const idx = {};
  Object.entries(CSV_SPALTEN).forEach(([k, re]) => {
    const i = kopf.findIndex((h, j) => re.test(h) && !Object.values(idx).includes(j));
    if (i >= 0) idx[k] = i;
  });
  if (idx.datum == null || (idx.symbol == null && idx.isin == null)) return { fehler: "Spalten „Datum“ und „Symbol“ oder „ISIN“ nicht gefunden. Erste Zeile: " + kopf.join(" | ") };
  const d = depotDaten();
  const isinEtf = (isin) => (typeof ETF !== "undefined" && ETF ? (ETF.etfs.find((e) => e.isin === isin) || {}).symbol : null);
  const out = zeilen.slice(1).map((z, n) => {
    const g = (k) => (idx[k] != null ? (z[idx[k]] || "").trim() : "");
    const artText = g("art").toLowerCase();
    let stueck = csvZahl(g("stueck")), kurs = csvZahl(g("kurs")), betrag = csvZahl(g("betrag"));
    let art = /verkauf|sell|sale/.test(artText) ? "verkauf" : /dividend|aussch(ü|ue)tt|ertrag|distribution|zins/.test(artText) ? "dividende" : /kauf|buy|purchase|sparplan|einbuchung/.test(artText) ? "kauf" : null;
    if (!art) art = stueck != null && stueck < 0 ? "verkauf" : stueck ? "kauf" : betrag ? "dividende" : null;
    if (stueck != null) stueck = Math.abs(stueck);
    if (kurs == null && betrag != null && stueck) kurs = Math.abs(betrag) / stueck;
    const isin = g("isin").toUpperCase();
    const symbol = (g("symbol").toUpperCase() || d.isin[isin] || isinEtf(isin) || "");
    const t = { id: neueId(), datum: csvDatum(g("datum")), symbol, isin: isin || undefined, name: g("name") || undefined, art, stueck, kurs,
      betrag: art === "dividende" ? Math.abs(betrag ?? (stueck && kurs ? stueck * kurs : 0)) : undefined,
      gebuehren: Math.abs(csvZahl(g("gebuehren")) || 0), waehrung: (g("waehrung") || "EUR").toUpperCase().slice(0, 3),
      stufe: csvZahl(g("stufe")) || (/^(ja|x|yes|true)$/i.test(g("stufe")) ? 1 : undefined) };
    if (art !== "kauf") delete t.stufe;
    const problem = !t.datum ? "Datum unklar" : !art ? "Art unklar (Kauf, Verkauf, Dividende)" : art !== "dividende" && (!stueck || !kurs) ? "Stück oder Kurs fehlt"
      : art === "dividende" && !t.betrag ? "Betrag fehlt" : !symbol ? "Symbol fehlt" : null;
    return { t, problem, zeile: n + 2 };
  });
  return { zeilen: out, spalten: Object.keys(idx) };
}

const CSV_VORLAGE = "Datum;Symbol;ISIN;Name;Art;Stück;Kurs;Betrag;Gebühren;Währung;Kaufstufe\r\n15.03.2025;MSFT;;Microsoft;Kauf;2;350,00;;1,00;EUR;1\r\n02.06.2025;EUNL.DE;IE00B4L5Y983;iShares Core MSCI World;Kauf;10;95,40;;0;EUR;\r\n12.09.2025;MSFT;;Microsoft;Dividende;;;1,42;0;EUR;\r\n";

// ------------------------------------------------------------ Seite

let depotImport = null;

async function renderDepot() {
  await Promise.all([typeof breitDaten === "function" ? breitDaten() : null, typeof etfDaten === "function" ? etfDaten() : null]);
  const d = depotDaten();
  const pos = depotPositionen(d);
  const offen = pos.filter((p) => p.stueck > 1e-9).sort((a, b) => (b.wert ?? b.einstand) - (a.wert ?? a.einstand));
  const wert = offen.reduce((a, p) => a + (p.wert ?? 0), 0);
  const einstand = offen.reduce((a, p) => a + p.einstand, 0);
  const ohneKurs = offen.filter((p) => p.wert == null);
  const realisiert = pos.reduce((a, p) => a + p.realisiert, 0);
  const div12 = pos.reduce((a, p) => a + p.dividenden12, 0);
  const divErw = offen.reduce((a, p) => a + (p.div_erwartet || 0), 0);
  const sv = stufenVergleich(offen);
  const kachel = (t, v, s, c = "") => `<div class="card stat"><div class="label">${t}</div><div class="value ${c}">${v}</div>${s ? `<div class="sub">${s}</div>` : ""}</div>`;
  const eur = (v, z = 0) => (v == null ? "–" : fmt(v, z) + " €");
  const symbole = [...new Map([...(OV.werte || []), ...(typeof filterBestand === "function" ? filterBestand() : []), ...((typeof ETF !== "undefined" && ETF) ? ETF.etfs : [])].map((x) => [x.symbol, x.name])).entries()];

  $app.innerHTML = `
    <h1>Mein Depot</h1>
    <p class="muted">Nur in diesem Browser gespeichert, nicht auf GitHub und auf keinem Server. Zum Sichern oder Umziehen auf ein anderes Gerät: „Als CSV sichern“ und dort wieder einlesen.</p>
    ${offen.length ? `
    <div class="grid stats depot-stats">
      ${kachel("Depotwert", eur(wert), ohneKurs.length ? `${ohneKurs.length} Wert(e) ohne Kurs` : `${offen.length} Positionen`)}
      ${kachel("Einstand", eur(einstand), "inkl. Kaufgebühren")}
      ${kachel("Gewinn / Verlust", eur(wert - einstand), fmtPct(einstand ? (wert / einstand - 1) * 100 : null, 1), cls(wert - einstand))}
      ${kachel("Dividenden 12 Monate", eur(div12), divErw ? `erwartet nächste 12 Mon.: ca. ${eur(divErw)}` : "vor Steuern")}
      ${realisiert ? kachel("Realisiert", eur(realisiert), "aus Verkäufen, vor Steuern", cls(realisiert)) : ""}
    </div>
    <div class="tbl-wrap" style="margin-top:12px"><table class="depot-tbl">
        <thead><tr><th>Wert</th><th>Stück</th><th>Einstand je St.</th><th>Kurs</th><th>Wert €</th><th>Gewinn</th><th>Anteil</th></tr></thead>
        <tbody>${offen.map((p) => `<tr>
          <td>${p.q ? `<a href="${p.q.link}"><strong>${esc(p.name)}</strong></a>` : `<strong>${esc(p.name)}</strong>`}<div class="sym">${esc(p.symbol)}${p.q && p.q.w && p.q.w.stufe > 0 ? " " + tierBadge(p.q.w) : ""}</div></td>
          <td>${fmt(p.stueck, p.stueck % 1 ? 3 : 0)}</td>
          <td>${fmt(p.einstand / p.stueck, 2)} €</td>
          <td>${p.kurs == null ? `<button class="chip klein" data-kurs="${esc(p.symbol)}">Kurs eintragen</button>` : `${fmt(p.kurs)} <span class="small muted">${esc(p.waehrung)}</span>${p.manuell ? `<div class="small muted">selbst eingetragen</div>` : ""}`}</td>
          <td>${eur(p.wert)}</td>
          <td class="${cls(p.gewinn)}">${eur(p.gewinn)}<div class="small">${fmtPct(p.gewinn_pct, 1)}</div></td>
          <td>${p.wert != null && wert ? fmt(p.wert / wert * 100, 1) + " %" : "–"}</td></tr>`).join("")}</tbody></table></div>
    <div class="grid two" style="margin-top:12px;align-items:start">
      <div class="card"><h3>Aufteilung</h3><div class="chart-box"><canvas id="cDepot"></canvas></div>
        ${offen.some((p) => p.wert != null && p.wert / wert > 0.15) ? `<p class="small">Mehr als 15 % des Depots in einem Wert: ${offen.filter((p) => p.wert / wert > 0.15).map((p) => `${esc(p.name)} (${fmt(p.wert / wert * 100, 0)} %)`).join(", ")}. Siehe <a href="#/rechner/rebalancing">Rebalancing-Rechner</a>.</p>` : ""}</div>
    ${sv.stufe || sv.sonst ? `<div class="card"><h3>Deine Käufe in einer Kaufstufe</h3>
      <p class="small">${sv.stufe ? `<strong>${sv.stufe.n} Käufe</strong> in einer Kaufstufe: seitdem im Mittel <strong class="${cls(sv.stufe.mittel)}">${fmtPct(sv.stufe.mittel, 1)}</strong> (Median ${fmtPct(sv.stufe.median, 1)}).` : "Noch keine Käufe als Kaufstufen-Kauf markiert."}
        ${sv.sonst ? ` Übrige <strong>${sv.sonst.n} Käufe</strong>: im Mittel <strong class="${cls(sv.sonst.mittel)}">${fmtPct(sv.sonst.mittel, 1)}</strong> (Median ${fmtPct(sv.sonst.median, 1)}).` : ""}</p>
      <p class="muted small">Kursveränderung je Kauf bis heute in Euro, ohne Dividenden und Gebühren. Ältere Käufe hatten mehr Zeit, deshalb ist der Vergleich nur ein grober Anhaltspunkt. Markieren lässt sich ein Kauf beim Eintragen oder in der CSV-Spalte „Kaufstufe“.</p></div>` : ""}
    </div>` : `<div class="card"><p>Noch keine Buchungen. Trage unten einen Kauf ein oder lies eine CSV-Datei deiner Bank ein.</p></div>`}

    <h2>Buchung eintragen</h2>
    <form class="card form depot-form" id="depotForm">
      <label>Datum<input type="date" name="datum" required value="${new Date().toISOString().slice(0, 10)}"></label>
      <label>Symbol<input name="symbol" list="depotSymbole" required placeholder="z. B. MSFT oder EUNL.DE" autocomplete="off"></label>
      <label>Art<select name="art"><option value="kauf">Kauf</option><option value="verkauf">Verkauf</option><option value="dividende">Dividende</option></select></label>
      <label class="nur-handel">Stück<input name="stueck" inputmode="decimal"></label>
      <label class="nur-handel">Kurs je Stück (€)<input name="kurs" inputmode="decimal"></label>
      <label class="nur-div" hidden>Betrag gesamt (€, nach Steuern oder vor, wie du magst)<input name="betrag" inputmode="decimal"></label>
      <label class="nur-handel">Gebühren (€)<input name="gebuehren" inputmode="decimal" placeholder="0"></label>
      <label class="haken nur-kauf"><input type="checkbox" name="stufe"> Kauf wegen Kaufstufe <span class="small muted" id="stufeHinweis"></span></label>
      <button class="chip on" type="submit">Speichern</button>
      <datalist id="depotSymbole">${symbole.map(([s, n]) => `<option value="${esc(s)}">${esc(n || "")}</option>`).join("")}</datalist>
    </form>

    <h2>CSV-Datei einlesen</h2>
    <div class="card">
      <p class="small">Die meisten Banken bieten unter „Umsätze“ oder „Transaktionen“ einen Export als CSV an. Erkannt werden Spalten wie Datum, Symbol oder ISIN, Art (Kauf, Verkauf, Dividende), Stück, Kurs, Betrag, Gebühren und Währung, mit Semikolon oder Komma. Bei ISINs ohne bekanntes Symbol fragt die Seite nach.</p>
      <div class="form"><input type="file" id="depotDatei" accept=".csv,text/csv,text/plain"><button class="chip" id="depotVorlage" type="button">Vorlage herunterladen</button></div>
      <div id="depotVorschau"></div>
    </div>

    ${d.tx.length ? `<h2>Alle Buchungen <span class="muted small">(${d.tx.length})</span></h2>
    <details class="card"><summary>Anzeigen</summary>
      <div class="tbl-wrap" style="box-shadow:none;margin-top:8px"><table class="plain"><thead><tr><th>Datum</th><th>Wert</th><th>Art</th><th>Stück</th><th>Kurs / Betrag</th><th>Gebühren</th><th></th></tr></thead>
      <tbody>${[...d.tx].sort((a, b) => (a.datum < b.datum ? 1 : -1)).map((t) => `<tr><td>${date(t.datum)}</td><td>${esc(t.symbol)}</td>
        <td>${{ kauf: "Kauf", verkauf: "Verkauf", dividende: "Dividende" }[t.art]}${t.stufe ? " · Kaufstufe" : ""}</td><td>${t.stueck != null ? fmt(t.stueck, t.stueck % 1 ? 3 : 0) : ""}</td>
        <td>${t.art === "dividende" ? fmt(t.betrag, 2) : fmt(t.kurs, 2)} ${esc(t.waehrung || "EUR")}</td><td>${t.gebuehren ? fmt(t.gebuehren, 2) : ""}</td>
        <td><button class="chip klein" data-loesch="${t.id}" title="Buchung löschen">✕</button></td></tr>`).join("")}</tbody></table></div></details>
    <div class="form" style="margin-top:12px"><button class="chip" id="depotExport">Als CSV sichern</button><button class="chip" id="depotLeeren">Alle Buchungen löschen</button></div>` : ""}
    <p class="muted small">Einstand nach der Durchschnittsmethode. Kurse in anderen Währungen werden mit dem Wechselkurs des letzten Laufs in Euro umgerechnet. Steuern sind nicht berücksichtigt. Das Tool kauft und verkauft nichts.</p>`;

  depotEreignisse(offen, wert);
}

function depotEreignisse(offen, wert) {
  const el = document.getElementById("cDepot");
  if (el) {
    chartDefaults();
    const teile = offen.filter((p) => p.wert != null);
    const farben = ["--accent", "--bar", "--green", "--red", "--muted"].map(css);
    charts.push(new Chart(el, { type: "doughnut", data: { labels: teile.map((p) => p.name), datasets: [{ data: teile.map((p) => p.wert), backgroundColor: teile.map((_, i) => farben[i % farben.length] + (i >= farben.length ? "99" : "")), borderColor: css("--card"), borderWidth: 2 }] },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, markierung: false,
        tooltip: { callbacks: { label: (it) => `${it.label}: ${fmt(it.parsed, 0)} € (${fmt(it.parsed / wert * 100, 1)} %)` } } } } }));
  }
  const form = document.getElementById("depotForm");
  const artWechsel = () => {
    const a = form.art.value;
    form.querySelectorAll(".nur-handel").forEach((x) => (x.hidden = a === "dividende"));
    form.querySelectorAll(".nur-div").forEach((x) => (x.hidden = a !== "dividende"));
    form.querySelectorAll(".nur-kauf").forEach((x) => (x.hidden = a !== "kauf"));
  };
  form.art.addEventListener("change", artWechsel);
  form.symbol.addEventListener("change", () => {
    const q = depotQuelle(form.symbol.value.trim().toUpperCase());
    const h = document.getElementById("stufeHinweis");
    if (q && q.w && q.w.stufe > 0) { form.stufe.checked = true; h.textContent = `(steht heute in Stufe ${q.w.stufe})`; } else h.textContent = "";
    if (q && q.kurs && !form.kurs.value && q.waehrung === "EUR") form.kurs.value = String(q.kurs).replace(".", ",");
  });
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const f = new FormData(form), d = depotDaten();
    const sym = String(f.get("symbol")).trim().toUpperCase(), art = f.get("art");
    const t = { id: neueId(), datum: f.get("datum"), symbol: sym, name: (depotQuelle(sym) || {}).name, art, waehrung: "EUR", gebuehren: csvZahl(f.get("gebuehren")) || 0 };
    if (art === "dividende") { t.betrag = csvZahl(f.get("betrag")); if (!t.betrag) return alert("Bitte den Betrag eintragen."); }
    else { t.stueck = csvZahl(f.get("stueck")); t.kurs = csvZahl(f.get("kurs")); if (!t.stueck || !t.kurs) return alert("Bitte Stück und Kurs eintragen."); }
    if (art === "kauf" && f.get("stufe")) { const q = depotQuelle(sym); t.stufe = (q && q.w && q.w.stufe) || 1; }
    d.tx.push(t); depotSpeichern(d); renderDepot();
  });
  document.querySelectorAll("[data-loesch]").forEach((b) => b.addEventListener("click", () => {
    const d = depotDaten(); d.tx = d.tx.filter((t) => t.id !== b.dataset.loesch); depotSpeichern(d); renderDepot();
  }));
  document.querySelectorAll("[data-kurs]").forEach((b) => b.addEventListener("click", () => {
    const sym = b.dataset.kurs, v = csvZahl(prompt(`Aktueller Kurs für ${sym} in Euro:`));
    if (v == null) return;
    const d = depotDaten(); d.kurse[sym] = { kurs: v, waehrung: "EUR", stand: new Date().toISOString().slice(0, 10) }; depotSpeichern(d); renderDepot();
  }));
  const exp = document.getElementById("depotExport");
  if (exp) exp.addEventListener("click", () => {
    const d = depotDaten();
    csvLaden({ kopf: ["Datum", "Symbol", "ISIN", "Name", "Art", "Stück", "Kurs", "Betrag", "Gebühren", "Währung", "Kaufstufe"],
      zeilen: [...d.tx].sort((a, b) => (a.datum < b.datum ? -1 : 1)).map((t) => [date(t.datum), t.symbol, t.isin || "", t.name || "", { kauf: "Kauf", verkauf: "Verkauf", dividende: "Dividende" }[t.art], t.stueck ?? "", t.kurs ?? "", t.betrag ?? "", t.gebuehren || 0, t.waehrung || "EUR", t.stufe || ""]) },
      "depot-" + new Date().toISOString().slice(0, 10));
  });
  const leeren = document.getElementById("depotLeeren");
  if (leeren) leeren.addEventListener("click", () => {
    if (!confirm("Alle Buchungen auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen. Vorher „Als CSV sichern“, falls du sie noch brauchst.")) return;
    store.set("depot", { ...DEPOT_LEER, isin: depotDaten().isin }); renderDepot();
  });
  document.getElementById("depotVorlage").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + CSV_VORLAGE], { type: "text/csv;charset=utf-8" }));
    a.download = "depot-vorlage.csv"; document.body.appendChild(a); a.click(); a.remove();
  });
  document.getElementById("depotDatei").addEventListener("change", async (ev) => {
    const datei = ev.target.files[0];
    if (!datei) return;
    const roh = await datei.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(roh);
    if (text.includes("�")) text = new TextDecoder("windows-1252").decode(roh);
    depotImport = csvLesen(text);
    importVorschau();
  });
}

function importVorschau() {
  const box = document.getElementById("depotVorschau");
  const r = depotImport;
  if (!r) { box.innerHTML = ""; return; }
  if (r.fehler) { box.innerHTML = `<p class="neg small">${esc(r.fehler)}</p>`; return; }
  const d = depotDaten();
  const schonDa = (t) => d.tx.some((x) => x.datum === t.datum && x.symbol === t.symbol && x.art === t.art && x.stueck === t.stueck && x.kurs === t.kurs && x.betrag === t.betrag);
  const unbekannt = [...new Set(r.zeilen.filter((z) => !z.t.symbol && z.t.isin).map((z) => z.t.isin))];
  const ok = r.zeilen.filter((z) => !z.problem && !schonDa(z.t));
  box.innerHTML = `
    <p class="small">${r.zeilen.length} Zeilen gelesen, erkannte Spalten: ${r.spalten.join(", ")}. <strong>${ok.length} neue Buchungen</strong> bereit${r.zeilen.length - ok.length ? `, ${r.zeilen.length - ok.length} übersprungen (schon vorhanden oder unvollständig)` : ""}.</p>
    ${unbekannt.length ? `<div class="note small"><strong>Symbol fehlt für ${unbekannt.length} ISIN(s).</strong> Trage das Börsenkürzel ein (wie bei Yahoo Finance, z. B. SAP.DE, MSFT). Die Zuordnung wird gemerkt.
      ${unbekannt.map((i) => { const z = r.zeilen.find((x) => x.t.isin === i); return `<div class="form" style="margin-top:6px"><label>${esc(i)}${z.t.name ? " · " + esc(z.t.name) : ""}<input data-isin="${esc(i)}" list="depotSymbole" placeholder="Symbol"></label></div>`; }).join("")}
      <button class="chip" id="isinGo" type="button">Zuordnen</button></div>` : ""}
    <div class="tbl-wrap" style="box-shadow:none"><table class="plain"><thead><tr><th>Zeile</th><th>Datum</th><th>Symbol</th><th>Art</th><th>Stück</th><th>Kurs / Betrag</th><th>Hinweis</th></tr></thead>
      <tbody>${r.zeilen.slice(0, 50).map((z) => `<tr${z.problem ? ' class="muted"' : ""}><td>${z.zeile}</td><td>${z.t.datum ? date(z.t.datum) : "?"}</td><td>${esc(z.t.symbol || z.t.isin || "?")}</td><td>${esc(z.t.art || "?")}</td>
        <td>${z.t.stueck != null ? fmt(z.t.stueck, 3) : ""}</td><td>${z.t.art === "dividende" ? fmt(z.t.betrag, 2) : fmt(z.t.kurs, 2)} ${esc(z.t.waehrung)}</td><td class="small">${z.problem ? esc(z.problem) : schonDa(z.t) ? "schon vorhanden" : "✓"}</td></tr>`).join("")}</tbody></table></div>
    ${r.zeilen.length > 50 ? `<p class="muted small">… und ${r.zeilen.length - 50} weitere Zeilen.</p>` : ""}
    <div class="form"><button class="chip on" id="importGo" type="button"${ok.length ? "" : " disabled"}>${ok.length} Buchungen übernehmen</button><button class="chip" id="importAbbruch" type="button">Abbrechen</button></div>`;
  const go = document.getElementById("isinGo");
  if (go) go.addEventListener("click", () => {
    const dd = depotDaten();
    box.querySelectorAll("[data-isin]").forEach((inp) => {
      const s = inp.value.trim().toUpperCase();
      if (!s) return;
      dd.isin[inp.dataset.isin] = s;
      r.zeilen.filter((z) => z.t.isin === inp.dataset.isin).forEach((z) => { z.t.symbol = s; if (z.problem === "Symbol fehlt") z.problem = null; });
    });
    depotSpeichern(dd); importVorschau();
  });
  document.getElementById("importAbbruch").addEventListener("click", () => { depotImport = null; importVorschau(); });
  document.getElementById("importGo").addEventListener("click", () => {
    const dd = depotDaten();
    ok.forEach((z) => dd.tx.push({ ...z.t, name: z.t.name || (depotQuelle(z.t.symbol) || {}).name }));
    depotSpeichern(dd); depotImport = null; renderDepot();
  });
}
