"use strict";

// ------------------------------------------------------------ Baukasten der Finanzrechner
// Felder, Rechenhilfen und die Darstellung (Eingaben, Ergebnis, Diagramm, Tabelle, Vergleich, Teilen, CSV).
// Die einzelnen Rechner stehen in rechner.js. Alles läuft nur im Browser, Eingaben bleiben auf diesem Gerät.
// Nutzt Hilfsfunktionen aus app.js (fmt, fmtPct, esc, css, store, charts, chartDefaults) erst beim Aufruf.

// ------------------------------------------------------------ Zahlen und Formate

const eur = (v, d = 0) => (v == null || !isFinite(v) ? "–" : fmt(v, d) + " €");
const eurKurz = (v) => (v == null || !isFinite(v) ? "–" : Math.abs(v) >= 1e6 ? fmt(v / 1e6, 2) + " Mio. €" : fmt(v, 0) + " €");
const monatsZins = (pa) => Math.pow(1 + pa / 100, 1 / 12) - 1;
const realZins = (r, i) => ((1 + r / 100) / (1 + i / 100) - 1) * 100;
const jahreMonatenDat = (m) => { m = Math.round(m); const j = Math.floor(m / 12), r = m % 12; return `${j} Jahren${r ? ` ${r} Monat${r > 1 ? "en" : ""}` : ""}`; };
const jahreMonate = (m) => { m = Math.round(m); const j = Math.floor(m / 12), r = m % 12; return `${j} Jahre${r ? ` ${r} Monat${r > 1 ? "e" : ""}` : ""}`; };
// Deutsche Schreibweise: „300.000“ und „2,5“. Ein Punkt mit genau drei Ziffern danach gilt als Tausenderpunkt.
const zahlDe = (v) => {
  let t = String(v ?? "").replace(/[\s€%]/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d*)?$/.test(t)) t = t.replace(/\./g, "");
  t = t.replace(",", ".");
  if (t === "" || t === "-" || isNaN(+t)) return null;
  return +t;
};
const zahlText = (v) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 }).format(v);
const hinweisText = (t) => `<p class="muted small r-hinweis">${t}</p>`;
const FORMATE = {
  text: (v) => esc(v), eur: (v) => eur(v), eur2: (v) => eur(v, 2), zahl0: (v) => fmt(v, 0), zahl1: (v) => fmt(v, 1), zahl2: (v) => fmt(v, 2),
  pct1: (v) => (v == null ? "–" : fmt(v, 1) + " %"), jahr: (v) => esc(v),
};

// ------------------------------------------------------------ Steuern

const STEUER = 0.26375;            // Abgeltungsteuer 25 % + Soli 5,5 % darauf, ohne Kirchensteuer
const STEUER_AKTIEN_ETF = STEUER * 0.7; // Aktien-ETF: 30 % Teilfreistellung
const BASISZINS = 3.2;             // Basiszins Vorabpauschale 2026 (BMF-Schreiben vom 13.01.2026)
// Abgeltungsteuer mit Soli und Kirchensteuer. Die Kirchensteuer ist abziehbar, deshalb sinkt die Abgeltungsteuer: 25 % ÷ (1 + 0,25 × k)
const steuerSatz = (kirche) => { const k = (+kirche || 0) / 100; return 0.25 / (1 + 0.25 * k) * (1.055 + k); };
const TEILFREI = [
  ["aktien", "Aktien-ETF oder Aktienfonds (30 % steuerfrei)", 0.3], ["misch", "Mischfonds (15 % steuerfrei)", 0.15],
  ["immo", "Immobilienfonds (60 % steuerfrei)", 0.6], ["immoAusl", "Immobilienfonds Ausland (80 % steuerfrei)", 0.8],
  ["sonst", "Anleihen-, Geldmarkt-, Rohstoff-ETF (0 %)", 0], ["einzel", "Einzelaktien, Zinsen (0 %)", 0],
];
const tfQuote = (k) => (TEILFREI.find((x) => x[0] === k) || TEILFREI[0])[2];
const PAUSCH = [["1000", "1.000 € (ledig)"], ["2000", "2.000 € (verheiratet)"], ["0", "schon ausgeschöpft"]];
const KIRCHE = [["0", "keine"], ["8", "8 % (Bayern, Baden-Württemberg)"], ["9", "9 % (übrige Länder)"]];
const INTERVALLE = [["12", "monatlich"], ["4", "vierteljährlich"], ["2", "halbjährlich"], ["1", "jährlich"]];
const intervallWort = (n) => ({ 12: "monatlich", 4: "vierteljährlich", 2: "halbjährlich", 1: "jährlich" }[+n] || "monatlich");
const proIntervall = (n) => ({ 12: "pro Monat", 4: "pro Quartal", 2: "pro Halbjahr", 1: "pro Jahr" }[+n] || "pro Monat");

