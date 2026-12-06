"use strict";

// Watchlist-Seite: Schnellfilter als Chips, Branche als Auswahlliste, Ansicht als Kacheln, Hinweise in einem Kasten.
// Nutzt state, FOKUS, sichtbar() u. a. aus app.js.

// Ein Kasten für alle Hinweise (Klumpenrisiko, Budget); einzelne Hinweise wie bisher
function hinweiseZusammen(teile) {
  const t = teile.filter(Boolean);
  if (!t.length) return "";
  if (t.length === 1) return hinweisBox(t[0].titel, t[0].text);
  const offen = matchMedia("(max-width: 760px)").matches ? "" : "open";
  return `<details class="note small wl-hinweise" ${offen}><summary>Hinweise: ${t.map((x) => x.titel).join(" · ")}</summary>
    ${t.map((x) => `<p><strong>${x.titel}:</strong> ${x.text}</p>`).join("")}</details>`;
}

function schnellChips(werte, kats) {
  const zahl = (k) => werte.filter(FOKUS[k].test).length;
  const fokus = Object.entries(FOKUS).filter(([k]) => zahl(k) > 0 || state.fokus === k);
  const chip = (attr, wert, aktiv, text, n) => `<button type="button" class="chip ${aktiv ? "on" : ""}" ${attr}="${esc(wert)}" aria-pressed="${aktiv}">${text}${n != null ? ` <span class="wl-n">${n}</span>` : ""}</button>`;
  return `<div class="wl-chips" role="group" aria-label="Schnellfilter">
      ${chip("data-fokus", "", !state.fokus, "Alle", werte.length)}
      ${fokus.map(([k, f]) => chip("data-fokus", k, state.fokus === k, esc(f.kurz || f.label), zahl(k))).join("")}
    </div>`;
}

// Branche als eine Auswahlliste statt vieler Knöpfe
function katWahl(werte, kats) {
  if (kats.length <= 2) return "";
  return `<select id="katWahl" class="${state.kat !== "Alle" ? "aktiv" : ""}" aria-label="Branche">
    ${kats.map((k) => `<option value="${esc(k)}" ${state.kat === k ? "selected" : ""}>${k === "Alle" ? "Alle Branchen" : `${esc(k)} (${werte.filter((w) => w.kategorie === k).length})`}</option>`).join("")}
  </select>`;
}

// ---------------------------------------------------------------- Kacheln

function wlKacheln(rows) {
  if (!rows.length) return `<p class="muted">Keine Treffer</p>`;
  return `<div class="wl-kacheln wl-gross">${rows.map((w) => {
    const s = w.screen && w.screen.score != null ? w.screen.score : null;
    return `<a class="card wl-kachel" href="#/wert/${encodeURIComponent(w.symbol)}">
      <div class="wl-kopf"><span class="wl-name">${esc(w.name)}</span>${s != null ? urteilBadge(s) : `<span class="sym">${w.typ === "etf" ? "ETF" : ""}</span>`}</div>
      <div class="sym">${esc(w.symbol)} · ${esc(w.kategorie)}</div>
      <div class="wl-kurs"><strong>${fmt(w.kurs)} <span class="small muted">${esc(w.waehrung || "")}</span></strong><span class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct)}</span></div>
      ${typeof sparkSvg === "function" ? sparkSvg(w.spark) : ""}
      <div class="wk-stufe"><span class="small ${w.stufe_rueckgang > 0.05 ? "neg" : ""}">${fmtPct(-w.stufe_rueckgang, 1)} <span class="sym">${basisKurz(w)}</span></span>${w.stufe > 0 || w.stufe_gesperrt ? tierBadge(w) : ""}</div>
      ${rutschBadge(w) || heatBadge(w) ? `<div class="wk-badges">${rutschBadge(w)} ${heatBadge(w)}</div>` : ""}
    </a>`;
  }).join("")}</div>`;
}
