"use strict";

// ------------------------------------------------------------ Darstellung: Hell/Dunkel, Akzentfarbe, Schrift, Dichte, Startseite
// Alles bleibt nur auf diesem Gerät (localStorage).

const DARSTELLUNG_STD = { design: "auto", akzent: "blau", schrift: "normal", dichte: "normal", start: "start" };
const AKZENTE = [
  ["blau", "Blau", "#0284c7", "#38bdf8"], ["violett", "Violett", "#6d28d9", "#a78bfa"], ["gruen", "Petrol", "#0f766e", "#2dd4bf"],
  ["orange", "Orange", "#c2410c", "#fb923c"], ["rosa", "Beere", "#be185d", "#f472b6"], ["grau", "Schiefer", "#334155", "#cbd5e1"],
];
const STARTSEITEN = [["start", "Start (Überblick)"], ["watchlist", "Aktien: Watchlist"], ["entdecken", "Aktien: Ideen"], ["filter", "Aktien: Filter"], ["etf", "ETFs"], ["rechner", "Rechner"]];
const dunkelSystem = matchMedia("(prefers-color-scheme: dark)");

const darstellung = () => ({ ...DARSTELLUNG_STD, ...(store.get("darstellung", {}) || {}) });
const istDunkel = () => document.documentElement.dataset.theme === "dark";

function darstellungAnwenden() {
  const e = darstellung(), d = document.documentElement;
  const dunkel = e.design === "dunkel" || (e.design === "auto" && dunkelSystem.matches);
  d.dataset.theme = dunkel ? "dark" : "light";
  ["akzent", "schrift", "dichte"].forEach((k) => { if (e[k] && e[k] !== DARSTELLUNG_STD[k]) d.dataset[k] = e[k]; else delete d.dataset[k]; });
  const meta = document.getElementById("themeColor");
  if (meta) meta.content = dunkel ? "#0b1120" : "#ffffff";
  const btn = document.getElementById("themeBtn");
  if (btn) { const t = dunkel ? "Zu hell wechseln" : "Zu dunkel wechseln"; btn.title = t; btn.setAttribute("aria-label", t); }
}

// Diagramme lesen die Farben beim Zeichnen, darum die Seite neu aufbauen und die Position halten
function neuZeichnen() {
  if (typeof charts === "undefined" || !charts.length) return;
  const y = scrollY;
  route();
  requestAnimationFrame(() => scrollTo(0, y));
  setTimeout(() => scrollTo(0, y), 350);
}

function darstellungSetzen(teil) {
  const html = document.documentElement;
  html.classList.add("wechsel");
  store.set("darstellung", { ...darstellung(), ...teil });
  darstellungAnwenden();
  setTimeout(() => html.classList.remove("wechsel"), 300);
  neuZeichnen();
}

function setupDarstellung() {
  darstellungAnwenden();
  document.getElementById("themeBtn").addEventListener("click", () => {
    darstellungSetzen({ design: istDunkel() ? "hell" : "dunkel" });
    if ((location.hash || "").startsWith("#/einstellungen")) renderEinstellungen();
  });
  dunkelSystem.addEventListener("change", () => {
    if (darstellung().design !== "auto") return;
    darstellungAnwenden();
    neuZeichnen();
    if ((location.hash || "").startsWith("#/einstellungen")) renderEinstellungen();
  });
}

// Beim Öffnen ohne Adresse die gewählte Startseite zeigen
function startseiteAnwenden() {
  const s = darstellung().start;
  if ((!location.hash || location.hash === "#" || location.hash === "#/") && s && s !== "start" && STARTSEITEN.some(([z]) => z === s)) {
    history.replaceState(null, "", "#/" + s);
  }
}

function renderEinstellungen() {
  const e = darstellung();
  const seg = (key, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, t]) =>
    `<button type="button" role="radio" aria-checked="${e[key] === v}" class="${e[key] === v ? "on" : ""}" data-k="${key}" data-v="${v}">${t}</button>`).join("")}</div>`;
  const design = [["auto", "Automatisch", "mv-auto"], ["hell", "Hell", "mv-hell"], ["dunkel", "Dunkel", "mv-dunkel"]];
  const akzent = AKZENTE.find(([k]) => k === e.akzent) || AKZENTE[0];
  $app.innerHTML = `<h1>Einstellungen</h1>
    <p class="muted">Gilt nur für dieses Gerät und diesen Browser. Es wird nichts hochgeladen.</p>
    <div class="einst">
      <div class="card">
        <h3>Design</h3>
        <p class="muted small">„Automatisch“ folgt der Einstellung deines Geräts, auch beim Wechsel am Abend. Oben rechts schaltest du jederzeit schnell um.</p>
        <div class="design-wahl">${design.map(([v, t, c]) => `<button type="button" class="design-karte ${e.design === v ? "on" : ""}" data-k="design" data-v="${v}" aria-pressed="${e.design === v}">
          <span class="mini-vorschau ${c}"><i></i><i></i></span>${t}</button>`).join("")}</div>
      </div>
      <div class="card">
        <h3>Akzentfarbe</h3>
        <p class="muted small">Für Links, Diagramme und ausgewählte Knöpfe.</p>
        <div class="farben">${AKZENTE.map(([k, name, hell, dunkel]) => `<button type="button" class="farbe ${e.akzent === k ? "on" : ""}" data-k="akzent" data-v="${k}"
          style="background:${istDunkel() ? dunkel : hell}" title="${name}" aria-label="${name}" aria-pressed="${e.akzent === k}"></button>`).join("")}</div>
        <div class="farbe-name">Gewählt: ${esc(akzent[1])}</div>
      </div>
      <div class="card">
        <div class="einst-zeile"><div><h3>Schriftgröße</h3><p class="muted small" style="margin:0">Alle Texte und Zahlen werden mit skaliert.</p></div>
          ${seg("schrift", [["klein", "Klein"], ["normal", "Normal"], ["gross", "Groß"]])}</div>
      </div>
      <div class="card">
        <div class="einst-zeile"><div><h3>Abstände</h3><p class="muted small" style="margin:0">„Kompakt“ zeigt mehr Zeilen und Kacheln auf einmal.</p></div>
          ${seg("dichte", [["normal", "Normal"], ["kompakt", "Kompakt"]])}</div>
      </div>
      <div class="card">
        <div class="einst-zeile"><div><h3>Startseite</h3><p class="muted small" style="margin:0">Was beim Öffnen der Seite oder App zuerst erscheint.</p></div>
          <select id="startWahl" aria-label="Startseite">${STARTSEITEN.map(([v, t]) => `<option value="${v}" ${e.start === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="card">
        <div class="einst-zeile"><div><h3>Zurücksetzen</h3><p class="muted small" style="margin:0">Stellt nur die Darstellung zurück. Beträge, Alarme und Rechner-Eingaben bleiben.</p></div>
          <button type="button" class="chip" id="einstReset">Standard wiederherstellen</button></div>
      </div>
    </div>`;
  $app.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { darstellungSetzen({ [b.dataset.k]: b.dataset.v }); renderEinstellungen(); }));
  document.getElementById("startWahl").addEventListener("change", (ev) => darstellungSetzen({ start: ev.target.value }));
  document.getElementById("einstReset").addEventListener("click", () => { darstellungSetzen({ ...DARSTELLUNG_STD }); renderEinstellungen(); });
}
