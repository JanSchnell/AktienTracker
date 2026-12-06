"use strict";

// ------------------------------------------------------------ Hilfsfunktionen

const $app = document.getElementById("app");
const nf = (d) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmt = (v, d = 2) => (v == null || isNaN(v) ? "–" : nf(d).format(v));
const fmtPct = (v, d = 1, sign = true) =>
  v == null || isNaN(v) ? "–" : (sign && v > 0 ? "+" : "") + nf(d).format(Math.abs(v) < 0.5 * 10 ** -d ? 0 : v) + " %";
const fmtRatio = (v, d = 1) => (v == null ? "–" : fmtPct(v * 100, d, false));
const cls = (v) => (v == null ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safe = (s) => s.replace(/[^A-Za-z0-9_-]/g, "_");
const big = (v) => {
  if (v == null) return "–";
  const a = Math.abs(v);
  if (a >= 1e12) return fmt(v / 1e12, 2) + " Bio.";
  if (a >= 1e9) return fmt(v / 1e9, 2) + " Mrd.";
  if (a >= 1e6) return fmt(v / 1e6, 1) + " Mio.";
  return fmt(v, 0);
};
const date = (s) => (s ? new Date(s).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–");
const daysUntil = (s) => (s ? Math.ceil((new Date(s) - new Date()) / 864e5) : null);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const EMPFEHLUNG = { strong_buy: "Starker Kauf", buy: "Kaufen", hold: "Halten", underperform: "Untergewichten", sell: "Verkaufen", none: "–" };

let OV = null;   // overview.json
let INV = null;  // investoren.json
let ENT = null;  // entdecken.json
let charts = [];

async function getJSON(url) {
  const r = await fetch(url + "?t=" + Date.now());
  if (!r.ok) throw new Error(url + ": " + r.status);
  return r.json();
}

// Beträge je Stufe: eigene Eingabe auf diesem Gerät, sonst Vorgabe aus config/rules.json
function betraege() {
  const r = OV.regeln, eigene = store.get("betraege", {}) || {};
  const liste = (typ) => r.stufen.map((s, i) => { const v = (eigene[typ] || [])[i]; return v != null ? v : r.grundbetrag[typ] * s.faktor; });
  return { etf: liste("etf"), aktie: liste("aktie") };
}
const budget = () => { const v = store.get("budget", null); return typeof v === "number" && v > 0 ? v : null; };
const betragFuer = (w) => (w.stufe ? betraege()[w.typ === "etf" ? "etf" : "aktie"][w.stufe - 1] : 0);
function applyBetraege() { OV.werte.forEach((w) => { w.zusatzkauf = betragFuer(w); }); }

// ETFs: Stufen vom Allzeithoch, Aktien vom 52-Wochen-Hoch
const basisName = (w) => (w.stufe_basis === "ath" ? "Allzeithoch" : "52-Wochen-Hoch");
const basisKurz = (w) => (w.stufe_basis === "ath" ? "ATH" : "52W");
const basisKurs = (w) => (w.stufe_rueckgang != null && w.stufe_rueckgang < 100 ? w.kurs / (1 - w.stufe_rueckgang / 100) : w.stufe_basis === "ath" ? w.ath : w.hoch52);
const rutschTage = () => (OV.regeln.kursrutsch || {}).handelstage || 10;

function tierBadge(w) {
  if (w.stufe_gesperrt) return `<span class="tier tier-0" title="Rückgang reicht für eine Stufe (−${fmt(w.stufe_rueckgang, 0)} % vom 52-Wochen-Hoch), aber die Ampel ist rot: schwache Geschäftszahlen">Ampel rot</span>`;
  if (!w.stufe) return `<span class="tier tier-0">–</span>`;
  const s = OV.regeln.stufen[w.stufe - 1];
  return `<span class="tier tier-${w.stufe}" title="ab −${s.ab_prozent} % unter ${basisName(w)}">${esc(s.name)}</span>`;
}

function rutschBadge(w) {
  if (!w.kursrutsch) return "";
  return `<span class="badge sell" title="Kurs ${fmt(w.rueckgang_kurz, 1)} % unter dem höchsten Schlusskurs der letzten ${rutschTage()} Handelstage (${date(w.kurz_hoch_datum)}). Für diesen Wert ungewöhnlich: Hinweis ab ${fmt(w.rutsch_grenze, 0)} %. Ursache prüfen, kein Kaufsignal.">▼ ${fmt(w.rueckgang_kurz, 0)} %</span>`;
}

function destroyCharts() { charts.forEach((c) => c.destroy()); charts = []; }

function heatBadge(w) {
  if (!w.heiss) return "";
  const grund = `${fmtPct(w.abstand_sma200, 0)} zur 200-Tage-Linie (für diesen Wert ungewöhnlich ab +${fmt(w.ueberkauft_grenze, 0)} %), RSI ${fmt(w.rsi, 0)}`;
  return w.heiss === 2
    ? `<span class="badge hot2" title="Stark überkauft: ${grund}">▲ stark überkauft</span>`
    : `<span class="badge hot" title="Überkauft: ${grund}">▲ überkauft</span>`;
}

const urteilFarbe = (n) => (n >= 70 ? "gruen" : n >= 50 ? "gelb" : "rot");
const SCORE_BEREICH = { gruen: "ab 70 Punkten", gelb: "50 bis 69 Punkte", rot: "unter 50 Punkten" };
function urteilBadge(n, gross = false) {
  if (n == null) return "–";
  return `<span class="urteil u-${urteilFarbe(n)}${gross ? " gross" : ""}" title="Daten-Score ${n} von 100">${n}</span>`;
}

const repo = () => OV.repo || "JanSchnell/AktienTracker";
function issueUrl(title, lines) {
  return `https://github.com/${repo()}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(lines.join("\n"))}`;
}

// ------------------------------------------------------------ Begriffe antippen

const term = (id, label) => `<button type="button" class="term" data-term="${id}">${label}</button>`;
const LEX_INDEX = {};
LEXIKON.forEach((g) => g.eintraege.forEach((e) => { LEX_INDEX[e.id] = e; }));

function showTerm(btn) {
  const e = LEX_INDEX[btn.dataset.term];
  if (!e) return;
  let pop = document.getElementById("pop");
  if (!pop) { pop = document.createElement("div"); pop.id = "pop"; pop.className = "pop"; document.body.appendChild(pop); }
  pop.innerHTML = `<strong>${esc(e.name)}</strong><p>${esc(e.kurz)}</p>${e.faust ? `<p class="muted">Faustregel: ${esc(e.faust)}</p>` : ""}
    <a href="#/lexikon/${e.id}">Im Lexikon lesen →</a>`;
  pop.hidden = false;
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(r.left + scrollX, scrollX + innerWidth - w - 8)) + "px";
  pop.style.top = (r.bottom + h + 12 > innerHeight ? r.top + scrollY - h - 6 : r.bottom + scrollY + 6) + "px";
}
const hideTerm = () => { const pop = document.getElementById("pop"); if (pop) pop.hidden = true; };
document.addEventListener("click", (ev) => {
  const btn = ev.target.closest && ev.target.closest(".term");
  if (btn) { ev.preventDefault(); ev.stopPropagation(); showTerm(btn); return; }
  if (!ev.target.closest || !ev.target.closest("#pop") || ev.target.closest("a")) hideTerm();
}, true);

// ------------------------------------------------------------ Entfernen und Ausblenden

const versteckt = () => store.get("versteckt", []);
const sichtbar = () => OV.werte.filter((w) => !versteckt().includes(w.symbol));

function removeDialog(sym, name, nachher) {
  const dlg = document.createElement("dialog");
  dlg.className = "dlg";
  dlg.innerHTML = `<h3>${esc(name)} entfernen</h3>
    <p class="small"><strong>Ausblenden</strong> wirkt sofort, aber nur auf diesem Gerät und lässt sich jederzeit rückgängig machen.</p>
    <p class="small"><strong>Dauerhaft entfernen</strong> löscht den Wert für alle Geräte und stoppt seine Alarme. Dafür öffnet sich GitHub, dort nur noch auf „Create“ tippen.</p>
    <div class="dlg-actions">
      <button class="chip on" data-a="hide">Ausblenden</button>
      <a class="chip" data-a="perm" target="_blank" rel="noopener" href="${issueUrl(`Watchlist: entfernen ${sym}`, ["aktion: entfernen", `symbol: ${sym}`])}">Dauerhaft entfernen</a>
      <button class="chip" data-a="close">Abbrechen</button>
    </div>`;
  document.body.appendChild(dlg);
  const zu = () => { dlg.close(); dlg.remove(); };
  const ausblenden = () => { store.set("versteckt", [...new Set([...versteckt(), sym])]); zu(); nachher(); };
  dlg.addEventListener("click", (ev) => {
    const a = ev.target.dataset.a;
    if (a === "hide" || a === "perm") ausblenden();
    else if (a === "close" || ev.target === dlg) zu();
  });
  dlg.showModal();
}

// ------------------------------------------------------------ Übersicht

const state = {
  kat: store.get("kat", "Alle"),
  sort: store.get("sort", { key: "stufe_rueckgang", asc: false }),
  q: "",
  fokus: null,
  alleSpalten: store.get("alleSpalten", false),
  ansicht: store.get("wlAnsicht", "tabelle"),
};

const FOKUS = {
  stufe: { label: "In einer Kaufstufe", kurz: "In Kaufstufe", test: (w) => w.stufe > 0 },
  score: { label: "Daten-Score ab 70", kurz: "Score ab 70", test: (w) => !!w.screen && w.screen.score >= 70 },
  rutsch: { label: "Kursrutsch in den letzten Tagen", kurz: "Kursrutsch", test: (w) => !!w.kursrutsch },
  zahlen: { label: "Quartalszahlen in den nächsten 14 Tagen", kurz: "Zahlen in 14 Tagen", test: (w) => { const d = daysUntil(w.naechste_zahlen); return d != null && d >= 0 && d <= 14; } },
  heiss: { label: "Überkauft (200-Tage-Linie oder RSI)", kurz: "Überkauft", test: (w) => w.heiss > 0 },
  ath: { label: "Nahe Allzeithoch (unter 3 %)", kurz: "Nahe Allzeithoch", test: (w) => w.rueckgang_ath < 3 },
  insider: { label: "Insider-Käufe in den letzten 90 Tagen", kurz: "Insider-Käufe", test: (w) => w.insider_kaeufe_90t > 0 },
};

const COLS = [
  { key: "name", label: "Wert", get: (w) => w.name.toLowerCase() },
  { key: "kurs", label: "Kurs", get: (w) => w.kurs },
  { key: "tag_pct", label: "Heute", get: (w) => w.tag_pct },
  { key: "stufe_rueckgang", label: "Rückgang", get: (w) => w.stufe_rueckgang },
  { key: "rueckgang_kurz", label: "10 Tage", get: (w) => w.rueckgang_kurz, hide: true, extra: true },
  { key: "stufe", label: "Stufe", get: (w) => w.stufe },
  { key: "zusatzkauf", label: "Mein Betrag", get: (w) => w.zusatzkauf, hide: true },
  { key: "abstand_sma200", label: "vs. 200-Tage", get: (w) => w.abstand_sma200, hide: true, extra: true },
  { key: "perf_1j", label: "1 Jahr", get: (w) => w.perf_1j, hide: true },
  { key: "kgv_erwartet", label: "KGV erw.", get: (w) => w.kgv_erwartet, hide: true, extra: true },
  { key: "urteil", label: "Score", get: (w) => (w.screen ? w.screen.score : null), hide: true },
  { key: "naechste_zahlen", label: "Zahlen am", get: (w) => w.naechste_zahlen || "9999", hide: true },
];

// Sortierauswahl fürs Handy, dort gibt es keine Spaltenköpfe zum Antippen
const SORT_HANDY = [
  ["stufe_rueckgang", false, "Größter Rückgang"],
  ["stufe", false, "Höchste Stufe"],
  ["tag_pct", true, "Heute: größtes Minus"],
  ["tag_pct", false, "Heute: größtes Plus"],
  ["urteil", false, "Höchster Score"],
  ["naechste_zahlen", true, "Nächste Quartalszahlen"],
  ["name", true, "Name A–Z"],
];

// Hinweise: am Computer offen, auf dem Handy zugeklappt
const hinweisBox = (titel, text) => `<details class="note small" ${matchMedia("(max-width: 760px)").matches ? "" : "open"}><summary>${titel}</summary><div>${text}</div></details>`;

function budgetHinweis(werte) {
  const b = budget();
  const signale = werte.filter((w) => w.stufe > 0);
  const summe = signale.reduce((a, w) => a + betragFuer(w), 0);
  if (!signale.length || !summe) return null;
  const cur = OV.regeln.waehrung_grundbetrag || "EUR";
  if (!b) return { titel: `Kaufstufen zusammen ${fmt(summe, 0)} ${cur}`, text: `${signale.length} Werte. Unter <a href="#/regeln">Regeln</a> kannst du ein Monatsbudget eintragen, dann zeigt das Tool, ob es reicht.` };
  if (summe <= b) return { titel: "Budget reicht", text: `Die ${signale.length} Kaufstufen kosten zusammen ${fmt(summe, 0)} ${cur}, dein Monatsbudget ist ${fmt(b, 0)} ${cur}.` };
  const beste = [...signale].sort((x, y) => ((y.screen || {}).score ?? -1) - ((x.screen || {}).score ?? -1));
  let rest = b; const passt = [];
  for (const w of beste) { const k = betragFuer(w); if (k <= rest) { passt.push(w.name); rest -= k; } }
  return { titel: "Budget überschritten", text: `Die ${signale.length} Kaufstufen kosten zusammen <strong>${fmt(summe, 0)} ${cur}</strong>, dein Monatsbudget ist ${fmt(b, 0)} ${cur}.
    Entweder auswählen (nach ${term("score", "Daten-Score")} würden ${passt.length ? esc(passt.join(", ")) : "keine vollständig"} hineinpassen) oder alle Beträge anteilig auf ${fmt((b / summe) * 100, 0)} % kürzen.` };
}

function klumpenHinweis(werte) {
  const aktien = werte.filter((w) => w.typ !== "etf");
  const top = (liste) => {
    const z = {};
    liste.forEach((w) => { z[w.kategorie] = (z[w.kategorie] || 0) + 1; });
    return Object.entries(z).sort((a, b) => b[1] - a[1])[0];
  };
  const saetze = [];
  for (const [liste, was] of [[aktien.filter((w) => w.stufe > 0), "in einer Kaufstufe"], [aktien.filter((w) => w.kursrutsch), "im Kursrutsch"]]) {
    if (liste.length < 3) continue;
    const [k, n] = top(liste);
    if (n / liste.length >= 0.5) saetze.push(`${n} von ${liste.length} Aktien ${was} gehören zu „${esc(k)}“.`);
  }
  if (aktien.length >= 8) {
    const [k, n] = top(aktien);
    if (n / aktien.length >= 0.3) saetze.push(`${Math.round((n / aktien.length) * 100)} % deiner Watchlist-Aktien sind „${esc(k)}“.`);
  }
  if (!saetze.length) return null;
  return { titel: term("klumpen", "Klumpenrisiko"), text: `${saetze.join(" ")}
    Solche Werte hängen an denselben Treibern und fallen oft gemeinsam. Wer mehrere davon kauft, setzt stärker auf ein einziges Thema, als es sich anfühlt.` };
}

function renderOverview() {
  const werte = sichtbar();
  const kats = ["Alle", ...new Set(werte.map((w) => w.kategorie))];
  if (!kats.includes(state.kat)) state.kat = "Alle";
  const weg = versteckt().filter((s) => OV.werte.some((w) => w.symbol === s)).length;
  const karteOffen = store.get("wlKarte", true);

  $app.innerHTML = `
    ${schnellChips(werte, kats)}
    ${hinweiseZusammen([klumpenHinweis(werte), budgetHinweis(werte)])}
    <details class="card wl-karte" id="wlKarteBox" ${karteOffen ? "open" : ""}>
      <summary><strong>Score und Rückgang</strong> <span class="muted small">jeder Punkt ein Wert, Klick öffnet die Analyse</span></summary>
      <div class="wl-karte-box" id="wlKarte"><canvas id="cWl"></canvas></div>
      <p class="muted small" id="wlKarteLeer" hidden>Für die gewählten Werte gibt es keinen Daten-Score (z. B. ETFs).</p>
      <p class="muted small wl-karte-fuss">Rechts: großer Rückgang vom Hoch. Oben: hoher ${term("score", "Daten-Score")} aus Wachstum, Qualität, Bewertung und Bilanz. Farbe = Kaufstufe. Eine Einordnung der Zahlen, keine Kaufempfehlung.</p>
    </details>

    <div class="toolbar filter">
      <input type="search" id="q" placeholder="Suchen: Name, Ticker …" value="${esc(state.q)}">
      <select id="sortWahl" class="nur-handy" aria-label="Sortieren nach">
        ${SORT_HANDY.some(([k, a]) => k === state.sort.key && a === state.sort.asc) ? "" : `<option value="" selected>Sortierung …</option>`}
        ${SORT_HANDY.map(([k, a, label], i) => `<option value="${i}" ${k === state.sort.key && a === state.sort.asc ? "selected" : ""}>${label}</option>`).join("")}
      </select>
      <span class="wl-ansicht" role="group" aria-label="Ansicht">
        <button class="chip ${state.ansicht === "tabelle" ? "on" : ""}" data-ansicht="tabelle" aria-pressed="${state.ansicht === "tabelle"}">Tabelle</button>
        <button class="chip ${state.ansicht === "kacheln" ? "on" : ""}" data-ansicht="kacheln" aria-pressed="${state.ansicht === "kacheln"}">Kacheln</button>
      </span>
      ${state.ansicht === "tabelle" ? `<button class="chip nur-desktop ${state.alleSpalten ? "on" : ""}" id="spaltenBtn" aria-pressed="${state.alleSpalten}" title="10 Tage, Abstand zur 200-Tage-Linie und KGV erwartet">Alle Spalten</button>` : ""}
      <button class="chip add" id="addBtn">＋ Wert<span class="add-lang"> hinzufügen</span></button>
    </div>
    <div class="card" id="addForm" hidden style="margin-bottom:12px">
      <h3>Aktie merken</h3>
      <label class="merk-such">Name oder Ticker<input id="fQ" type="search" placeholder="z. B. Coca-Cola, KO, Rheinmetall, RHM.DE" autocomplete="off"></label>
      <div id="fVorschlag" class="merk-vorschlag"></div>
      <p class="muted small" style="margin:6px 0 14px">☆ Merken legt die Aktie mit einem Klick auf diesem Gerät ab, ohne Anmeldung. Sie erscheint dann unter der Tabelle und auf der Startseite. Zur Auswahl stehen rund 690 Index-Aktien (S&amp;P 500, DAX, Euro Stoxx 50, SMI, FTSE 100) und die Ideen.</p>
      <h3>Dauerhaft in die Watchlist (mit Telegram-Alarmen)</h3>
      <div class="form">
        <label>Kategorie<select id="fKat">${[...kats.slice(1), "Eigene Auswahl"].filter((v, i, a) => a.indexOf(v) === i).map((k) => `<option ${k === "Eigene Auswahl" ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></label>
        <label>Typ<select id="fTyp"><option value="">automatisch</option><option value="aktie">Aktie</option><option value="etf">ETF</option></select></label>
        <button class="chip" id="fGo">Mit dem Suchbegriff weiter zu GitHub →</button>
      </div>
      <p class="muted small" style="margin:10px 0 0">Es öffnet sich GitHub mit einer vorausgefüllten Anfrage. Dort nur noch auf <strong>„Create“</strong> tippen (du musst bei GitHub angemeldet sein).
        Der Ticker wird automatisch gesucht, nach ca. 3–5 Minuten erscheint der Wert hier. Bei Unklarheiten den genauen Yahoo-Ticker angeben (z. B. <code>RHM.DE</code>).</p>
    </div>
    <div class="tbl-wrap" id="tblBox" ${state.ansicht === "kacheln" ? "hidden" : ""}><table id="tbl"><thead></thead><tbody></tbody></table></div>
    <div id="kachelBox" ${state.ansicht === "kacheln" ? "" : "hidden"}></div>
    <p class="muted small">Rückgang und Stufe beziehen sich auf den höchsten Schlusskurs der gesamten Historie in Handelswährung.
      „Mein Betrag“ = dein Betrag für diese Stufe, einstellbar unter <a href="#/regeln">Kaufregeln</a>.
      ${state.ansicht === "kacheln" ? "Klick auf eine Kachel öffnet die Analyse, entfernen geht in der Tabellenansicht." : "Klick auf eine Zeile öffnet die Analyse, ✕ entfernt den Wert."}
      ${weg ? `<button class="linkbtn" id="showAll">${weg} ausgeblendet, wieder einblenden</button>` : ""}</p>
    <div id="merkBox">${merkTabelle()}</div>
    ${ideenTeaser()}`;
  if (merkliste().length && !BREIT) breitDaten().then(() => { const b = document.getElementById("merkBox"); if (b) b.innerHTML = merkTabelle(); });

  $app.querySelectorAll("[data-kat]").forEach((b) => b.addEventListener("click", () => { state.kat = b.dataset.kat; store.set("kat", state.kat); renderOverview(); }));
  $app.querySelectorAll("[data-fokus]").forEach((b) => b.addEventListener("click", () => {
    state.fokus = b.dataset.fokus && state.fokus !== b.dataset.fokus ? b.dataset.fokus : null;
    renderOverview();
  }));
  $app.querySelectorAll("[data-ansicht]").forEach((b) => b.addEventListener("click", () => { state.ansicht = b.dataset.ansicht; store.set("wlAnsicht", state.ansicht); renderOverview(); }));
  document.getElementById("wlKarteBox").addEventListener("toggle", (ev) => store.set("wlKarte", ev.target.open));
  const aus = document.getElementById("fokusAus");
  if (aus) aus.addEventListener("click", () => { state.fokus = null; renderOverview(); });
  const alle = document.getElementById("showAll");
  if (alle) alle.addEventListener("click", () => { store.set("versteckt", []); renderOverview(); });
  document.getElementById("sortWahl").addEventListener("change", (ev) => {
    if (ev.target.value === "") return;
    const [key, asc] = SORT_HANDY[ev.target.value];
    state.sort = { key, asc };
    store.set("sort", state.sort);
    renderRows();
  });
  const spaltenBtn = document.getElementById("spaltenBtn");
  if (spaltenBtn) spaltenBtn.addEventListener("click", () => {
    state.alleSpalten = !state.alleSpalten;
    store.set("alleSpalten", state.alleSpalten);
    renderOverview();
  });
  const q = document.getElementById("q");
  q.addEventListener("input", () => { state.q = q.value; renderRows(); });
  const form = document.getElementById("addForm");
  document.getElementById("addBtn").addEventListener("click", () => { form.hidden = !form.hidden; if (!form.hidden) { document.getElementById("fQ").focus(); breitDaten(); } });
  document.getElementById("fQ").addEventListener("input", async (ev) => { await breitDaten(); merkSuche(ev.target.value); });
  document.getElementById("fGo").addEventListener("click", () => {
    const v = document.getElementById("fQ").value.trim();
    if (!v) return document.getElementById("fQ").focus();
    window.open(issueUrl(`Watchlist: hinzufügen ${v}`, [
      "aktion: hinzufuegen", `suche: ${v}`,
      `kategorie: ${document.getElementById("fKat").value}`, `typ: ${document.getElementById("fTyp").value}`,
    ]), "_blank", "noopener");
  });
  renderRows();
}

function renderRows() {
  const col = COLS.find((c) => c.key === state.sort.key) || COLS.find((c) => c.key === "stufe_rueckgang");
  const q = state.q.trim().toLowerCase();
  let rows = sichtbar().filter((w) => (state.kat === "Alle" || w.kategorie === state.kat) &&
    (!state.fokus || FOKUS[state.fokus].test(w)) &&
    (!q || [w.name, w.symbol, w.langname, w.kategorie, w.sektor, w.branche].join(" ").toLowerCase().includes(q)));
  rows.sort((a, b) => {
    const x = col.get(a), y = col.get(b);
    if (x == null) return 1; if (y == null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (state.sort.asc ? 1 : -1);
  });
  if (typeof drawScoreKarte === "function") drawScoreKarte(rows);
  const kb = document.getElementById("kachelBox");
  if (state.ansicht === "kacheln" && kb && typeof wlKacheln === "function") { kb.innerHTML = wlKacheln(rows); return; }
  const tbl = document.getElementById("tbl");
  // Zusatzspalten nur auf Wunsch, die gerade sortierte bleibt immer sichtbar
  tbl.className = COLS.filter((c) => c.extra && !state.alleSpalten && c.key !== col.key).map((c) => "ohne-" + c.key).join(" ");
  const sortiert = (key) => (col.key === key ? "sortwert" : "");
  tbl.querySelector("thead").innerHTML = "<tr>" + COLS.map((c) =>
    `<th data-k="${c.key}" class="c-${c.key} ${c.hide ? "hide-m" : ""} ${c.key === col.key ? "sorted" + (state.sort.asc ? " asc" : "") : ""}">${c.label}</th>`).join("") + `<th class="x-col"></th></tr>`;
  const cur = OV.regeln.waehrung_grundbetrag || "EUR";
  tbl.querySelector("tbody").innerHTML = rows.map((w) => {
    const z = daysUntil(w.naechste_zahlen);
    return `<tr data-s="${esc(w.symbol)}">
      <td class="c-name"><div class="name">${esc(w.name)} ${heatBadge(w)} ${rutschBadge(w)} ${w.insider_kaeufe_90t ? `<span class="badge buy" title="Insider-Käufe in den letzten 90 Tagen">Insider</span>` : ""}
          ${w.politiker_90t ? `<span class="badge" title="Politiker-Trades in den letzten 90 Tagen gemeldet">🏛 ${w.politiker_90t}</span>` : ""}
          ${aktiveAlarme(w.symbol).length ? `<span title="Preisalarm aktiv" aria-label="Preisalarm aktiv">🔔</span>` : ""}</div>
          <div class="sym">${esc(w.symbol)} · ${esc(w.kategorie)}</div></td>
      <td class="c-kurs">${fmt(w.kurs)} <span class="sym">${esc(w.waehrung || "")}</span></td>
      <td class="c-tag_pct ${cls(w.tag_pct)}">${fmtPct(w.tag_pct, 2)}</td>
      <td class="c-stufe_rueckgang"><div class="dd"><span class="${w.stufe_rueckgang > 0.05 ? "neg" : ""}" title="vom ${basisName(w)}">${fmtPct(-w.stufe_rueckgang)} <span class="sym">${basisKurz(w)}</span></span>
          <span class="ddbar hide-m"><i style="width:${Math.min(100, w.stufe_rueckgang * 2)}%"></i></span></div></td>
      <td class="c-rueckgang_kurz hide-m ${w.rueckgang_kurz > 0.05 ? "neg" : ""}" title="vom höchsten Schlusskurs der letzten ${rutschTage()} Handelstage">${fmtPct(-w.rueckgang_kurz)}</td>
      <td class="c-stufe">${tierBadge(w)}</td>
      <td class="hide-m">${w.zusatzkauf ? fmt(w.zusatzkauf, 0) + " " + cur : "–"}</td>
      <td class="c-abstand_sma200 hide-m ${cls(w.abstand_sma200)}">${fmtPct(w.abstand_sma200)}</td>
      <td class="hide-m ${cls(w.perf_1j)}">${fmtPct(w.perf_1j)}</td>
      <td class="c-kgv_erwartet hide-m">${fmt(w.kgv_erwartet, 1)}</td>
      <td class="c-urteil hide-m ${sortiert("urteil")}">${w.screen ? urteilBadge(w.screen.score) : "–"}</td>
      <td class="c-naechste_zahlen hide-m ${sortiert("naechste_zahlen")}">${z != null && z >= 0 ? (w.naechste_zahlen_geschaetzt ? "ca. " : "") + date(w.naechste_zahlen) + (z <= 14 ? ` <span class="badge watch">${z} T</span>` : "") : w.typ === "etf" ? "–" : "noch offen"}</td>
      <td class="x-col"><button class="x-btn" data-rm="${esc(w.symbol)}" title="${esc(w.name)} entfernen" aria-label="${esc(w.name)} entfernen">✕</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="${COLS.length + 1}" class="muted">Keine Treffer</td></tr>`;

  tbl.querySelectorAll("th[data-k]").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    state.sort = { key: k, asc: state.sort.key === k ? !state.sort.asc : k === "name" || k === "naechste_zahlen" };
    store.set("sort", state.sort);
    renderRows();
  }));
  tbl.querySelectorAll("tbody tr[data-s]").forEach((tr) =>
    tr.addEventListener("click", () => { location.hash = "#/wert/" + encodeURIComponent(tr.dataset.s); }));
  tbl.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const w = OV.werte.find((x) => x.symbol === b.dataset.rm);
    removeDialog(w.symbol, w.name, renderOverview);
  }));
}

function ideenTeaser() {
  if (!ENT) return "";
  const neu = ENT.werte.filter((x) => !x.in_watchlist && x.bekannt === false && x.score != null).slice(0, 4);
  if (!neu.length) return "";
  return `<h2>Vielleicht noch nicht auf deinem Radar</h2>
    <div class="grid teaser">${neu.map((x) => `<a class="card idee" href="#/wert/${encodeURIComponent(x.symbol)}">
      <div class="idee-kopf"><strong>${esc(x.name)}</strong>${urteilBadge(x.score)}</div>
      <div class="small muted">${esc(x.kategorie)}</div><div class="small" style="margin-top:6px">${esc(x.kurz || "")}</div></a>`).join("")}</div>
    <p class="muted small">Weniger bekannte Unternehmen mit der höchsten Punktzahl im <a href="#/entdecken">Entdecken-Tab</a>. Keine Kaufempfehlung.</p>`;
}

// ------------------------------------------------------------ Detailseite

// Unternehmenswebsite aus Yahoo, angezeigt als kurze Domain
function webLink(f) {
  if (!f || !/^https?:\/\//i.test(f.website || "")) return "";
  const host = f.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");
  return `<a class="web-link small" href="${esc(f.website)}" target="_blank" rel="noopener">🌐 ${esc(host)} ↗</a>`;
}

// Kachel-Raster ohne Lücke in der letzten Reihe: Fehlt eine Kachel, wird die letzte entsprechend breiter
function rasterAuffuellen() {
  $app.querySelectorAll(".grid").forEach((g) => {
    const kids = [...g.children].filter((c) => !c.hidden && getComputedStyle(c).display !== "none");
    kids.forEach((c) => { c.style.gridColumn = ""; });
    const spalten = getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length;
    const rest = kids.length % spalten;
    if (spalten > 1 && rest) kids[kids.length - 1].style.gridColumn = `span ${spalten - rest + 1}`;
  });
}
let rasterGeplant = false;
const rasterPlanen = () => { if (rasterGeplant) return; rasterGeplant = true; setTimeout(() => { rasterGeplant = false; rasterAuffuellen(); }, 0); };
new MutationObserver(rasterPlanen).observe($app, { childList: true, subtree: true });
window.addEventListener("resize", rasterPlanen);

const kv = (k, v, c = "") => `<div class="card"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;

async function renderDetail(sym) {
  $app.innerHTML = `<p class="muted">Lade ${esc(sym)} …</p>`;
  let d;
  try { d = await getJSON("data/werte/" + safe(sym) + ".json"); }
  catch { $app.innerHTML = `<p>Keine Daten für ${esc(sym)}. Ideen aus „Entdecken“ bekommen ihre Analyse beim nächsten automatischen Lauf.</p>`; return; }
  const w = d.item, f = d.fundamentaldaten, cur = w.waehrung || "";
  const idee = !!w.idee && !OV.werte.some((x) => x.symbol === w.symbol);
  w.zusatzkauf = betragFuer(w);

  const x = d.extra || {};
  // Reihenfolge nach Wichtigkeit; verwandte Teile stehen zusammen in einem Abschnitt
  const mitScore = !!(w.screen && w.screen.score != null);
  const unter = (titel, html) => (html ? `<h3 class="sub-h">${titel}</h3>${html}` : "");
  const mgmt = f ? mgmtSection(f, d.profil, cur) : "";
  const sections = [
    ["kurs", "Kurs", "Kursverlauf & Kaufstufe", priceSection(w, d)],
    ["urteil", "Score", mitScore ? "Daten-Score & Prüfung" : "Prüfung", [mitScore ? urteilSection(w, f) : f ? ampelBox(f) + checkSection(f) : "", f ? unter("Prüfprofil", profilSection(x)) : ""].join("")],
    f && ["kennzahlen", "Bewertung", "Bewertung & Kennzahlen", valuationSection(w, f, cur) + unter("Kurs und Gewinn", gewinnlinieSection(x, cur))],
    f && ["zahlen", "Geschäftszahlen", "Geschäftszahlen", businessSection(f, cur)],
    f && ["dividende", "Dividende", "Dividende", dividendeSection(x)],
    f && ["konkurrenz", "Konkurrenz", "Vergleich mit der Konkurrenz", konkurrenzSection(w, f)],
    ["firma", "Unternehmen", w.typ === "etf" ? "Was steckt drin?" : mgmt ? "Unternehmen & Management" : "Das Unternehmen verstehen",
      (d.profil ? profileSection(d.profil, w) : w.typ !== "etf" ? (idee && d.idee ? ideeSection(d.idee) : profileSection(null, w)) : "") + unter("Management & CEO", mgmt)],
    ["signale", "Rückblick", "Rückblick & Index", unter("Was brachten deine Kaufstufen?", signaleSection(x)) + unter("Im Vergleich zum Index", indexSection(x))],
    w.typ !== "etf" && ["bewegungen", "Insider", "Insider, Investoren & Politiker", movesSection(d, w)],
    ["quellen", "Quellen", "Quellen & Links", sourcesSection(w, f, d.profil)],
  ].filter((s) => s && s[3]);

  $app.innerHTML = `<div class="detail-layout">${detailRand(w, sections)}<div class="detail-inhalt" id="oben">
    <div class="head">
      <div>
        <h1>${esc(w.langname || w.name)}</h1>
        <div class="muted">${esc(w.symbol)} · ${esc(w.kategorie)}${f && f.branche && (BRANCHE_DE[f.branche] || f.branche) !== w.kategorie ? " · " + esc(BRANCHE_DE[f.branche] || f.branche) : ""}${f && f.land ? " · " + esc(f.land) : ""}</div>
        ${webLink(f)}
      </div>
      <div class="head-preis">
        <div class="price">${fmt(w.kurs)} <span class="muted small">${esc(cur)}</span></div>
        <div class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct, 2)} heute · Stand ${date(w.datum)}</div>
      </div>
    </div>
    ${idee ? `<div class="note small idee-hinweis"><span><strong>Idee aus „Entdecken“, noch nicht in deiner Watchlist.</strong> Preisalarme, Insider- und Politiker-Daten gibt es erst nach der Aufnahme.</span>
      <span class="chips">${merkKnopf(w.symbol)}<a class="chip" href="${ideeAddUrl(w)}" target="_blank" rel="noopener">＋ Dauerhaft (GitHub)</a></span></div>`
    : `<div class="head-aktionen small"><a href="#/vergleich/${encodeURIComponent(w.symbol)}/">Vergleichen</a> · <button class="linkbtn" id="alarmBtn">Preisalarm setzen</button>${aktiveAlarme(w.symbol).length ? ` · <a href="#/alarme">🔔 ${aktiveAlarme(w.symbol).length} aktiv</a>` : ""}</div>`}
    ${glance(w, f, d.profil, x)}
    ${w.heiss ? `<div class="note hotnote">${heatBadge(w)} Kurs ${fmtPct(w.abstand_sma200, 0)} zur ${term("sma200", "200-Tage-Linie")}, für diesen Wert ungewöhnlich ab +${fmt(w.ueberkauft_grenze, 0)} %. ${term("rsi", "RSI")} (14) ${fmt(w.rsi, 0)}.
      Kein Verkaufssignal. Regeln und Hintergrund unter <a href="#/regeln">Kaufregeln</a>.</div>` : ""}
    <nav class="secnav">${sections.map(([id, nav]) => `<button class="chip" data-goto="s-${id}">${nav}</button>`).join("")}</nav>
    ${sections.map(([id, , titel, body]) => `<section id="s-${id}"><h2>${titel}</h2>${body}</section>`).join("")}
  </div></div>`;

  // Sprung zu Abschnitten (Chips, Seitenleiste, Überblick-Karten); Begriffe in den Karten öffnen weiter ihre Erklärung
  const springen = (b, ev) => {
    if (ev.target.closest(".term, a, .linkbtn")) return;
    if (b.dataset.goto === "oben") window.scrollTo({ top: 0, behavior: "smooth" });
    else document.getElementById(b.dataset.goto).scrollIntoView({ behavior: "smooth" });
  };
  $app.querySelectorAll("[data-goto]").forEach((b) => {
    b.addEventListener("click", (ev) => springen(b, ev));
    if (b.classList.contains("ub-karte")) b.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); springen(b, ev); } });
  });
  ubLetzter = null; ubMarkieren();
  const desc = document.getElementById("desc");
  if (desc) document.getElementById("more").addEventListener("click", (e) => { desc.classList.toggle("open"); e.target.textContent = desc.classList.contains("open") ? "Weniger" : "Mehr anzeigen"; });
  if (!idee) document.getElementById("alarmBtn").addEventListener("click", () => alarmDialog(w));
  $app.querySelectorAll("[data-firma]").forEach((b) => b.addEventListener("click", () => {
    $app.querySelectorAll("[data-firma]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", String(x === b)); });
    $app.querySelectorAll(".firma-gruppe").forEach((g) => g.classList.toggle("aktiv", g.dataset.gruppe === b.dataset.firma));
  }));
  const rm = document.getElementById("rmDetail");
  if (rm && !idee) rm.addEventListener("click", () => removeDialog(w.symbol, w.name, () => { location.hash = "#/watchlist"; }));
  else if (rm) rm.remove();

  drawPrice(d, gueltigerRange(store.get("range", "1J")));
  $app.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => {
    store.set("range", b.dataset.r);
    drawPrice(d, b.dataset.r);
  }));
  if (f && f.quartale && f.quartale.length) drawQuarters(f.quartale, cur);
  if (f && (f.sec_quartale || []).length >= 8) drawSecLang(f.sec_quartale);
  if (f) eingepreist(f, cur);
  if (f && typeof geldflussStart === "function") geldflussStart(f, cur);
  drawExtras(d);
}

