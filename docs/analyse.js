"use strict";

// Zusätzliche Bereiche der Aktienseite: Gewinnlinie, Prüfprofil mit F-Score, Dividende, Vergleich mit dem Index,
// Rückblick auf die eigenen Kaufstufen und Konkurrenzvergleich. Daten kommen aus d.extra (scripts/analyse.py).
// Nutzt die Hilfsfunktionen aus app.js (fmt, esc, css, term, charts …), wird aber vor app.js geladen.

const reihenDatum = (s) => new Date(s + "T00:00:00").getTime();
const jaNein = (ok) => `<span class="jn ${ok ? "ja" : "nein"}" aria-label="${ok ? "erfüllt" : "nicht erfüllt"}">${ok ? "✓" : "✗"}</span>`;
const pctZelle = (v, d = 1) => `<span class="${cls(v)}">${fmtPct(v, d)}</span>`;
// Unterschied zweier Prozentwerte in Prozentpunkten
const fmtPp = (v, d = 0) => (v == null || isNaN(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v), d) + " Pp.");
const ppZelle = (v, d = 0) => `<span class="${cls(v)}">${fmtPp(v, d)}</span>`;
// Die letzten 2 Jahre liegen als Tageskurse vor, davor wöchentlich: alles auf Wochenwerte bringen, damit die Zeitachse gleichmäßig ist
const wochenwerte = (pts) => {
  const grenze = Date.now() - 735 * 864e5;
  return pts.filter((p, i) => i === pts.length - 1 || reihenDatum(p[0]) < grenze || new Date(p[0] + "T00:00:00").getDay() === 5);
};
const STUFEN_FARBEN = ["#eda100", "#eb6834", "#e34948", "#d55181", "#6250d6"];

// ------------------------------------------------------------ Kurs und Gewinn (Gewinnlinie)

function gewinnlinieSection(x, cur) {
  const g = x && x.gewinnlinie;
  if (!g || !g.punkte || g.punkte.length < 2) return "";
  const n = g.punkte.filter((p) => p.art === "jahr").length;
  const kopf = g.kgv_median
    ? `<div class="grid kv">
        ${kv("Kurs", fmt(g.kurs) + " " + esc(cur))}
        ${kv(term("gewinnlinie", "Gewinnlinie heute"), fmt(g.linie_heute) + " " + esc(cur))}
        ${kv("Abstand Kurs zur Linie", fmtPct(g.abstand, 0))}
        ${kv(term("kgv", "Median-KGV"), fmt(g.kgv_median, 1) + ` <span class="small muted">aus ${g.kgv_anzahl} Jahren</span>`)}
      </div>`
    : `<p class="muted small">Zu wenige Geschäftsjahre mit Gewinn für ein Median-KGV, deshalb nur der Gewinn je Aktie.</p>`;
  return `${kopf}
    <div class="card" style="margin-top:12px">
      <div class="chart-box"><canvas id="cLinie" role="img" aria-label="Kurs gegen Gewinn je Aktie mal Median-KGV"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Blau: Kurs. Orange: ${term("eps", "Gewinn je Aktie")} × ${g.kgv_median ? `Median-KGV ${fmt(g.kgv_median, 1)} (${g.von}–${g.bis})` : "1"}. Gestrichelt: Erwartung der Analysten für die nächsten 12 Monate.
        Läuft der Kurs weit über der Linie, ist mehr künftiges Wachstum eingepreist als früher üblich, darunter weniger. Das sagt nichts darüber, wohin der Kurs geht.
        ${n} Geschäftsjahre, Quelle: ${g.quelle === "SEC" ? "SEC (Jahresberichte 10-K)" : "Yahoo Finance"}.</p>
    </div>`;
}

function interpoliere(punkte, t) {
  for (let i = 1; i < punkte.length; i++) {
    const a = punkte[i - 1], b = punkte[i];
    if (t >= a.t && t <= b.t) return a.eps + (b.eps - a.eps) * ((t - a.t) / (b.t - a.t || 1));
  }
  return null;
}

function drawGewinnlinie(d) {
  const g = d.extra && d.extra.gewinnlinie, el = document.getElementById("cLinie");
  if (!g || !el) return;
  const pts = g.punkte.map((p) => ({ ...p, t: reihenDatum(p.datum) }));
  const ist = pts.filter((p) => p.art !== "erwartet"), erw = pts.filter((p) => p.art === "erwartet");
  const start = ist[0].t - 365 * 864e5;
  const kurse = d.historie.filter((p) => reihenDatum(p[0]) >= start);
  // Wochenwerte reichen und halten das Diagramm schnell
  const woche = wochenwerte(kurse);
  const labels = woche.map((p) => p[0]);
  const zukunft = [];
  if (erw.length) {
    for (let t = reihenDatum(labels[labels.length - 1]) + 30 * 864e5; t <= erw[0].t; t += 30 * 864e5) zukunft.push(new Date(t).toISOString().slice(0, 10));
  }
  const alle = [...labels, ...zukunft];
  const k = g.kgv_median || 1;
  const letzteIst = ist[ist.length - 1].t;
  const linie = alle.map((l) => { const t = reihenDatum(l); if (t > letzteIst) return null; const e = interpoliere(ist, t); return e == null || e <= 0 ? null : e * k; });
  const erwLinie = alle.map((l) => { const t = reihenDatum(l); if (t < letzteIst || !erw.length) return null; const e = interpoliere([ist[ist.length - 1], erw[0]], t); return e == null || e <= 0 ? null : e * k; });
  const iLetzt = alle.findIndex((l) => reihenDatum(l) >= letzteIst);
  if (iLetzt >= 0 && linie[iLetzt] == null && iLetzt > 0) linie[iLetzt] = erwLinie[iLetzt];
  chartDefaults();
  const orange = css("--bar"), blau = css("--accent");
  charts.push(new Chart(el, {
    type: "line",
    data: { labels: alle, datasets: [
      { label: "Kurs", data: woche.map((p) => p[1]), borderColor: blau, borderWidth: 1.8, pointRadius: 0, tension: 0.1 },
      { label: g.kgv_median ? "Gewinnlinie" : "Gewinn je Aktie", data: linie, borderColor: orange, backgroundColor: orange + "22", fill: true, borderWidth: 2, pointRadius: 0, spanGaps: true },
      { label: "Erwartet", data: erwLinie, borderColor: orange, borderDash: [6, 4], borderWidth: 2, pointRadius: 0, spanGaps: true },
    ] },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } },
        tooltip: { callbacks: { title: (it) => date(it[0].label), label: (it) => it.parsed.y == null ? null : `${it.dataset.label}: ${fmt(it.parsed.y)}${it.datasetIndex > 0 && g.kgv_median ? ` (EPS ${fmt(it.parsed.y / k)})` : ""}` } } },
      scales: { x: { ticks: { maxTicksLimit: 8, callback(v) { return this.getLabelForValue(v).slice(0, 4); } }, grid: { display: false } },
        y: { ticks: { callback: (v) => fmt(v, 0) } } },
    },
  }));
}

