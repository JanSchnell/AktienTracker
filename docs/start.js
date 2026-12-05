"use strict";

// Startseite (Überblick über alle Bereiche) und ETF-Bereich.
// Nutzt Hilfsfunktionen aus app.js, werkzeuge.js und rechner.js, die erst beim Aufruf gebraucht werden.

// ------------------------------------------------------------ Start

function renderStart() {
  const werte = sichtbar();
  const inStufe = werte.filter((w) => w.stufe > 0).sort((a, b) => b.stufe - a.stufe || b.stufe_rueckgang - a.stufe_rueckgang);
  const bewegt = [...werte].filter((w) => w.tag_pct != null).sort((a, b) => Math.abs(b.tag_pct) - Math.abs(a.tag_pct)).slice(0, 6);
  const termine = werte.filter((w) => { const d = daysUntil(w.naechste_zahlen); return d != null && d >= 0 && d <= 30; })
    .sort((a, b) => new Date(a.naechste_zahlen) - new Date(b.naechste_zahlen)).slice(0, 6);
  const vor14 = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const alarmeNeu = alleAlarme().filter((a) => a.ausgeloest && a.ausgeloest >= vor14).slice().reverse();
  const alarmeAktiv = alleAlarme().filter((a) => !a.ausgeloest).length;
  const name = (sym) => { const w = OV.werte.find((x) => x.symbol === sym); return w ? w.name : sym; };
  const zeile = (w, rechts) => `<a class="start-zeile" href="#/wert/${encodeURIComponent(w.symbol)}"><span><strong>${esc(w.name)}</strong><span class="sym"> ${esc(w.symbol)}</span></span>${rechts}</a>`;
  const leer = (t) => `<p class="muted small">${t}</p>`;
  const beliebt = ["sparplan", "fire", "rente", "dividende", "mietenkaufen", "autokauf"].map(rechnerNach).filter(Boolean);

  $app.innerHTML = `
    <h1>Überblick</h1>
    <div class="grid stats start-stats">
      <a class="card stat" href="#/watchlist"><div class="label">Watchlist</div><div class="value">${werte.length}</div><div class="sub">Werte, davon ${werte.filter((w) => w.typ === "etf").length} ETFs</div></a>
      <a class="card stat" href="#/watchlist"><div class="label">In einer Kaufstufe</div><div class="value">${inStufe.length}</div><div class="sub">${esc(inStufe.slice(0, 3).map((w) => w.name).join(", ") || "keine")}</div></a>
      <a class="card stat" href="#/alarme"><div class="label">Preisalarme</div><div class="value">${alarmeAktiv}</div><div class="sub">aktiv${alarmeNeu.length ? `, ${alarmeNeu.length} in 14 Tagen ausgelöst` : ""}</div></a>
      <a class="card stat" href="#/watchlist"><div class="label">Quartalszahlen in 30 Tagen</div><div class="value">${termine.length}</div><div class="sub">${esc(termine.slice(0, 3).map((w) => w.name).join(", ") || "keine")}</div></a>
    </div>

    <div class="start-grid">
      <section class="card">
        <h3>Heute bewegt</h3>
        ${bewegt.length ? bewegt.map((w) => zeile(w, `<span class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct)}</span>`)).join("") : leer("Keine Kursdaten.")}
      </section>
      <section class="card">
        <h3>Kaufstufen erreicht</h3>
        ${inStufe.length ? inStufe.slice(0, 6).map((w) => zeile(w, tierBadge(w))).join("") : leer("Kein Wert liegt gerade in einer Kaufstufe.")}
        ${inStufe.length > 6 ? `<a class="small" href="#/watchlist">alle ${inStufe.length} anzeigen →</a>` : ""}
      </section>
      <section class="card">
        <h3>Nächste Quartalszahlen</h3>
        ${termine.length ? termine.map((w) => zeile(w, `<span class="small">${date(w.naechste_zahlen)}${w.naechste_zahlen_geschaetzt ? " (geschätzt)" : ""}</span>`)).join("") : leer("In den nächsten 30 Tagen keine Termine.")}
      </section>
      <section class="card">
        <h3>Ausgelöste Alarme</h3>
        ${alarmeNeu.length ? alarmeNeu.slice(0, 6).map((a) => `<a class="start-zeile" href="#/wert/${encodeURIComponent(a.symbol)}"><span><strong>${esc(name(a.symbol))}</strong><span class="sym"> ${esc(alarmBeschreibung(a, ""))}</span></span><span class="small">${date(a.ausgeloest)}</span></a>`).join("")
          : leer(`In den letzten 14 Tagen wurde kein Alarm ausgelöst. <a href="#/alarme">Alarme verwalten</a>`)}
      </section>
    </div>

    <h2>Rechner</h2>
    <div class="rechner-grid">${beliebt.map((r) => `<a class="card rechner-karte" href="#/rechner/${r.id}"><span class="r-icon" aria-hidden="true">${r.icon}</span>
      <span><strong>${esc(r.titel)}</strong><span class="muted small">${esc(r.kurz)}</span></span></a>`).join("")}</div>
    <p style="margin-top:10px"><a href="#/rechner">Alle ${RECHNER.length} Rechner →</a></p>`;
}

