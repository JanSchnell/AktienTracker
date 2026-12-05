"use strict";

// Merkliste auf diesem Gerät: Index-Aktien und Ideen mit einem Klick merken, ohne GitHub.
// Gespeichert nur im Browser (localStorage "merkliste"). Daten kommen aus breit.json und entdecken.json.
// Nutzt Hilfsfunktionen aus app.js und analyse.js, die erst beim Aufruf gebraucht werden.

const merkliste = () => store.get("merkliste", []) || [];
const istGemerkt = (sym) => merkliste().some((m) => m.symbol === sym);

// Aktuelle Daten zu einem Symbol: Ideen, Index-Aktien, sonst der beim Merken gespeicherte Stand
function merkDaten(sym) {
  return filterBestand().find((x) => x.symbol === sym) || null;
}

function merken(sym) {
  if (istGemerkt(sym)) return;
  const x = merkDaten(sym);
  if (!x) return;
  store.set("merkliste", [...merkliste(), { symbol: x.symbol, name: x.name, kategorie: x.kategorie, waehrung: x.waehrung, kurs: x.kurs, seit: new Date().toISOString().slice(0, 10), breit: !!x.breit }]);
}
function entmerken(sym) { store.set("merkliste", merkliste().filter((m) => m.symbol !== sym)); }

function merkKnopf(sym, klein) {
  const an = istGemerkt(sym);
  return klein
    ? `<button type="button" class="merk-stern${an ? " an" : ""}" data-merk="${esc(sym)}" title="${an ? "Von der Merkliste nehmen" : "Auf diesem Gerät merken"}" aria-pressed="${an}">${an ? "★" : "☆"}</button>`
    : `<button type="button" class="chip merk-btn${an ? " on" : ""}" data-merk="${esc(sym)}" aria-pressed="${an}">${an ? "★ Gemerkt" : "☆ Merken"}</button>`;
}

// Gemerkte Werte mit aktuellen Daten, für Watchlist-Seite und Startseite
function gemerkte() {
  return merkliste().map((m) => {
    const x = merkDaten(m.symbol);
    const d = x ? { ...m, ...x } : { ...m, veraltet: true };
    d.seit_pct = m.kurs && d.kurs ? (d.kurs / m.kurs - 1) * 100 : null;
    d.link = "#/" + (d.breit ? "kurz/" : "wert/") + encodeURIComponent(m.symbol);
    return d;
  });
}

function merkTabelle() {
  const liste = gemerkte();
  if (!liste.length) return "";
  return `<h2 style="margin-top:22px">Auf diesem Gerät gemerkt <span class="muted small">(${liste.length})</span></h2>
    <div class="tbl-wrap"><table class="merk-tbl"><thead><tr><th>Unternehmen</th><th>Kurs</th><th>Heute</th><th>1 Jahr</th><th>Vom 52-W.-Hoch</th><th>Daten-Score</th><th>Seit gemerkt</th><th></th></tr></thead>
    <tbody>${liste.map((x) => `<tr>
      <td><a href="${x.link}"><strong>${esc(x.name)}</strong></a><div class="sym">${esc(x.symbol)} · ${esc(x.kategorie || "")}</div></td>
      <td>${fmt(x.kurs)} <span class="muted small">${esc(x.waehrung || "")}</span></td>
      <td class="${cls(x.tag_pct)}">${fmtPct(x.tag_pct)}</td>
      <td class="${cls(x.perf_1j)}">${fmtPct(x.perf_1j, 0)}</td>
      <td>${x.rueckgang_52w == null ? "–" : fmtPct(-x.rueckgang_52w, 0)}</td>
      <td>${x.score == null ? "–" : urteilBadge(x.score)}</td>
      <td><span class="${cls(x.seit_pct)}">${fmtPct(x.seit_pct)}</span><div class="sym">seit ${date(x.seit)}</div></td>
      <td>${merkKnopf(x.symbol, true)}</td></tr>`).join("")}</tbody></table></div>
    <p class="muted small">Die Merkliste liegt nur in diesem Browser. Index-Aktien werden etwa einmal am Tag aktualisiert. Preisalarme, Telegram-Meldungen und die volle Analyse gibt es nach der dauerhaften Aufnahme über „＋ Wert hinzufügen“ → GitHub.</p>`;
}

// Suche im Dialog „Wert hinzufügen“
function merkSuche(q) {
  const box = document.getElementById("fVorschlag");
  if (!box) return;
  q = q.trim().toLowerCase();
  if (q.length < 2) { box.innerHTML = ""; return; }
  const treffer = filterBestand().filter((x) => !x.in_watchlist && [x.name, x.symbol].join(" ").toLowerCase().includes(q))
    .sort((a, b) => (a.name.toLowerCase().startsWith(q) || a.symbol.toLowerCase() === q ? -1 : 0) - (b.name.toLowerCase().startsWith(q) || b.symbol.toLowerCase() === q ? -1 : 0))
    .slice(0, 8);
  const schon = OV.werte.filter((w) => [w.name, w.symbol].join(" ").toLowerCase().includes(q)).slice(0, 3)
    .map((w) => `<div class="merk-treffer"><a href="#/wert/${encodeURIComponent(w.symbol)}"><strong>${esc(w.name)}</strong> <span class="sym">${esc(w.symbol)}</span></a><span class="small">${fmt(w.kurs)} ${esc(w.waehrung || "")}</span><span class="badge watch">schon in der Watchlist</span></div>`).join("");
  box.innerHTML = schon + (treffer.length
    ? treffer.map((x) => `<div class="merk-treffer"><a href="${filterLink(x)}"><strong>${esc(x.name)}</strong> <span class="sym">${esc(x.symbol)} · ${esc(x.breit ? (x.indizes || []).join(", ") : "Idee")}</span></a>
        <span class="small">${fmt(x.kurs)} ${esc(x.waehrung || "")}</span>${merkKnopf(x.symbol)}</div>`).join("")
    : schon ? "" : `<p class="muted small">Nicht unter den Index-Aktien und Ideen gefunden. Über GitHub lässt sich jede Aktie aufnehmen (unten).</p>`);
}

// Ein Klick auf ☆ / „Merken“ irgendwo auf der Seite
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-merk]");
  if (!b) return;
  ev.preventDefault();
  ev.stopPropagation();
  const sym = b.dataset.merk;
  if (istGemerkt(sym)) entmerken(sym); else merken(sym);
  const an = istGemerkt(sym);
  document.querySelectorAll(`[data-merk="${CSS.escape(sym)}"]`).forEach((k) => {
    k.classList.toggle(k.classList.contains("merk-stern") ? "an" : "on", an);
    k.setAttribute("aria-pressed", an);
    k.textContent = k.classList.contains("merk-stern") ? (an ? "★" : "☆") : (an ? "★ Gemerkt" : "☆ Merken");
  });
  const box = document.getElementById("merkBox");
  if (box) box.innerHTML = merkTabelle();
}, true);