// ------------------------------------------------------------ Prüfprofil und F-Score

function profilSection(x) {
  const p = x && x.profil;
  if (!p) return "";
  const fs = x.fscore;
  const liste = p.bereiche.map((b) => `
    <details class="card profil-bereich">
      <summary><strong>${esc(b.name)}</strong> <span class="muted">${b.ok} von ${b.n} erfüllt</span>
        <i class="meter"><b style="width:${b.n ? b.ok / b.n * 100 : 0}%"></b></i></summary>
      <ul class="pruef-liste">${b.checks.map((c) => `<li>${jaNein(c.ok)}<span><span class="q">${esc(c.frage)}</span><br><span class="small muted">${esc(c.wert)}</span></span></li>`).join("")}</ul>
    </details>`).join("");
  return `
    <div class="profil-grid">
      <div class="card"><div class="chart-box profil-box"><canvas id="cProfil" role="img" aria-label="Netzdiagramm der sechs Prüfbereiche"></canvas></div></div>
      <div class="profil-liste">${liste}</div>
    </div>
    ${fs ? `<details class="card" style="margin-top:12px"><summary><strong>${term("fscore", "Piotroski F-Score")}: ${fs.score} von ${fs.n}</strong> <span class="muted small">${esc(fs.jahre)}</span></summary>
      <ul class="pruef-liste">${fs.checks.map((c) => `<li>${jaNein(c.ok)}<span><span class="q">${esc(c.frage)}</span><br><span class="small muted">${esc(c.wert)}</span></span></li>`).join("")}</ul></details>` : ""}
    <p class="muted small">Jeder Bereich hat bis zu sechs Ja/Nein-Prüfungen mit festen Grenzen. Fehlen Daten, entfällt die Prüfung. Das Netz zeigt den Anteil erfüllter Prüfungen (außen = alle). Die Grenzen sind Faustregeln, keine Empfehlung: Junge Wachstumsfirmen erfüllen z. B. selten die Dividenden-Prüfungen.</p>`;
}

function drawProfil(d) {
  const p = d.extra && d.extra.profil, el = document.getElementById("cProfil");
  if (!p || !el) return;
  chartDefaults();
  const blau = css("--accent");
  charts.push(new Chart(el, {
    type: "radar",
    data: { labels: p.bereiche.map((b) => [b.name, `${b.ok}/${b.n}`]), datasets: [{ data: p.bereiche.map((b) => (b.n ? b.ok / b.n * 6 : 0)), borderColor: blau, backgroundColor: blau + "30", borderWidth: 2, pointRadius: 3, pointBackgroundColor: blau }] },
    options: { maintainAspectRatio: false, animation: false, layout: { padding: 4 }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => `${p.bereiche[it.dataIndex].ok} von ${p.bereiche[it.dataIndex].n} erfüllt` } } },
      scales: { r: { min: 0, max: 6, ticks: { display: false, stepSize: 2 }, grid: { color: css("--line") }, angleLines: { color: css("--line") }, pointLabels: { font: { size: 11 } } } } },
  }));
}

// ------------------------------------------------------------ Dividende

function dividendeSection(x) {
  const dv = x && x.dividende;
  if (!dv) return "";
  if (!dv.zahlt) return `<p class="muted">Das Unternehmen zahlt keine Dividende. Gewinne fließen ins Wachstum oder in Aktienrückkäufe.</p>`;
  const c = dv.waehrung || "";
  return `
    ${dv.eingestellt ? `<div class="note small">Letzte Zahlung am ${date(dv.letzte.datum)}, seitdem keine Dividende mehr.</div>` : ""}
    <div class="grid kv">
      ${kv(term("dividende", "Dividendenrendite"), dv.rendite != null ? fmt(dv.rendite, 2) + " %" : "–")}
      ${kv("Wachstum pro Jahr", `5 J.: ${dv.cagr5 != null ? pctZelle(dv.cagr5) : "–"}<br><span class="small">10 J.: ${dv.cagr10 != null ? pctZelle(dv.cagr10) : "–"}</span>`)}
      ${kv("Jahre in Folge ohne Kürzung", `${dv.jahre_ohne_kuerzung ?? "–"} <span class="small muted">· ${dv.jahre_mit_zahlung ?? "–"} J. mit Zahlung</span>`)}
      ${kv(term("ausschuettung", "Ausschüttungsquote"), dv.quote_letzte != null ? fmt(dv.quote_letzte * 100, 0) + " % <span class='small muted'>vom Nettogewinn</span>" : "–")}
    </div>
    <div class="card" style="margin-top:12px">
      <h3>Dividende je Aktie pro Jahr <span class="muted small">(${esc(c)})</span></h3>
      <div class="chart-box sm"><canvas id="cDiv" role="img" aria-label="Dividende je Aktie pro Kalenderjahr"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Summe der Zahlungen je Kalenderjahr, auf Aktiensplits umgerechnet. Heller Balken: laufendes Jahr, noch nicht vollständig. ${dv.zahlungen_jahr ? `${dv.zahlungen_jahr} Zahlungen in den letzten 12 Monaten, zuletzt ${fmt(dv.letzte.betrag, 4)} ${esc(c)} am ${date(dv.letzte.datum)}.` : ""} Eine Sonderdividende zählt nicht als Kürzung im Folgejahr.</p>
    </div>`;
}

function drawDividende(d) {
  const dv = d.extra && d.extra.dividende, el = document.getElementById("cDiv");
  if (!dv || !dv.zahlt || !el) return;
  chartDefaults();
  const blau = css("--accent");
  charts.push(new Chart(el, {
    type: "bar",
    data: { labels: dv.jahre.map((j) => j.jahr), datasets: [{ label: "Dividende je Aktie", data: dv.jahre.map((j) => j.dps), backgroundColor: dv.jahre.map((j) => (j.laufend ? blau + "55" : blau)), borderRadius: 4, maxBarThickness: 26 }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false },
      tooltip: { callbacks: { label: (it) => { const j = dv.jahre[it.dataIndex]; return `${fmt(j.dps, 3)}${j.quote != null ? ` · Quote ${fmt(j.quote * 100, 0)} %` : ""}${j.laufend ? " (laufend)" : ""}`; } } } },
      scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => fmt(v, 2) } } } },
  }));
}

// ------------------------------------------------------------ Vergleich mit dem Index

