"use strict";

// ETF-Bereich: Übersicht, Detailseite, Vergleich, Sparplan mit echten Kursen, Überschneidung und Mix.
// Daten aus data/etfs.json (scripts/etfs.py). Kurse inklusive Ausschüttungen, die laufenden Kosten stecken schon im Kurs.
// Nutzt Hilfsfunktionen aus app.js, werkzeuge.js und rechner.js, die erst beim Aufruf gebraucht werden.

let ETF = null;
async function etfDaten() {
  if (!ETF) { try { ETF = await getJSON("data/etfs.json"); } catch { ETF = { etfs: [] }; } }
  return ETF;
}
const etfNach = (sym) => (ETF ? ETF.etfs.find((e) => e.symbol === sym) : null);
const ETF_SEITEN = [["etf", "Übersicht"], ["etf/vergleich", "Vergleich"], ["etf/sparplan", "Sparplan"], ["etf/mix", "Überschneidung & Mix"]];
const REGION_FARBEN = { "USA": "--accent", "Europa": "--bar", "Japan": "--neg", "Andere Industrieländer": "--muted", "Schwellenländer": "--pos" };
const pct1 = (v, d = 1, sign = true) => (v == null ? "–" : fmtPct(v * 100, d, sign));
const pctZ = (v, d = 1) => `<span class="${cls(v)}">${pct1(v, d)}</span>`;
const etfOptionen = (sel, leer = true) => (leer ? `<option value="">– auswählen –</option>` : "") +
  [...new Set(ETF.etfs.map((e) => e.kategorie))].map((k) => `<optgroup label="${esc(k)}">${ETF.etfs.filter((e) => e.kategorie === k)
    .map((e) => `<option value="${esc(e.symbol)}" ${e.symbol === sel ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</optgroup>`).join("");
const keineEtfDaten = () => `<div class="card muted">Noch keine ETF-Daten. Der nächste automatische Lauf lädt sie.</div>`;

async function renderEtfBereich(teile) {
  await etfDaten();
  const unter = teile[2] || "";
  if (unter === "x") return renderEtfDetail(teile[3]);
  if (unter === "vergleich") return renderEtfVergleich(teile.slice(3).filter(Boolean));
  if (unter === "sparplan") return renderEtfSparplan();
  if (unter === "mix") return renderEtfMix();
  return renderEtfListe();
}

// ------------------------------------------------------------ Kennzahlen aus Monatskursen

const monatsRenditen = (m) => m.slice(1).map((p, i) => [p[0], p[1] / m[i][1] - 1]);
function pfadKennzahlen(werte) { // werte: Monatswerte eines Depots, Start = erster Wert
  const n = werte.length - 1;
  if (n < 12) return null;
  const r = werte.slice(1).map((v, i) => v / werte[i] - 1);
  const mittel = r.reduce((a, b) => a + b, 0) / r.length;
  const vola = Math.sqrt(r.reduce((a, b) => a + (b - mittel) ** 2, 0) / (r.length - 1)) * Math.sqrt(12);
  let hoch = werte[0], dd = 0;
  werte.forEach((v) => { hoch = Math.max(hoch, v); dd = Math.min(dd, v / hoch - 1); });
  return { cagr: Math.pow(werte[n] / werte[0], 12 / n) - 1, vola, maxdd: dd, gesamt: werte[n] / werte[0] - 1 };
}
// Gemeinsame Monate mehrerer ETFs, ab Monat „ab“ (JJJJ-MM)
function gemeinsameMonate(liste, ab) {
  const sets = liste.map((e) => new Map(e.monate));
  let monate = liste[0].monate.map((p) => p[0]).filter((m) => sets.every((s) => s.has(m)));
  if (ab) monate = monate.filter((m) => m >= ab);
  return { monate, kurse: sets.map((s) => monate.map((m) => s.get(m))) };
}
function korrelation(a, b) {
  const n = a.length;
  if (n < 12) return null;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb);
}
// Überschneidung nach Regionen und Firmengröße (Näherung): Summe der kleineren Anteile je Region und Größe
function ueberschneidung(a, b) {
  if (a.index === b.index) return 100;
  if (a.anlage !== "aktien" || b.anlage !== "aktien") return 0;
  const zellen = (e) => {
    const summe = Object.values(e.regionen).reduce((x, y) => x + y, 0) || 1, g = (e.groesse ?? 100) / 100, z = {};
    Object.entries(e.regionen).forEach(([r, w]) => { z[r + "|g"] = w / summe * 100 * g; z[r + "|k"] = w / summe * 100 * (1 - g); });
    return z;
  };
  const za = zellen(a), zb = zellen(b);
  return Object.keys({ ...za, ...zb }).reduce((s, k) => s + Math.min(za[k] || 0, zb[k] || 0), 0);
}

// ------------------------------------------------------------ Übersicht

const ETF_SPALTEN = [
  { key: "ter", label: "Kosten (TER)", get: (e) => e.ter, zeige: (e) => fmt(e.ter, 2) + " %", auf: true },
  { key: "r1", label: "1 Jahr", get: (e) => e.r1, zeige: (e) => pctZ(e.r1) },
  { key: "r5", label: "5 J. p. a.", get: (e) => e.r5, zeige: (e) => pctZ(e.r5) },
  { key: "r10", label: "10 J. p. a.", get: (e) => e.r10, zeige: (e) => pctZ(e.r10), handy: false },
  { key: "vola3", label: "Schwankung", get: (e) => e.vola3, zeige: (e) => pct1(e.vola3, 1, false), auf: true, handy: false },
  { key: "max_verlust", label: "Größter Verlust", get: (e) => e.max_verlust, zeige: (e) => pctZ(e.max_verlust, 0), handy: false },
  { key: "vom_hoch", label: "vom Hoch", get: (e) => e.vom_hoch, zeige: (e) => pctZ(e.vom_hoch), handy: false },
];
const etfState = { kat: null, sort: null }; // wird beim ersten Öffnen aus dem Browser-Speicher gelesen

function renderEtfListe() {
  if (!etfState.sort) { etfState.kat = store.get("etfKat", "Alle"); etfState.sort = store.get("etfSort", { key: "r5", auf: false }); }
  const watchEtfs = sichtbar().filter((w) => w.typ === "etf");
  const kats = ["Alle", ...new Set(ETF.etfs.map((e) => e.kategorie))];
  if (!kats.includes(etfState.kat)) etfState.kat = "Alle";
  $app.innerHTML = `
    <h1>ETFs</h1>
    <p class="muted prose">Bekannte ETFs im Überblick. Renditen inklusive Ausschüttungen und nach laufenden Kosten, berechnet aus den Kursen der Vergangenheit. Ein Klick auf eine Zeile öffnet Details.</p>
    <div class="toolbar">${kats.map((k) => `<button class="chip ${k === etfState.kat ? "on" : ""}" data-kat="${esc(k)}">${esc(k)}</button>`).join("")}</div>
    ${ETF.etfs.length ? `<div class="tbl-wrap"><table class="etf-tbl" id="etfTbl"></table></div>
      <p class="muted small">${term("ter", "TER")} = laufende Kosten pro Jahr. „p. a.“ = durchschnittlich pro Jahr. ${term("volatilitaet", "Schwankung")} = Volatilität der letzten 3 Jahre. Größter Verlust = tiefster Rückgang vom Hoch seit Datenbeginn.
        Kosten, Ertragsverwendung und Regionen sind von Hand gepflegt (Stand 2025, ohne Gewähr), bitte vor einem Kauf beim Anbieter prüfen.</p>` : keineEtfDaten()}
    ${watchEtfs.length ? `<h2>In deiner Watchlist</h2>
      <div class="tbl-wrap"><table class="etf-tbl"><thead><tr><th>ETF</th><th>Kurs</th><th>Heute</th><th>vom Hoch</th><th>Stufe</th><th>1 Jahr</th></tr></thead>
      <tbody>${watchEtfs.map((w) => `<tr data-w="${esc(w.symbol)}"><td><span class="name">${esc(w.name)}</span><div class="sym">${esc(w.symbol)}</div></td>
        <td>${fmt(w.kurs)} ${esc(w.waehrung || "")}</td><td class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct)}</td><td class="neg">${fmtPct(-w.rueckgang_ath)}</td>
        <td>${w.stufe ? tierBadge(w) : "–"}</td><td class="${cls(w.perf_1j)}">${fmtPct(w.perf_1j)}</td></tr>`).join("")}</tbody></table></div>
      <p class="muted small">Für ETFs in der Watchlist gelten deine Kaufstufen, gerechnet vom Allzeithoch.</p>` : ""}
    <div class="card" style="margin-top:14px">
      <h3>ETF zur Watchlist hinzufügen</h3>
      <div class="form">
        <label>Name, ISIN oder Ticker<input id="etfQ" placeholder="z. B. iShares Core MSCI World, EUNL.DE"></label>
        <button class="chip on" id="etfGo">Weiter zu GitHub →</button>
      </div>
      <p class="muted small" style="margin:10px 0 0">Es öffnet sich GitHub mit einer vorausgefüllten Anfrage. Nach ca. 3–5 Minuten steht der ETF in der Watchlist und bekommt Kaufstufen und Preisalarme.</p>
    </div>`;
  $app.querySelectorAll("[data-kat]").forEach((b) => b.addEventListener("click", () => { etfState.kat = b.dataset.kat; store.set("etfKat", etfState.kat); renderEtfListe(); }));
  $app.querySelectorAll("[data-w]").forEach((tr) => tr.addEventListener("click", () => { location.hash = "#/wert/" + encodeURIComponent(tr.dataset.w); }));
  document.getElementById("etfGo").addEventListener("click", () => {
    const v = document.getElementById("etfQ").value.trim();
    if (!v) return document.getElementById("etfQ").focus();
    window.open(issueUrl(`Watchlist: hinzufügen ${v}`, ["aktion: hinzufuegen", `suche: ${v}`, "kategorie: ETF", "typ: etf"]), "_blank", "noopener");
  });
  if (ETF.etfs.length) etfTabelle();
}

function etfTabelle() {
  const sp = ETF_SPALTEN.find((s) => s.key === etfState.sort.key) || ETF_SPALTEN[2];
  const rows = ETF.etfs.filter((e) => etfState.kat === "Alle" || e.kategorie === etfState.kat)
    .sort((a, b) => { const x = sp.get(a), y = sp.get(b); if (x == null) return 1; if (y == null) return -1; return etfState.sort.auf ? x - y : y - x; });
  const tbl = document.getElementById("etfTbl");
  tbl.innerHTML = `<thead><tr><th>ETF</th><th class="hide-m">Ertrag</th>${ETF_SPALTEN.map((s) => `<th data-sort="${s.key}" class="${s.handy === false ? "hide-m" : ""} ${s.key === sp.key ? "sorted" + (etfState.sort.auf ? " asc" : "") : ""}">${s.label}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((e) => `<tr data-s="${esc(e.symbol)}"><td><span class="name">${esc(e.name)}</span><div class="sym">${esc(e.index)} · ${esc(e.isin)}</div></td>
      <td class="hide-m small">${esc(e.ertrag)}</td>${ETF_SPALTEN.map((s) => `<td class="${s.handy === false ? "hide-m" : ""}">${s.get(e) == null ? "–" : s.zeige(e)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  tbl.querySelectorAll("[data-sort]").forEach((th) => th.addEventListener("click", () => {
    const s = ETF_SPALTEN.find((x) => x.key === th.dataset.sort);
    etfState.sort = etfState.sort.key === s.key ? { key: s.key, auf: !etfState.sort.auf } : { key: s.key, auf: !!s.auf };
    store.set("etfSort", etfState.sort);
    etfTabelle();
  }));
  tbl.querySelectorAll("tbody tr").forEach((tr) => tr.addEventListener("click", () => { location.hash = "#/etf/x/" + encodeURIComponent(tr.dataset.s); }));
}

// ------------------------------------------------------------ Detailseite

function renderEtfDetail(sym) {
  const e = etfNach(sym);
  if (!e) { $app.innerHTML = `<h1>ETF nicht gefunden</h1><p><a href="#/etf">Zur Übersicht</a></p>`; return; }
  const inWatch = OV.werte.find((w) => w.symbol === sym);
  const jahre = Object.entries(e.jahre || {});
  const regionen = Object.entries(e.regionen || {}).sort((a, b) => b[1] - a[1]);
  $app.innerHTML = `
    <h1>${esc(e.name)}</h1>
    <p class="muted">${esc(e.index)} · ${esc(e.isin)} · ${esc(e.symbol)}</p>
    <div class="grid kv">
      ${kv("Kurs", fmt(e.kurs) + " EUR", "")}
      ${kv(term("ter", "Kosten (TER)"), fmt(e.ter, 2) + " % pro Jahr")}
      ${kv("Ertrag", esc(e.ertrag))}
      ${kv("Nachbildung", esc(e.replikation))}
    </div>
    <div class="grid kv" style="margin-top:12px">
      ${kv("1 Jahr", pctZ(e.r1))}${kv("5 Jahre p. a.", pctZ(e.r5))}${kv("10 Jahre p. a.", pctZ(e.r10))}${kv("seit " + date(e.start).slice(-4) + " p. a.", pctZ(e.r_start))}
      ${kv(term("volatilitaet", "Schwankung (3 J.)"), pct1(e.vola3, 1, false))}
      ${kv("Größter Verlust", pctZ(e.max_verlust, 0) + `<div class="small muted">${date(e.max_verlust_von)} bis ${date(e.max_verlust_bis)}${e.erholt ? `, wieder erreicht ${date(e.erholt)}` : ", noch nicht wieder erreicht"}</div>`)}
      ${kv("Abstand zum Hoch", pctZ(e.vom_hoch))}${kv("seit Januar", pctZ(e.ytd))}
    </div>
    ${e.notiz ? `<div class="note small" style="margin-top:12px">${esc(e.notiz)}</div>` : ""}
    <h2>Kursverlauf inklusive Ausschüttungen</h2>
    <div class="card chart-box"><canvas id="eKurs"></canvas></div>
    ${jahre.length ? `<h2>Kalenderjahre</h2><div class="card r-chart"><canvas id="eJahre"></canvas></div>` : ""}
    ${regionen.length ? `<h2>Regionen (ungefähr)</h2><div class="card">${regionen.map(([r, w]) => `<div class="region-zeile"><span>${esc(r)}</span><i class="meter"><b style="width:${w}%"></b></i><span>${fmt(w, 0)} %</span></div>`).join("")}
      ${e.groesse != null && e.groesse < 100 ? `<p class="muted small">Davon etwa ${100 - e.groesse} % kleine Unternehmen (Small Caps).</p>` : ""}</div>` : ""}
    <div class="toolbar" style="margin-top:16px">
      <a class="chip" href="#/etf/vergleich/${encodeURIComponent(sym)}">Vergleichen</a>
      <a class="chip" href="#/etf/sparplan" id="eSpar">Sparplan rechnen</a>
      ${inWatch ? `<a class="chip" href="#/wert/${encodeURIComponent(sym)}">In der Watchlist: Kaufstufen ansehen</a>` : `<a class="chip" target="_blank" rel="noopener" href="${issueUrl(`Watchlist: hinzufügen ${sym}`, ["aktion: hinzufuegen", `symbol: ${sym}`, `name: ${e.name}`, "kategorie: ETF", "typ: etf"])}">Zur Watchlist hinzufügen</a>`}
    </div>
    <p class="muted small">Daten ab ${date(e.start)}. Quelle: Yahoo Finance (Kurse inklusive Ausschüttungen${e.inkl_ausschuettung ? "" : ", hier nur Kurse ohne Ausschüttungen verfügbar"}). Vergangene Renditen sagen nichts über künftige.</p>`;
  document.getElementById("eSpar").addEventListener("click", () => store.set("etfSpar", { ...(store.get("etfSpar", {}) || {}), a: sym }));
  chartDefaults();
  const accent = css("--accent");
  charts.push(new Chart(document.getElementById("eKurs"), {
    type: "line",
    data: { labels: e.monate.map((p) => p[0]), datasets: [{ label: "Kurs", data: e.monate.map((p) => p[1]), borderColor: accent, backgroundColor: accent + "14", fill: true, borderWidth: 1.8, pointRadius: 0, tension: 0.1 }] },
    options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: (it) => monatName(it[0].label), label: (it) => fmt(it.parsed.y) + " EUR" } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, callback(v) { return this.getLabelForValue(v).slice(0, 4); } } } } },
  }));
  if (jahre.length) charts.push(new Chart(document.getElementById("eJahre"), {
    type: "bar",
    data: { labels: jahre.map(([j]) => j), datasets: [{ label: "Rendite", data: jahre.map(([, v]) => v * 100), backgroundColor: jahre.map(([, v]) => (v >= 0 ? css("--pos") : css("--neg")) + "cc"), borderRadius: 3 }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => fmtPct(it.parsed.y) } } },
      scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => v + " %" } } } },
  }));
}
const monatName = (ym) => { const [y, m] = ym.split("-"); return new Date(+y, +m - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" }); };

// ------------------------------------------------------------ Vergleich

const VERGLEICH_FARBEN = ["--accent", "--bar", "--pos", "--neg"];
const ZEITRAEUME = [["3", "3 Jahre"], ["5", "5 Jahre"], ["10", "10 Jahre"], ["max", "Max. gemeinsam"]];

function renderEtfVergleich(syms) {
  if (!ETF.etfs.length) { $app.innerHTML = `<h1>ETFs vergleichen</h1>${keineEtfDaten()}`; return; }
  if (!syms.length) syms = store.get("etfVergleich", ["EUNL.DE", "VWCE.DE"]);
  syms = syms.filter((s) => etfNach(s)).slice(0, 4);
  store.set("etfVergleich", syms);
  const zeit = store.get("etfZeit", "5");
  $app.innerHTML = `
    <h1>ETFs vergleichen</h1>
    <p class="muted prose">Bis zu vier ETFs nebeneinander. Die Kurve zeigt, was aus 100 € am Anfang des Zeitraums geworden wäre, inklusive Ausschüttungen und nach Kosten.</p>
    <div class="vergleich-etfs">${[0, 1, 2, 3].map((i) => `<select data-i="${i}" aria-label="ETF ${i + 1}">${etfOptionen(syms[i])}</select>`).join("")}</div>
    <div class="toolbar">${ZEITRAEUME.map(([z, l]) => `<button class="chip ${z === zeit ? "on" : ""}" data-z="${z}">${l}</button>`).join("")}</div>
    <div id="vgInhalt"></div>`;
  $app.querySelectorAll("select[data-i]").forEach((s) => s.addEventListener("change", () => {
    const neu = [...$app.querySelectorAll("select[data-i]")].map((x) => x.value).filter(Boolean);
    location.hash = "#/etf/vergleich/" + neu.map(encodeURIComponent).join("/");
  }));
  $app.querySelectorAll("[data-z]").forEach((b) => b.addEventListener("click", () => { store.set("etfZeit", b.dataset.z); renderEtfVergleich(syms); }));
  const liste = syms.map(etfNach);
  const box = document.getElementById("vgInhalt");
  if (liste.length < 2) { box.innerHTML = `<p class="muted">Wähle mindestens zwei ETFs aus.</p>`; return; }
  const alle = gemeinsameMonate(liste);
  const ab = zeit === "max" ? null : (() => { const d = new Date(); d.setFullYear(d.getFullYear() - +zeit); return d.toISOString().slice(0, 7); })();
  const { monate, kurse } = gemeinsameMonate(liste, ab);
  const kurz = ab && alle.monate[0] > ab;
  const kz = kurse.map((k) => pfadKennzahlen(k));
  const zeile = (label, f) => `<tr><td>${label}</td>${liste.map((e, i) => `<td>${f(e, i)}</td>`).join("")}</tr>`;
  const jahre = [...new Set(liste.flatMap((e) => Object.keys(e.jahre || {})))].sort().reverse().slice(0, 12);
  box.innerHTML = `
    ${kurz ? `<p class="note small">Gemeinsame Daten gibt es erst ab ${monatName(monate[0])}, der Zeitraum ist deshalb kürzer.</p>` : ""}
    <div class="card chart-box"><canvas id="vgChart"></canvas></div>
    <h2>Kennzahlen</h2>
    <div class="tbl-wrap"><table class="vg-tbl"><thead><tr><th></th>${liste.map((e, i) => `<th><span class="stufen-punkt" style="background:${css(VERGLEICH_FARBEN[i])}"></span>${esc(e.name)}</th>`).join("")}</tr></thead><tbody>
      ${zeile("Index", (e) => esc(e.index))}
      ${zeile("Kosten (TER)", (e) => fmt(e.ter, 2) + " %")}
      ${zeile("Ertrag", (e) => esc(e.ertrag))}
      ${zeile(`Im Zeitraum gesamt`, (e, i) => (kz[i] ? pctZ(kz[i].gesamt, 0) : "–"))}
      ${zeile(`Im Zeitraum p. a.`, (e, i) => (kz[i] ? pctZ(kz[i].cagr) : "–"))}
      ${zeile("Schwankung im Zeitraum", (e, i) => (kz[i] ? pct1(kz[i].vola, 1, false) : "–"))}
      ${zeile("Größter Verlust im Zeitraum", (e, i) => (kz[i] ? pctZ(kz[i].maxdd, 0) : "–"))}
      ${zeile("1 Jahr", (e) => pctZ(e.r1))}
      ${zeile("10 Jahre p. a.", (e) => pctZ(e.r10))}
      ${zeile("Daten seit", (e) => date(e.start))}
    </tbody></table></div>
    <p class="muted small">Kennzahlen im Zeitraum aus Monatskursen. Die Überschneidung zweier ETFs zeigt <a href="#/etf/mix">Überschneidung & Mix</a>.</p>
    <h2>Kalenderjahre</h2>
    <div class="tbl-wrap"><table class="vg-tbl"><thead><tr><th>Jahr</th>${liste.map((e) => `<th>${esc(e.name)}</th>`).join("")}</tr></thead>
      <tbody>${jahre.map((j) => `<tr><td>${j}</td>${liste.map((e) => `<td>${(e.jahre || {})[j] == null ? "–" : pctZ(e.jahre[j])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  chartDefaults();
  charts.push(new Chart(document.getElementById("vgChart"), {
    type: "line",
    data: { labels: monate, datasets: liste.map((e, i) => ({ label: e.name, data: kurse[i].map((v) => (v / kurse[i][0]) * 100), borderColor: css(VERGLEICH_FARBEN[i]), borderWidth: 1.8, pointRadius: 0, tension: 0.1 })) },
    options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, boxHeight: 2 } }, tooltip: { callbacks: { title: (it) => monatName(it[0].label), label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y, 0)} €` } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, callback(v) { const l = this.getLabelForValue(v); return monate.length > 48 ? l.slice(0, 4) : l.slice(5, 7) + "/" + l.slice(2, 4); } } } } },
  }));
}

// ------------------------------------------------------------ Sparplan mit echten Kursen

function sparplanRechnen(e, { rate, einmal, ab, gebuehr }) {
  const m = e.monate.filter((p) => p[0] >= ab);
  let stueck = 0, ein = 0;
  const verlauf = [], flows = [];
  m.forEach((p, i) => {
    const betrag = rate + (i === 0 ? einmal : 0);
    // Kauf zum Monatsschlusskurs, die Gebühr geht von der Sparrate ab
    const anlage = Math.max(0, betrag - gebuehr);
    stueck += anlage / p[1];
    ein += betrag;
    flows.push(betrag);
    verlauf.push({ m: p[0], ein, wert: stueck * p[1] });
  });
  if (!verlauf.length) return null;
  const end = verlauf[verlauf.length - 1].wert;
  // Rendite pro Jahr unter Berücksichtigung der Einzahlungszeitpunkte (interner Zinsfuß), per Intervallhalbierung
  const n = flows.length;
  const fv = (r) => flows.reduce((s, f, i) => s + f * Math.pow(1 + r, n - 1 - i), 0);
  let lo = -0.2, hi = 0.2;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (fv(mid) > end) hi = mid; else lo = mid; }
  const irr = Math.pow(1 + (lo + hi) / 2, 12) - 1;
  const tiefster = verlauf.reduce((a, b) => (b.wert - b.ein < a.wert - a.ein ? b : a));
  return { verlauf, ein, end, irr, tiefster };
}

function renderEtfSparplan() {
  sparChart = null; // alte Diagramme hat route() beim Seitenwechsel schon entfernt
  if (!ETF.etfs.length) { $app.innerHTML = `<h1>Sparplan mit echten Kursen</h1>${keineEtfDaten()}`; return; }
  const s = { a: "EUNL.DE", b: "", rate: "200", einmal: "0", ab: "2015-01", gebuehr: "0", ...(store.get("etfSpar", {}) || {}) };
  const ersterMonat = ETF.etfs.reduce((a, e) => (e.monate[0][0] < a ? e.monate[0][0] : a), "9999");
  const heute = ETF.etfs[0].monate[ETF.etfs[0].monate.length - 1][0];
  $app.innerHTML = `
    <h1>Sparplan mit echten Kursen</h1>
    <p class="muted prose">Was wäre aus einem monatlichen Sparplan geworden, wenn du ab einem bestimmten Monat jeden Monat gekauft hättest? Gerechnet mit den echten Kursen inklusive Ausschüttungen.</p>
    <div class="rechner">
      <form class="card r-form" id="spForm" onsubmit="return false">
        <label>ETF<select data-sp="a">${etfOptionen(s.a, false)}</select></label>
        <label>Zum Vergleich (optional)<select data-sp="b">${etfOptionen(s.b)}</select></label>
        <label>Monatliche Sparrate<span class="r-eingabe"><input type="text" inputmode="decimal" data-sp="rate" value="${esc(s.rate)}"><span class="r-einheit">€</span></span></label>
        <label>Einmalbetrag zu Beginn<span class="r-eingabe"><input type="text" inputmode="decimal" data-sp="einmal" value="${esc(s.einmal)}"><span class="r-einheit">€</span></span></label>
        <label>Start<input type="month" data-sp="ab" value="${esc(s.ab)}" min="${ersterMonat}" max="${heute}"></label>
        <label>Gebühr pro Ausführung<span class="r-eingabe"><input type="text" inputmode="decimal" data-sp="gebuehr" value="${esc(s.gebuehr)}"><span class="r-einheit">€</span></span>
          <span class="r-hilfe">Bei vielen Neobrokern 0 €, bei Filialbanken oft 1–2 % oder ein fester Betrag</span></label>
        <div class="toolbar" style="margin:0">${[["Seit 2010", "2010-01"], ["Vor der Corona-Krise", "2020-01"], ["Vor dem Zinsanstieg", "2022-01"]].map(([l, m]) => `<button type="button" class="chip" data-ab="${m}">${l}</button>`).join("")}</div>
      </form>
      <div class="r-ergebnis" id="spErgebnis"></div>
    </div>
    <p class="muted small r-hinweis">Vereinfachungen: Kauf jeweils zum Monatsschlusskurs, Ausschüttungen sofort wieder angelegt, ohne Steuern. Die laufenden Kosten stecken schon im Kurs. Liegt der Start vor dem Börsenstart eines ETFs, beginnt der Sparplan mit dessen erstem Monat. Vergangene Renditen sagen nichts über künftige.</p>`;
  const form = document.getElementById("spForm");
  const lesen = () => { const g = {}; form.querySelectorAll("[data-sp]").forEach((x) => { g[x.dataset.sp] = x.value; }); return g; };
  form.addEventListener("input", () => { store.set("etfSpar", lesen()); sparplanAusgabe(lesen()); });
  form.addEventListener("change", () => { store.set("etfSpar", lesen()); sparplanAusgabe(lesen()); });
  form.querySelectorAll("[data-ab]").forEach((b) => b.addEventListener("click", () => { form.querySelector("[data-sp=ab]").value = b.dataset.ab; form.dispatchEvent(new Event("change")); }));
  sparplanAusgabe(lesen());
}

let sparChart = null;
function sparplanAusgabe(g) {
  const box = document.getElementById("spErgebnis");
  if (sparChart) { sparChart.destroy(); charts = charts.filter((c) => c !== sparChart); sparChart = null; }
  const rate = zahlDe(g.rate), einmal = zahlDe(g.einmal) ?? 0, gebuehr = zahlDe(g.gebuehr) ?? 0;
  if (rate == null || rate < 0 || !/^\d{4}-\d{2}$/.test(g.ab || "")) { box.innerHTML = `<div class="card muted">Bitte Sparrate und Startmonat eintragen.</div>`; return; }
  const liste = [g.a, g.b].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).map(etfNach).filter(Boolean);
  // Beim Vergleich beide ab demselben Monat, sonst wären die Ergebnisse nicht vergleichbar
  const start = liste.reduce((a, e) => (e.monate[0][0] > a ? e.monate[0][0] : a), g.ab);
  const erg = liste.map((e) => sparplanRechnen(e, { rate, einmal, ab: start, gebuehr }));
  if (!erg[0]) { box.innerHTML = `<div class="card muted">Für diesen Zeitraum gibt es keine Kurse.</div>`; return; }
  const r = erg[0];
  const kachel = (k, v, s, c = "") => `<div class="card"><div class="k">${k}</div><div class="v ${c}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  box.innerHTML = `
    ${start > g.ab ? `<p class="note small">Gemeinsame Kurse gibt es erst ab ${monatName(start)}, der Sparplan startet deshalb dort.</p>` : ""}
    <div class="grid r-kacheln">
      ${kachel("Wert heute", eurKurz(r.end), esc(liste[0].name))}
      ${kachel("Eingezahlt", eurKurz(r.ein), `${r.verlauf.length} Monate`)}
      ${kachel("Gewinn", eurKurz(r.end - r.ein), fmtPct((r.end / r.ein - 1) * 100, 0), cls(r.end - r.ein))}
      ${kachel("Rendite pro Jahr", fmtPct(r.irr * 100, 1), "berücksichtigt, wann eingezahlt wurde", cls(r.irr))}
      ${kachel("Schlechtester Zwischenstand", eurKurz(r.tiefster.wert - r.tiefster.ein), monatName(r.tiefster.m), r.tiefster.wert < r.tiefster.ein ? "neg" : "")}
      ${erg[1] ? kachel("Zum Vergleich: " + esc(liste[1].name), eurKurz(erg[1].end), `Rendite ${fmtPct(erg[1].irr * 100, 1)} pro Jahr`) : ""}
    </div>
    <div class="card r-chart"><canvas id="spChart"></canvas></div>`;
  chartDefaults();
  const ds = [{ label: "Eingezahlt", data: r.verlauf.map((p) => p.ein), borderColor: css("--muted"), borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 },
    ...erg.map((x, i) => ({ label: liste[i].name, data: x.verlauf.map((p) => p.wert), borderColor: css(VERGLEICH_FARBEN[i]), backgroundColor: css(VERGLEICH_FARBEN[i]) + "14", fill: i === 0, borderWidth: 2, pointRadius: 0, tension: 0.1 }))];
  sparChart = new Chart(document.getElementById("spChart"), {
    type: "line",
    data: { labels: r.verlauf.map((p) => p.m), datasets: ds },
    options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, boxHeight: 2 } }, markierung: { art: "eur" }, tooltip: { callbacks: { title: (it) => monatName(it[0].label), label: (it) => `${it.dataset.label}: ${eur(it.parsed.y)}` } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, callback(v) { return this.getLabelForValue(v).slice(0, 4); } } },
        y: { beginAtZero: true, ticks: { callback: (v) => (v >= 1e6 ? fmt(v / 1e6, 1) + " Mio." : v >= 1e4 ? fmt(v / 1e3, 0) + " Tsd." : fmt(v, 0)) } } } },
  });
  charts.push(sparChart);
}

// ------------------------------------------------------------ Überschneidung & Mix

function renderEtfMix() {
  mixCharts = [];
  if (!ETF.etfs.length) { $app.innerHTML = `<h1>Überschneidung & Mix</h1>${keineEtfDaten()}`; return; }
  const s = { a: "EUNL.DE", b: "IS3N.DE", w: 70, ...(store.get("etfMix", {}) || {}) };
  $app.innerHTML = `
    <h1>Überschneidung & Mix</h1>
    <p class="muted prose">Wie ähnlich sind zwei ETFs, und wie hätte sich eine Mischung entwickelt? Zum Beispiel der bekannte Mix 70 % Welt und 30 % Schwellenländer.</p>
    <div class="card mix-wahl">
      <label>ETF 1<select id="mA">${etfOptionen(s.a, false)}</select></label>
      <label>ETF 2<select id="mB">${etfOptionen(s.b, false)}</select></label>
      <label class="mix-regler">Aufteilung: <strong id="mW">${s.w} % / ${100 - s.w} %</strong><input type="range" id="mR" min="0" max="100" step="5" value="${s.w}"></label>
    </div>
    <div id="mixInhalt"></div>`;
  const neu = () => {
    const g = { a: document.getElementById("mA").value, b: document.getElementById("mB").value, w: +document.getElementById("mR").value };
    document.getElementById("mW").textContent = `${g.w} % / ${100 - g.w} %`;
    store.set("etfMix", g);
    mixAusgabe(g);
  };
  ["mA", "mB", "mR"].forEach((id) => document.getElementById(id).addEventListener("input", neu));
  mixAusgabe(s);
}

let mixCharts = [];
function mixAusgabe(g) {
  mixCharts.forEach((c) => { c.destroy(); charts = charts.filter((x) => x !== c); });
  mixCharts = [];
  const a = etfNach(g.a), b = etfNach(g.b), w = g.w / 100;
  const box = document.getElementById("mixInhalt");
  if (!a || !b) return;
  if (a === b) { box.innerHTML = `<p class="muted">Wähle zwei verschiedene ETFs.</p>`; return; }
  const ue = ueberschneidung(a, b);
  const { monate, kurse } = gemeinsameMonate([a, b]);
  const ra = kurse[0].slice(1).map((v, i) => v / kurse[0][i] - 1), rb = kurse[1].slice(1).map((v, i) => v / kurse[1][i] - 1);
  const letzte = 60;
  const korr = korrelation(ra.slice(-letzte), rb.slice(-letzte));
  // Mischung, jeden Monat auf die Zielaufteilung zurückgesetzt
  const mix = [100];
  ra.forEach((x, i) => mix.push(mix[i] * (1 + w * x + (1 - w) * rb[i])));
  const norm = (k) => k.map((v) => (v / k[0]) * 100);
  const kzA = pfadKennzahlen(kurse[0]), kzB = pfadKennzahlen(kurse[1]), kzM = pfadKennzahlen(mix);
  const regionen = {};
  [[a, w], [b, 1 - w]].forEach(([e, f]) => {
    const summe = Object.values(e.regionen).reduce((x, y) => x + y, 0);
    if (!summe) regionen[e.kategorie] = (regionen[e.kategorie] || 0) + f * 100;
    else Object.entries(e.regionen).forEach(([r, x]) => { const k = e.anlage === "aktien" ? r : `${e.kategorie} ${r}`; regionen[k] = (regionen[k] || 0) + (x / summe) * f * 100; });
  });
  const regionListe = Object.entries(regionen).sort((x, y) => y[1] - x[1]);
  const auswahl = a.auswahl || b.auswahl;
  const ueText = ue >= 80 ? "sehr ähnlich, ein zweiter ETF bringt kaum Streuung" : ue >= 50 ? "deutliche Überschneidung" : ue >= 20 ? "teilweise Überschneidung" : "kaum Überschneidung, die ETFs ergänzen sich";
  const zeile = (l, f) => `<tr><td>${l}</td><td>${f(kzA)}</td><td>${f(kzB)}</td><td><strong>${f(kzM)}</strong></td></tr>`;
  box.innerHTML = `
    <div class="grid r-kacheln">
      <div class="card"><div class="k">Überschneidung (Näherung)</div><div class="v">${fmt(ue, 0)} %</div><div class="s">${ueText}</div></div>
      <div class="card"><div class="k">${term("korrelation", "Gleichlauf (Korrelation)")}</div><div class="v">${korr == null ? "–" : fmt(korr, 2)}</div><div class="s">Monatsrenditen der letzten ${Math.min(letzte, ra.length)} Monate. 1 = laufen völlig gleich</div></div>
      <div class="card"><div class="k">Kosten des Mix</div><div class="v">${fmt(w * a.ter + (1 - w) * b.ter, 2)} %</div><div class="s">gewichtete TER pro Jahr</div></div>
      <div class="card"><div class="k">Mix seit ${monatName(monate[0])}</div><div class="v ${cls(kzM && kzM.cagr)}">${kzM ? pct1(kzM.cagr) : "–"}</div><div class="s">pro Jahr</div></div>
    </div>
    ${auswahl && ue > 0 ? `<p class="note small">Mindestens einer der beiden ETFs enthält nur ausgewählte Aktien (z. B. Dividenden- oder Technologiewerte). Die Überschneidung nach Regionen ist dann eine obere Grenze, bei den einzelnen Aktien ist sie geringer. Der Gleichlauf zeigt, wie ähnlich sie sich tatsächlich bewegt haben.</p>` : ""}
    <h2>Regionen im Mix (ungefähr)</h2>
    <div class="card">${regionListe.map(([r, x]) => `<div class="region-zeile"><span>${esc(r)}</span><i class="meter"><b style="width:${x}%"></b></i><span>${fmt(x, 0)} %</span></div>`).join("")}</div>
    <h2>Entwicklung von 100 €</h2>
    <div class="card chart-box"><canvas id="mixChart"></canvas></div>
    <div class="tbl-wrap" style="margin-top:12px"><table class="vg-tbl"><thead><tr><th>seit ${monatName(monate[0])}</th><th>${esc(a.name)}</th><th>${esc(b.name)}</th><th>Mix ${g.w}/${100 - g.w}</th></tr></thead><tbody>
      ${zeile("Rendite pro Jahr", (k) => (k ? pctZ(k.cagr) : "–"))}
      ${zeile("Schwankung", (k) => (k ? pct1(k.vola, 1, false) : "–"))}
      ${zeile("Größter Verlust", (k) => (k ? pctZ(k.maxdd, 0) : "–"))}
    </tbody></table></div>
    <details class="card r-erklaerung"><summary><strong>So wird gerechnet</strong></summary><div class="prose small">
      <p><strong>Überschneidung:</strong> Für jeden ETF sind die ungefähren Anteile nach Regionen und nach Firmengröße hinterlegt. Die Überschneidung ist die Summe der jeweils kleineren Anteile. Beispiel: MSCI World und MSCI ACWI überschneiden sich zu etwa 89 %, weil der ACWI zusätzlich rund 11 % Schwellenländer enthält. Bei breiten Indizes passt das gut zu den tatsächlichen Einzelwerten, es bleibt aber eine Näherung.</p>
      <p><strong>Gleichlauf:</strong> Korrelation der Monatsrenditen. Werte nahe 1 heißen, dass beide fast immer gleichzeitig steigen und fallen. Je niedriger, desto mehr glättet eine Mischung die Schwankungen.</p>
      <p><strong>Mix:</strong> Jeden Monat wird auf die gewählte Aufteilung zurückgesetzt (Rebalancing). In der Praxis macht man das seltener, etwa einmal im Jahr. Kennzahlen aus Monatskursen, ohne Steuern und Transaktionskosten.</p>
    </div></details>`;
  chartDefaults();
  const c = new Chart(document.getElementById("mixChart"), {
    type: "line",
    data: { labels: monate, datasets: [
      { label: a.name, data: norm(kurse[0]), borderColor: css("--accent"), borderWidth: 1.4, pointRadius: 0 },
      { label: b.name, data: norm(kurse[1]), borderColor: css("--bar"), borderWidth: 1.4, pointRadius: 0 },
      { label: `Mix ${g.w}/${100 - g.w}`, data: mix, borderColor: css("--text"), borderWidth: 2.2, pointRadius: 0 },
    ] },
    options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, boxHeight: 2 } }, tooltip: { callbacks: { title: (it) => monatName(it[0].label), label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y, 0)} €` } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8, callback(v) { return this.getLabelForValue(v).slice(0, 4); } } } } },
  });
  mixCharts.push(c); charts.push(c);
}