// ------------------------------------------------------------ Detail-Bausteine

// Das Wichtigste auf einen Blick: acht Kennzahlen, jede mit Bezugswert statt Bewertung in Worten
// Drei Sätze oben auf der Detailseite: Geschäft, Bewertung, Kurs. Immer mit Zahl und Bezugswert, ohne Wertung.
function aufEinenBlick(w, f) {
  const saetze = [];
  if (f) {
    const g = [];
    const u = f.umsatzwachstum;
    if (u != null) g.push(Math.abs(u) < 0.02 ? `Der Umsatz ist etwa gleich geblieben (${fmtRatio(u, 0)} zum Vorjahr)` : `Der Umsatz ist ${u > 0 ? "gewachsen" : "geschrumpft"}, ${fmtPct(u * 100, 0)} zum Vorjahr`);
    if (f.operative_marge != null) g.push(f.operative_marge < 0 ? "das operative Geschäft macht Verlust" : `operative Marge ${fmt(f.operative_marge * 100, 0)} % (so viel vom Umsatz bleibt als Gewinn aus dem Geschäft)`);
    if (f.ampel && f.ampel.farbe) g.push(`die letzten Zahlen waren ${{ gruen: "stark", gelb: "gemischt", rot: "schwach" }[f.ampel.farbe]}`);
    if (g.length) saetze.push(["Geschäft", g.join(", ") + "."]);
    const v = f.bewertung_vergleich || {}, b = [];
    if (f.kgv_erwartet > 0 && v.branche_median) b.push(`Erwartetes KGV ${fmt(f.kgv_erwartet, 1)}, ${abweichung(v.verhaeltnis_branche)} gegenüber dem Median der Branche (${fmt(v.branche_median, 1)})`);
    else if (f.kgv_erwartet > 0) b.push(`Erwartetes KGV ${fmt(f.kgv_erwartet, 1)}`);
    if (f.kgv > 0 && v.kgv_median_hist) b.push(`aktuelles KGV ${fmt(f.kgv, 1)}, ${abweichung(v.verhaeltnis_hist)} gegenüber dem eigenen Median seit ${v.hist_von} (${fmt(v.kgv_median_hist, 1)})`);
    if (b.length) saetze.push(["Bewertung", b.join("; ") + "."]);
    else if (f.kgv == null && f.kgv_erwartet == null) saetze.push(["Bewertung", "Kein KGV, das Unternehmen macht derzeit meist Verlust."]);
  }
  const k = [`${fmt(w.stufe_rueckgang, 0)} % unter dem ${basisName(w)}${w.stufe ? ` (${OV.regeln.stufen[w.stufe - 1].name})` : ""}`];
  if (w.abstand_sma200 != null) k.push(`${w.abstand_sma200 >= 0 ? "über" : "unter"} der 200-Tage-Linie (${fmtPct(w.abstand_sma200, 0)})`);
  if (w.kursrutsch) k.push(`in den letzten ${rutschTage()} Handelstagen ungewöhnlich stark gefallen`);
  if (w.einordnung && w.einordnung.gewinn) k.push(w.einordnung.gewinn === "stabil" ? "der Gewinn je Aktie ist dabei nicht gefallen" : "auch der Gewinn je Aktie ist gefallen");
  if (w.heiss) k.push("ungewöhnlich weit über dem Durchschnitt gestiegen");
  saetze.push(["Kurs", k.join(", ") + "."]);
  const dp = typeof depotPosition === "function" ? depotPosition(w.symbol) : null;
  if (dp) saetze.push(["Dein Depot", `${fmt(dp.stueck, dp.stueck % 1 ? 3 : 0)} Stück, Einstand ${fmt(dp.einstand / dp.stueck, 2)} € je Stück${dp.gewinn != null ? `, ${dp.gewinn >= 0 ? "Gewinn" : "Verlust"} ${fmt(Math.abs(dp.gewinn), 0)} € (${fmtPct(dp.gewinn_pct, 1)})` : ""}.`]);
  return `<div class="card blick"><div class="blick-kopf small muted">Auf einen Blick</div>${saetze.map(([t, x]) => `<p><strong>${t}:</strong> ${x.charAt(0).toUpperCase() + x.slice(1)}</p>`).join("")}</div>`;
}