function indexSection(x) {
  const iv = x && x.index;
  if (!iv || !iv.zeitraeume) return "";
  const zeilen = iv.zeitraeume.map((z) => `<tr><td>${z.label}</td><td>${pctZelle(z.aktie, 0)}${z.aktie_pa != null ? `<br><span class="small muted">${fmtPct(z.aktie_pa, 1)} p. a.</span>` : ""}</td>
    <td>${pctZelle(z.index, 0)}${z.index_pa != null ? `<br><span class="small muted">${fmtPct(z.index_pa, 1)} p. a.</span>` : ""}</td><td>${ppZelle(z.aktie - z.index, 0)}</td></tr>`).join("");
  return `
    <div class="tbl-wrap"><table class="index-tbl"><thead><tr><th>Zeitraum</th><th>Dieser Wert</th><th>Index</th><th>Unterschied</th></tr></thead><tbody>${zeilen}</tbody></table></div>
    <div class="card" style="margin-top:12px">
      <div class="ranges" id="idxWahl">
        <button class="chip on" data-idx="verlauf">Verlauf 5 Jahre</button><button class="chip" data-idx="rueckgang">Rückgänge</button><button class="chip" data-idx="jahre">Kalenderjahre</button>
      </div>
      <div class="chart-box sm"><canvas id="cIndex" role="img" aria-label="Wertentwicklung gegen den Index"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Vergleich mit: <strong>${esc(iv.name)}</strong>. Beide inklusive Dividenden, jeweils in ihrer Handelswährung (Wechselkurse verschieben das Bild). Größter Rückgang in 5 Jahren: Aktie ${fmtPct(iv.max_rueckgang_5j.aktie, 0)}, Index ${fmtPct(iv.max_rueckgang_5j.index, 0)}.</p>
    </div>`;
}

let indexChart = null;
function drawIndex(d, art = "verlauf") {
  const iv = d.extra && d.extra.index, el = document.getElementById("cIndex");
  if (!iv || !el) return;
  if (indexChart) { indexChart.destroy(); charts = charts.filter((c) => c !== indexChart); }
  document.querySelectorAll("[data-idx]").forEach((b) => b.classList.toggle("on", b.dataset.idx === art));
  chartDefaults();
  const blau = css("--accent"), grau = css("--muted");
  let cfg;
  if (art === "jahre") {
    cfg = { type: "bar", data: { labels: iv.jahre.map((j) => j.jahr + (j.laufend ? "*" : "")), datasets: [
      { label: "Aktie", data: iv.jahre.map((j) => j.aktie), backgroundColor: blau, borderRadius: 3, maxBarThickness: 18 },
      { label: "Index", data: iv.jahre.map((j) => j.index), backgroundColor: grau, borderRadius: 3, maxBarThickness: 18 }] },
      options: { scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => v + " %" } } } } };
  } else {
    const r = art === "verlauf";
    cfg = { type: "line", data: { labels: iv.reihe.map((p) => p[0]), datasets: [
      { label: "Aktie", data: iv.reihe.map((p) => (r ? p[1] : p[3])), borderColor: blau, backgroundColor: blau + "18", fill: !r, borderWidth: 1.8, pointRadius: 0 },
      { label: "Index", data: iv.reihe.map((p) => (r ? p[2] : p[4])), borderColor: grau, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 }] },
      options: { interaction: { mode: "index", intersect: false }, scales: { x: { ticks: { maxTicksLimit: 6, callback(v) { const l = this.getLabelForValue(v); return l.slice(5, 7) + "/" + l.slice(2, 4); } }, grid: { display: false } },
        y: { ticks: { callback: (v) => (r ? fmt(v, 0) : v + " %") } } } } };
  }
  cfg.options = { maintainAspectRatio: false, animation: false, ...cfg.options,
    plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, markierung: { art: art === "verlauf" ? "kurs" : "prozent" }, tooltip: { callbacks: {
      title: (it) => (art === "jahre" ? it[0].label : date(it[0].label)),
      label: (it) => `${it.dataset.label}: ${art === "verlauf" ? fmt(it.parsed.y, 1) + " (Start = 100)" : fmtPct(it.parsed.y, 1)}` } } } };
  indexChart = new Chart(el, cfg);
  charts.push(indexChart);
}

// ------------------------------------------------------------ Rückblick: Was brachten die Kaufstufen?

const HORIZONT_NAME = { "1M": "1 Monat", "3M": "3 Monaten", "6M": "6 Monaten", "12M": "12 Monaten" };
let sigHorizont = null;

function signaleSection(x) {
  const s = x && x.signale;
  if (!s || !s.auswertung) return "";
  return `
    <p class="small prose">Was wäre passiert, wenn du in der Vergangenheit immer dann gekauft hättest, wenn eine deiner ${term("kaufstufe", "Kaufstufen")} erreicht wurde?
      Gerechnet seit ${date(s.von)} mit dem Rückgang vom ${esc(s.basis)} (Kurse inkl. Dividenden). Verglichen wird mit dem Index im selben Zeitraum und mit dem Durchschnitt aller Tage, also „an irgendeinem Tag gekauft“.</p>
    <div class="ranges" id="sigWahl">${Object.keys(HORIZONT_NAME).map((h) => `<button class="chip" data-sig="${h}">nach ${h.replace("M", " Mon.")}</button>`).join("")}</div>
    <div id="sigTabelle"></div>
    <div id="sigAmpel"></div>
    <div class="card" style="margin-top:12px">
      <div class="chart-box"><canvas id="cSignale" role="img" aria-label="Kursverlauf mit Kaufsignalen"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Punkte: Tage, an denen eine Stufe erreicht wurde (Farbe = Stufe). Antippen zeigt das Ergebnis danach. Logarithmische Achse: Gleiche Abstände bedeuten gleiche prozentuale Veränderung.</p>
    </div>
    <div id="sigListe"></div>
    <div class="note small">Ein Rückblick, keine Vorhersage. Deine Watchlist enthält Firmen, die heute bekannt und erfolgreich sind. Bei ihnen hat sich Kaufen nach Rückgängen im Nachhinein oft gelohnt, bei inzwischen verschwundenen Firmen nicht.
      ${s.auswertung_ampel ? "" : "Die Sperre bei roter Ampel ist hier nicht enthalten, weil alte Quartalszahlen fehlen. "}Steuern und Gebühren sind nicht berücksichtigt.</div>`;
}

function signaleTabelle(s, h) {
  const basis = s.durchschnitt[h];
  const zeilen = s.auswertung.filter((a) => a.anzahl).map((a) => {
    const z = a[h];
    if (!z) return `<tr><td>${tierLabel(a.stufe)}<br><span class="small muted">ab −${a.ab_prozent} %</span></td><td>${a.anzahl}</td><td colspan="4" class="muted">noch kein Ergebnis nach ${HORIZONT_NAME[h]}</td></tr>`;
    return `<tr><td>${tierLabel(a.stufe)}<br><span class="small muted">ab −${a.ab_prozent} %</span></td><td>${z.n}</td>
      <td>${pctZelle(z.mittel)}<br><span class="small muted">Median ${fmtPct(z.median, 1)}</span></td><td>${fmt(z.im_plus, 0)} %</td>
      <td>${z.vs_index != null ? pctZelle(z.vs_index) + `<br><span class="small muted">${fmt(z.besser_als_index, 0)} % der Fälle besser</span>` : "–"}</td>
      <td>${z.vs_durchschnitt != null ? pctZelle(z.vs_durchschnitt) : "–"}</td></tr>`;
  }).join("");
  return `<div class="tbl-wrap"><table class="sig-tbl"><thead><tr><th>Stufe</th><th>Signale</th><th>Ø Rendite nach ${HORIZONT_NAME[h]}</th><th>im Plus</th><th>gegenüber Index</th><th>gegenüber Ø aller Tage</th></tr></thead>
    <tbody>${zeilen || `<tr><td colspan="6" class="muted">Keine Signale im Zeitraum.</td></tr>`}</tbody></table></div>
    ${basis ? `<p class="muted small">Zum Vergleich, an irgendeinem Tag gekauft: Ø ${fmtPct(basis.mittel, 1)} nach ${HORIZONT_NAME[h]}, in ${fmt(basis.im_plus, 0)} % der Fälle im Plus. „Gegenüber Index“ und „gegenüber Ø“ sind Prozentpunkte.</p>` : ""}`;
}

