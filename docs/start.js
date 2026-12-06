"use strict";

// Startseite: Märkte, Watchlist als Kacheln, was ansteht und zuletzt angesehen.
// Nutzt Hilfsfunktionen aus app.js, werkzeuge.js und rechner.js, die erst beim Aufruf gebraucht werden.

// ------------------------------------------------------------ Mini-Verlauf als SVG

function sparkSvg(daten, opt = {}) {
  const d = (daten || []).filter((v) => v != null && isFinite(v));
  if (d.length < 2) return "";
  const b = opt.breite || 120, h = opt.hoehe || 36, pad = 2;
  const min = Math.min(...d), max = Math.max(...d), sp = max - min || 1;
  const pts = d.map((v, i) => [pad + (i / (d.length - 1)) * (b - 2 * pad), pad + (1 - (v - min) / sp) * (h - 2 * pad)]);
  const linie = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  const farbe = d[d.length - 1] >= d[0] ? "var(--pos)" : "var(--neg)";
  const flaeche = `${linie}L${pts[pts.length - 1][0].toFixed(1)} ${h}L${pts[0][0].toFixed(1)} ${h}Z`;
  return `<svg class="spark" viewBox="0 0 ${b} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${flaeche}" fill="${farbe}" opacity=".12"/><path d="${linie}" fill="none" stroke="${farbe}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

// ------------------------------------------------------------ Zuletzt angesehen

const BESUCH_ARTEN = [
  ["#/wert/", "Wert"], ["#/kurz/", "Wert"], ["#/rechner/", "Rechner"], ["#/etf/", "ETF"], ["#/lexikon/", "Lexikon"], ["#/vergleich", "Vergleich"], ["#/wissen/", "Wissen"],
];

function besuchVormerken(h) {
  const art = BESUCH_ARTEN.find(([p]) => h.startsWith(p) && h.length > p.length);
  if (!art) return;
  // Titel erst nach dem Laden der Seite lesen (Detailseiten laden ihre Daten nach)
  setTimeout(() => {
    if (location.hash !== h) return;
    const h1 = document.querySelector("#app h1");
    const titel = h1 ? h1.textContent.replace(/\s+/g, " ").trim() : "";
    if (!titel) return;
    const pfad = h.split("/").slice(0, 4).join("/");
    const liste = (store.get("zuletzt", []) || []).filter((x) => x.h !== pfad);
    liste.unshift({ h: pfad, titel: titel.slice(0, 60), art: art[1], t: Date.now() });
    store.set("zuletzt", liste.slice(0, 8));
  }, 1200);
}

function vorZeit(t) {
  const min = Math.round((Date.now() - t) / 6e4);
  if (min < 60) return min <= 1 ? "gerade eben" : `vor ${min} Min.`;
  const std = Math.round(min / 60);
  if (std < 24) return `vor ${std} Std.`;
  const tage = Math.round(std / 24);
  return tage === 1 ? "gestern" : `vor ${tage} Tagen`;
}

// ------------------------------------------------------------ Start

const START_ZEITRAUM = [["1M", 30], ["3M", 91], ["6M", 182], ["YTD", 0], ["1J", 366]];

function begruessung() {
  const s = new Date().getHours();
  return s < 5 ? "Gute Nacht" : s < 11 ? "Guten Morgen" : s < 18 ? "Hallo" : "Guten Abend";
}

function renderStart() {
  const werte = sichtbar();
  const maerkte = OV.maerkte || [];
  const inStufe = werte.filter((w) => w.stufe > 0).sort((a, b) => b.stufe - a.stufe || b.stufe_rueckgang - a.stufe_rueckgang);
  const vor14 = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const alarmeNeu = alleAlarme().filter((a) => a.ausgeloest && a.ausgeloest >= vor14);
  const alarmeAktiv = alleAlarme().filter((a) => !a.ausgeloest).length;
  const name = (sym) => { const w = OV.werte.find((x) => x.symbol === sym); return w ? w.name : sym; };
  const zuletzt = store.get("zuletzt", []) || [];
  const beliebt = ["sparplan", "rebalancing", "fire", "grente", "etfrv", "haus"].map(rechnerNach).filter(Boolean);

  // Was ansteht und was passiert ist, nach Datum
  const ereignisse = [];
  werte.forEach((w) => {
    const d = daysUntil(w.naechste_zahlen);
    if (d != null && d >= -3 && d <= 45) ereignisse.push({ datum: w.naechste_zahlen, icon: "📊", text: `<strong>${esc(w.name)}</strong> legt Quartalszahlen vor${w.naechste_zahlen_geschaetzt ? " (Datum geschätzt)" : ""}`, h: "#/wert/" + encodeURIComponent(w.symbol) });
  });
  ereignisse.push(...dividendenEreignisse(werte, -3, 45));
  alarmeNeu.forEach((a) => ereignisse.push({ datum: a.ausgeloest, icon: "🔔", text: `<strong>${esc(name(a.symbol))}</strong>: Alarm ausgelöst, ${esc(alarmBeschreibung(a, ""))}`, h: "#/wert/" + encodeURIComponent(a.symbol) }));
  const heute = new Date().toISOString().slice(0, 10);
  ereignisse.sort((a, b) => (a.datum < b.datum ? -1 : 1));
  const kommend = ereignisse.filter((e) => e.datum >= heute).slice(0, 6);
  const vergangen = ereignisse.filter((e) => e.datum < heute).reverse().slice(0, 4);
  const zeitZeile = (e) => {
    const d = daysUntil(e.datum);
    const wann = d === 0 ? "heute" : d === 1 ? "morgen" : d > 1 ? `in ${d} Tagen` : d === -1 ? "gestern" : `vor ${-d} Tagen`;
    return `<a class="zeit-zeile" href="${e.h}"><span class="zeit-punkt" aria-hidden="true">${e.icon}</span><span class="zeit-text">${e.text}</span><span class="zeit-wann">${wann}<span class="muted"> · ${date(e.datum).slice(0, 6)}</span></span></a>`;
  };

  const kachel = (w) => `<a class="card wl-kachel" href="#/wert/${encodeURIComponent(w.symbol)}">
      <div class="wl-kopf"><span class="wl-name">${esc(w.name)}</span>${w.stufe > 0 ? tierBadge(w) : `<span class="sym">${esc(w.symbol)}</span>`}</div>
      <div class="wl-kurs"><strong>${fmt(w.kurs)} <span class="small muted">${esc(w.waehrung || "")}</span></strong><span class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct)}</span></div>
      ${sparkSvg(w.spark)}
      <div class="wl-fuss small muted"><span class="wl-3m">3 Mon. <span class="${cls(w.perf_3m)}">${fmtPct(w.perf_3m, 0)}</span></span><span>1 J. <span class="${cls(w.perf_1j)}">${fmtPct(w.perf_1j, 0)}</span></span><span class="wl-hoch">vom Hoch ${fmtPct(-w.rueckgang_52w, 0)}</span></div>
    </a>`;

  const gemerkt = typeof BREIT !== "undefined" && BREIT ? gemerkte() : [];
  if (merkliste().length && !BREIT) breitDaten().then(() => { if ((location.hash || "#/") === "#/" || location.hash === "#") { const y = scrollY; renderStart(); scrollTo(0, y); } });
  const merkKachel = (w) => `<a class="card wl-kachel merk-kachel" href="${w.link}">
      <div class="wl-kopf"><span class="wl-name">${esc(w.name)}</span>${merkKnopf(w.symbol, true)}</div>
      <div class="wl-kurs"><strong>${fmt(w.kurs)} <span class="small muted">${esc(w.waehrung || "")}</span></strong><span class="${cls(w.tag_pct)}">${fmtPct(w.tag_pct)}</span></div>
      <div class="wl-fuss small muted"><span>1 J. <span class="${cls(w.perf_1j)}">${fmtPct(w.perf_1j, 0)}</span></span><span>seit gemerkt <span class="${cls(w.seit_pct)}">${fmtPct(w.seit_pct, 1)}</span></span></div>
    </a>`;
  const sortierung = store.get("start_sort", "tag");
  const SORT = {
    tag: ["Heute bewegt", (a, b) => Math.abs(b.tag_pct || 0) - Math.abs(a.tag_pct || 0)],
    stufe: ["Kaufstufe", (a, b) => b.stufe - a.stufe || b.rueckgang_52w - a.rueckgang_52w],
    jahr: ["1 Jahr", (a, b) => (b.perf_1j ?? -1e9) - (a.perf_1j ?? -1e9)],
    name: ["Name", (a, b) => a.name.localeCompare(b.name, "de")],
  };
  const sortiert = [...werte].sort((SORT[sortierung] || SORT.tag)[1]);
  const daten = OV.aktualisiert ? new Date(OV.aktualisiert) : null;

  $app.innerHTML = `
    <div class="start-kopf">
      <div><h1>${begruessung()}</h1>
      <p class="muted">${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}${daten ? ` · Kurse vom ${daten.toLocaleDateString("de-DE")}, ${daten.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr` : ""}</p></div>
      <div class="start-zahlen">
        <a href="#/watchlist"><strong>${werte.length}</strong><span>Werte</span></a>
        <a href="#/watchlist" class="${inStufe.length ? "hervor" : ""}"><strong>${inStufe.length}</strong><span>in Kaufstufe</span></a>
        <a href="#/alarme"><strong>${alarmeAktiv}</strong><span>Alarme aktiv</span></a>
        ${depotKurz()}
      </div>
    </div>

    ${maerkte.length ? `<section class="start-block">
      <div class="start-titel"><h2>Märkte</h2></div>
      <div class="markt-leiste" id="marktLeiste">${maerkte.map((m, i) => `<button type="button" class="card markt-karte" data-i="${i}">
        <span class="markt-name">${esc(m.name)}</span>
        <span class="markt-kurs">${fmt(m.kurs, m.kurs < 10 ? 4 : m.kurs < 1000 ? 2 : 0)}</span>
        <span class="${cls(m.tag_pct)} small">${fmtPct(m.tag_pct, 2)} heute</span>
        ${sparkSvg(m.verlauf.slice(-65).map((x) => x[1]), { hoehe: 30 })}
      </button>`).join("")}</div>
      <div class="card markt-detail">
        <div class="markt-detail-kopf"><div id="marktKopf"></div><div class="chips" id="marktZeit">${START_ZEITRAUM.map(([z]) => `<button type="button" class="chip" data-z="${z}">${z}</button>`).join("")}</div></div>
        <div class="markt-chart"><canvas id="marktChart"></canvas></div>
      </div>
    </section>` : ""}

    <section class="start-block">
      <div class="start-titel"><h2>Deine Watchlist</h2>
        <div class="chips" id="wlSort">${Object.entries(SORT).map(([k, [t]]) => `<button type="button" class="chip${k === sortierung ? " on" : ""}" data-s="${k}">${t}</button>`).join("")}</div></div>
      ${werte.length ? `<div class="wl-kacheln">${sortiert.map(kachel).join("")}</div>` : `<p class="muted">Noch keine Werte. <a href="#/filter">Im Filter Aktien finden</a></p>`}
      <p class="small" style="margin-top:8px"><a href="#/watchlist">Als Tabelle mit allen Kennzahlen →</a></p>
    </section>

    ${gemerkt.length ? `<section class="start-block">
      <div class="start-titel"><h2>Gemerkt auf diesem Gerät</h2><a class="small" href="#/watchlist">Verwalten →</a></div>
      <div class="wl-kacheln">${gemerkt.map(merkKachel).join("")}</div>
    </section>` : `<p class="muted small start-merk-tipp">Tipp: Über <a href="#/watchlist">„＋ Wert hinzufügen“</a> oder den Stern ☆ im <a href="#/filter">Filter</a> kannst du jede der rund 690 Index-Aktien mit einem Klick auf diesem Gerät merken.</p>`}

    <div class="start-grid">
      <section class="card">
        <h3>Was ansteht</h3>
        ${kommend.length ? `<div class="zeitleiste">${kommend.map(zeitZeile).join("")}</div>` : `<p class="muted small">In den nächsten 45 Tagen keine Termine.</p>`}
        ${vergangen.length ? `<h4 class="zeit-unter">Zuletzt</h4><div class="zeitleiste vergangen">${vergangen.map(zeitZeile).join("")}</div>` : ""}
        <p class="small" style="margin:8px 0 0"><a href="#/dividenden">Dividendenkalender →</a></p>
      </section>
      <section class="card">
        <h3>Zuletzt angesehen</h3>
        ${zuletzt.length ? zuletzt.map((z) => `<a class="start-zeile" href="${esc(z.h)}"><span><span class="zl-art">${esc(z.art)}</span> <strong>${esc(z.titel)}</strong></span><span class="small muted">${vorZeit(z.t)}</span></a>`).join("")
          : `<p class="muted small">Hier erscheinen Aktien, ETFs und Rechner, die du dir angesehen hast. Gespeichert wird das nur auf diesem Gerät.</p>`}
      </section>
    </div>

    <section class="start-block">
      <div class="start-titel"><h2>Wissen</h2><a class="small" href="#/wissen">Alle Themen →</a></div>
      <div class="wissen-chips">${WISSEN.map((w) => `<a class="card wissen-chip" href="#/wissen/${w.id}"><span aria-hidden="true">${w.icon}</span> ${esc(w.titel)}</a>`).join("")}</div>
    </section>

    <section class="start-block">
      <div class="start-titel"><h2>Rechner</h2><a class="small" href="#/rechner">Alle ${RECHNER.length} Rechner →</a></div>
      <div class="rechner-grid">${beliebt.map((r) => `<a class="card rechner-karte" href="#/rechner/${r.id}"><span class="r-icon" aria-hidden="true">${r.icon}</span>
        <span><strong>${esc(r.titel)}</strong><span class="muted small">${esc(r.kurz)}</span></span></a>`).join("")}</div>
    </section>`;

  document.querySelectorAll("#wlSort .chip").forEach((b) => b.addEventListener("click", () => { store.set("start_sort", b.dataset.s); const y = scrollY; renderStart(); scrollTo(0, y); }));
  if (maerkte.length) marktZeigen(Math.min(store.get("start_markt", 0) || 0, maerkte.length - 1));
}

function marktZeigen(i) {
  const m = OV.maerkte[i];
  store.set("start_markt", i);
  document.querySelectorAll("#marktLeiste .markt-karte").forEach((b) => b.classList.toggle("active", +b.dataset.i === i));
  const z = START_ZEITRAUM.some(([x]) => x === store.get("start_zeit")) ? store.get("start_zeit") : "3M";
  document.querySelectorAll("#marktZeit .chip").forEach((b) => b.classList.toggle("on", b.dataset.z === z));
  const ende = m.verlauf[m.verlauf.length - 1][0];
  const tage = START_ZEITRAUM.find(([x]) => x === z)[1];
  const ab = tage ? new Date(new Date(ende).getTime() - tage * 864e5).toISOString().slice(0, 10) : ende.slice(0, 4) + "-01-01";
  let start = m.verlauf.findIndex((p) => p[0] >= ab);
  if (start > 0) start -= 1;
  const pkt = m.verlauf.slice(Math.max(0, start));
  const ver = pkt.length > 1 ? (pkt[pkt.length - 1][1] / pkt[0][1] - 1) * 100 : null;
  const st = m.kurs < 10 ? 4 : 2;
  document.getElementById("marktKopf").innerHTML = `<strong>${esc(m.name)}</strong> <span class="muted small">${esc(m.info)}</span>
    <div class="markt-werte"><span class="markt-gross">${fmt(m.kurs, st)}</span><span class="${cls(ver)}">${fmtPct(ver)} in ${z === "YTD" ? "diesem Jahr" : z.replace("M", " Monaten").replace("1J", "1 Jahr").replace("1 Monaten", "1 Monat")}</span>
    <span class="small muted">${z === "1J" ? "" : `1 Jahr: <span class="${cls(m.perf_1j)}">${fmtPct(m.perf_1j)}</span> · `}Stand ${date(m.datum)}</span></div>`;
  const alt = charts.findIndex((c) => c.canvas && c.canvas.id === "marktChart");
  if (alt >= 0) { charts[alt].destroy(); charts.splice(alt, 1); }
  chartDefaults();
  const farbe = ver != null && ver < 0 ? css("--neg") : css("--pos");
  const ctx = document.getElementById("marktChart");
  const verlauf = ctx.getContext("2d").createLinearGradient(0, 0, 0, ctx.clientHeight || 220);
  verlauf.addColorStop(0, farbe + "33"); verlauf.addColorStop(1, farbe + "00");
  charts.push(new Chart(ctx, {
    type: "line",
    data: { labels: pkt.map((p) => p[0]), datasets: [{ label: m.name, data: pkt.map((p) => p[1]), borderColor: farbe, backgroundColor: verlauf, fill: true, borderWidth: 1.8, pointRadius: 0, tension: 0.15 }] },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
      scales: { x: { ticks: { maxTicksLimit: 6, callback(v) { return date(this.getLabelForValue(v)).slice(0, 6); } }, grid: { display: false } }, y: { position: "right", ticks: { maxTicksLimit: 5, callback: (v) => fmt(v, st === 4 ? 3 : 0) } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: (t) => date(t[0].label), label: (t) => " " + fmt(t.parsed.y, st) } }, markierung: { art: "kurs" } },
    },
  }));
}

document.addEventListener("click", (ev) => {
  const k = ev.target.closest("#marktLeiste .markt-karte");
  if (k) return marktZeigen(+k.dataset.i);
  const z = ev.target.closest("#marktZeit .chip");
  if (z) { store.set("start_zeit", z.dataset.z); marktZeigen(store.get("start_markt", 0) || 0); }
});
