"use strict";

// Dividendenkalender für die Watchlist: nächster Ex-Tag, Zahltag, Betrag und eine Vorschau auf zwölf Monate.
// Daten aus overview.json (div_termine je Wert). Liegt ein eigenes Depot auf dem Gerät, kommen Stückzahl und Betrag dazu.

const RHYTHMUS = { 1: "jährlich", 2: "halbjährlich", 3: "dreimal im Jahr", 4: "vierteljährlich", 12: "monatlich" };
const rhythmusName = (n) => RHYTHMUS[n] || `${n}× im Jahr`;

// Stückzahl im eigenen Depot (depot.js), sonst null
const depotStueckFuer = (sym) => (typeof depotStueck === "function" ? depotStueck(sym) : null);

function dividendenWerte() {
  return (OV.werte || []).filter((w) => w.div_termine && w.div_termine.ex_tag);
}

// Künftige Ex-Tage in den nächsten `tage` Tagen: angekündigter bzw. geschätzter nächster Termin, danach im üblichen Abstand
function exTermine(w, tage = 365) {
  const d = w.div_termine, out = [];
  const ende = Date.now() + tage * 864e5;
  const abstand = 365 / (d.pro_jahr || 1);
  let t = new Date(d.ex_tag).getTime(), k = 0;
  while (t <= ende && k < 24) {
    out.push({ datum: new Date(t).toISOString().slice(0, 10), geschaetzt: k > 0 || d.ex_geschaetzt });
    t += abstand * 864e5; k++;
  }
  return out;
}