// ------------------------------------------------------------ Ehrlicher Gesamt-Rückblick (Kaufregeln-Seite)

const RB_GRUPPEN = [
  ["watchlist", "Watchlist", "selbst ausgewählt, heute erfolgreich: fällt zu gut aus"],
  ["watchlist_ampel_ohne", "Watchlist, Zeitraum mit Ampel", "alle Signale, für die alte Quartalszahlen vorliegen"],
  ["watchlist_ampel", "… davon ohne rote Ampel", "so, wie die Regel heute arbeitet"],
  ["index_fest", "Index-Aktien, feste Stufen", "rund 690 Aktien, weniger Auswahl-Verzerrung"],
  ["index_angepasst", "Index-Aktien, angepasste Stufen", "getestete Variante: Stufen nach der eigenen Schwankung jeder Aktie"],
];
let rbHorizont = "12M";

async function rueckblickGesamt() {
  const box = document.getElementById("rbGesamt");
  if (!box) return;
  let bt;
  try { bt = await getJSON("data/backtest.json"); } catch { bt = null; }
  const v = bt && bt.kaufstufen && bt.kaufstufen.vergleich;
  if (!v || !v.length) { box.innerHTML = `<p class="muted small">Der Rückblick wird beim nächsten automatischen Lauf berechnet.</p>`; return; }
  const zeichne = () => {
    const gruppen = RB_GRUPPEN.filter(([g]) => v.some((z) => z.gruppe === g && z.horizont === rbHorizont));
    const stufen = [...new Set(v.map((z) => z.stufe))].sort();
    const zelle = (g, st) => {
      const z = v.find((x) => x.gruppe === g && x.stufe === st && x.horizont === rbHorizont);
      if (!z) return `<td class="muted">–</td>`;
      return `<td>${ppZelle(z.median, 1)}<div class="small muted">${fmt(z.besser, 0)} % besser · Ø ${fmtPp(z.mittel, 1)}</div><div class="small muted">${z.signale} Signale, ${z.aktien} Aktien</div></td>`;
    };
    box.innerHTML = `<div class="ranges">${["6M", "12M"].map((h) => `<button class="chip${h === rbHorizont ? " on" : ""}" data-rbh="${h}">nach ${h.replace("M", " Monaten")}</button>`).join("")}</div>
      <div class="tbl-wrap"><table class="plain rb-tbl"><thead><tr><th>Stufe</th>${gruppen.map(([, l, info]) => `<th class="wrap-text">${l}<div class="small muted" style="font-weight:400">${info}</div></th>`).join("")}</tr></thead>
      <tbody>${stufen.map((st) => `<tr><td>${tierLabel(st)}</td>${gruppen.map(([g]) => zelle(g, st)).join("")}</tr>`).join("")}</tbody></table></div>
      <p class="muted small">Große Zahl: <strong>Median</strong> der Rendite nach ${HORIZONT_NAME[rbHorizont]} gegenüber dem Durchschnitt aller Tage derselben Aktie, in Prozentpunkten. Der Median zeigt den typischen Fall; der Durchschnitt (Ø) wird von wenigen starken Erholungen nach oben gezogen. „besser“ = Anteil der Signale, die besser waren als an einem beliebigen Tag gekauft.</p>`;
    box.querySelectorAll("[data-rbh]").forEach((b) => b.addEventListener("click", () => { rbHorizont = b.dataset.rbh; zeichne(); }));
  };
  zeichne();
}

// Mit Ampel-Sperre: gleicher Zeitraum, alle Signale gegen nur die ohne rote Ampel (nach damals gemeldeten Zahlen)
function signaleAmpel(s, h) {
  if (!s.auswertung_ampel || !s.auswertung_ampel_alle) return "";
  const zeilen = s.auswertung_ampel_alle.map((a, i) => {
    const z = a[h], o = (s.auswertung_ampel[i] || {})[h];
    if (!z) return "";
    return `<tr><td>${tierLabel(a.stufe)}</td><td>${z.n}</td><td>${z.vs_durchschnitt != null ? ppZelle(z.vs_durchschnitt, 1) : "–"}<br><span class="small muted">Rendite Median ${fmtPct(z.median, 1)}</span></td>
      <td>${o ? o.n : 0}</td><td>${o && o.vs_durchschnitt != null ? ppZelle(o.vs_durchschnitt, 1) + `<br><span class="small muted">Rendite Median ${fmtPct(o.median, 1)}</span>` : "–"}</td></tr>`;
  }).join("");
  if (!zeilen) return "";
  return `<details class="card" style="margin-top:12px"><summary><strong>Mit Ampel-Sperre</strong> <span class="muted small">seit ${date(s.ampel_von)}, nach den damals gemeldeten SEC-Quartalszahlen</span></summary>
    <div class="tbl-wrap" style="margin-top:8px;box-shadow:none"><table><thead><tr><th>Stufe</th><th>alle Signale</th><th>gegenüber Ø aller Tage</th><th>ohne rote Ampel</th><th>gegenüber Ø aller Tage</th></tr></thead><tbody>${zeilen}</tbody></table></div>
    <p class="muted small">Die nachgebildete Ampel nutzt Umsatz und Gewinn je Aktie zum Vorjahr und die Änderung der operativen Marge, aber keinen Free Cashflow. Prozentpunkte nach ${HORIZONT_NAME[h]}.</p></details>`;
}

const tierLabel = (n) => `<span class="badge tier-${Math.min(n, 5)}"><i class="stufen-punkt" style="background:${STUFEN_FARBEN[Math.min(n, 5) - 1]}"></i>Stufe ${n}</span>`;

function signaleListe(s, h) {
  const letzte = s.signale.slice(-10).reverse();
  if (!letzte.length) return "";
  return `<details class="card" style="margin-top:12px"><summary><strong>Die letzten ${letzte.length} Signale</strong> <span class="muted small">von ${s.anzahl_gesamt} seit ${date(s.von)}</span></summary>
    <div class="tbl-wrap" style="margin-top:8px;box-shadow:none"><table><thead><tr><th>Datum</th><th>Stufe</th><th>Rückgang</th><th>Kurs</th><th>nach ${h.replace("M", " Mon.")}</th><th>Index</th></tr></thead><tbody>
    ${letzte.map((e) => `<tr><td>${date(e.datum)}</td><td>${tierLabel(e.stufe)}</td><td class="neg">−${fmt(e.rueckgang, 0)} %</td><td>${fmt(e.kurs)}</td>
      <td>${e[h] != null ? pctZelle(e[h]) : e.bis_heute != null ? `<span class="small muted">läuft, bisher</span> ${pctZelle(e.bis_heute)}` : "–"}</td>
      <td>${e[h + "_idx"] != null ? pctZelle(e[h + "_idx"]) : "–"}</td></tr>`).join("")}
    </tbody></table></div></details>`;
}