function glance(w, f, p, x) {
  const cur = w.waehrung || "";
  const kurzText = (p && p.kurz ? `<p class="g-kurz">${esc(p.kurz)}</p>` : "") + (f && typeof ueberblick === "function" ? ueberblick(w, f, x, p) : "") + aufEinenBlick(w, f);
  const tile = (k, v, sub, c = "") => `<div class="card"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${sub || "&nbsp;"}</div></div>`;
  const kursKachel = tile(term(w.stufe_basis === "ath" ? "ath" : "w52", `Abstand ${basisName(w)}`), fmtPct(-w.stufe_rueckgang), w.stufe || w.stufe_gesperrt ? tierBadge(w) : "keine Kaufstufe", w.stufe_rueckgang > 0.05 ? "neg" : "");
  const trendKachel = tile(term("sma200", "Abstand 200-Tage-Linie"), fmtPct(w.abstand_sma200), `${term("rsi", "RSI")} (14) ${fmt(w.rsi, 0)}`, cls(w.abstand_sma200));
  if (!f) return `${kurzText}<div class="grid kv glance">${kursKachel}${trendKachel}${tile("1 Jahr", fmtPct(w.perf_1j), "", cls(w.perf_1j))}${tile("5 Jahre", fmtPct(w.perf_5j, 0), "", cls(w.perf_5j))}</div>`;
  const v = f.bewertung_vergleich || {};
  const fcfR = fcfRendite(f, cur);
  const net = f.schulden != null && f.cash != null ? f.schulden - f.cash : null;
  const lev = net != null && f.ebitda > 0 ? net / f.ebitda : null;
  const bw = f.bilanzwaehrung || cur;
  // Kaufstufe, Score, Bewertung und nächste Zahlen stehen schon in den Karten darüber
  return `${kurzText}<div class="grid kv glance">
    ${tile(term("kgv", "KGV"), fmt(f.kgv, 1), v.kgv_median_hist ? `eigener Median ${fmt(v.kgv_median_hist, 1)} (${abweichung(v.verhaeltnis_hist)})` : "letzte 12 Monate")}
    ${tile(term("jj", "Umsatzwachstum"), fmtRatio(f.umsatzwachstum), wachstumBasis(f), cls(f.umsatzwachstum))}
    ${tile(term("gewinnwachstum", "Gewinnwachstum"), fmtRatio(f.gewinnwachstum), (f.gewinn_art === "netto" ? "Nettogewinn, " : "EPS, ") + wachstumBasis(f), cls(f.gewinnwachstum))}
    ${tile(term("op_marge", "Operative Marge"), fmtRatio(f.operative_marge), `Bruttomarge ${fmtRatio(f.bruttomarge)}`, f.operative_marge < 0 ? "neg" : "")}
    ${f.sektor === "Financial Services"
      ? tile(term("ekr", "Eigenkapitalrendite"), fmtRatio(f.eigenkapitalrendite), "")
      : tile(term("nettoschulden", "Schulden ÷ EBITDA"), net == null ? "–" : net <= 0 ? "Nettocash" : lev == null ? "–" : fmt(lev, 1) + "×", net == null ? "" : `${net <= 0 ? "Nettocash" : "Nettoschulden"} ${big(Math.abs(net))} ${esc(bw)}`)}
    ${fcfR != null ? tile(term("fcf_rendite", "FCF-Rendite"), fmt(fcfR, 1) + " %", "Free Cashflow ÷ Börsenwert", cls(fcfR))
      : tile(term("dividende", "Dividendenrendite"), f.dividendenrendite != null ? fmt(f.dividendenrendite, 2) + " %" : "keine", "")}
  </div>`;
}

// Auf welche Periode sich Umsatz- und Gewinnwachstum beziehen
const quartalName = (d) => { const x = new Date(d); return "Q" + (Math.floor(x.getMonth() / 3) + 1) + " " + String(x.getFullYear()).slice(2); };
function wachstumBasis(f) {
  if (f.wachstum_basis === "quartal") return `${quartalName(f.wachstum_periode)} ggü. Vorjahr`;
  if (f.wachstum_basis === "jahr") return `GJ ${f.wachstum_periode} ggü. ${f.wachstum_periode - 1}`;
  return "ggü. Vorjahr (Yahoo)";
}

function fcfRendite(f, cur) {
  const letzte = (f.jahre || []).slice(-1)[0];
  const gleich = !f.bilanzwaehrung || f.bilanzwaehrung === cur;
  return letzte && letzte.fcf != null && f.marktkap && gleich && f.sektor !== "Financial Services" ? letzte.fcf / f.marktkap * 100 : null;
}

// Abweichung vom Bezugswert in Prozent, z. B. Verhältnis 0,58 -> „−42 %“
const abweichung = (r) => (r == null ? "–" : fmtPct((r - 1) * 100, 0).replace(" %", " %"));

function valuationSection(w, f, cur) {
  const zTage = daysUntil(f.naechste_zahlen);
  const bw = f.bilanzwaehrung || cur;
  return `
    ${bewertungTabelle(f, cur)}
    <div id="dcfBox"></div>
    <div class="grid kv">
      ${kv(term("marktkap", "Börsenwert"), big(f.marktkap) + " " + esc(cur))}
      ${kv(term("roic", "ROIC"), fmtRatio(f.roic), cls(f.roic))}
      ${kv(term("ekr", "Eigenkapitalrendite"), fmtRatio(f.eigenkapitalrendite), cls(f.eigenkapitalrendite))}
      ${kv(term("schulden", "Schulden"), f.schulden == null ? "–" : big(f.schulden) + " " + esc(bw))}
      ${kv(term("cash", "Cash"), f.cash == null ? "–" : big(f.cash) + " " + esc(bw))}
      ${kv(term("dividende", "Dividendenrendite"), f.dividendenrendite != null ? fmt(f.dividendenrendite, 2) + " %" : "keine")}
      ${kv(term("insider_anteil", "Anteil Insider"), f.insider_anteil == null ? "–" : fmt(f.insider_anteil * 100, 1) + " %")}
      ${kv("Mitarbeiter", f.mitarbeiter ? fmt(f.mitarbeiter, 0) : "–")}
      ${kv(`${term("konsens", "Analysten")} <span class="muted">(geringe Aussagekraft)</span>`, `${esc(EMPFEHLUNG[f.analysten_empfehlung] || f.analysten_empfehlung || "–")}${f.kursziel ? ` <span class="small">· ${term("kursziel", "Ziel")} ${fmt(f.kursziel)} <span class="${cls(f.kursziel - w.kurs)}">${fmtPct((f.kursziel / w.kurs - 1) * 100, 0)}</span></span>` : ""} <span class="small muted">${f.analysten_anzahl ? f.analysten_anzahl + " Analysten" : ""}</span>`)}
      ${kv(f.berichtsrhythmus ? "Nächste Zahlen" : "Nächste Quartalszahlen", zTage != null && zTage >= 0 ? (f.naechste_zahlen_geschaetzt ? "ca. " : "") + date(f.naechste_zahlen) + ` <span class="small muted">in ${zTage} T.${f.naechste_zahlen_geschaetzt ? ", geschätzt" : ""}${f.erwartung_eps ? `, erwarteter ${term("eps", "EPS")} ${fmt(f.erwartung_eps)} ${esc(cur)}` : ""}</span>` : "noch offen")}
    </div>
    <p class="muted small">Blau unterstrichene Begriffe antippen zeigt eine kurze Erklärung, alle stehen im <a href="#/lexikon">Lexikon</a>.
      ${f.erwartung_umsatz ? `Erwarteter Umsatz im nächsten Quartal: ${big(f.erwartung_umsatz)} ${esc(cur)}.` : ""}</p>`;
}

function priceSection(w, d) {
  const naechste = OV.regeln.stufen.find((s) => s.ab_prozent > w.stufe_rueckgang);
  const kursNaechste = naechste ? basisKurs(w) * (1 - naechste.ab_prozent / 100) : null;
  return `
    <div class="card">
      <div class="ranges" id="ranges">${RANGES.map(([r]) => {
        const c = rangeChange(d.historie, r);
        return `<button class="chip range" data-r="${r}"><span>${r}</span><small class="${cls(c)}">${c == null ? "–" : fmtPct(c, Math.abs(c) < 100 ? 1 : 0)}</small></button>`;
      }).join("")}</div>
      <div class="chart-box"><canvas id="cPrice"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">${w.inkl_dividenden ? "Rückgänge und Wertentwicklung sind inklusive Dividenden gerechnet, der Chart zeigt den reinen Kurs. " : ""}Gestrichelt: ${w.stufe_basis === "ath" ? "Allzeithoch" : "Allzeithoch, 52-Wochen-Hoch"} und die Kurse, bei denen deine Stufen beginnen (gerechnet vom ${basisName(w)}), soweit sie im gewählten Zeitraum liegen. Kurse älter als 2 Jahre sind Wochenkurse.</p>
    </div>
    <div class="grid kv" style="margin-top:12px">
      ${w.stufe_basis === "ath" ? kv(term("w52", "vom 52-Wochen-Hoch"), fmtPct(-w.rueckgang_52w), w.rueckgang_52w > 0.05 ? "neg" : "") : ""}
      ${kv(term("rutsch", `Rückgang ${rutschTage()} Handelstage`), fmtPct(-w.rueckgang_kurz) + (w.rutsch_grenze ? `<div class="small muted">${w.kursrutsch ? `<strong class="neg">ungewöhnlich stark</strong> für diesen Wert (Grenze −${fmt(w.rutsch_grenze, 0)} %)` : `normal, ungewöhnlich wäre ab −${fmt(w.rutsch_grenze, 0)} %`}</div>` : ""), w.rueckgang_kurz > 0.05 ? "neg" : "")}
      ${kv(term("ath", "vom Allzeithoch"), `<span class="${w.rueckgang_ath > 0.05 ? "neg" : ""}">${fmtPct(-w.rueckgang_ath)}</span> <span class="small muted">Hoch ${fmt(w.ath)} am ${date(w.ath_datum)}</span>`)}
      ${kv(term("stufe", `Kaufstufe (${basisKurz(w)})`), tierBadge(w) + (w.zusatzkauf ? ` <span class="small">${fmt(w.zusatzkauf, 0)} ${esc(OV.regeln.waehrung_grundbetrag)}</span>` : "") + (w.einordnung && w.einordnung.trend_faellt ? `<div class="small muted">Kurs fällt noch (unter 200-Tage-Linie)</div>` : ""))}
      ${kv(term("stufe", "Nächste Stufe bei"), naechste ? `${fmt(kursNaechste)} <span class="small muted">(−${naechste.ab_prozent} %)</span>` : "höchste erreicht")}
      ${w.stufe_basis === "ath" ? kv("52-Wochen-Spanne", `${fmt(w.tief52)} – ${fmt(w.hoch52)}`) : ""}
    </div>
    ${einordnungBox(w)}`;
}

// Ist der Rückgang mehr als ein fallender Kurs? Gewinn, KGV und Trend dazu
function einordnungBox(w) {
  const e = w.einordnung;
  if (!e || (!e.text && !e.trend_text)) return "";
  return `<div class="card einordnung" style="margin-top:12px"><h3>Kurs gefallen: auch im Verhältnis zum Gewinn?</h3>
    ${e.text ? `<p class="small">${esc(e.text)}</p>` : ""}
    ${e.trend_text ? `<p class="small"><strong>Trend:</strong> ${esc(e.trend_text)}</p>` : ""}
    <p class="muted small">Ein Rückgang allein sagt nicht, ob eine Aktie im Verhältnis zum Gewinn weniger kostet. Fällt der Gewinn mit, bleibt das KGV fast gleich.</p></div>`;
}