// ------------------------------------------------------------ ETFs

function renderEtf() {
  const etfs = sichtbar().filter((w) => w.typ === "etf").sort((a, b) => a.name.localeCompare(b.name, "de"));
  const p = (v) => `<td class="${cls(v)}">${fmtPct(v)}</td>`;
  $app.innerHTML = `
    <h1>ETFs</h1>
    <p class="muted prose">Die ETFs aus deiner Watchlist. Kaufstufen zählen bei ETFs vom Allzeithoch. Ein Klick öffnet Kursverlauf und Kennzahlen.</p>
    ${etfs.length ? `<div class="tbl-wrap"><table class="etf-tbl"><thead><tr><th>ETF</th><th>Kurs</th><th>Heute</th><th>vom Hoch</th><th>Stufe</th><th class="hide-m">1 Monat</th><th>1 Jahr</th><th class="hide-m">5 Jahre</th><th class="hide-m">seit Jan.</th></tr></thead>
      <tbody>${etfs.map((w) => `<tr data-s="${esc(w.symbol)}"><td><span class="name">${esc(w.name)}</span><div class="sym">${esc(w.symbol)}</div></td>
        <td>${fmt(w.kurs)} ${esc(w.waehrung || "")}</td>${p(w.tag_pct)}<td class="neg">${fmtPct(-w.rueckgang_ath)}</td><td>${w.stufe ? tierBadge(w) : "–"}</td>
        <td class="hide-m ${cls(w.perf_1m)}">${fmtPct(w.perf_1m)}</td>${p(w.perf_1j)}<td class="hide-m ${cls(w.perf_5j)}">${fmtPct(w.perf_5j)}</td><td class="hide-m ${cls(w.perf_ytd)}">${fmtPct(w.perf_ytd)}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="card muted">Noch keine ETFs in der Watchlist.</div>`}
    <div class="card" style="margin-top:14px">
      <h3>ETF hinzufügen</h3>
      <div class="form">
        <label>Name, ISIN oder Ticker<input id="etfQ" placeholder="z. B. iShares Core MSCI World, IE00B4L5Y983, EUNL.DE"></label>
        <button class="chip on" id="etfGo">Weiter zu GitHub →</button>
      </div>
      <p class="muted small" style="margin:10px 0 0">Wie bei Aktien öffnet sich GitHub mit einer vorausgefüllten Anfrage. Nach ca. 3–5 Minuten erscheint der ETF hier und in der Watchlist.</p>
    </div>
    <div class="card note" style="margin-top:14px"><strong>Im nächsten Schritt kommen hier dazu:</strong> ETF-Vergleich mit Kosten (TER), Schwankung und größtem Verlust, ein Sparplan-Rechner mit echten Kursen der Vergangenheit und die Überschneidung zwischen zwei ETFs.</div>
    <p style="margin-top:14px"><a href="#/rechner/sparplan">Zum Sparrechner →</a></p>`;
  $app.querySelectorAll(".etf-tbl tbody tr").forEach((tr) => tr.addEventListener("click", () => { location.hash = "#/wert/" + encodeURIComponent(tr.dataset.s); }));
  document.getElementById("etfGo").addEventListener("click", () => {
    const v = document.getElementById("etfQ").value.trim();
    if (!v) return document.getElementById("etfQ").focus();
    window.open(issueUrl(`Watchlist: hinzufügen ${v}`, ["aktion: hinzufuegen", `suche: ${v}`, "kategorie: ETF", "typ: etf"]), "_blank", "noopener");
  });
}