function zeigeSignale(d, h) {
  const s = d.extra && d.extra.signale;
  if (!s) return;
  sigHorizont = h; store.set("sigH", h);
  document.querySelectorAll("[data-sig]").forEach((b) => b.classList.toggle("on", b.dataset.sig === h));
  document.getElementById("sigTabelle").innerHTML = signaleTabelle(s, h);
  document.getElementById("sigListe").innerHTML = signaleListe(s, h);
  const amp = document.getElementById("sigAmpel");
  if (amp) amp.innerHTML = signaleAmpel(s, h);
}

function drawSignale(d) {
  const s = d.extra && d.extra.signale, el = document.getElementById("cSignale");
  if (!s || !el) return;
  const pts = wochenwerte(d.historie.filter((p) => p[0] >= s.von));
  const labels = pts.map((p) => p[0]);
  const pos = new Map(labels.map((l, i) => [l, i]));
  const finde = (datum) => { if (pos.has(datum)) return pos.get(datum); const i = labels.findIndex((l) => l >= datum); return i < 0 ? labels.length - 1 : i; };
  chartDefaults();
  const stufen = [...new Set(s.signale.map((e) => e.stufe))].sort();
  const ds = stufen.map((st) => {
    const data = labels.map(() => null), info = {};
    s.signale.filter((e) => e.stufe === st).forEach((e) => { const i = finde(e.datum); data[i] = pts[i][1]; info[i] = e; });
    return { type: "scatter", label: `Stufe ${st}`, data, info, pointRadius: 5, pointHoverRadius: 7, backgroundColor: STUFEN_FARBEN[Math.min(st, 5) - 1], borderColor: css("--card"), borderWidth: 1.5, showLine: false };
  });
  charts.push(new Chart(el, {
    type: "line",
    data: { labels, datasets: [{ label: "Kurs", data: pts.map((p) => p[1]), borderColor: css("--accent"), borderWidth: 1.4, pointRadius: 0, tension: 0.1 }, ...ds] },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: "nearest", intersect: true },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10 } }, tooltip: { filter: (it) => it.datasetIndex > 0, callbacks: {
        title: (it) => date(it[0].label),
        label: (it) => {
          const e = it.dataset.info[it.dataIndex];
          if (!e) return "";
          const h = sigHorizont;
          const erg = e[h] != null ? `nach ${h.replace("M", " Mon.")}: ${fmtPct(e[h], 1)}${e[h + "_idx"] != null ? ` (Index ${fmtPct(e[h + "_idx"], 1)})` : ""}` : e.bis_heute != null ? `läuft, bisher ${fmtPct(e.bis_heute, 1)}` : "";
          return [`Stufe ${e.stufe}: −${fmt(e.rueckgang, 0)} % · Kurs ${fmt(e.kurs)}`, erg];
        } } } },
      scales: { x: { ticks: { maxTicksLimit: 8, callback(v) { return this.getLabelForValue(v).slice(0, 4); } }, grid: { display: false } },
        y: { type: "logarithmic", ticks: { maxTicksLimit: 8, callback: (v) => fmt(v, v < 10 ? 1 : 0) } } },
    },
  }));
}

// ------------------------------------------------------------ Konkurrenzvergleich

function konkurrenten(w, f) {
  if (!ENT || !f) return { ebene: null, liste: [] };
  const selbst = ENT.werte.find((x) => x.symbol === w.symbol);
  const pool = ENT.werte.filter((x) => x.symbol !== w.symbol);
  let liste = pool.filter((x) => x.branche && x.branche === f.branche), ebene = "Branche";
  if (liste.length < 3) { liste = pool.filter((x) => x.sektor && x.sektor === f.sektor); ebene = "Sektor"; }
  // Nach ähnlicher Größe auswählen
  const mk = f.marktkap || (selbst && selbst.marktkap) || 0;
  liste = liste.sort((a, b) => Math.abs(Math.log((a.marktkap || 1) / (mk || 1))) - Math.abs(Math.log((b.marktkap || 1) / (mk || 1)))).slice(0, 8);
  return { ebene, name: ebene === "Branche" ? f.branche : f.sektor, selbst, liste };
}

const PEER_SPALTEN = [
  ["Umsatzwachstum", (x) => m(x, "umsatzwachstum"), (v) => fmtPct(v, 0)],
  ["Op. Marge", (x) => m(x, "op_marge"), (v) => fmt(v, 0) + " %"],
  ["ROIC", (x) => m(x, "roic"), (v) => fmt(v, 0) + " %"],
  ["KGV erw.", (x) => m(x, "kgv_erwartet"), (v) => fmt(v, 1)],
  ["FCF-Rendite", (x) => m(x, "fcf_rendite"), (v) => fmt(v, 1) + " %"],
  ["F-Score", (x) => x.fscore, (v, x) => `${v}/${x.fscore_n}`],
  ["1 J. vs. Index", (x) => x.rel_1j, (v) => fmtPct(v, 0)],
];

function konkurrenzSection(w, f) {
  const k = konkurrenten(w, f);
  if (!k.liste.length) return "";
  const zeile = (x, eigen) => `<tr class="${eigen ? "eigen" : ""}"><td><a href="#/wert/${encodeURIComponent(x.symbol)}">${esc(x.name)}</a><div class="sym">${esc(x.symbol)} · ${big(x.marktkap)}</div></td>
    ${PEER_SPALTEN.map(([, get, show]) => { const v = get(x); return `<td>${v == null ? "–" : show(v, x)}</td>`; }).join("")}</tr>`;
  return `
    <div class="card"><div class="chart-box sm"><canvas id="cPeers" role="img" aria-label="Umsatzwachstum gegen erwartetes KGV im Vergleich mit Konkurrenten"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Waagerecht: Umsatzwachstum, senkrecht: erwartetes KGV. Blau: diese Aktie. Rechts unten liegen Firmen, die schneller wachsen und dabei ein niedrigeres KGV haben.</p></div>
    <div class="tbl-wrap" style="margin-top:12px"><table class="peer-tbl"><thead><tr><th>Unternehmen</th>${PEER_SPALTEN.map(([l]) => `<th>${l}</th>`).join("")}</tr></thead>
      <tbody>${k.selbst ? zeile(k.selbst, true) : ""}${k.liste.map((x) => zeile(x, false)).join("")}</tbody></table></div>
    <p class="muted small">Vergleich mit Werten aus Watchlist und „Entdecken“ aus derselben ${k.ebene} (${esc(BRANCHE_DE[k.name] || k.name || "")}), ausgewählt nach ähnlichem Börsenwert. Wer fehlt, kann über config/universe.json ergänzt werden.</p>`;
}