function ampelBox(f) {
  if (!f || !f.ampel) return "";
  const q = f.quartale || [];
  const jahrBasis = f.ampel.basis === "jahr";
  return `<div class="card ampel-box"><span class="dot ${f.ampel.farbe}" style="width:16px;height:16px;margin-top:3px"></span>
      <div><strong>${{ gruen: "Starkes", gelb: "Gemischtes", rot: "Schwaches" }[f.ampel.farbe]} ${jahrBasis ? "Geschäftsjahr" : "Quartal"}</strong>
      <span class="muted small">(${term("ampel", "Ampel")}, ${jahrBasis ? `Geschäftsjahr ${f.ampel.jahr}` : `Quartal bis ${esc(date(q[q.length - 1].periode))}`})</span>
      <ul class="clean small">${f.ampel.gruende.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div></div>`;
}

function urteilSection(w, f) {
  const s = w.screen, b = s.bausteine || {};
  const farbe = urteilFarbe(s.score);
  return `
    <div class="card urteil-box">
      <div class="urteil-kopf">${urteilBadge(s.score, true)}
        <div><strong>${s.score} von 100 Punkten</strong>
        <div class="muted small">${term("score", "Daten-Score")}, Farbstufe „${SCORE_BEREICH[farbe]}“${scoreRang(s) ? ", " + scoreRang(s) : ""}. Aus ${s.score_basis || BAUSTEINE.filter(([k]) => b[k] != null).length} von 4 Bausteinen mit je bis zu 20 Punkten, für alle Aktien gleich berechnet.</div></div></div>
      ${miniBars(b, true)}
      <div class="grid two">
        <div><h3>Pluspunkte</h3>${(s.plus || []).length ? `<ul class="plus small">${s.plus.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="muted small">Nichts Auffälliges.</p>`}</div>
        <div><h3>Minuspunkte</h3>${(s.minus || []).length ? `<ul class="minus small">${s.minus.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="muted small">Nichts Auffälliges in den Zahlen. Risiken stehen unter „Unternehmen“.</p>`}</div>
      </div>
    </div>
    <h3 class="sub-h">Letzte Zahlen und Kennzahlen-Check <span class="muted small">(nicht im Score)</span></h3>
    ${ampelBox(f)}
    ${f ? checkSection(f) : ""}
    <p class="muted small">Der Score wird nach festen Regeln aus den heutigen Zahlen berechnet. Was er nicht sieht, sind Produkte, Wettbewerb und Management. Er ist keine Prognose und keine Kaufempfehlung.</p>`;
}

// Ergebnis der Plausibilitätsregeln und des Abgleichs mit der SEC
function datencheckBox(f) {
  const h = f.datencheck || [];
  const sec = (f.sec_quartale || []).length > 0;
  if (!h.length) return sec ? `<p class="muted small">✓ Datencheck: Quartalsumsätze von Yahoo und SEC stimmen auf 10 % überein, keine auffälligen Sprünge.</p>` : "";
  return `<div class="note small"><strong>Datencheck: bitte genauer hinschauen</strong><ul class="clean" style="margin:4px 0 0">${h.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul></div>`;
}

function businessSection(f, cur) {
  const q = f.quartale || [];
  const jahrBasis = f.ampel && f.ampel.basis === "jahr";
  return `
    ${f.berichtsrhythmus ? `<p class="muted small">${esc(f.berichtsrhythmus)}.${jahrBasis ? " Yahoo liefert hier keine Zwischenzahlen, deshalb bewertet die Ampel das letzte volle Geschäftsjahr und nicht das letzte Halbjahr." : ""}</p>` : ""}
    ${datencheckBox(f)}
    ${typeof geldflussSection === "function" ? geldflussSection(f, cur) : ""}
    ${yearsSection(f, cur)}
    ${(f.sec_quartale || []).length >= 8 ? `
    <h3 class="sub-h">Zehn Jahre Quartalszahlen <span class="muted small">(US-Börsenaufsicht SEC)</span></h3>
    <div class="card"><div class="chart-box"><canvas id="cSec"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Balken: Umsatz je Quartal. Linie: Gewinn je Aktie (verwässert, rechte Achse). Das vierte Quartal ist Geschäftsjahr minus die ersten drei, beim Gewinn je Aktie deshalb nur ungefähr.</p></div>` : ""}
    ${q.length ? `
    <h3 class="sub-h">Quartale</h3>
    <div class="grid two">
      <div class="card"><h3>Umsatz</h3><div class="chart-box sm"><canvas id="cRev"></canvas></div></div>
      <div class="card"><h3>Nettogewinn</h3><div class="chart-box sm"><canvas id="cGew"></canvas></div></div>
    </div>
    <div class="card" style="margin-top:12px"><h3>Margen</h3><div class="chart-box sm"><canvas id="cMarg"></canvas></div></div>
    <div class="tbl-wrap" style="margin-top:12px"><table class="plain">
      <thead><tr><th>Quartal bis</th><th>${term("umsatz", "Umsatz")}</th><th>${term("jj", "vs. Vorjahr")}</th><th>${term("qq", "vs. Vorquartal")}</th><th>${term("bruttomarge", "Bruttomarge")}</th><th>${term("op_marge", "Op. Marge")}</th><th>${term("nettogewinn", "Nettogewinn")}</th><th>${term("eps", "EPS")}</th><th>${term("jj", "EPS vs. Vorjahr")}</th><th>${term("fcf", "Free Cashflow")}</th></tr></thead>
      <tbody>${[...q].reverse().map((e) => `<tr>
        <td>${date(e.periode)}</td><td>${big(e.umsatz)}</td>
        <td class="${cls(e.umsatz_yoy)}">${fmtPct(e.umsatz_yoy)}</td><td class="${cls(e.umsatz_qoq)}">${fmtPct(e.umsatz_qoq)}</td>
        <td>${fmtRatio(e.bruttomarge)}</td><td>${fmtRatio(e.operative_marge)}</td>
        <td class="${cls(e.nettogewinn)}">${big(e.nettogewinn)}</td><td>${fmt(e.eps)}${e.eps_quelle === "SEC" ? `<sup class="muted" title="Von der SEC, Yahoo hatte keinen Wert">SEC</sup>` : ""}</td>
        <td class="${cls(e.eps_yoy)}">${fmtPct(e.eps_yoy)}</td><td class="${cls(e.fcf)}">${big(e.fcf)}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="muted small">Beträge in ${esc(f.bilanzwaehrung || cur)} laut ${q[q.length - 1].quelle === "SEC" ? "SEC" : "Yahoo Finance"}${q.some((e) => e.eps_quelle || e.umsatz_yoy_quelle || e.eps_yoy_quelle) ? ", fehlende Werte von der SEC (hochgestellt markiert bzw. Vorjahresvergleich)" : ""}. „vs. Vorjahr“ vergleicht mit demselben Quartal ein Jahr zuvor, „vs. Vorquartal“ mit dem Quartal direkt davor.</p>` : ""}`;
}

const PROFIL_GRUPPEN = [
  ["Das Geschäft", [
    ["geld", "Womit verdient es Geld?"],
    ["warum_kunden", "Warum entscheiden sich Kunden dafür?"],
  ]],
  ["Wettbewerb", [
    ["unterschied", "Was hebt es von der Konkurrenz ab?"],
    ["markt", "Wie groß ist der Markt und wächst er?"],
  ]],
  ["Die Zukunft", [
    ["zukunft", "Warum dürfte es in 10 Jahren noch relevant sein?"],
    ["plaene", "Was hat das Unternehmen als Nächstes vor?"],
  ]],
];

function profileSection(p, w) {
  if (!p) {
    return `<div class="card muted small">Für diesen Wert gibt es noch kein ausführliches Profil.
      Bitte Claude, eins zu ergänzen (Datei <code>config/profiles/</code>). Die Kennzahlen werden trotzdem automatisch ausgewertet.</div>`;
  }
  const gefuellt = PROFIL_GRUPPEN.map(([titel, fragen]) => [titel, fragen.filter(([k]) => p[k]).map(([k, q]) => `<div class="qa"><div class="q">${q}</div><div class="a">${esc(p[k])}</div></div>`).join("")]).filter(([, qa]) => qa);
  const gruppen = gefuellt.map(([titel, qa], i) => `<div class="card firma-gruppe ${i === 0 ? "aktiv" : ""}" data-gruppe="${i}"><h3 class="gruppe">${titel}</h3><div class="qa-liste">${qa}</div></div>`).join("");
  return `${p.was_macht ? `<p class="small prose">${esc(p.was_macht)}</p>` : ""}<div class="firma-tabs" role="tablist">${gefuellt.map(([titel], i) => `<button type="button" class="chip ${i === 0 ? "on" : ""}" role="tab" aria-selected="${i === 0}" data-firma="${i}">${titel}</button>`).join("")}</div>
    <div class="grid drei">${gruppen}</div>
    <div class="grid two" style="margin-top:12px">
      <div class="card contra"><h3>Gegenargumente & Risiken</h3>
        <ul class="clean small">${(p.risiken || []).map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        ${p.these_falsch_wenn ? `<p class="small" style="margin:10px 0 0"><strong>Die These wäre falsch, wenn …</strong> ${esc(p.these_falsch_wenn)}</p>` : ""}</div>
      <div class="card"><h3>Warum dieses Unternehmen und nicht einfach ein ETF?</h3>
        <p class="small" style="margin:0">${esc(p.warum_nicht_etf || "–")}</p></div>
    </div>
    <p class="muted small">Quelle dieser Texte: ${p.quelle ? esc(p.quelle) : `von Claude zusammengefasst aus Wissen bis etwa Mitte 2026 (Profil-Stand ${esc(p.stand || "–")}), nicht live recherchiert.`} Marktgrößen und Pläne können sich geändert haben. Qualitative Einschätzung, keine Anlageberatung. Wichtige Punkte bitte im Geschäftsbericht prüfen, Links dazu stehen unter „Quellen & Links“.</p>`;
}

function ideeSection(x) {
  return `<div class="grid two">
      <div class="card"><h3>Kurz gesagt</h3><p class="small" style="margin:0">${esc(x.kurz || "–")}</p>
        ${x.these ? `<p class="small" style="margin:10px 0 0"><strong>Mögliche These:</strong> ${esc(x.these)}</p>` : ""}</div>
      <div class="card contra"><h3>Was dagegen spricht</h3><p class="small" style="margin:0">${esc(x.risiko || "–")}</p></div>
    </div>
    <p class="muted small">Ein ausführliches Profil (Geschäftsmodell, Burggraben, Management) bekommt der Wert, wenn er in der Watchlist steht und Claude es ergänzt. Texte: Claude, Wissen bis etwa Mitte 2026, keine Anlageberatung.</p>`;
}
const ideeAddUrl = (w) => issueUrl(`Watchlist: hinzufügen ${w.symbol}`, ["aktion: hinzufuegen", `symbol: ${w.symbol}`, `name: ${w.name}`, `kategorie: ${w.kategorie}`, "typ: aktie"]);

function checkSection(f) {
  const p = f.pruefung || [];
  if (!p.length) return "";
  return `<h3 class="sub-h">${term("check", "Kennzahlen-Check")}</h3>
    <div class="card"><div class="checks">${p.map((x) => `<div class="check"><span class="dot ${x.farbe}"></span>
      <div><div class="q">${esc(x.frage)}</div><div class="small">${esc(x.antwort)}</div></div></div>`).join("")}</div></div>
    <p class="muted small">Automatisch aus den Jahreszahlen berechnet (Grün = gut, Gelb = neutral, Rot = genauer hinschauen). Grenzwerte sind Faustregeln, je nach Branche ist anderes normal.</p>`;
}

const ohneAnrede = (s) => String(s || "").replace(/^(Mr|Mrs|Ms|Dr|Prof)\.\s+/i, "");
// Vergleich für Namensabgleich: Akzente und Umschreibungen (ö/oe) spielen keine Rolle
const nameNorm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/([aou])e/g, "$1");
function ceoGenannt(f, text) {
  const live = (f.management || []).filter((o) => o.ceo);
  if (!live.length) return true;
  const t = nameNorm(text);
  return live.some((o) => nameNorm(o.name).split(/[\s.,]+/).some((x) => x.length >= 3 && t.includes(x)));
}

function mgmtSection(f, p, cur) {
  const m = f.management || [];
  if (!m.length && !(p && (p.ceo || p.management))) return "";
  const bw = f.bilanzwaehrung || cur;
  const liveCeo = m.filter((o) => o.ceo).map((o) => ohneAnrede(o.name)).join(" & ");
  const bio = p && p.ceo_bio && ceoGenannt(f, p.ceo_bio.name) ? p.ceo_bio : null;
  const stale = p && p.ceo && !ceoGenannt(f, p.ceo);
  return `
    <div class="card">
      ${bio ? `<h3>CEO: ${esc(bio.name)}</h3><p class="small" style="margin:0 0 10px">${esc(bio.bio)}</p>` : liveCeo ? `<h3>CEO: ${esc(liveCeo)}</h3>` : ""}
      ${p && p.ceo && !stale && !bio ? `<p class="small" style="margin:0 0 10px">${esc(p.ceo)}</p>` : ""}
      ${stale && !bio ? `<p class="small muted" style="margin:0 0 10px">Yahoo Finance nennt inzwischen ${esc(liveCeo)} als CEO. Der Profiltext dazu wird aktualisiert.</p>` : ""}
      ${p && p.management ? `<div class="q">Was hat das Management bisher erreicht, wie setzt es Kapital ein?</div><p class="small" style="margin:3px 0 0">${esc(p.management)}</p>` : ""}
    </div>
    ${m.length ? `<div class="tbl-wrap" style="margin-top:12px"><table class="plain"><thead><tr><th>Name</th><th class="wrap-text">Position</th><th>Alter</th><th>Vergütung/Jahr</th></tr></thead><tbody>
    ${m.map((o) => `<tr><td>${esc(ohneAnrede(o.name))} ${o.ceo ? `<span class="badge watch">CEO</span>` : ""}</td><td class="wrap-text">${esc(o.titel)}</td><td>${o.alter || "–"}</td><td>${o.verguetung ? big(o.verguetung) + " " + esc(bw) : "–"}</td></tr>`).join("")}
    </tbody></table></div>` : ""}
    <p class="muted small">Personen, Alter und Vergütung live von Yahoo Finance. Texte zum Werdegang von Claude (Stand ${p && p.quelle ? esc(p.stand) : "etwa Mitte 2026"}). Der Text erscheint nur, wenn der Name zur aktuellen Yahoo-Angabe passt.</p>`;
}

function yearsSection(f, cur) {
  const j = f.jahre || [];
  if (!j.length) return "";
  const bw = f.bilanzwaehrung || cur;
  const abs = (v) => (v == null ? null : Math.abs(v));
  const betrag = (key, label, opt = {}) => ({ key, label, wert: (e) => big(opt.abs ? abs(e[key]) : e[key]), roh: (e) => (opt.abs ? abs(e[key]) : e[key]), farbe: opt.farbe, inv: opt.inv });
  const marge = (key, label) => ({ key, label, marge: true, wert: (e) => fmtRatio(e[key]), roh: (e) => e[key] });
  const zeilen = [
    betrag("umsatz", term("umsatz", "Umsatz")),
    betrag("nettogewinn", term("nettogewinn", "Nettogewinn"), { farbe: true }),
    { key: "eps", label: term("eps", "EPS (Gewinn je Aktie)"), wert: (e) => fmt(e.eps), roh: (e) => e.eps },
    marge("bruttomarge", term("bruttomarge", "Bruttomarge")),
    marge("operative_marge", term("op_marge", "Operative Marge")),
    marge("nettomarge", term("nettomarge", "Nettomarge")),
    betrag("fcf", term("fcf", "Free Cashflow"), { farbe: true }),
    betrag("capex", term("capex", "CapEx (Investitionen)"), { abs: true, inv: null }),
    betrag("schulden", term("schulden", "Schulden"), { inv: true }),
    betrag("cash", term("cash", "Cash")),
    { key: "aktien", label: term("verwaesserung", "Aktien (Mio.)"), wert: (e) => fmt(e.aktien == null ? null : e.aktien / 1e6, 0), roh: (e) => e.aktien, inv: true },
    betrag("rueckkaeufe", term("rueckkaeufe", "Rückkäufe"), { abs: true, inv: null }),
  ].filter((z) => j.some((e) => z.roh(e) != null));
  const delta = (z, e, vor) => {
    if (!vor) return "";
    const a = z.roh(e), b = z.roh(vor);
    if (a == null || b == null) return "";
    if (z.marge) { const d = (a - b) * 100; return `<div class="delta ${cls(d)}">${d > 0 ? "+" : ""}${fmt(d, 1)} Pp.</div>`; }
    if (b <= 0) return "";
    const d = (a / b - 1) * 100;
    if (Math.abs(d) >= 1000) return "";
    const farbe = z.inv === null ? "" : cls(z.inv ? -d : d);
    return `<div class="delta ${farbe}">${fmtPct(d, 0)}</div>`;
  };
  return `<h3 class="sub-h">Jahreszahlen</h3>
    <div class="tbl-wrap"><table class="plain years"><thead><tr><th>Geschäftsjahr</th>${j.map((e) => `<th>${e.jahr}</th>`).join("")}</tr></thead>
    <tbody>${zeilen.map((z) => `<tr><td>${z.label}</td>${j.map((e, i) => `<td><span class="${z.farbe ? cls(z.roh(e)) : ""}">${z.wert(e)}</span>${delta(z, e, j[i - 1])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="muted small">Beträge in ${esc(bw)}. Darunter klein die Veränderung zum Vorjahr, bei Margen in ${term("pp", "Prozentpunkten")}. Yahoo liefert kostenlos die letzten ~4 Geschäftsjahre. Für 10 Jahre: Geschäftsberichte auf der Investor-Relations-Seite.</p>`;
}

const POS_DE = {
  "Officer": "Führungskraft", "Director": "Board-Mitglied (Aufsicht)", "Chief Executive Officer": "CEO (Unternehmenschef)", "Chief Financial Officer": "CFO (Finanzchef)",
  "Chief Operating Officer": "COO (operativer Chef)", "Chief Technology Officer": "CTO (Technikchef)", "General Counsel": "Chefjurist/in", "President": "President (Präsident/in)",
  "Beneficial Owner of more than 10% of a Class of Security": "Großaktionär (über 10 %)", "Officer and Director": "Führungskraft und Board-Mitglied", "Chairman of the Board": "Vorsitz im Board",
};
const posDe = (p) => POS_DE[p] || p || "–";

function insiderArt(x) {
  if (x.art === "kauf") return { label: "Kauf", cls: "buy", term: "ins_kauf" };
  if (x.art === "verkauf") return { label: "Verkauf", cls: "sell", term: "ins_verkauf" };
  const t = x.text || "";
  if (/award|grant/i.test(t)) return { label: "Zuteilung", cls: "", term: "ins_zuteilung" };
  if (/gift/i.test(t)) return { label: "Schenkung", cls: "", term: "ins_geschenk" };
  if (/exercise|conversion/i.test(t)) return { label: "Optionsausübung", cls: "", term: "ins_option" };
  return { label: "Ohne Angabe", cls: "", term: "ins_ohne" };
}

function insiderSection(d) {
  const list = d.insider || [];
  if (!list.length) return "";
  const bestand = new Map((d.insider_bestand || []).map((b) => [b.person.toLowerCase().split(" ").slice(0, 2).join(" "), b]));
  const hat = (x) => bestand.get(String(x.person).toLowerCase().split(" ").slice(0, 2).join(" "));
  const seit = new Date(Date.now() - 182 * 864e5).toISOString().slice(0, 10);
  const neu = list.filter((x) => x.datum >= seit);
  const summe = (a) => neu.filter((x) => x.art === a).reduce((s, x) => s + (x.wert || 0), 0);
  const n = (a) => neu.filter((x) => x.art === a).length;
  const andere = neu.length - n("kauf") - n("verkauf");
  const zeigeBestand = list.some(hat);
  const arten = [...new Set(list.map((x) => insiderArt(x).term))];
  return `<h3 class="sub-h">${term("insider", "Insider-Transaktionen")}</h3>
    <div class="card small" style="margin-bottom:12px"><strong>Letzte 6 Monate:</strong>
      <span class="pos">${n("kauf")} Käufe${summe("kauf") ? ` (${big(summe("kauf"))} $)` : ""}</span> ·
      <span class="neg">${n("verkauf")} Verkäufe${summe("verkauf") ? ` (${big(summe("verkauf"))} $)` : ""}</span> ·
      ${andere} Vorgänge ohne Handel am Markt.
      ${n("kauf") === 0 && n("verkauf") > 0 ? `<span class="muted">Niemand hat zugekauft. Das ist bei großen Konzernen üblich und für sich allein kein Warnsignal.</span>` : ""}</div>
    <div class="tbl-wrap"><table class="plain">
      <thead><tr><th>Datum</th><th>Person</th><th>Position</th><th>Art</th><th>Aktien</th><th>Wert ($)</th>${zeigeBestand ? `<th>Hält noch (Aktien)</th>` : ""}</tr></thead>
      <tbody>${list.map((x) => { const a = insiderArt(x), b = hat(x); return `<tr>
        <td>${date(x.datum)}</td><td>${esc(x.person)}</td><td class="trunc" title="${esc(x.position)}">${esc(posDe(x.position))}</td>
        <td><button type="button" class="term badge ${a.cls}" data-term="${a.term}" title="${esc(x.text)}">${a.label}</button></td>
        <td>${fmt(x.aktien, 0)}</td><td>${big(x.wert)}</td>${zeigeBestand ? `<td title="${b && b.datum ? "Stand " + date(b.datum) : ""}">${b && b.aktien != null ? fmt(b.aktien, 0) : "–"}</td>` : ""}</tr>`; }).join("")}</tbody>
    </table></div>
    <div class="legende small">${arten.map((id) => { const e = LEX_INDEX[id]; return `<div><strong>${esc(e.name.replace("Insider: ", ""))}:</strong> ${esc(e.kurz)}</div>`; }).join("")}</div>
    ${zeigeBestand ? `<p class="muted small">„Hält noch“ = direkt gehaltene Aktien laut letzter Meldung. Bestände über Familie oder Stiftungen sind oft nicht enthalten.</p>` : ""}
    <p class="muted small">Käufe aus eigener Tasche gelten als aussagekräftiger als Verkäufe, denn verkauft wird oft aus steuerlichen oder privaten Gründen oder nach festem Plan.
      Mehrere Insider, die kurz nacheinander kaufen („Cluster“), sind das stärkste Signal.</p>`;
}

function movesSection(d, w) {
  const halter = holdersOf(w);
  const teile = [
    halter.length ? `<h3 class="sub-h">Gehalten von großen Investoren (${term("f13", "13F")})</h3>
    <div class="tbl-wrap"><table class="plain"><thead><tr><th>Investor</th><th>Wert</th><th>Anteil Depot</th><th>Veränderung</th><th>${term("stichtag", "Stichtag")}</th></tr></thead>
    <tbody>${halter.map(({ inv, p }) => `<tr><td class="wrap-text"><strong>${esc(inv.name)}</strong> <span class="sym">${esc(inv.person || "")}</span>${inv.kurz ? `<div class="sym">${esc(inv.kurz)}</div>` : ""}</td>
      <td>${big(p.wert)} $</td><td>${fmt(p.anteil, 1)} %</td><td>${changeBadge(p)}</td><td>${date(inv.stichtag)}</td></tr>`).join("")}</tbody></table></div>
    <p class="muted small">„Veränderung“ vergleicht den Stichtag mit dem Vorquartal. Der Investor kann seitdem bereits gehandelt haben. Aussagekräftig vor allem bei Investoren mit langen Haltedauern wie Berkshire, bei Hedgefonds mit vielen Umschichtungen ist der Stand oft schon überholt. Mehr über die Personen unter <a href="#/investoren">Entdecken → Große Investoren</a>.</p>` : "",
    insiderSection(d),
    d.politiker && d.politiker.length ? `<h3 class="sub-h">${term("politiker", "Politiker-Trades (US-Kongress)")}</h3>${politikTable(d.politiker, false)}
    <p class="muted small"><strong>Geringe Aussagekraft:</strong> Studien finden für Kongressmitglieder seit dem STOCK Act (2012) im Schnitt keinen verlässlichen Vorsprung, und gemeldet wird bis zu 45 Tage später. Eher Hintergrund als Signal.</p>` : "",
  ].filter(Boolean);
  return teile.join("");
}

function sourcesSection(w, f, p) {
  const usTicker = !w.symbol.includes(".");
  return `<div class="card small"><ul class="clean quellen">
      <li><strong>Kurse, Kennzahlen, Bilanzen, Management, Analysten:</strong> Yahoo Finance, automatisch mehrmals täglich. Für Yahoo gilt keine Garantie auf Richtigkeit, vor allem bei Werten außerhalb der USA.</li>
      ${usTicker && w.typ !== "etf" ? `<li><strong>Insider:</strong> SEC-Formular 4, über Yahoo Finance. <strong>Investoren:</strong> 13F-Meldungen direkt von SEC EDGAR. <strong>Politiker:</strong> STOCK-Act-Meldungen über die freie Bargo-API.</li>` : ""}
      ${p ? `<li><strong>Texte zu Geschäft, Risiken und Management:</strong> von Claude zusammengefasst aus Wissen bis etwa Mitte 2026 (Stand ${esc(p.stand || "–")}), nicht aus einem einzelnen Dokument und nicht live geprüft.</li>` : ""}
      <li><strong>Daten-Score (mit Ampel und Kennzahlen-Check), Kaufstufen, Kursrutsch:</strong> feste Regeln dieses Tools, berechnet aus den Zahlen oben. Der Branchenvergleich nutzt alle Werte aus Watchlist und „Entdecken“.</li>
    </ul></div>
    ${f && f.beschreibung ? `<div class="card" style="margin-top:12px"><h3>Offizielle Kurzbeschreibung <span class="muted small">(Yahoo, englisch)</span></h3><div class="desc small" id="desc">${esc(f.beschreibung)}</div>
      <button class="chip" id="more" style="margin-top:8px">Mehr anzeigen</button></div>` : ""}
    <div class="card links" style="margin-top:12px">
    <a href="https://finance.yahoo.com/quote/${encodeURIComponent(w.symbol)}" target="_blank" rel="noopener">Yahoo Finance</a>
    ${f && f.website ? `<a href="${esc(f.website)}" target="_blank" rel="noopener">Website des Unternehmens</a>` : ""}
    ${w.typ !== "etf" ? `<a href="https://www.google.com/search?q=${encodeURIComponent((w.langname || w.name) + " investor relations quarterly results")}" target="_blank" rel="noopener">Investor Relations</a>` : ""}
    ${usTicker && w.typ !== "etf" ? `<a href="http://openinsider.com/search?q=${encodeURIComponent(w.symbol)}" target="_blank" rel="noopener">OpenInsider</a>
      <a href="https://www.capitoltrades.com/issuers?search=${encodeURIComponent(w.symbol)}" target="_blank" rel="noopener">Politiker-Trades (Capitol Trades)</a>
      <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&company=${encodeURIComponent(w.name)}&type=10-Q" target="_blank" rel="noopener">SEC-Filings</a>` : ""}
    ${w.typ === "etf" ? `<a href="https://www.justetf.com/de/search.html?query=${encodeURIComponent(w.langname || w.name)}" target="_blank" rel="noopener">justETF</a>` : ""}
    </div>
    <p class="small" style="margin-top:20px"><button class="linkbtn neg" id="rmDetail">${esc(w.name)} entfernen …</button></p>`;
}

function politikTable(list, withName) {
  return `<div class="tbl-wrap"><table class="plain"><thead><tr><th>Gemeldet</th>${withName ? "<th>Wert</th>" : ""}<th>Politiker</th><th>Art</th><th>Betrag ($)</th><th>Handelstag</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td>${date(x.gemeldet)}</td>
      ${withName ? `<td><a href="#/wert/${encodeURIComponent(x.symbol)}">${esc(x.name || x.symbol)}</a></td>` : ""}
      <td>${esc(x.person)} <span class="sym">${esc((x.kammer || "").replace("house", "Repräsentantenhaus").replace("senate", "Senat"))} ${esc(x.staat || "")}</span></td>
      <td><span class="badge ${x.art === "kauf" ? "buy" : x.art === "verkauf" ? "sell" : ""}">${x.art === "kauf" ? "Kauf" : x.art === "verkauf" ? "Verkauf" : esc(x.art || "–")}</span></td>
      <td>${esc(x.betrag || "–")}</td><td>${date(x.datum)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="muted small">Quelle: STOCK-Act-Meldungen (House Clerk / Senate eFD) über die freie Bargo-API. Meldung bis zu 45 Tage nach dem Handel, Beträge nur als Spanne.
      Auffälliges Timing ist kein Beweis für Insiderwissen und kein Kaufsignal.</p>`;
}

function chartDefaults() {
  Chart.defaults.color = css("--muted");
  Chart.defaults.borderColor = css("--line");
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  // Achsenschrift wächst mit der Grundschrift (Einstellung und große Monitore)
  const basis = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  Chart.defaults.font.size = Math.round(12 * basis / 16 * 2) / 2;
}

const RANGES = [["1W", 7], ["1M", 30], ["1J", 365], ["5J", 1825], ["Max", 1e6]];
const gueltigerRange = (r) => (RANGES.some(([x]) => x === r) ? r : "1J");

function rangePoints(hist, range) {
  if (!hist.length) return [];
  const days = RANGES.find(([r]) => r === range)[1];
  const last = new Date(hist[hist.length - 1][0]);
  // Letzter Kurs vor dem Zeitraum als Ausgangspunkt, damit z. B. 1W wirklich eine Woche umfasst
  const cut = new Date(last.getTime() - days * 864e5).toISOString().slice(0, 10);
  let i = hist.findIndex((p) => p[0] >= cut);
  if (i < 0) return [];
  if (i > 0 && hist[i][0] > cut) i -= 1;
  return hist.slice(i);
}
function rangeChange(hist, range) {
  const pts = rangePoints(hist, range);
  return pts.length > 1 ? (pts[pts.length - 1][1] / pts[0][1] - 1) * 100 : null;
}

let priceChart = null;
function drawPrice(d, range) {
  if (priceChart) { priceChart.destroy(); charts = charts.filter((c) => c !== priceChart); }
  $app.querySelectorAll("[data-r]").forEach((b) => b.classList.toggle("on", b.dataset.r === range));
  const pts = rangePoints(d.historie, range);
  const kurz = ["1W", "1M"].includes(range);
  const w = d.item;
  const line = (y, label, color) => ({ label, data: pts.map(() => y), borderColor: color, borderWidth: 1, borderDash: [5, 4], pointRadius: 0, fill: false });
  const accent = css("--accent");
  const minP = Math.min(...pts.map((p) => p[1])), maxP = Math.max(...pts.map((p) => p[1]));
  // Kurze Zeiträume: Linien weit außerhalb würden die Kursbewegung platt drücken
  const passt = (y) => (kurz ? y >= minP * 0.95 && y <= maxP * 1.05 : y >= minP * 0.9);
  const ds = [{
    label: "Kurs", data: pts.map((p) => p[1]), borderColor: accent, borderWidth: 1.8, pointRadius: range === "1W" ? 2.5 : 0, pointBackgroundColor: accent, tension: 0.1,
    fill: true, backgroundColor: accent + "14",
  }];
  if (!kurz || passt(w.ath)) ds.push(line(w.ath, "Allzeithoch", css("--muted")));
  const colors = ["--t1-text", "--t2-text", "--t3-text", "--t4-text", "--t5-text"];
  if (w.stufe_basis === "52w" && w.hoch52 < w.ath && passt(w.hoch52)) ds.push(line(w.hoch52, "52-Wochen-Hoch", css("--muted")));
  OV.regeln.stufen.forEach((s, i) => {
    const y = basisKurs(w) * (1 - s.ab_prozent / 100);
    if (passt(y)) ds.push(line(y, `${s.name} (−${s.ab_prozent} %)`, css(colors[Math.min(i, 4)])));
  });
  const span = maxP - minP;
  const dez = span < 5 ? 2 : span < 50 ? 1 : 0;
  chartDefaults();
  priceChart = new Chart(document.getElementById("cPrice"), {
    type: "line",
    data: { labels: pts.map((p) => p[0]), datasets: ds },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { title: (it) => date(it[0].label), label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y)}` } },
      },
      scales: {
        x: { ticks: { maxTicksLimit: 7, callback(v) { const l = this.getLabelForValue(v); return kurz ? l.slice(8, 10) + "." + l.slice(5, 7) + "." : range === "1J" || range === "5J" ? l.slice(5, 7) + "/" + l.slice(2, 4) : l.slice(0, 4); } }, grid: { display: false } },
        y: { ticks: { callback: (v) => fmt(v, dez) } },
      },
    },
  });
  charts.push(priceChart);
}

function drawQuarters(q, cur) {
  chartDefaults();
  const labels = q.map((e) => { const d = new Date(e.periode); return "Q" + (Math.floor(d.getMonth() / 3) + 1) + " " + String(d.getFullYear()).slice(2); });
  const scale = Math.max(...q.map((e) => Math.abs(e.umsatz || 0))) >= 1e9 ? 1e9 : 1e6;
  const unit = scale === 1e9 ? "Mrd." : "Mio.";
  const balken = (id, key, label, farbe) => charts.push(new Chart(document.getElementById(id), {
    type: "bar",
    data: { labels, datasets: [{ label: `${label} (${unit} ${cur})`, data: q.map((e) => (e[key] == null ? null : e[key] / scale)), backgroundColor: css(farbe) }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } },
      tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y, 2)}` } } },
      scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => fmt(v, 0) } } } },
  }));
  balken("cRev", "umsatz", "Umsatz", "--accent");
  balken("cGew", "nettogewinn", "Nettogewinn", "--bar");
  const pc = (k) => q.map((e) => (e[k] == null ? null : e[k] * 100));
  charts.push(new Chart(document.getElementById("cMarg"), {
    type: "line",
    data: { labels, datasets: [
      { label: "Bruttomarge", data: pc("bruttomarge"), borderColor: css("--accent"), backgroundColor: css("--accent"), tension: 0.2 },
      { label: "Op. Marge", data: pc("operative_marge"), borderColor: css("--bar"), backgroundColor: css("--bar"), tension: 0.2 },
      { label: "Nettomarge", data: pc("nettomarge"), borderColor: css("--green"), backgroundColor: css("--green"), tension: 0.2 },
    ] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, markierung: false,
      tooltip: { callbacks: { label: (it) => `${it.dataset.label}: ${fmt(it.parsed.y, 1)} %` } } },
      scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => v + " %" } } } },
  }));
}

// ------------------------------------------------------------ Was ist eingepreist? (umgekehrte DCF-Rechnung)

// Barwert je 1 € heutigem Gewinn: n Jahre Wachstum g, danach ewig gT, abgezinst mit r
function dcfVielfaches(g, r, gT, n) {
  let summe = 0, e = 1;
  for (let t = 1; t <= n; t++) { e *= 1 + g; summe += e / Math.pow(1 + r, t); }
  return summe + (e * (1 + gT)) / (r - gT) / Math.pow(1 + r, n);
}
// Welches Wachstum steckt im Vielfachen M? Bisektion zwischen −30 % und +80 %
function dcfWachstum(M, r, gT, n) {
  let lo = -0.3, hi = 0.8;
  if (dcfVielfaches(lo, r, gT, n) > M) return { g: lo, grenze: "unten" };
  if (dcfVielfaches(hi, r, gT, n) < M) return { g: hi, grenze: "oben" };
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (dcfVielfaches(m, r, gT, n) < M) lo = m; else hi = m; }
  return { g: (lo + hi) / 2 };
}
// Bisheriges Wachstum des Gewinns je Aktie: SEC (12 Monate rollierend, bis 10 Jahre), sonst Jahreszahlen
function bisherigesWachstum(f) {
  const q = (f.sec_quartale || []).filter((x) => x.eps != null);
  const ttm = (i) => (i >= 3 ? q.slice(i - 3, i + 1).reduce((a, x) => a + x.eps, 0) : null);
  if (q.length >= 24) {
    const ende = q.length - 1, start = Math.max(3, ende - 40), a = ttm(start), b = ttm(ende);
    const jahre = (new Date(q[ende].ende) - new Date(q[start].ende)) / 3.156e10;
    if (a > 0 && b > 0 && jahre >= 4) return { g: Math.pow(b / a, 1 / jahre) - 1, jahre: Math.round(jahre), quelle: "SEC" };
  }
  const j = (f.jahre || []).filter((x) => x.eps != null);
  if (j.length >= 3 && j[0].eps > 0 && j[j.length - 1].eps > 0) {
    const n = j[j.length - 1].jahr - j[0].jahr;
    if (n >= 2) return { g: Math.pow(j[j.length - 1].eps / j[0].eps, 1 / n) - 1, jahre: n, quelle: "Jahreszahlen" };
  }
  return null;
}

function eingepreist(f, cur) {
  const box = document.getElementById("dcfBox");
  if (!box) return;
  const j = (f.jahre || [])[(f.jahre || []).length - 1] || {};
  const gleicheWaehrung = !f.bilanzwaehrung || f.bilanzwaehrung === cur;
  const basen = [];
  if (f.kgv > 0) basen.push(["gewinn", "Gewinn (KGV)", f.kgv]);
  if (f.kgv_erwartet > 0) basen.push(["erwartet", "erwarteter Gewinn", f.kgv_erwartet]);
  if (gleicheWaehrung && j.fcf > 0 && f.marktkap) basen.push(["fcf", "Free Cashflow", f.marktkap / j.fcf]);
  if (!basen.length) { box.innerHTML = ""; return; }
  const st = store.get("dcf", {}) || {};
  const zustand = { basis: basen.some((b) => b[0] === st.basis) ? st.basis : basen[0][0], r: st.r || 9, gT: st.gT ?? 2.5, n: st.n || 10 };
  const bisher = bisherigesWachstum(f);
  const ergebnis = () => {
    const [, bName, M] = basen.find((b) => b[0] === zustand.basis);
    const r = zustand.r / 100, gT = zustand.gT / 100;
    const e = dcfWachstum(M, r, gT, zustand.n);
    const gTxt = e.grenze === "unten" ? "weniger als −30 %" : e.grenze === "oben" ? "mehr als 80 %" : fmtPct(e.g * 100, 1);
    const was = bName === "Free Cashflow" ? "Free Cashflows" : bName === "erwarteter Gewinn" ? "für nächstes Jahr erwarteten Gewinns" : "Gewinns der letzten 12 Monate";
    const zellen = [7, 8, 9, 10, 11].map((rr) => { const x = dcfWachstum(M, rr / 100, gT, zustand.n); return `<td${rr === zustand.r ? ' class="on"' : ""}>${x.grenze ? (x.grenze === "oben" ? "> 80 %" : "< −30 %") : fmtPct(x.g * 100, 1)}</td>`; }).join("");
    box.querySelector("#dcfText").innerHTML = `Heute kostet die Aktie das <strong>${fmt(M, 1)}-Fache</strong> ihres ${was}.
      Damit Käufer zum heutigen Kurs auf <strong>${fmt(zustand.r, 1)} % Rendite pro Jahr</strong> kommen, müsste dieser ${zustand.n} Jahre lang um <strong>${gTxt} pro Jahr</strong> wachsen, danach um ${fmt(zustand.gT, 1)} %.`;
    box.querySelector("#dcfZeile").innerHTML = `<td>nötiges Wachstum</td>${zellen}`;
    box.querySelector("#dcfRw").textContent = fmt(zustand.r, 1) + " %";
    box.querySelector("#dcfGw").textContent = fmt(zustand.gT, 1) + " %";
    store.set("dcf", zustand);
  };
  box.innerHTML = `<div class="card dcf" style="margin:12px 0">
    <h3>${term("eingepreist", "Was ist im Kurs eingepreist?")}</h3>
    <p id="dcfText"></p>
    ${bisher ? `<p class="small">Zum Vergleich: Der Gewinn je Aktie ist in den letzten ${bisher.jahre} Jahren um <strong>${fmtPct(bisher.g * 100, 1)} pro Jahr</strong> gewachsen <span class="muted">(${bisher.quelle})</span>.</p>` : ""}
    <div class="form dcf-form">
      <label>Grundlage<select id="dcfBasis">${basen.map(([k, l, m]) => `<option value="${k}"${k === zustand.basis ? " selected" : ""}>${l} · ${fmt(m, 1)}×</option>`).join("")}</select></label>
      <label>Gewünschte Rendite: <b id="dcfRw"></b><input type="range" id="dcfR" min="5" max="14" step="0.5" value="${zustand.r}"></label>
      <label>Wachstum danach: <b id="dcfGw"></b><input type="range" id="dcfGT" min="0" max="4" step="0.5" value="${zustand.gT}"></label>
      <label>Wachstumsphase<select id="dcfN">${[5, 10, 15].map((n) => `<option value="${n}"${n === zustand.n ? " selected" : ""}>${n} Jahre</option>`).join("")}</select></label>
    </div>
    <div class="tbl-wrap" style="box-shadow:none"><table class="plain dcf-tbl"><thead><tr><th>Gewünschte Rendite</th>${[7, 8, 9, 10, 11].map((x) => `<th>${x} %</th>`).join("")}</tr></thead>
      <tbody><tr id="dcfZeile"></tr></tbody></table></div>
    <p class="muted small">So funktioniert es: Man rechnet aus, was alle künftigen Gewinne heute wert sind (abgezinst mit der gewünschten Rendite), und sucht das Wachstum, bei dem genau der heutige Kurs herauskommt. Angenommen wird, dass der Gewinn vollständig an die Aktionäre fließen könnte. Banken, Versicherungen und Firmen mit Einmaleffekten passen schlecht in dieses Schema. Eine Rechenhilfe, keine Prognose.</p></div>`;
  box.querySelector("#dcfBasis").onchange = (ev) => { zustand.basis = ev.target.value; ergebnis(); };
  box.querySelector("#dcfN").onchange = (ev) => { zustand.n = +ev.target.value; ergebnis(); };
  box.querySelector("#dcfR").oninput = (ev) => { zustand.r = +ev.target.value; ergebnis(); };
  box.querySelector("#dcfGT").oninput = (ev) => { zustand.gT = +ev.target.value; ergebnis(); };
  ergebnis();
}

function drawSecLang(sq) {
  const el = document.getElementById("cSec");
  if (!el) return;
  chartDefaults();
  const labels = sq.map((e) => { const d = new Date(e.ende); return "Q" + (Math.floor(d.getMonth() / 3) + 1) + " " + String(d.getFullYear()).slice(2); });
  const scale = Math.max(...sq.map((e) => Math.abs(e.umsatz || 0))) >= 1e9 ? 1e9 : 1e6;
  charts.push(new Chart(el, {
    data: { labels, datasets: [
      { type: "bar", label: `Umsatz (${scale === 1e9 ? "Mrd." : "Mio."} USD)`, data: sq.map((e) => (e.umsatz == null ? null : e.umsatz / scale)), backgroundColor: css("--accent"), yAxisID: "y", order: 2 },
      { type: "line", label: "Gewinn je Aktie (USD)", data: sq.map((e) => e.eps), borderColor: css("--green"), backgroundColor: css("--green"), yAxisID: "y2", tension: 0.2, pointRadius: 2, order: 1 },
    ] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, markierung: false,
      tooltip: { callbacks: { label: (it) => {
        const e = sq[it.dataIndex], yoy = it.datasetIndex === 0 ? e.umsatz_yoy : e.eps_yoy;
        return `${it.dataset.label}: ${fmt(it.parsed.y, 2)}${yoy != null ? ` (${fmtPct(yoy, 0)} zum Vorjahr)` : ""}`; } } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { ticks: { callback: (v) => fmt(v, 0) } },
        y2: { position: "right", grid: { display: false }, ticks: { callback: (v) => fmt(v, 2) } } } },
  }));
}

// ------------------------------------------------------------ Investoren (13F)

// Die Reiter (Ideen, Filter, Investoren) stehen jetzt im Untermenü „Aktien“, hier bleibt nur die Überschrift
const entdeckenTabs = (aktiv) => `<h1>${{ ideen: "Ideen", filter: "Filter", investoren: "Große Investoren" }[aktiv]}</h1>`;

// Grober Abgleich Watchlist <-> Emittentenname im 13F (dort stehen keine Ticker)
const ALIAS = { TSM: "TAIWAN SEMICONDUCTOR", GOOGL: "ALPHABET", META: "META PLATFORMS", V: "VISA INC", JPM: "JPMORGAN", NEE: "NEXTERA", AVGO: "BROADCOM", CRM: "SALESFORCE", NOW: "SERVICENOW", "ASML.AS": "ASML", "NOVO-B.CO": "NOVO-NORDISK",
  GEV: "GE VERNOVA", LRCX: "LAM RESEARCH", SPCX: "SPACE EXPLORATION", MA: "MASTERCARD", "6861.T": "KEYENCE", "000660.KS": "SK HYNIX",
  LLY: "ELI LILLY", JNJ: "JOHNSON & JOHNSON", KO: "COCA COLA CO ", UNP: "UNION PAC", GE: "GE AEROSPACE", RTX: "RTX", LMT: "LOCKHEED", AXP: "AMERICAN EXPRESS", TMUS: "T-MOBILE", DIS: "DISNEY", PG: "PROCTER", WMT: "WALMART", AMT: "AMERICAN TOWER" };
function issuerKey(w) { return (ALIAS[w.symbol] || w.name.split(" ")[0]).toUpperCase(); }
function matchWatch(name) {
  const n = (name || "").toUpperCase();
  return OV.werte.find((w) => w.typ !== "etf" && (n + " ").startsWith(issuerKey(w)));
}
function holdersOf(w) {
  if (!INV || w.typ === "etf") return [];
  const key = issuerKey(w), out = [];
  INV.investoren.forEach((inv) => inv.positionen.forEach((p) => {
    if (((p.name || "").toUpperCase() + " ").startsWith(key) && (p.wert > 0 || p.aenderung === "verkauft")) out.push({ inv, p });
  }));
  return out.sort((a, b) => b.p.wert - a.p.wert);
}
function changeBadge(p) {
  const split = p.split ? ` <span class="sym" title="Zwischen den Stichtagen gab es einen Aktiensplit, die Veränderung ist darum bereinigt">Split ${p.split >= 1 ? fmt(p.split, 0) + ":1" : "1:" + fmt(1 / p.split, 0)}</span>` : "";
  return changeBadgeRoh(p) + split;
}
function changeBadgeRoh(p) {
  if (p.aenderung === "neu") return `<span class="badge buy">Neu</span>`;
  if (p.aenderung === "verkauft") return `<span class="badge sell">Verkauft</span>`;
  if (p.aenderung === "aufgestockt") return `<span class="badge buy">+${fmt(p.delta_stueck_pct, 0)} %</span>`;
  if (p.aenderung === "reduziert") return `<span class="badge sell">${fmt(p.delta_stueck_pct, 0)} %</span>`;
  return `<span class="badge">=</span>`;
}

// Unternehmen, die mehrere der beobachteten Investoren gleichzeitig halten
function multiHolders() {
  const map = new Map();
  INV.investoren.forEach((inv) => inv.positionen.filter((p) => p.wert > 0 && p.anteil >= 0.5).forEach((p) => {
    const key = (p.name || "").toUpperCase().replace(/\b(INC|CORP|CORPORATION|CO|LTD|PLC|HLDGS?|HOLDINGS?|COM|CL [A-C]|NEW)\b\.?/g, "").replace(/\s+/g, " ").trim();
    if (!map.has(key)) map.set(key, { name: p.name, inv: [] });
    if (!map.get(key).inv.includes(inv.name)) map.get(key).inv.push(inv.name);
  }));
  const rows = [...map.values()].filter((x) => x.inv.length >= 2).sort((a, b) => b.inv.length - a.inv.length).slice(0, 20);
  if (!rows.length) return "";
  return `<h2>Von mehreren Investoren gehalten</h2>
    <p class="muted small prose">Positionen mit mindestens 0,5 % Depotanteil, die mindestens zwei der beobachteten Investoren unabhängig voneinander halten.</p>
    <div class="tbl-wrap"><table><thead><tr><th>Unternehmen</th><th>Anzahl</th><th>Investoren</th></tr></thead><tbody>
    ${rows.map((x) => { const m = matchWatch(x.name); return `<tr style="cursor:default"><td>${m ? `<a href="#/wert/${encodeURIComponent(m.symbol)}">${esc(x.name)}</a> <span class="badge watch">Watchlist</span>` : esc(x.name)}</td>
      <td>${x.inv.length}</td><td style="white-space:normal">${esc(x.inv.join(", "))}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}

// Die Chips sind nur Ansichten, bearbeiten muss man hier nichts
const INV_FILTER = [
  ["aenderungen", "Nur Änderungen", "Zeigt, was jeder Investor im letzten gemeldeten Quartal neu gekauft, aufgestockt, reduziert oder ganz verkauft hat. Unveränderte Positionen sind ausgeblendet."],
  ["watchlist", "Meine Watchlist", "Zeigt nur Aktien, die auch in deiner Watchlist stehen, egal ob sich etwas geändert hat. Die Auswahl folgt automatisch deiner Watchlist, hier musst du nichts pflegen."],
  ["top", "Größte Positionen", "Die 15 größten Positionen jedes Investors nach Wert, also worauf er am stärksten setzt."],
];

function renderInvestors() {
  if (!INV || (!INV.investoren.length && !(INV.politiker || []).length)) { $app.innerHTML = `${entdeckenTabs("investoren")}<p>Noch keine Investoren-Daten – der nächste Lauf lädt sie.</p>`; return; }
  const filt = store.get("invFilt", "aenderungen");
  const blocks = INV.investoren.map((inv) => {
    const alt = inv.stichtag < new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10);
    let pos = inv.positionen;
    if (filt === "aenderungen") pos = pos.filter((p) => p.aenderung !== "unveraendert");
    if (filt === "watchlist") pos = pos.filter((p) => matchWatch(p.name));
    const top = pos.slice(0, filt === "top" ? 15 : 25);
    const cnt = (a) => inv.positionen.filter((p) => p.aenderung === a).length;
    return `<div class="card">
      <h3>${esc(inv.name)}</h3>
      ${inv.beschreibung ? `<p class="small" style="margin:4px 0 8px">${esc(inv.beschreibung)}</p>` : ""}
      <div class="muted small">${esc(inv.person || "")} · ${term("stichtag", "Stichtag")} ${date(inv.stichtag)} · gemeldet ${date(inv.filing_datum)}
        ${inv.nur_nt_seit ? ` · <span class="neg">veraltet: meldet seit ${date(inv.nur_nt_seit)} nur noch „13F-NT“, die Positionen reicht inzwischen eine andere Gesellschaft ein</span>`
          : alt ? ` · <span class="neg">veraltet, keine neueren 13F</span>` : ""}</div>
      <div class="small" style="margin:8px 0">Depot: <strong>${big(inv.gesamtwert)} $</strong> in ${inv.positionen.filter((p) => p.wert > 0).length} Positionen ·
        <span class="pos">${cnt("neu")} neu</span>, <span class="pos">${cnt("aufgestockt")} aufgestockt</span>,
        <span class="neg">${cnt("reduziert")} reduziert</span>, <span class="neg">${cnt("verkauft")} verkauft</span></div>
      ${top.length ? `<div class="tbl-wrap"><table><thead><tr><th>Position</th><th>Wert</th><th>Anteil</th><th>Änderung</th></tr></thead><tbody>
        ${top.map((p) => { const m = matchWatch(p.name); return `<tr><td class="trunc" title="${esc(p.name)} ${esc(p.klasse || "")}">${m ? `<a href="#/wert/${encodeURIComponent(m.symbol)}">${esc(p.name)}</a> <span class="badge watch">Watchlist</span>` : esc(p.name)}</td>
          <td>${big(p.wert)}</td><td>${p.wert ? fmt(p.anteil, 1) + " %" : "–"}</td><td>${changeBadge(p)}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<p class="muted small">Keine Einträge für diesen Filter.</p>`}
      <p class="small" style="margin:8px 0 0"><a href="${esc(inv.link)}" target="_blank" rel="noopener">Alle Filings bei der SEC →</a></p>
    </div>`;
  }).join("");

  $app.innerHTML = `
    ${entdeckenTabs("investoren")}
    <p class="muted prose">Fonds mit über 100 Mio. $ müssen ihre US-Aktienpositionen quartalsweise per ${term("f13", "13F")} an die SEC melden, und zwar bis zu 45 Tage nach Quartalsende.
      Die Daten sind also verzögert und zeigen nur US-Aktien (keine Leerverkäufe). Verglichen wird jeweils mit dem Vorquartal.
      Welche Investoren hier stehen, steht in <code>config/investors.json</code>. Sag Claude Bescheid, wenn du jemanden ergänzen oder entfernen willst.</p>
    <div class="toolbar">
      ${INV_FILTER.map(([k, l]) => `<button class="chip ${k === filt ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}
    </div>
    <p class="muted small">${(INV_FILTER.find(([k]) => k === filt) || INV_FILTER[0])[2]}</p>
    <div class="grid inv-grid">${blocks}</div>
    ${multiHolders()}
    <h2>Politiker-Trades in deiner Watchlist (letzte 90 Tage)</h2>
    <p class="muted small prose">US-Kongressmitglieder (inkl. Ehepartner) müssen Aktiengeschäfte über 1.000 $ nach dem STOCK Act melden.
      Spannend als Ideenquelle, aber laut den Notizen deines Freundes: Hintergründe verstehen, nicht blind folgen.</p>
    ${INV.politiker && INV.politiker.length ? politikTable(INV.politiker.slice(0, 60), true) : `<p class="muted">Keine gemeldeten Trades in den letzten 90 Tagen.</p>`}`;
  $app.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { store.set("invFilt", b.dataset.f); renderInvestors(); }));
}

// ------------------------------------------------------------ Entdecken

const entState = { lens: store.get("entLens", "alle"), kat: "Alle", thema: "Alle", nurNeu: store.get("entNeu", true), q: "", n: 24 };
const m = (x, k) => (x.m ? x.m[k] : null);
const LENSES = [
  { id: "alle", label: "Höchster Score", info: "Alle Werte, sortiert nach Daten-Score.", test: () => true },
  { id: "qualitaet", label: "Wachstum & Qualität", info: "Umsatz wächst mindestens 10 %, operative Marge mindestens 15 %.", test: (x) => m(x, "umsatzwachstum") >= 10 && m(x, "op_marge") >= 15 },
  { id: "ruecksetzer", label: "Gute Zahlen, gefallener Kurs", info: "Mindestens 20 % unter dem 52-Wochen-Hoch, aber Umsatz wächst mindestens 5 % und das Geschäft ist profitabel. Der Kurs kann trotzdem einen guten Grund haben.", test: (x) => (x.rueckgang_52w ?? x.rueckgang_ath) >= 20 && m(x, "umsatzwachstum") >= 5 && m(x, "op_marge") > 0 },
  { id: "guenstig", label: "Günstig bewertet", info: "Erwartetes KGV bis 20 oder PEG bis 1,2, dazu Umsatz nicht schrumpfend.", test: (x) => m(x, "umsatzwachstum") >= 0 && ((m(x, "kgv_erwartet") > 0 && m(x, "kgv_erwartet") <= 20) || (m(x, "peg") > 0 && m(x, "peg") <= 1.2)) },
  { id: "trend", label: "Läuft aktuell gut", info: "Über 200-Tage-Linie und mindestens 15 % Plus in 6 Monaten, nicht stark überkauft.", test: (x) => x.abstand_sma200 > 0 && x.perf_6m >= 15 && x.heiss !== 2 },
  { id: "dividende", label: "Dividende", info: "Dividendenrendite mindestens 2,5 %, profitables Geschäft.", test: (x) => m(x, "dividende") >= 2.5 && m(x, "op_marge") > 0 },
  { id: "unbekannt", label: "Weniger bekannt", info: "Unternehmen, die viele Privatanleger kaum kennen.", test: (x) => x.bekannt === false },
];
// Die ersten vier zählen zum Daten-Score (für alle Aktien gleich), die übrigen stehen nur als Zusatz daneben
const BAUSTEINE = [["wachstum", "Wachstum"], ["profit", "Qualität"], ["bewertung", "Bewertung"], ["bilanz", "Bilanz"]];
const ZUSATZ = [["trend", "Kurstrend"], ["zahlen", "Letzte Zahlen"], ["langfrist", "Langfristig"]];
const miniBalken = (liste, b) => liste.filter(([k]) => b[k] != null).map(([k, l]) => `<div class="mini"><span>${l}</span><i class="meter"><b style="width:${b[k] * 5}%"></b></i></div>`).join("");
const miniBars = (b, mitZusatz) => {
  const z = mitZusatz ? miniBalken(ZUSATZ, b) : "";
  return `<div class="mini-bars">${miniBalken(BAUSTEINE, b)}</div>${z ? `<div class="mini-zusatz small muted">Nicht im Score, nur zur Einordnung:</div><div class="mini-bars zusatz">${z}</div>` : ""}`;
};
const scoreRang = (s) => (s && s.score_rang != null ? `höher als bei ${fmt(s.score_rang, 0)} % der Index-Aktien` : "");

function ideaCard(x) {
  const addUrl = ideeAddUrl(x);
  const b = x.bausteine || {};
  return `<article class="card idee-card">
    <div class="idee-kopf">
      <div><h3><a href="#/wert/${encodeURIComponent(x.symbol)}">${esc(x.name)}</a>
        ${x.in_watchlist ? `<span class="badge watch">Watchlist</span>` : x.bekannt === false ? `<span class="badge">wenig bekannt</span>` : ""}</h3>
        <div class="sym">${esc(x.symbol)} · ${esc(x.kategorie)}${x.thema ? " · " + esc(x.thema) : ""}</div></div>
      ${urteilBadge(x.score, true)}
    </div>
    ${x.kurz ? `<p class="small" style="margin:8px 0">${esc(x.kurz)}</p>` : ""}
    ${miniBars(b)}
    <div class="fakten small">
      <span>Umsatz <b class="${cls(m(x, "umsatzwachstum"))}">${fmtPct(m(x, "umsatzwachstum"), 0)}</b></span>
      <span>Op. Marge <b>${m(x, "op_marge") == null ? "–" : fmt(m(x, "op_marge"), 0) + " %"}</b></span>
      <span>KGV erw. <b>${fmt(m(x, "kgv_erwartet"), 1)}</b></span>
      <span>vom 52W-Hoch <b class="neg">${fmtPct(-(x.rueckgang_52w ?? x.rueckgang_ath), 0)}</b></span>
      <span>6 Mon. <b class="${cls(x.perf_6m)}">${fmtPct(x.perf_6m, 0)}</b></span>
      <span>ROIC <b>${m(x, "roic") == null ? "–" : fmt(m(x, "roic"), 0) + " %"}</b></span>
    </div>
    ${(x.plus || []).length ? `<ul class="plus small">${x.plus.slice(0, 3).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    ${(x.minus || []).length ? `<ul class="minus small">${x.minus.slice(0, 3).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    ${x.these ? `<p class="small" style="margin:8px 0 0"><strong>Mögliche These:</strong> ${esc(x.these)}</p>` : ""}
    ${x.risiko ? `<p class="small" style="margin:4px 0 0"><strong>Was dagegen spricht:</strong> ${esc(x.risiko)}</p>` : ""}
    <div class="idee-links">
      <a class="chip on" href="#/wert/${encodeURIComponent(x.symbol)}">Analyse öffnen</a>
      ${x.in_watchlist ? "" : `<a class="chip" href="${addUrl}" target="_blank" rel="noopener">＋ Zur Watchlist</a>`}
      <a class="chip" href="https://finance.yahoo.com/quote/${encodeURIComponent(x.symbol)}" target="_blank" rel="noopener">Yahoo Finance</a>
    </div>
  </article>`;
}

function renderEntdeckenListe() {
  const s = entState, lens = LENSES.find((l) => l.id === s.lens) || LENSES[0];
  const q = s.q.trim().toLowerCase();
  const rows = ENT.werte.filter((x) => lens.test(x) && (!s.nurNeu || !x.in_watchlist) && (s.kat === "Alle" || x.kategorie === s.kat) && (s.thema === "Alle" || x.thema === s.thema) &&
    (!q || [x.name, x.symbol, x.kategorie, x.thema, x.sektor, x.branche, x.kurz].join(" ").toLowerCase().includes(q)));
  document.getElementById("entInfo").textContent = `${lens.info} ${rows.length} Treffer.`;
  const box = document.getElementById("entListe");
  box.innerHTML = rows.slice(0, s.n).map(ideaCard).join("") || `<p class="muted">Keine Treffer. Lockere die Filter oder zeige auch Watchlist-Werte.</p>`;
  const mehr = document.getElementById("entMehr");
  mehr.hidden = rows.length <= s.n;
}

function renderEntdecken() {
  if (!ENT || !ENT.werte.length) { $app.innerHTML = `${entdeckenTabs("ideen")}<p>Noch keine Daten, der nächste automatische Lauf lädt sie.</p>`; return; }
  const kats = [...new Set(ENT.werte.map((x) => x.kategorie))].sort();
  const themen = [...new Set(ENT.werte.map((x) => x.thema).filter(Boolean))].sort();
  const opt = (a, sel) => ["Alle", ...a].map((k) => `<option ${k === sel ? "selected" : ""}>${esc(k)}</option>`).join("");
  $app.innerHTML = `
    ${entdeckenTabs("ideen")}
    <p class="muted prose">Ideen für die weitere Recherche, nach festen Regeln aus aktuellen Zahlen gefiltert. Jeder Wert bekommt einen ${term("score", "Daten-Score")} aus Wachstum, Qualität, Bewertung (auch im Vergleich zur eigenen Geschichte und zur Branche), Bilanz, Kurstrend, den letzten Zahlen und der langfristigen Entwicklung. Dazu stehen immer auch die Gegenargumente.</p>
    <div class="note small"><strong>Das sind keine Kaufempfehlungen.</strong> Claude ist kein zugelassener Anlageberater und kennt deine finanzielle Situation nicht. Der Score zeigt, wie die Zahlen heute aussehen, nicht wie die Aktie künftig läuft. Die Thesen sind Vermutungen, die falsch sein können.</div>
    <div class="toolbar">${LENSES.map((l) => `<button class="chip ${l.id === entState.lens ? "on" : ""}" data-lens="${l.id}">${l.label}</button>`).join("")}</div>
    <div class="toolbar">
      <input type="search" id="entQ" placeholder="Suchen: Name, Branche, Thema …" value="${esc(entState.q)}">
      <label class="feld">Branche <select id="entKat">${opt(kats, entState.kat)}</select></label>
      <label class="feld">Zukunftsthema <select id="entThema">${opt(themen, entState.thema)}</select></label>
      <label class="feld"><input type="checkbox" id="entNeu" ${entState.nurNeu ? "checked" : ""}> nur außerhalb meiner Watchlist</label>
    </div>
    <p class="muted small" id="entInfo"></p>
    <div class="grid idee-grid" id="entListe"></div>
    <p style="text-align:center;margin-top:14px"><button class="chip" id="entMehr" hidden>Mehr anzeigen</button></p>
    <p class="muted small">Ein Klick auf den Namen oder „Analyse öffnen“ zeigt Kurs, Kennzahlen und Geschäftszahlen. „Zur Watchlist“ öffnet GitHub, dort nur noch „Create“ tippen. Nach 3–5 Minuten erscheint der Wert mit allen Daten in der Übersicht. Quelle der Zahlen: Yahoo Finance. Kurzbeschreibungen und Thesen: Claude, Wissen bis etwa Mitte 2026.</p>`;
  $app.querySelectorAll("[data-lens]").forEach((b) => b.addEventListener("click", () => {
    entState.lens = b.dataset.lens; store.set("entLens", entState.lens); entState.n = 24;
    $app.querySelectorAll("[data-lens]").forEach((x) => x.classList.toggle("on", x === b));
    renderEntdeckenListe();
  }));
  const neu = (id, fn) => document.getElementById(id).addEventListener(id === "entQ" ? "input" : "change", (e) => { fn(e.target); entState.n = 24; renderEntdeckenListe(); });
  neu("entQ", (t) => { entState.q = t.value; });
  neu("entKat", (t) => { entState.kat = t.value; });
  neu("entThema", (t) => { entState.thema = t.value; });
  neu("entNeu", (t) => { entState.nurNeu = t.checked; store.set("entNeu", t.checked); });
  document.getElementById("entMehr").addEventListener("click", () => { entState.n += 24; renderEntdeckenListe(); });
  renderEntdeckenListe();
}

// ------------------------------------------------------------ Lexikon

function renderLexikon(ziel) {
  $app.innerHTML = `<div class="prose lex">
    <h1>Lexikon</h1>
    <p class="muted">Ganze Themen wie Steuern, ETFs oder Altersvorsorge stehen unter <a href="#/wissen">Wissen</a>. Hier die wichtigsten Begriffe kurz erklärt, zum Nachschlagen. Faustregeln sind nur grobe Anhaltspunkte, je nach Branche ist anderes normal.</p>
    <input type="search" id="lexQ" placeholder="Begriff suchen, z. B. PEG, KUV, Free Cashflow …">
    <nav class="toolbar lex-nav">${LEXIKON.map((g, i) => `<button class="chip" data-g="g${i}">${esc(g.gruppe.split(":")[0])}</button>`).join("")}</nav>
    ${LEXIKON.map((g, i) => `<section id="g${i}" class="lex-gruppe"><h2>${esc(g.gruppe)}</h2>
      ${g.eintraege.map((e) => `<div class="card lex-e" id="lex-${e.id}" data-such="${esc((e.name + " " + e.kurz + " " + e.text).toLowerCase())}">
        <h3>${esc(e.name)}</h3><p class="lex-kurz">${esc(e.kurz)}</p><p class="small">${esc(e.text)}</p>
        ${e.faust ? `<p class="small muted"><strong>Faustregel:</strong> ${esc(e.faust)}</p>` : ""}</div>`).join("")}</section>`).join("")}
  </div>`;
  $app.querySelectorAll("[data-g]").forEach((b) => b.addEventListener("click", () => document.getElementById(b.dataset.g).scrollIntoView({ behavior: "smooth" })));
  document.getElementById("lexQ").addEventListener("input", (ev) => {
    const q = ev.target.value.trim().toLowerCase();
    $app.querySelectorAll(".lex-e").forEach((c) => { c.hidden = !!q && !c.dataset.such.includes(q); });
    $app.querySelectorAll(".lex-gruppe").forEach((s) => { s.hidden = !s.querySelector(".lex-e:not([hidden])"); });
  });
  const el = ziel && document.getElementById("lex-" + ziel);
  if (el) { el.classList.add("treffer"); el.scrollIntoView({ block: "center" }); }
}

// ------------------------------------------------------------ Regeln

function renderRules() {
  const r = OV.regeln, cur = r.waehrung_grundbetrag || "EUR";
  const b = betraege();
  $app.innerHTML = `<div class="prose">
    <h1>Deine Kaufregeln</h1>
    <p>Lege fest, wie viel du in jeder Stufe zusätzlich investieren möchtest. Die Beträge werden sofort überall in der App übernommen und nur auf diesem Gerät gespeichert.</p>
    <div class="tbl-wrap"><table class="plain betrag-tab">
      <thead><tr><th>Stufe</th><th>Rückgang (ETF: vom Allzeithoch, Aktie: vom 52-Wochen-Hoch)</th><th>Betrag ETF (${cur})</th><th>Betrag Aktie (${cur})</th></tr></thead>
      <tbody>${r.stufen.map((s, i) => `<tr><td><span class="tier tier-${i + 1}">${esc(s.name)}</span></td>
        <td>ab −${s.ab_prozent} %</td>
        <td><input class="betrag" inputmode="decimal" data-typ="etf" data-i="${i}" value="${b.etf[i]}" aria-label="${esc(s.name)} Betrag ETF"></td>
        <td><input class="betrag" inputmode="decimal" data-typ="aktie" data-i="${i}" value="${b.aktie[i]}" aria-label="${esc(s.name)} Betrag Aktie"></td></tr>`).join("")}</tbody>
    </table></div>
    <div class="form" style="margin:12px 0"><label>Monatsbudget für Zusatzkäufe (${cur}, optional)<input id="budget" inputmode="decimal" placeholder="z. B. 500" value="${budget() ?? ""}"></label></div>
    <p class="small" id="betragSumme"></p>
    <details class="card"><summary>Alle Stufen schnell aus einem Grundbetrag berechnen</summary>
      <p class="small">Trage den Betrag für Stufe 1 ein. Die höheren Stufen werden damit vervielfacht (${r.stufen.map((s) => s.faktor + "×").join(", ")}).</p>
      <div class="form">
        <label>Grundbetrag ETF<input id="grundEtf" inputmode="decimal" value="${b.etf[0]}"></label>
        <label>Grundbetrag Aktie<input id="grundAktie" inputmode="decimal" value="${b.aktie[0]}"></label>
        <button class="chip on" id="grundGo">Stufen berechnen</button>
        <button class="chip" id="grundReset">Auf Vorgabe zurücksetzen</button>
      </div>
    </details>
    <p class="muted small">Die Prozent-Grenzen der Stufen stehen in <code>config/rules.json</code> und lassen sich dort auf GitHub ändern. Neu erreichte Stufen stehen im Telegram-Wochenbericht. Das Tool kauft nichts, die Beträge sind nur deine eigene Merkhilfe.</p>

    <h2>Was die Forschung zu „Buy the Dip“ sagt</h2>
    <ul>
      <li><strong>Reines Warten auf Rücksetzer schneidet meist schlechter ab als ein fester Sparplan.</strong>
        In langfristigen Rückrechnungen für den US-Markt lag selbst ein Anleger, der jeden Tiefpunkt kennt, in über 70 % der 40-Jahres-Zeiträume hinter dem monatlichen Sparplan.
        Der Grund: Märkte steigen meist, und das Geld liegt beim Warten ungenutzt herum.</li>
      <li><strong>Auch wissenschaftliche Studien finden keinen verlässlichen Vorteil</strong> von Dip-Strategien gegenüber passivem Investieren.</li>
      <li><strong>Gängig ist deshalb eine Kombination:</strong> Der Sparplan läuft immer weiter. Zusätzlich wird eine <em>Reserve</em> gestaffelt eingesetzt, wenn ein Wert X % unter dem Allzeithoch steht.
        So nutzt du Rücksetzer, ohne den Sparplan zu verpassen. Genau das bildet dieses Tool ab: Die Stufe zeigt, wie viel <em>zusätzlich</em> die Regel vorsieht.</li>
      <li><strong>Einzelaktien sind anders als Indizes.</strong> Ein Index erholt sich historisch immer, eine Einzelaktie nicht unbedingt.
        Ein Rückgang von 50 % bei einer Aktie kann auch einen echten Grund haben. Deshalb stehen die Quartalszahlen und die Trend-Ampel direkt daneben.
        Fallender Kurs <em>und</em> gute Zahlen ist eine andere Lage als fallender Kurs <em>und</em> schrumpfender Umsatz.</li>
      <li><strong>Normale Schwankung:</strong> Rückgänge von 10 % kommen bei breiten Indizes etwa einmal im Jahr vor, 20 % und mehr seltener, 30 %+ nur in echten Krisen.
        Bei Einzelaktien sind 30–50 % deutlich häufiger. Deshalb sind getrennte Grundbeträge für ETFs und Aktien sinnvoll.</li>
      <li><strong>Insider-Käufe</strong> (Manager kaufen eigene Aktien mit eigenem Geld) zeigen in Studien eine Überrendite, besonders wenn mehrere gleichzeitig kaufen.
        Verkäufe sagen dagegen wenig aus.</li>
    </ul>
    <h2>Haben die Kaufstufen in der Vergangenheit etwas gebracht?</h2>
    <p>Die Regel wird rückwirkend auf bis zu 20 Jahre Kursgeschichte angewendet. Jeder Rückgang zählt je Stufe nur einmal: Dieselbe Stufe meldet sich erst wieder, wenn sich der Kurs bis zur halben Schwelle erholt hat.</p>
    <div id="rbGesamt"><p class="muted small">Lädt …</p></div>
    <p class="small"><strong>Getestet: Stufen passend zur Schwankung jeder Aktie.</strong> Statt fester −10/−20/−30 % beginnt eine Stufe dort, wo die Aktie in den 10 Jahren davor nur selten so tief stand (Stufe 1: an 40 % der Tage, Stufe 5: an 2,5 %). Ruhige Aktien erreichen Stufen dann früher, stark schwankende später. In einer Stichprobe von 70 zufälligen Index-Aktien über 20 Jahre schnitt das bei jeder Stufe schlechter ab als die festen Grenzen (12 Monate, Median gegenüber Ø aller Tage, Stufe 4: +7,8 statt +12,5 Pp.). Deshalb bleiben die festen Stufen. Die Spalte oben wird mit jedem Lauf über alle Index-Aktien neu gerechnet.</p>
    <p class="small"><strong>Was die Zahlen nahelegen:</strong> Stufe 1 (−10 %) war im Rückblick ungefähr so gut wie ein beliebiger Tag. Ein Vorsprung zeigte sich erst bei tiefen Rückgängen, und dort vor allem bei Firmen, die es heute noch gibt.</p>
    <div class="note small"><strong>Was dieser Rückblick nicht kann:</strong> Alle Gruppen enthalten nur Firmen, die es heute noch gibt. Pleiten und aus dem Index gefallene Firmen fehlen, das Ergebnis ist deshalb eher zu gut.
      Die Ampel-Sperre lässt sich nur für Zeiträume nachbilden, für die alte Quartalszahlen vorliegen (US-Aktien über die SEC). Steuern und Gebühren fehlen.
      Forschung zum Vergleich: Werte nahe am 52-Wochen-Hoch entwickelten sich in Studien im Schnitt eher besser als weit darunter (George &amp; Hwang, 2004), und reines Warten auf Rücksetzer lag in Rückrechnungen meist hinter einem festen Sparplan.</div>

    <h2>Wann verkaufen? Hinweis „Überkauft“</h2>
    <p>Das Tool markiert Werte als <span class="badge hot">▲ überkauft</span> bzw. <span class="badge hot2">▲ stark überkauft</span>.
      Gemessen wird jeder Wert an seiner eigenen Kursgeschichte, weil eine Konsumaktie und eine Chipaktie sehr unterschiedlich weit von ihrer 200-Tage-Linie abweichen. Die Werte stehen auch im Telegram-Wochenbericht. Aktuelle Regeln:</p>
    ${(() => { const u = r.ueberkauft || {}, m = u.mindestens || {};
      return `<div class="tbl-wrap"><table class="plain"><thead><tr><th>Hinweis</th><th class="wrap-text">Abstand zur 200-Tage-Linie höher als an … der Handelstage (letzte ${u.jahre || 4} Jahre)</th><th>oder RSI (14) ab</th></tr></thead><tbody>
        <tr><td><span class="badge hot">▲ überkauft</span></td><td class="wrap-text">${u.perzentil || 90} %, mindestens +${m.aktie || 10} % (Aktie) bzw. +${m.etf || 5} % (ETF)</td><td>${u.rsi || 70}</td></tr>
        <tr><td><span class="badge hot2">▲ stark überkauft</span></td><td class="wrap-text">${u.perzentil_stark || 98} %</td><td>${u.rsi_stark || 80}</td></tr>
      </tbody></table></div>`; })()}
    <p><strong>Wichtig: Das ist bewusst kein Verkaufssignal.</strong> Was Forschung und Praxis dazu sagen:</p>
    <ul>
      <li><strong>Gewinner zu früh zu verkaufen ist einer der häufigsten Anlegerfehler</strong> („Dispositionseffekt“). In einer bekannten Studie (Odean, 1998) entwickelten sich die verkauften Gewinneraktien
        im Folgejahr besser als die behaltenen Verliereraktien. Starke Unternehmen bleiben oft lange „überkauft“.</li>
      <li><strong>Steuern:</strong> Jeder Verkauf mit Gewinn kostet in Deutschland ~26,4 % Abgeltungsteuer inkl. Soli (über dem Freibetrag von 1.000 €).
        Wer hält, lässt den Steuerbetrag weiter mitarbeiten.</li>
      <li><strong>Breite ETFs</strong> verkauft man in der Regel nicht wegen hoher Kurse, sondern erst, wenn man das Geld braucht (oder zum Umschichten).</li>
      <li><strong>Gute Gründe für einen (Teil-)Verkauf einer Aktie</strong> sind eher:
        <ol>
          <li>Die Investmentthese ist kaputt (Umsatz bricht ein, Burggraben weg, Management enttäuscht). Steht im Profil unter „Die These wäre falsch, wenn …“.</li>
          <li>Die Position ist durch den Anstieg zu groß geworden, z. B. über 10–15 % des Depots. Dann ist <em>Rebalancing</em> (teilweise zurückschneiden) ein bewährter Ansatz.</li>
          <li>Die Bewertung ist extrem geworden (z. B. KGV weit über dem eigenen Durchschnitt und dem der Konkurrenz), während das Wachstum nachlässt.</li>
          <li>Es gibt eine klar bessere Verwendung für das Geld.</li>
        </ol></li>
      <li>Eine einfache Faustregel mancher Anleger: Bei „stark überkauft“ einen <em>kleinen Teil</em> (z. B. 10–25 %) mitnehmen und den Rest laufen lassen. Das ist ein Kompromiss zwischen Gier und Angst, keine optimale Strategie.</li>
    </ul>

    <div class="note small">Dieses Tool zeigt Daten und wendet deine selbst gewählten Regeln an. Es ist keine Anlageberatung und kauft oder verkauft nichts.
      Die Beträge legst du selbst fest, entscheide, was zu deiner Situation passt.</div>
  </div>`;
  rueckblickGesamt();
  const summe = () => {
    const betroffen = sichtbar().filter((w) => w.stufe > 0);
    const gesamt = betroffen.reduce((a, w) => a + betragFuer(w), 0), b = budget();
    document.getElementById("betragSumme").innerHTML = `Aktuell stehen <strong>${betroffen.length} Werte</strong> in einer Stufe. Würdest du überall deinen Betrag einsetzen, wären das <strong>${fmt(gesamt, 0)} ${cur}</strong>${b ? (gesamt > b ? `, also mehr als dein Budget von ${fmt(b, 0)} ${cur}` : `, das passt in dein Budget von ${fmt(b, 0)} ${cur}`) : ""}. Das soll zeigen, wie weit dein freies Geld reicht. Es ist kein Vorschlag, alles zu kaufen.`;
  };
  document.getElementById("budget").addEventListener("input", (e) => {
    const v = zahl(e.target.value);
    if (e.target.value.trim() === "") store.set("budget", null);
    else if (v != null && v >= 0) store.set("budget", v);
    else return;
    summe();
  });
  $app.querySelectorAll(".betrag").forEach((f) => f.addEventListener("input", () => {
    const akt = betraege();
    const v = zahl(f.value);
    if (v == null || v < 0) return;
    akt[f.dataset.typ][+f.dataset.i] = v;
    store.set("betraege", akt);
    applyBetraege();
    summe();
  }));
  document.getElementById("grundGo").addEventListener("click", () => {
    const e = zahl(document.getElementById("grundEtf").value), a = zahl(document.getElementById("grundAktie").value);
    if (e == null || a == null) return;
    store.set("betraege", { etf: r.stufen.map((s) => e * s.faktor), aktie: r.stufen.map((s) => a * s.faktor) });
    applyBetraege();
    renderRules();
  });
  document.getElementById("grundReset").addEventListener("click", () => { store.set("betraege", {}); applyBetraege(); renderRules(); });
  summe();
}

// ------------------------------------------------------------ Router

let warUebersicht = false, ovScroll = 0;

// Eigener Verlauf, damit „Zurück“ zur vorherigen Seite führt und nicht immer zur Übersicht.
// Unterseiten von Vergleich und Lexikon zählen als eine Seite.
const verlauf = [];
const seite = (h) => (h.startsWith("#/wert/") || h.startsWith("#/etf/x/") || h.startsWith("#/kurz/") ? h : h.startsWith("#/etf/") ? "#/etf/" + h.split("/")[2] : "#/" + (h.split("/")[1] || ""));
const SEITEN = { "#/": "Start", "#/watchlist": "Watchlist", "#/entdecken": "Ideen", "#/investoren": "Investoren", "#/filter": "Filter", "#/alarme": "Preisalarme",
  "#/vergleich": "Vergleich", "#/lexikon": "Lexikon", "#/regeln": "Kaufregeln", "#/dividenden": "Dividenden", "#/depot": "Mein Depot", "#/einstellungen": "Einstellungen", "#/etf": "ETFs", "#/rechner": "Rechner" };
function seitenName(h) {
  if (h.startsWith("#/rechner/")) { const r = rechnerNach(h.split("/")[2]); return r ? r.titel : "Rechner"; }
  if (h.startsWith("#/kurz/")) { const sym = decodeURIComponent(h.slice(7)); const x = BREIT && BREIT.werte.find((w) => w.symbol === sym); return x ? x.name : sym; }
  if (h.startsWith("#/etf/x/")) { const e = etfNach(decodeURIComponent(h.split("/")[3])); return e ? e.name : "ETF"; }
  if (h.startsWith("#/etf/")) { const s = ETF_SEITEN.find(([z]) => "#/" + z === seite(h)); return s ? s[1] : "ETFs"; }
  if (!h.startsWith("#/wert/")) return SEITEN[seite(h)] || "Start";
  const sym = decodeURIComponent(h.slice(7));
  const w = OV.werte.find((x) => x.symbol === sym) || (ENT && ENT.werte.find((x) => x.symbol === sym));
  return w ? w.name : sym;
}
// Hauptbereiche mit ihren Unterseiten. Hauptseiten zeigen das Untermenü, Detailseiten den Zurück-Link.
const BEREICHE = {
  aktien: [["watchlist", "Watchlist"], ["depot", "Mein Depot"], ["entdecken", "Ideen"], ["filter", "Filter"], ["investoren", "Große Investoren"], ["vergleich", "Vergleich"], ["alarme", "Alarme"], ["dividenden", "Dividenden"]],
  rechner: RECHNER_GRUPPEN.map(([id, name]) => ["rechner/" + id, name]),
  etf: ETF_SEITEN,
};
const HAUPTSEITEN = ["#/", "#/watchlist", "#/entdecken", "#/filter", "#/investoren", "#/vergleich", "#/alarme", "#/dividenden", "#/depot", "#/etf", "#/etf/vergleich", "#/etf/sparplan", "#/etf/mix", "#/rechner", "#/wissen", "#/lexikon", "#/regeln", "#/einstellungen"];
function zurueckSetzen(h) {
  const p = seite(h), n = verlauf.length;
  if (n >= 2 && seite(verlauf[n - 2]) === p) verlauf.pop();
  else if (n && seite(verlauf[n - 1]) === p) verlauf[n - 1] = h;
  else verlauf.push(h);
  const nav = document.getElementById("zurueck");
  // Gruppenseiten der Rechner zählen als Hauptseite, einzelne Rechner bekommen den Zurück-Link
  const rechnerGruppe = h.startsWith("#/rechner/") && RECHNER_GRUPPEN.some(([id]) => id === h.split("/")[2]);
  // Unterseiten von Vergleich und Lexikon zählen zu ihrer Hauptseite
  nav.hidden = HAUPTSEITEN.includes(h === "#" ? "#/" : h) || HAUPTSEITEN.includes(p) && !h.startsWith("#/rechner/") && !h.startsWith("#/etf/x/") || rechnerGruppe;
  if (nav.hidden) return;
  // Direkt geöffnete Ideen führen zurück zu „Ideen“, Rechner zur Rechner-Übersicht, alles andere zur Watchlist
  const sym = h.startsWith("#/wert/") ? decodeURIComponent(h.slice(7)) : null;
  const idee = sym && !OV.werte.some((x) => x.symbol === sym) && ENT && ENT.werte.some((x) => x.symbol === sym);
  const vorher = verlauf[verlauf.length - 2];
  const ziel = vorher || (h.startsWith("#/rechner/") ? "#/rechner" : h.startsWith("#/etf/x/") ? "#/etf" : h.startsWith("#/kurz/") ? "#/filter" : idee ? "#/entdecken" : "#/watchlist");
  nav.innerHTML = `<a class="back" href="${esc(ziel)}">← ${esc(seitenName(ziel))}</a>${seite(ziel) !== "#/" ? ` <a class="back home" href="#/">Start</a>` : ""}`;
}
function bereichSetzen(h, bereich) {
  const nav = document.getElementById("bereich");
  const liste = BEREICHE[bereich];
  const detail = h.startsWith("#/wert/") || h.startsWith("#/kurz/") || h.startsWith("#/etf/x/") || (h.startsWith("#/rechner/") && !RECHNER_GRUPPEN.some(([id]) => id === h.split("/")[2]));
  nav.hidden = !liste || detail;
  if (nav.hidden) return;
  // Aktiv ist der Eintrag mit der längsten passenden Adresse (z. B. „etf/vergleich“ vor „etf“)
  const passt = (z) => h === "#/" + z || h.startsWith("#/" + z + "/");
  const bester = liste.map(([z]) => z).filter(passt).sort((x, y) => y.length - x.length)[0];
  const aktiv = (ziel) => ziel === bester;
  nav.innerHTML = `<div class="bereich-chips">${bereich === "rechner" ? `<a class="chip ${h === "#/rechner" ? "on" : ""}" href="#/rechner">Alle</a>` : ""}${liste.map(([ziel, name]) =>
    `<a class="chip ${aktiv(ziel) ? "on" : ""}" href="#/${ziel}">${esc(name)}</a>`).join("")}</div>`;
  const on = nav.querySelector(".chip.on");
  if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
}
const GRUPPE_MEHR = ["wissen", "lexikon", "regeln", "einstellungen"];
const TAB_BEREICH = { watchlist: "aktien", entdecken: "aktien", filter: "aktien", investoren: "aktien", vergleich: "aktien", alarme: "aktien", dividenden: "aktien", depot: "aktien", wert: "aktien", kurz: "aktien", etf: "etf", rechner: "rechner", wissen: "mehr", lexikon: "mehr", regeln: "mehr", einstellungen: "mehr", start: "start" };

function route() {
  destroyCharts(); priceChart = null; hideTerm();
  const h = location.hash || "#/";
  // Position in der Watchlist merken, damit „zurück“ nicht wieder oben landet
  if (warUebersicht) ovScroll = scrollY;
  const zurueck = h.startsWith("#/wert/") ? false : ovScroll;
  const tab = ["watchlist", "investoren", "filter", "regeln", "entdecken", "wissen", "lexikon", "vergleich", "alarme", "dividenden", "depot", "etf", "rechner", "wert", "kurz", "einstellungen"].find((t) => h.startsWith("#/" + t)) || "start";
  let bereich = TAB_BEREICH[tab];
  // ETFs aus der Watchlist gehören zum Bereich ETFs
  if (tab === "wert") { const w = OV.werte.find((x) => x.symbol === decodeURIComponent(h.slice(7))); if (w && w.typ === "etf") bereich = "etf"; }
  document.querySelectorAll("#tabs > a").forEach((a) => a.classList.toggle("active", a.dataset.tab === bereich));
  document.querySelectorAll("#mehrMenu a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  document.getElementById("mehrBtn").classList.toggle("active", GRUPPE_MEHR.includes(tab));
  document.getElementById("mehrMenu").hidden = true;
  document.getElementById("einstBtn").classList.toggle("active", tab === "einstellungen");
  const teile = h.split("/").map(decodeURIComponent);
  zurueckSetzen(h);
  bereichSetzen(h, bereich);
  warUebersicht = false;
  window.scrollTo(0, 0);
  besuchVormerken(h);
  if (tab === "wert") return renderDetail(decodeURIComponent(h.slice(7)));
  if (tab === "kurz") return renderKurz(decodeURIComponent(h.slice(7)));
  if (tab === "investoren") return renderInvestors();
  if (tab === "filter") return renderFilter();
  if (tab === "regeln") return renderRules();
  if (tab === "einstellungen") return renderEinstellungen();
  if (tab === "entdecken") return renderEntdecken();
  if (tab === "wissen") return renderWissen(teile[2]);
  if (tab === "lexikon") return renderLexikon(teile[2]);
  if (tab === "vergleich") return renderVergleich(teile[2], teile[3]);
  if (tab === "alarme") return renderAlarme();
  if (tab === "dividenden") return renderDividenden();
  if (tab === "depot") return renderDepot();
  if (tab === "etf") return renderEtfBereich(teile);
  if (tab === "rechner") return renderRechner(teile[2], teile[3]);
  if (tab === "start") return renderStart();
  renderOverview();
  warUebersicht = true;
  if (zurueck) window.scrollTo(0, zurueck);
}

async function init() {
  setupDarstellung();
  startseiteAnwenden();
  try {
    OV = await getJSON("data/overview.json");
  } catch (e) {
    $app.innerHTML = `<div class="card"><h3>Noch keine Daten</h3><p class="muted">Die Datei <code>data/overview.json</code> fehlt. Der erste automatische Lauf hat vermutlich noch nicht stattgefunden.</p></div>`;
    return;
  }
  try { INV = await getJSON("data/investoren.json"); } catch { INV = null; }
  try { ENT = await getJSON("data/entdecken.json"); } catch { ENT = null; }
  breitDaten(); // Index-Aktien für Suche und Filter im Hintergrund laden
  applyBetraege();
  setupNav();
  document.getElementById("stand").textContent = "Stand: " + new Date(OV.aktualisiert).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) +
    (OV.fehler && OV.fehler.length ? ` · ${OV.fehler.length} Werte nicht geladen: ${OV.fehler.map((f) => f.symbol).join(", ")}` : "") +
    (OV.speicherfehler ? " · ⚠️ Zustand konnte nicht gespeichert werden, Meldungen können doppelt kommen" : "") +
    (OV.telegram && OV.telegram.ok === false ? ` · ⚠️ Telegram geht nicht: ${OV.telegram.hinweis}` : "");
  // Als Handy-App bleibt die Seite im Hintergrund offen. Beim Zurückkehren neu laden, sonst bleibt ein alter Stand stehen.
  const geladen = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - geladen > 5 * 60 * 1000) location.reload();
  });
  addEventListener("hashchange", route);
  route();
}

init();