// Grunderwerbsteuer je Bundesland in %, Stand 2026 (ohne Gewähr, Länder ändern die Sätze gelegentlich)
const GRUNDERWERB = [
  ["Baden-Württemberg", 5.0], ["Bayern", 3.5], ["Berlin", 6.0], ["Brandenburg", 6.5], ["Bremen", 5.5], ["Hamburg", 5.5],
  ["Hessen", 6.0], ["Mecklenburg-Vorpommern", 6.0], ["Niedersachsen", 5.0], ["Nordrhein-Westfalen", 6.5], ["Rheinland-Pfalz", 5.0],
  ["Saarland", 6.5], ["Sachsen", 5.5], ["Sachsen-Anhalt", 5.0], ["Schleswig-Holstein", 6.5], ["Thüringen", 5.0],
];
const grunderwerbSatz = (land) => (GRUNDERWERB.find(([l]) => l === land) || GRUNDERWERB[9])[1];

// ------------------------------------------------------------ Lösen und Rechnen

// Größter x im Bereich, für den ok(x) noch gilt (ok muss von wahr nach falsch wechseln)
function groessterWert(ok, lo, hi, schritte = 60) {
  if (!ok(lo)) return null;
  if (ok(hi)) return hi;
  for (let i = 0; i < schritte; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return lo;
}
// Kleinster x im Bereich, für den ok(x) gilt (ok wechselt von falsch nach wahr)
function kleinsterWert(ok, lo, hi, schritte = 60) {
  if (ok(lo)) return lo;
  if (!ok(hi)) return null;
  for (let i = 0; i < schritte; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return hi;
}
// Monatliche Rate eines Annuitätenkredits
const annuitaet = (betrag, zinsPa, monate) => {
  const r = zinsPa / 100 / 12;
  return r === 0 ? betrag / monate : (betrag * r) / (1 - Math.pow(1 + r, -monate));
};
// Barwert einer jährlichen Zahlung von 1 über n Jahre (vorschüssig)
const rentenBarwert = (n, rPct) => { const r = rPct / 100; if (n <= 0) return 0; return Math.abs(r) < 1e-9 ? n : (1 - Math.pow(1 + r, -n)) / r * (1 + r); };

// Sparplan Monat für Monat, mit Intervall, Dynamik, Kosten, Gebühren und drei Steuer-Varianten
function sparSim(p) {
  const M = Math.max(1, Math.round(p.jahre * 12));
  const schritt = 12 / (+p.intervall || 12);
  const r = ((p.rendite || 0) - (p.kosten || 0)) / 100;
  const rm = monatsZins(r * 100);
  const tf = tfQuote(p.fonds), satz = steuerSatz(p.kirche), pausch = +(p.pausch ?? 1000) || 0;
  const art = p.steuerArt || "keine";
  let wert = p.start || 0, ein = wert, basis = wert, rate = p.rate || 0, vpSumme = 0, steuerSumme = 0, zinsAuf = 0, wertJA = wert, einJahr = 0, gebuehren = 0;
  const jahre = [{ j: 0, wert, ein, steuer: 0, einJahr: 0 }], monate = [];
  const zahlen = () => { const g = Math.min(rate, p.gebuehr || 0); wert += rate - g; gebuehren += g; ein += rate; basis += rate - g; einJahr += rate; };
  for (let m = 1; m <= M; m++) {
    const ende = p.zeitpunkt === "ende";
    const faellig = ende ? m % schritt === 0 : (m - 1) % schritt === 0;
    if (faellig && !ende) zahlen();
    if (p.zinsGutschrift === "jahr") { zinsAuf += wert * r / 12; if (m % 12 === 0 || m === M) { wert += zinsAuf; zinsAuf = 0; } }
    else wert *= 1 + rm;
    if (faellig && ende) zahlen();
    if (m % 12 === 0) {
      let st = 0;
      if (art === "vorab") {
        const vp = Math.max(0, Math.min(wertJA * (p.basiszins ?? BASISZINS) / 100 * 0.7, wert - wertJA - einJahr));
        vpSumme += vp; st = Math.max(0, vp * (1 - tf) - pausch) * satz;
      } else if (art === "aussch") {
        const aus = wert * (p.aussch || 0) / 100;
        st = Math.max(0, aus * (1 - tf) - pausch) * satz; basis += aus - st;
      }
      wert -= st; steuerSumme += st;
      jahre.push({ j: m / 12, wert, ein, steuer: steuerSumme, einJahr });
      rate *= 1 + (p.dynamik || 0) / 100; wertJA = wert; einJahr = 0;
    }
    monate.push({ m, wert, ein });
  }
  if (M % 12) jahre.push({ j: +(M / 12).toFixed(2), wert, ein, steuer: steuerSumme, einJahr });
  let steuerEnde = 0;
  if (art !== "keine") steuerEnde = Math.max(0, (wert - basis - vpSumme) * (1 - tf) - pausch) * satz;
  return { jahre, monate, wert, ein, steuerLaufend: steuerSumme, steuerEnde, netto: wert - steuerEnde, gebuehren };
}

// Einkommensteuer nach § 32a EStG, Tarif 2026. splitting = Ehepaar (Zusammenveranlagung)
function einkommensteuer(zve, splitting) {
  if (splitting) return 2 * einkommensteuer(zve / 2, false);
  const x = Math.floor(Math.max(0, zve));
  if (x <= 12348) return 0;
  if (x <= 17799) { const y = (x - 12348) / 1e4; return Math.floor((914.51 * y + 1400) * y); }
  if (x <= 69878) { const z = (x - 17799) / 1e4; return Math.floor((173.10 * z + 2397) * z + 1034.87); }
  if (x <= 277825) return Math.floor(0.42 * x - 11135.63);
  return Math.floor(0.45 * x - 19470.38);
}
// Solidaritätszuschlag mit Freigrenze 2026 (20.350 €, Ehepaare doppelt) und Milderungszone
function soli(est, splitting) {
  const frei = splitting ? 40700 : 20350;
  return est <= frei ? 0 : Math.min(est * 0.055, (est - frei) * 0.119);
}
// Einkommensteuer + Soli + Kirchensteuer (Prozent der Einkommensteuer)
const steuerGesamt = (zve, splitting, kirche) => { const e = einkommensteuer(zve, splitting); return e + soli(e, splitting) + e * (+kirche || 0) / 100; };

// ------------------------------------------------------------ Felder
// extra: hilfe, regler [min, max, schritt], erweitert (unter „Erweiterte Einstellungen“), wenn (v) => sichtbar?

const feld = (id, label, wert, einheit, extra = {}) => ({ id, label, wert, einheit, ...extra });
const wahl = (id, label, wert, optionen, extra = {}) => ({ id, label, wert, optionen, typ: "wahl", ...extra });
const haken = (id, label, wert, extra = {}) => ({ id, label, wert, typ: "haken", ...extra });
const textFeld = (id, label, wert, extra = {}) => ({ id, label, wert, typ: "text", ...extra });
const spanneFeld = (std = 2) => feld("spanne", "Bandbreite: Rendite niedriger und höher um", std, "Prozentpunkte", { erweitert: true, regler: [0, 5, 0.5], hilfe: "Zeigt im Diagramm, wie das Ergebnis bei weniger oder mehr Rendite aussieht. 0 schaltet es ab" });
const steuerFelder = (wenn, fonds = "aktien") => [
  wahl("fonds", "Art der Geldanlage", fonds, TEILFREI.map(([k, n]) => [k, n]), { erweitert: true, wenn }),
  wahl("pausch", "Sparer-Pauschbetrag", "1000", PAUSCH, { erweitert: true, wenn, hilfe: "Pro Jahr steuerfrei, gilt für alle Kapitalerträge zusammen" }),
  wahl("kirche", "Kirchensteuer", "0", KIRCHE, { erweitert: true, wenn }),
];

// ------------------------------------------------------------ Seiten

const rechnerNach = (id) => RECHNER.find((r) => r.id === id);

function renderRechner(id, param) {
  const gruppe = RECHNER_GRUPPEN.find(([g]) => g === id);
  if (id && !gruppe) { const r = rechnerNach(id); if (r) return renderEinRechner(r, param); }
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

// Gespeicherte Eingaben lesen. roh = so wie eingetippt, werte = gerechnete Zahlen, fehlt = sichtbare Felder ohne gültige Zahl
function rechnerWerte(r) {
  const gespeichert = store.get("rechner_" + r.id, {}) || {};
  const roh = {}, werte = {};
  r.felder.forEach((f) => {
    const g = gespeichert[f.id];
    if (f.typ === "haken") { roh[f.id] = werte[f.id] = typeof g === "boolean" ? g : f.wert; return; }
    if (f.typ === "wahl") { roh[f.id] = werte[f.id] = f.optionen.some(([v]) => v === g) ? g : f.wert; return; }
    if (f.typ === "text") { roh[f.id] = werte[f.id] = typeof g === "string" ? g.slice(0, 40) : f.wert; return; }
    roh[f.id] = g != null ? g : zahlText(f.wert);
    const z = zahlDe(roh[f.id]);
    werte[f.id] = z == null ? f.wert : z;
  });
  const sichtbar = (f) => !f.wenn || f.wenn(werte);
  const fehlt = r.felder.filter((f) => !f.typ && sichtbar(f) && zahlDe(roh[f.id]) == null).map((f) => f.label);
  return { roh, werte, fehlt, sichtbar };
}

function renderEinRechner(r, param) {
  // Geteilter Link: Werte aus der Adresse übernehmen, danach die Adresse kürzen
  if (param) {
    try { const w = JSON.parse(decodeURIComponent(param)); if (w && typeof w === "object") store.set("rechner_" + r.id, w); } catch {}
    history.replaceState(null, "", "#/rechner/" + r.id);
  }
  rechnerChart = null;
  const { roh } = rechnerWerte(r);
  const feldHtml = (f) => {
    const kopf = `data-feld="${f.id}"`;
    if (f.typ === "haken") return `<label class="r-haken" ${kopf}><input type="checkbox" data-r="${f.id}" ${roh[f.id] ? "checked" : ""}> ${esc(f.label)}</label>`;
    if (f.typ === "wahl") return `<label ${kopf} class="${f.id === "ziel" ? "r-ziel" : ""}">${esc(f.label)}<select data-r="${f.id}">${f.optionen.map(([v, l]) => `<option value="${esc(v)}" ${v === roh[f.id] ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
      ${f.hilfe ? `<span class="r-hilfe">${esc(f.hilfe)}</span>` : ""}</label>`;
    if (f.typ === "text") return `<label ${kopf}>${esc(f.label)}<span class="r-eingabe"><input type="text" class="r-text" data-r="${f.id}" value="${esc(roh[f.id])}" maxlength="40" autocomplete="off" placeholder="${esc(f.platzhalter || "")}"></span></label>`;
    const z = zahlDe(roh[f.id]);
    return `<label ${kopf}>${esc(f.label)}<span class="r-eingabe"><input type="text" inputmode="decimal" data-r="${f.id}" value="${esc(roh[f.id])}" autocomplete="off"><span class="r-einheit">${esc(f.einheit)}</span></span>
      ${f.regler ? `<input type="range" class="r-regler" data-regler="${f.id}" min="${f.regler[0]}" max="${f.regler[1]}" step="${f.regler[2]}" value="${z == null ? f.wert : Math.min(Math.max(z, f.regler[0]), f.regler[1])}" aria-label="${esc(f.label)}">` : ""}
      ${f.hilfe ? `<span class="r-hilfe">${esc(f.hilfe)}</span>` : ""}</label>`;
  };
  const haupt = r.felder.filter((f) => !f.erweitert), erw = r.felder.filter((f) => f.erweitert);
  const erwOffen = store.get("rechner_erw_" + r.id, false);
  $app.innerHTML = `
    <h1>${r.icon} ${esc(r.titel)}</h1>
    <p class="muted prose">${esc(r.kurz)}</p>
    <div class="rechner">
      <form class="card r-form" id="rForm" onsubmit="return false">
        ${gruppiert(haupt, feldHtml)}
        ${erw.length ? `<details class="r-erweitert" id="rErw" ${erwOffen ? "open" : ""}><summary>Erweiterte Einstellungen</summary><div class="r-erw-felder">${erw.map(feldHtml).join("")}</div></details>` : ""}
        <div class="r-form-fuss"><button type="button" class="linkbtn" id="rReset">Eingaben zurücksetzen</button></div>
      </form>
      <div class="r-ergebnis" id="rErgebnis" aria-live="polite"></div>
    </div>
    <details class="card r-erklaerung"><summary><strong>So wird gerechnet</strong></summary><div class="prose small">${r.erklaerung}</div></details>
    ${hinweisText("Modellrechnung mit festen Annahmen. Echte Renditen, Zinsen und Preise schwanken. Keine Anlage-, Steuer- oder Finanzierungsberatung.")}`;
  const form = document.getElementById("rForm");
  let timer = null;
  const speichern = (id, wert) => { const g = store.get("rechner_" + r.id, {}) || {}; g[id] = wert; store.set("rechner_" + r.id, g); };
  const neu = (sofort) => { clearTimeout(timer); sichtbarkeit(r); timer = setTimeout(() => rechnerAusgabe(r), sofort ? 0 : 120); };
  form.addEventListener("input", (ev) => {
    const regler = ev.target.closest("[data-regler]");
    if (regler) {
      const id = regler.dataset.regler, txt = form.querySelector(`[data-r="${id}"]`);
      txt.value = zahlText(+regler.value); speichern(id, txt.value); return neu();
    }
    const el = ev.target.closest("[data-r]");
    if (!el) return;
    speichern(el.dataset.r, el.type === "checkbox" ? el.checked : el.value);
    const rg = form.querySelector(`[data-regler="${el.dataset.r}"]`), z = zahlDe(el.value);
    if (rg && z != null) rg.value = z;
    neu(el.tagName === "SELECT" || el.type === "checkbox");
  });
  const erwEl = document.getElementById("rErw");
  if (erwEl) erwEl.addEventListener("toggle", () => store.set("rechner_erw_" + r.id, erwEl.open));
  document.getElementById("rReset").addEventListener("click", () => { store.set("rechner_" + r.id, {}); renderEinRechner(r); });
  sichtbarkeit(r);
  rechnerAusgabe(r);
}

// Felder mit gleicher „zeile“ nebeneinander (z. B. Name, Wert, Zielanteil einer Depotposition)
function gruppiert(felder, html) {
  let out = "", i = 0;
  while (i < felder.length) {
    const z = felder[i].zeile;
    if (!z) { out += html(felder[i++]); continue; }
    let teil = "";
    while (i < felder.length && felder[i].zeile === z) teil += html(felder[i++]);
    out += `<div class="r-zeile">${teil}</div>`;
  }
  return out;
}

// Felder ein- und ausblenden, je nach „Was möchtest du berechnen?“ und anderen Auswahlen
function sichtbarkeit(r) {
  const { sichtbar } = rechnerWerte(r);
  r.felder.forEach((f) => { const el = document.querySelector(`#rForm [data-feld="${f.id}"]`); if (el) el.hidden = !sichtbar(f); });
  const erw = document.getElementById("rErw");
  if (erw) {
    const n = r.felder.filter((f) => f.erweitert && sichtbar(f)).length;
    erw.hidden = n === 0;
    erw.querySelector("summary").textContent = `Erweiterte Einstellungen (${n})`;
  }
}

let rechnerChart = null;
let rechnerLetztes = null;

function rechnerAusgabe(r) {
  const box = document.getElementById("rErgebnis");
  if (!box) return;
  const { werte, fehlt } = rechnerWerte(r);
  document.querySelectorAll("#rForm input[type=text]:not(.r-text)").forEach((i) => i.classList.toggle("ungueltig", zahlDe(i.value) == null));
  if (rechnerChart) { rechnerChart.destroy(); charts = charts.filter((c) => c !== rechnerChart); rechnerChart = null; }
  if (fehlt.length) { box.innerHTML = `<div class="card muted">Bitte eine Zahl eintragen bei: ${fehlt.map(esc).join(", ")}</div>`; return; }
  let e;
  try { e = r.rechnen(werte); } catch (err) { console.error(err); e = { fehler: "Mit diesen Werten lässt sich nicht rechnen." }; }
  if (e.fehler) { box.innerHTML = `<div class="card">${esc(e.fehler)}</div>`; return; }
  rechnerLetztes = e;
  const vgl = store.get("rvgl_" + r.id, null);
  const vglWert = (k) => vgl && (vgl.kacheln.find(([kk]) => kk === k) || [])[1];
  const ansichten = e.ansichten || (e.chart ? [{ name: "", chart: e.chart }] : []);
  let ansicht = Math.min(store.get("rechner_ansicht_" + r.id, 0) || 0, Math.max(0, ansichten.length - 1));
  const tab = e.tabelle;
  const tabModus = tab && tab.monat && store.get("rechner_tab_" + r.id, "jahr") === "monat" ? "monat" : "jahr";
  box.innerHTML = `
    <div class="r-aktionen">
      <button type="button" class="chip nur-mobil" id="rZuForm">✎ Eingaben ändern</button>
      ${e.chart || e.ansichten ? `<button type="button" class="chip" id="rVgl">${vgl ? "Vergleich entfernen" : "📌 Als Vergleich merken"}</button>` : ""}
      ${vgl ? `<button type="button" class="chip" id="rVglLaden" title="Die gemerkten Eingaben wieder einsetzen">Gemerkte Eingaben laden</button>` : ""}
      <button type="button" class="chip" id="rTeilen">🔗 Link kopieren</button>
      ${tab ? `<button type="button" class="chip" id="rCsv">⬇ Tabelle als CSV</button>` : ""}
    </div>
    ${e.satz ? `<div class="card r-satz">${e.satz}</div>` : ""}
    <div class="grid r-kacheln">${e.kacheln.map(([k, v, s, c]) => {
      const alt = vglWert(k);
      return `<div class="card ${String(c || "").includes("stark") ? "r-stark" : ""}"><div class="k">${k}</div><div class="v ${c || ""}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}
        ${alt != null && alt !== v ? `<div class="s r-alt">gemerkt: ${alt}</div>` : ""}</div>`;
    }).join("")}</div>
    ${e.text || ""}
    ${ansichten.length ? `<div class="card r-chart-karte">
      ${ansichten.length > 1 ? `<div class="r-ansichten">${ansichten.map((a, i) => `<button type="button" class="chip ${i === ansicht ? "on" : ""}" data-ansicht="${i}">${esc(a.name)}</button>`).join("")}</div>` : ""}
      <div class="r-chart ${ansichten[ansicht].chart.horizontal ? "r-chart-quer" : ""}"><canvas id="rChart" aria-label="Diagramm zum Ergebnis" role="img"></canvas></div>
      ${vgl ? `<p class="muted small r-vgl-hinweis">Gestrichelt grau: gemerkte Rechnung vom ${esc(vgl.zeit)}.</p>` : ""}
    </div>` : ""}
    ${tab ? `<details class="card r-tabelle" ${tab.offen ? "open" : ""}><summary><strong>${tab.titel || (tab.offen ? "Aufstellung" : "Tabelle")}</strong></summary>
      ${tab.monat ? `<div class="r-ansichten" style="margin-top:10px"><button type="button" class="chip ${tabModus === "jahr" ? "on" : ""}" data-tab="jahr">Jahre</button><button type="button" class="chip ${tabModus === "monat" ? "on" : ""}" data-tab="monat">Monate</button></div>` : ""}
      ${tabelleHtml(tabModus === "monat" ? tab.monat : tab)}</details>` : ""}`;
  if (ansichten.length) zeichneRechnerChart(ansichten[ansicht].chart, vgl);
  box.querySelectorAll("[data-ansicht]").forEach((b) => b.addEventListener("click", () => { store.set("rechner_ansicht_" + r.id, +b.dataset.ansicht); rechnerAusgabe(r); }));
  box.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { store.set("rechner_tab_" + r.id, b.dataset.tab); rechnerAusgabe(r); const t = document.querySelector(".r-tabelle"); if (t) t.open = true; }));
  const vb = document.getElementById("rVgl");
  if (vb) vb.addEventListener("click", () => {
    if (vgl) store.set("rvgl_" + r.id, null);
    else {
      const c = (ansichten[0] || {}).chart, hr = c && (c.reihen.find((x) => x.haupt) || c.reihen[0]);
      const roh = store.get("rechner_" + r.id, {}) || {};
      store.set("rvgl_" + r.id, {
        zeit: new Date().toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
        roh, kacheln: e.kacheln.map(([k, v]) => [k, v]),
        reihe: hr ? { name: c.gestapelt ? "Gesamt" : hr.name, labels: c.labels, daten: c.gestapelt ? c.labels.map((_, i) => c.reihen.reduce((s, x) => s + (+x.daten[i] || 0), 0)) : hr.daten } : null,
      });
    }
    rechnerAusgabe(r);
  });
  document.getElementById("rZuForm").addEventListener("click", () => window.scrollTo(0, document.getElementById("rForm").getBoundingClientRect().top + window.scrollY - 64));
  const vl = document.getElementById("rVglLaden");
  if (vl) vl.addEventListener("click", () => { store.set("rechner_" + r.id, vgl.roh || {}); renderEinRechner(r); });
  document.getElementById("rTeilen").addEventListener("click", (ev) => {
    const roh = store.get("rechner_" + r.id, {}) || {};
    const url = location.origin + location.pathname + "#/rechner/" + r.id + "/" + encodeURIComponent(JSON.stringify(roh));
    const ok = () => { ev.target.textContent = "✓ Link kopiert"; setTimeout(() => { ev.target.textContent = "🔗 Link kopieren"; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => prompt("Link zum Kopieren:", url));
    else prompt("Link zum Kopieren:", url);
  });
  const cb = document.getElementById("rCsv");
  if (cb) cb.addEventListener("click", () => csvLaden(tabModus === "monat" ? tab.monat : tab, r.id));
}

function tabelleHtml(t) {
  const f = (i) => FORMATE[(t.formate || [])[i]] || ((v) => (typeof v === "number" ? fmt(v, 0) : v));
  return `<div class="tbl-wrap flach"><table><thead><tr>${t.kopf.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead>
    <tbody>${t.zeilen.map((z) => `<tr>${z.map((c, i) => `<td>${f(i)(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// CSV mit Semikolon und Komma, wie es Excel auf Deutsch erwartet
function csvLaden(t, name) {
  const zelle = (v) => (typeof v === "number" ? String(Math.round(v * 100) / 100).replace(".", ",") : `"${String(v ?? "").replace(/<[^>]+>/g, "").replace(/"/g, '""')}"`);
  const text = "﻿" + [t.kopf.map(zelle).join(";"), ...t.zeilen.map((z) => z.map(zelle).join(";"))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = `${name}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Diagramm: c = { typ, labels, gestapelt, horizontal, reihen: [{ name, daten, farbe, flaeche, gestrichelt, typ, achse, unten (Bandbreite), haupt }], y2, markierung, format }
function zeichneRechnerChart(c, vgl) {
  chartDefaults();
  const farbe = (v) => (String(v).startsWith("--") ? css(v) : v);
  const quer = !!c.horizontal;
  const zahlAchse = (v) => (Math.abs(v) >= 1e6 ? fmt(v / 1e6, 1) + " Mio." : Math.abs(v) >= 1e4 ? fmt(v / 1e3, 0) + " Tsd." : fmt(v, 0));
  const achse = { ticks: { callback: c.format === "pct" ? (v) => fmt(v, 1) + " %" : zahlAchse } };
  const ds = [];
  c.reihen.forEach((s) => {
    const f = farbe(s.farbe || "--accent");
    if (s.unten) {
      // Bandbreite: untere Linie unsichtbar, obere füllt bis zur unteren
      ds.push({ label: s.name + " (unten)", data: s.unten, borderColor: "transparent", pointRadius: 0, fill: false, mkAus: true, ohneLegende: true, ohneTooltip: true, type: "line" });
      ds.push({ label: s.name, data: s.daten, borderColor: "transparent", backgroundColor: f + "26", pointRadius: 0, fill: "-1", mkAus: true, ohneTooltip: true, type: "line" });
      return;
    }
    const balken = (s.typ || c.typ) === "bar";
    ds.push({
      label: s.name, data: s.daten, type: s.typ || c.typ,
      borderColor: f, backgroundColor: balken ? f + (s.farbe === "--muted" ? "66" : "cc") : f + "1f",
      borderWidth: balken ? 0 : s.duenn ? 1.4 : 2.2, borderDash: s.gestrichelt ? [6, 4] : [], pointRadius: 0, pointHoverRadius: balken ? 0 : 4,
      fill: !!s.flaeche, tension: 0.15, borderRadius: balken ? 3 : 0, maxBarThickness: 46,
      stack: c.gestapelt && balken ? "a" : undefined, yAxisID: s.achse === "y2" ? "y2" : "y", order: balken ? 2 : 1,
    });
  });
  if (vgl && vgl.reihe && !quer) {
    const nachLabel = new Map(vgl.reihe.labels.map((l, i) => [l, vgl.reihe.daten[i]]));
    const daten = c.labels.map((l) => (nachLabel.has(l) ? nachLabel.get(l) : null));
    if (daten.some((v) => v != null)) ds.push({ label: "Gemerkt: " + vgl.reihe.name, data: daten, type: "line", borderColor: css("--muted"), borderDash: [5, 4], borderWidth: 1.8, pointRadius: 0, fill: false, spanGaps: true, order: 0, yAxisID: "y" });
  }
  const tooltipWert = (it) => (it.dataset.yAxisID === "y2" && c.y2 === "pct") || c.format === "pct" ? fmt(quer ? it.parsed.x : it.parsed.y, 1) + " %" : eur(quer ? it.parsed.x : it.parsed.y);
  const skalen = quer
    ? { x: { ...achse, stacked: !!c.gestapelt, beginAtZero: true }, y: { grid: { display: false } } }
    : { x: { grid: { display: false }, stacked: !!c.gestapelt, ticks: { maxTicksLimit: 12, autoSkip: true } }, y: { ...achse, stacked: !!c.gestapelt, beginAtZero: c.nullbasis !== false } };
  if (c.reihen.some((s) => s.achse === "y2")) skalen.y2 = { position: "right", grid: { display: false }, beginAtZero: true, ticks: { callback: zahlAchse } };
  rechnerChart = new Chart(document.getElementById("rChart"), {
    type: c.typ,
    data: { labels: c.labels, datasets: ds },
    options: {
      maintainAspectRatio: false, animation: false, indexAxis: quer ? "y" : "x",
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: ds.filter((d) => !d.ohneLegende).length > 1, position: "bottom", labels: { boxWidth: 12, boxHeight: 12, filter: (it, data) => !data.datasets[it.datasetIndex].ohneLegende } },
        tooltip: { filter: (it) => !it.dataset.ohneTooltip, callbacks: { title: (it) => mkText(it[0].label), label: (it) => `${it.dataset.label}: ${tooltipWert(it)}` } },
        markierung: c.markierung === false ? false : { an: true, art: c.format === "pct" ? "prozent" : "eur", summe: !!c.gestapelt, ...(c.markierung || {}) },
      },
      scales: skalen,
    },
  });
  charts.push(rechnerChart);
}