function drawPeers(w, f) {
  const el = document.getElementById("cPeers");
  if (!el) return;
  const k = konkurrenten(w, f);
  const punkt = (x) => ({ x: m(x, "umsatzwachstum"), y: m(x, "kgv_erwartet"), name: x.name });
  const ok = (p) => p.x != null && p.y != null && p.y > 0 && p.y < 150;
  const andere = k.liste.map(punkt).filter(ok), selbst = k.selbst ? [punkt(k.selbst)].filter(ok) : [];
  chartDefaults();
  const namen = { id: "namen", afterDatasetsDraw(ch) {
    const c = ch.ctx; c.save(); c.font = "11px " + Chart.defaults.font.family; c.fillStyle = css("--muted");
    ch.data.datasets.forEach((ds, i) => ch.getDatasetMeta(i).data.forEach((pt, j) => c.fillText(ds.data[j].name.split(" ")[0], pt.x + 7, pt.y + 4)));
    c.restore(); } };
  charts.push(new Chart(el, {
    type: "scatter",
    data: { datasets: [
      { label: "Konkurrenz", data: andere, backgroundColor: css("--muted"), pointRadius: 5, pointStyle: "rect" },
      { label: w.name, data: selbst, backgroundColor: css("--accent"), pointRadius: 7, borderColor: css("--card"), borderWidth: 2 }] },
    options: { maintainAspectRatio: false, animation: false, layout: { padding: { right: 40, top: 10 } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => `${it.raw.name}: Umsatz ${fmtPct(it.raw.x, 0)}, KGV erw. ${fmt(it.raw.y, 1)}` } } },
      scales: { x: { title: { display: true, text: "Umsatzwachstum %" }, grid: { color: css("--line") } }, y: { title: { display: true, text: "KGV erwartet" }, grid: { color: css("--line") } } } },
    plugins: [namen],
  }));
}

// ------------------------------------------------------------ Alles zeichnen

function drawExtras(d) {
  const w = d.item, f = d.fundamentaldaten;
  drawGewinnlinie(d);
  drawProfil(d);
  drawDividende(d);
  indexChart = null;
  drawIndex(d, "verlauf");
  document.querySelectorAll("[data-idx]").forEach((b) => b.addEventListener("click", () => drawIndex(d, b.dataset.idx)));
  if (document.getElementById("sigTabelle")) {
    zeigeSignale(d, sigHorizont || store.get("sigH", "6M"));
    document.querySelectorAll("[data-sig]").forEach((b) => b.addEventListener("click", () => zeigeSignale(d, b.dataset.sig)));
    drawSignale(d);
  }
  drawPeers(w, f);
}

// ------------------------------------------------------------ Filter (Screener) über Watchlist und Entdecken

const profilAnteil = (x) => { if (!x.profil) return null; let ok = 0, n = 0; Object.values(x.profil).forEach(([a, b]) => { ok += a; n += b; }); return n ? ok / n * 100 : null; };
const FILTER = [
  { id: "umsatz", label: "Umsatzwachstum mind.", einheit: "%", art: "min", get: (x) => m(x, "umsatzwachstum"), zeige: (v) => fmtPct(v, 0) },
  { id: "gewinn", label: "Gewinnwachstum mind.", einheit: "%", art: "min", get: (x) => m(x, "gewinnwachstum"), zeige: (v) => fmtPct(v, 0) },
  { id: "marge", label: "Operative Marge mind.", einheit: "%", art: "min", get: (x) => m(x, "op_marge"), zeige: (v) => fmt(v, 0) + " %" },
  { id: "roic", nurIdeen: true, label: "ROIC mind.", einheit: "%", art: "min", get: (x) => m(x, "roic"), zeige: (v) => fmt(v, 0) + " %" },
  { id: "kgv", label: "KGV erwartet höchstens", einheit: "", art: "max", get: (x) => (m(x, "kgv_erwartet") > 0 ? m(x, "kgv_erwartet") : null), zeige: (v) => fmt(v, 1) },
  { id: "peg", label: "PEG höchstens", einheit: "", art: "max", get: (x) => (m(x, "peg") > 0 ? m(x, "peg") : null), zeige: (v) => fmt(v, 2) },
  { id: "fcf", label: "FCF-Rendite mind.", einheit: "%", art: "min", get: (x) => m(x, "fcf_rendite"), zeige: (v) => fmt(v, 1) + " %" },
  { id: "linie", nurIdeen: true, label: "Kurs zur Gewinnlinie höchstens", einheit: "%", art: "max", get: (x) => x.abstand_linie, zeige: (v) => fmtPct(v, 0) },
  { id: "div", label: "Dividendenrendite mind.", einheit: "%", art: "min", get: (x) => m(x, "dividende"), zeige: (v) => fmt(v, 1) + " %" },
  { id: "divj", nurIdeen: true, label: "Jahre ohne Dividendenkürzung mind.", einheit: "J.", art: "min", get: (x) => x.div_ohne_kuerzung, zeige: (v) => fmt(v, 0) },
  { id: "fscore", nurIdeen: true, label: "Piotroski F-Score mind.", einheit: "", art: "min", get: (x) => x.fscore, zeige: (v, x) => `${v}/${x.fscore_n}` },
  { id: "profil", nurIdeen: true, label: "Prüfprofil erfüllt mind.", einheit: "%", art: "min", get: profilAnteil, zeige: (v) => fmt(v, 0) + " %" },
  { id: "score", label: "Daten-Score mind.", einheit: "", art: "min", get: (x) => x.score, zeige: (v) => fmt(v, 0) },
  { id: "rueck", label: "Rückgang vom 52W-Hoch mind.", einheit: "%", art: "min", get: (x) => x.rueckgang_52w ?? x.rueckgang_ath, zeige: (v) => fmtPct(-v, 0) },
  { id: "rel1", label: "1 Jahr gegenüber Index mind.", einheit: "Pp.", art: "min", get: (x) => x.rel_1j, zeige: (v) => fmtPp(v, 0) },
  { id: "rel5", label: "5 Jahre gegenüber Index mind.", einheit: "Pp.", art: "min", get: (x) => x.rel_5j, zeige: (v) => fmtPp(v, 0) },
  { id: "mk", label: "Börsenwert mind.", einheit: "Mrd. €", art: "min", get: (x) => (x.marktkap && OV.fx && OV.fx[x.waehrung] ? x.marktkap * OV.fx[x.waehrung] / 1e9 : null), zeige: (v) => fmt(v, 0) + " Mrd." },
];
const FILTER_VORLAGEN = [
  { name: "Qualität zu vernünftigem Preis", werte: { marge: 15, kgv: 25, fcf: 3 } },
  { name: "Wachstum mit Gewinn", werte: { umsatz: 15, marge: 10, gewinn: 10 } },
  { name: "Unter der Gewinnlinie", werte: { linie: 0, fscore: 5, umsatz: 0 } },
  { name: "Dividende mit Substanz", werte: { div: 2.5, marge: 10, kgv: 22 } },
  { name: "Besser als der Index", werte: { rel1: 0, rel5: 0 } },
  { name: "Gute Zahlen, gefallener Kurs", werte: { rueck: 20, umsatz: 5, marge: 5 } },
];
const filterState = { werte: store_lazy("filter", {}), quelle: "alle", sektor: "", suche: "", sort: "score", ab: false };
function store_lazy(k, d) { try { return JSON.parse(localStorage.getItem("at_" + k)) ?? d; } catch { return d; } }