function renderDividenden() {
  const werte = dividendenWerte();
  const heute = new Date().toISOString().slice(0, 10);
  const zeilen = werte.map((w) => {
    const d = w.div_termine, stueck = depotStueckFuer(w.symbol);
    return { w, d, stueck, rendite: w.kurs ? (d.betrag * d.pro_jahr) / w.kurs * 100 : null, summe: stueck ? stueck * d.betrag : null };
  }).sort((a, b) => (a.d.ex_tag < b.d.ex_tag ? -1 : 1));
  const mitDepot = zeilen.some((z) => z.stueck);

  // Zwölf Monate Vorschau
  const monate = [];
  const start = new Date(); start.setDate(1);
  for (let i = 0; i < 12; i++) { const m = new Date(start.getFullYear(), start.getMonth() + i, 1); monate.push({ key: m.toISOString().slice(0, 7), name: m.toLocaleDateString("de-DE", { month: "short", year: "2-digit" }), eintraege: [], summe: {} }); }
  zeilen.forEach(({ w, d, stueck }) => exTermine(w).forEach((t) => {
    const m = monate.find((x) => x.key === t.datum.slice(0, 7));
    if (!m) return;
    m.eintraege.push({ w, t });
    if (stueck) { const c = d.waehrung || ""; m.summe[c] = (m.summe[c] || 0) + stueck * d.betrag; }
  }));

  $app.innerHTML = `
    <h1>Dividendenkalender</h1>
    <p class="muted">${zeilen.length} Werte der Watchlist zahlen Dividende. ${mitDepot ? "Beträge für dein Depot stehen dabei (nur auf diesem Gerät gespeichert)." : `Mit einem <a href="#/depot">eigenen Depot</a> siehst du auch, wie viel bei dir ankommt.`}</p>
    ${zeilen.length ? `
    <div class="tbl-wrap"><table class="div-tbl">
      <thead><tr><th>${term("ex_tag", "Ex-Tag")}</th><th>Wert</th><th>Betrag je Aktie</th><th>${term("zahltag", "Zahltag")}</th><th>Rhythmus</th><th>${term("dividende", "Rendite")}</th>${mitDepot ? "<th>Dein Depot</th>" : ""}</tr></thead>
      <tbody>${zeilen.map(({ w, d, stueck, rendite, summe }) => {
        const tage = daysUntil(d.ex_tag);
        return `<tr${d.ex_tag < heute ? ' class="muted"' : ""}>
        <td><strong>${date(d.ex_tag)}</strong><div class="small muted">${d.ex_geschaetzt ? "geschätzt" : "angekündigt"}${tage != null && tage >= 0 ? `, in ${tage} T.` : ""}</div></td>
        <td><a href="#/wert/${encodeURIComponent(w.symbol)}"><strong>${esc(w.name)}</strong></a><div class="sym">${esc(w.symbol)}</div></td>
        <td>${fmt(d.betrag, d.betrag < 1 ? 3 : 2)} ${esc(d.waehrung || "")}${d.ex_geschaetzt ? `<div class="small muted">wie zuletzt</div>` : ""}</td>
        <td>${d.zahltag ? date(d.zahltag) + (d.zahltag < d.ex_tag ? `<div class="small muted">für Ex-Tag ${date(d.letzter_ex)}</div>` : "") : `<span class="muted">noch offen</span>`}</td>
        <td>${rhythmusName(d.pro_jahr)}</td>
        <td>${rendite == null ? "–" : fmt(rendite, 1) + " %"}</td>
        ${mitDepot ? `<td>${stueck ? `${fmt(stueck, stueck % 1 ? 3 : 0)} St. · <strong>${fmt(summe, 2)} ${esc(d.waehrung || "")}</strong><div class="small muted">vor Steuern</div>` : "–"}</td>` : ""}</tr>`;
      }).join("")}</tbody></table></div>

    <h2>Die nächsten zwölf Monate</h2>
    <div class="div-monate">${monate.map((m) => `<div class="card div-monat${m.eintraege.length ? "" : " leer"}">
      <div class="div-monat-kopf"><strong>${m.name}</strong>${Object.keys(m.summe).length ? `<span class="small">${Object.entries(m.summe).map(([c, v]) => `${fmt(v, 0)} ${esc(c)}`).join(" + ")}</span>` : ""}</div>
      ${m.eintraege.length ? m.eintraege.map(({ w, t }) => `<a href="#/wert/${encodeURIComponent(w.symbol)}" class="small">${esc(w.name)}<span class="muted"> ${date(t.datum).slice(0, 6)}${t.geschaetzt ? "*" : ""}</span></a>`).join("") : `<span class="small muted">keine Ex-Tage</span>`}
    </div>`).join("")}</div>
    <p class="muted small">* geschätzt aus dem üblichen Abstand der letzten Zahlungen und dem zuletzt gezahlten Betrag. Firmen können Dividenden jederzeit ändern oder streichen.</p>` : `<p class="muted">Keine Dividendenzahler in der Watchlist oder die Daten kommen erst mit dem nächsten Lauf.</p>`}

    <div class="note small"><strong>So funktioniert es:</strong> Die Dividende bekommt, wer die Aktie am Abend vor dem <strong>Ex-Tag</strong> im Depot hat. Am Ex-Tag fällt der Kurs meist ungefähr um den Betrag der Dividende, ein Kauf kurz vorher bringt deshalb keinen Vorteil. Am <strong>Zahltag</strong> kommt das Geld aufs Konto, abzüglich Abgeltungsteuer (über dem Pauschbetrag) und bei ausländischen Aktien Quellensteuer. Mehr dazu im <a href="#/wissen/steuern">Wissen-Artikel zu Steuern</a>.</div>`;
}

// Für die Startseite: Ex-Tage und Zahltage als Ereignisse
function dividendenEreignisse(werte, vonTag, bisTag) {
  const out = [];
  werte.forEach((w) => {
    const d = w.div_termine;
    if (!d) return;
    const h = "#/wert/" + encodeURIComponent(w.symbol);
    const stueck = depotStueckFuer(w.symbol);
    const betrag = `${fmt(d.betrag, d.betrag < 1 ? 3 : 2)} ${esc(d.waehrung || "")} je Aktie${stueck ? `, bei dir ca. ${fmt(stueck * d.betrag, 2)} ${esc(d.waehrung || "")}` : ""}`;
    const t = daysUntil(d.ex_tag);
    if (d.ex_tag && t != null && t >= vonTag && t <= bisTag) out.push({ datum: d.ex_tag, icon: "💶", text: `<strong>${esc(w.name)}</strong>: Ex-Tag${d.ex_geschaetzt ? " (geschätzt)" : ""}, ${betrag}`, h: "#/dividenden" });
    const z = daysUntil(d.zahltag);
    if (d.zahltag && z != null && z >= vonTag && z <= bisTag) out.push({ datum: d.zahltag, icon: "💰", text: `<strong>${esc(w.name)}</strong> zahlt Dividende aus`, h });
  });
  return out;
}