// Index-Aktien (S&P 500, DAX, Euro Stoxx 50, SMI, FTSE 100) mit Kurzdaten, aus data/breit.json
let BREIT = null, breitLaedt = null;
function breitDaten() {
  if (BREIT) return Promise.resolve(BREIT);
  if (!breitLaedt) breitLaedt = getJSON("data/breit.json").then((d) => (BREIT = d)).catch(() => (BREIT = { werte: [] }));
  return breitLaedt;
}
const filterBestand = () => [...(ENT ? ENT.werte : []), ...(BREIT ? BREIT.werte : [])];
const INDIZES = ["S&P 500", "DAX", "Euro Stoxx 50", "SMI", "FTSE 100"];
const filterLink = (x) => "#/" + (x.breit ? "kurz/" : "wert/") + encodeURIComponent(x.symbol);

async function renderFilter() {
  await breitDaten();
  const alle = filterBestand();
  if (!alle.length) { $app.innerHTML = `${entdeckenTabs("filter")}<p>Noch keine Daten, der nächste automatische Lauf lädt sie.</p>`; return; }
  const sektoren = [...new Set(alle.map((x) => x.kategorie).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
  const quellen = [["alle", `Alle (${alle.length})`], ["watch", "Nur meine Watchlist"], ["ideen", "Watchlist & Ideen"], ...INDIZES.map((i) => [i, i])];
  if (!quellen.some(([q]) => q === filterState.quelle)) filterState.quelle = "alle";
  $app.innerHTML = `
    ${entdeckenTabs("filter")}
    <p class="muted prose">Eigene Filter über ${alle.length} Aktien: deine Watchlist, die Ideen aus „Entdecken“ und die Werte aus S&P 500, DAX, Euro Stoxx 50, SMI und FTSE 100. Leere Felder werden ignoriert. Werte ohne Daten für ein gesetztes Feld fallen heraus. Die Filter bleiben auf diesem Gerät gespeichert.</p>
    <div class="toolbar">${FILTER_VORLAGEN.map((v, i) => `<button class="chip" data-vorlage="${i}">${esc(v.name)}</button>`).join("")}<button class="chip" id="fLeeren">Alles leeren</button></div>
    <div class="toolbar">
      <label class="feld">Auswahl <select id="fQuelle">${quellen.map(([q, l]) => `<option value="${esc(q)}" ${q === filterState.quelle ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label class="feld">Branche <select id="fSektor"><option value="">Alle</option>${sektoren.map((k) => `<option ${k === filterState.sektor ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></label>
      <input type="search" id="fSuche" placeholder="Name oder Ticker …" value="${esc(filterState.suche || "")}">
    </div>
    <div class="card"><div class="filter-grid">${FILTER.map((f) => `<label class="filter-feld"><span>${f.label}${f.nurIdeen ? ` <span class="muted small" title="Nur für Watchlist und Ideen berechnet">*</span>` : ""}</span>
      <input type="number" step="any" inputmode="decimal" data-f="${f.id}" value="${filterState.werte[f.id] ?? ""}" aria-label="${f.label}"> <span class="muted small" style="flex:none;width:44px">${f.einheit}</span></label>`).join("")}</div>
      <p class="muted small" style="margin:10px 0 0">* Nur für Watchlist und Ideen berechnet (braucht Jahreszahlen). Wer dieses Feld setzt, sieht keine Index-Aktien.</p></div>
    <p class="muted small" id="fInfo"></p>
    <div class="tbl-wrap" id="fErgebnis"></div>
    <p class="muted small">Kein Filter ist eine Kaufempfehlung. Die Grenzen in den Vorlagen sind Faustregeln, passe sie an.
      Der Daten-Score der Index-Aktien nutzt nur Yahoo-Kennzahlen und den Kursverlauf, ohne Quartalsampel und Langfrist-Check, und ist deshalb nur grob mit dem der Ideen vergleichbar.
      ${BREIT && BREIT.aktualisiert ? `Index-Aktien werden schrittweise aktualisiert, jede etwa einmal am Tag.` : ""}</p>`;
  const neu = () => { localStorage.setItem("at_filter", JSON.stringify(filterState.werte)); filterListe(); };
  $app.querySelectorAll("[data-f]").forEach((i) => i.addEventListener("input", () => {
    const v = parseFloat(String(i.value).replace(",", "."));
    if (isNaN(v)) delete filterState.werte[i.dataset.f]; else filterState.werte[i.dataset.f] = v;
    neu();
  }));
  const setze = (werte) => { filterState.werte = { ...werte }; $app.querySelectorAll("[data-f]").forEach((i) => { i.value = filterState.werte[i.dataset.f] ?? ""; }); neu(); };
  $app.querySelectorAll("[data-vorlage]").forEach((b) => b.addEventListener("click", () => setze(FILTER_VORLAGEN[+b.dataset.vorlage].werte)));
  document.getElementById("fLeeren").addEventListener("click", () => setze({}));
  document.getElementById("fQuelle").addEventListener("change", (e) => { filterState.quelle = e.target.value; filterListe(); });
  document.getElementById("fSektor").addEventListener("change", (e) => { filterState.sektor = e.target.value; filterListe(); });
  document.getElementById("fSuche").addEventListener("input", (e) => { filterState.suche = e.target.value; filterListe(); });
  filterListe();
}

function filterListe() {
  const aktiv = FILTER.filter((f) => filterState.werte[f.id] != null);
  const q = (filterState.suche || "").trim().toLowerCase();
  const quelle = filterState.quelle;
  const rows = filterBestand().filter((x) => (quelle === "alle" || (quelle === "watch" && x.in_watchlist) || (quelle === "ideen" && !x.breit) || (x.indizes || []).includes(quelle)) &&
    (!filterState.sektor || x.kategorie === filterState.sektor) &&
    (!q || [x.name, x.symbol].join(" ").toLowerCase().includes(q)) && aktiv.every((f) => {
    const v = f.get(x), g = filterState.werte[f.id];
    return v != null && !isNaN(v) && (f.art === "min" ? v >= g : v <= g);
  }));
  const spalten = [FILTER.find((f) => f.id === "score"), ...aktiv.filter((f) => f.id !== "score")];
  ["umsatz", "marge", "kgv", "fscore"].forEach((id) => { if (spalten.length < 7 && !spalten.some((s) => s.id === id)) spalten.push(FILTER.find((f) => f.id === id)); });
  const sortF = FILTER.find((f) => f.id === filterState.sort) || spalten[0];
  rows.sort((a, b) => { const va = sortF.get(a), vb = sortF.get(b); if (va == null) return 1; if (vb == null) return -1; return filterState.ab ? va - vb : vb - va; });
  document.getElementById("fInfo").textContent = `${rows.length} Treffer${aktiv.length ? ` mit ${aktiv.length} Filter${aktiv.length > 1 ? "n" : ""}` : ""}${rows.length > 150 ? ", die ersten 150 werden angezeigt" : ""}. Spaltenkopf antippen sortiert.`;
  document.getElementById("fErgebnis").innerHTML = `<table class="filter-tbl"><thead><tr><th>Unternehmen</th>${spalten.map((s) => `<th data-sort="${s.id}">${s.label.replace(/ (mind\.|höchstens)$/, "")}${s.id === sortF.id ? (filterState.ab ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
    <tbody>${rows.slice(0, 150).map((x) => `<tr><td>${x.in_watchlist ? "" : merkKnopf(x.symbol, true)}<a href="${filterLink(x)}">${esc(x.name)}</a> ${x.in_watchlist ? `<span class="badge watch">Watchlist</span>` : x.breit ? "" : `<span class="badge">Idee</span>`}<div class="sym">${esc(x.symbol)} · ${esc(x.kategorie || "")}${x.breit ? " · " + esc((x.indizes || []).join(", ")) : ""}</div></td>
      ${spalten.map((s) => { const v = s.get(x); return `<td>${v == null ? "–" : s.zeige(v, x)}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${spalten.length + 1}" class="muted">Keine Treffer. Lockere die Grenzen.</td></tr>`}</tbody></table>`;
  document.querySelectorAll("#fErgebnis [data-sort]").forEach((th) => th.addEventListener("click", () => {
    if (filterState.sort === th.dataset.sort) filterState.ab = !filterState.ab; else { filterState.sort = th.dataset.sort; filterState.ab = ["kgv", "peg", "linie"].includes(th.dataset.sort); }
    filterListe();
  }));
}

// ------------------------------------------------------------ Kurzansicht für Index-Aktien aus dem Filter

async function renderKurz(sym) {
  await breitDaten();
  const x = (BREIT.werte || []).find((w) => w.symbol === sym);
  if (!x) { $app.innerHTML = `<h1>${esc(sym)}</h1><p class="muted">Keine Daten. <a href="#/filter">Zum Filter</a></p>`; return; }
  const mm = x.m || {}, cur = x.waehrung || "";
  const addUrl = issueUrl(`Watchlist: hinzufügen ${x.symbol}`, ["aktion: hinzufuegen", `symbol: ${x.symbol}`, `name: ${x.name}`, `kategorie: ${x.kategorie || "Eigene Auswahl"}`, "typ: aktie"]);
  $app.innerHTML = `
    <div class="head-zeile"><h1>${esc(x.name)}</h1></div>
    <p class="muted">${esc(x.symbol)} · ${esc(x.kategorie || "")}${x.branche ? " · " + esc(x.branche) : ""}${x.land ? " · " + esc(x.land) : ""} · ${esc((x.indizes || []).join(", "))}</p>
    <div class="grid kv">
      ${kv("Kurs", fmt(x.kurs) + " " + esc(cur))}
      ${kv("Heute", `<span class="${cls(x.tag_pct)}">${fmtPct(x.tag_pct)}</span>`)}
      ${kv("1 Jahr", `<span class="${cls(x.perf_1j)}">${fmtPct(x.perf_1j)}</span>`)}
      ${kv("1 Jahr gegenüber Index", x.rel_1j == null ? "–" : `<span class="${cls(x.rel_1j)}">${x.rel_1j > 0 ? "+" : ""}${fmt(x.rel_1j, 0)} Pp.</span>`)}
      ${kv("Unter 52-Wochen-Hoch", fmtPct(-x.rueckgang_52w, 0))}
      ${kv("Unter Allzeithoch", fmtPct(-x.rueckgang_ath, 0))}
      ${kv(term("sma200", "Abstand 200-Tage-Linie"), fmtPct(x.abstand_sma200, 0))}
      ${kv(term("rsi", "RSI"), fmt(x.rsi, 0))}
    </div>
    <h2>Kennzahlen</h2>
    <div class="grid kv">
      ${kv(term("kgv", "KGV"), fmt(mm.kgv, 1))}
      ${kv(term("kgv_erw", "KGV erwartet"), fmt(mm.kgv_erwartet, 1))}
      ${kv("Umsatzwachstum", fmtPct(mm.umsatzwachstum, 0))}
      ${kv(term("op_marge", "Operative Marge"), mm.op_marge == null ? "–" : fmt(mm.op_marge, 0) + " %")}
      ${kv(term("fcf_rendite", "FCF-Rendite"), mm.fcf_rendite == null ? "–" : fmt(mm.fcf_rendite, 1) + " %")}
      ${kv(term("dividende", "Dividendenrendite"), mm.dividende == null ? "–" : fmt(mm.dividende, 1) + " %")}
      ${kv(term("marktkap", "Börsenwert"), big(x.marktkap) + " " + esc(cur))}
      ${kv(term("peg", "PEG"), fmt(mm.peg, 2))}
    </div>
    <h2>Daten-Score ${urteilBadge(x.score)}</h2>
    <div class="grid two">
      <div class="card">${miniBars(x.bausteine || {}, true)}<p class="muted small">Daten-Score aus ${x.score_basis || "bis zu 4"} von 4 Bausteinen${x.score_rang != null ? `, höher als bei ${fmt(x.score_rang, 0)} % der Index-Aktien` : ""}. Gleich berechnet wie für Watchlist und Ideen, deshalb vergleichbar.</p></div>
      <div class="card"><div class="small"><strong>Dafür spricht</strong><ul>${(x.plus || []).map((t) => `<li>${esc(t)}</li>`).join("") || "<li class='muted'>–</li>"}</ul>
        <strong>Dagegen spricht</strong><ul>${(x.minus || []).map((t) => `<li>${esc(t)}</li>`).join("") || "<li class='muted'>–</li>"}</ul></div></div>
    </div>
    <div class="toolbar" style="margin-top:16px">
      ${merkKnopf(x.symbol)}
      <a class="chip" target="_blank" rel="noopener" href="${addUrl}">＋ Dauerhaft in die Watchlist (GitHub)</a>
      <a class="chip" target="_blank" rel="noopener" href="https://finance.yahoo.com/quote/${encodeURIComponent(x.symbol)}">Bei Yahoo Finance ansehen</a>
    </div>
    <p class="muted small">Kurzansicht mit Daten von Yahoo Finance, Stand ${date(x.stand)}. Nach der Aufnahme in die Watchlist gibt es die volle Analyse mit Quartalszahlen, Gewinnlinie, Dividende und Kaufstufen. Keine Kaufempfehlung.</p>`;
}
