"use strict";

// Watchlist-Seite: Schnellfilter als Chips, Diagramm „Score und Rückgang“, Ansicht als Kacheln, Hinweise in einem Kasten.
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
    </div>
    ${kats.length > 2 ? `<div class="wl-chips wl-branchen" role="group" aria-label="Branche">
      ${kats.map((k) => chip("data-kat", k, state.kat === k, k === "Alle" ? "Alle Branchen" : esc(k), k === "Alle" ? null : werte.filter((w) => w.kategorie === k).length)).join("")}
    </div>` : ""}`;
}

// ---------------------------------------------------------------- Diagramm: x = Rückgang vom Hoch, y = Daten-Score

let wlChart = null;
const kurzName = (s) => (s.length > 16 ? s.slice(0, 15) + "…" : s);

const wlBeschriftung = {
  id: "wlBeschriftung",
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea: ca, scales: { x, y } } = chart;
    const o = chart.options.plugins.wlBeschriftung || {};
    ctx.save();
    ctx.strokeStyle = css("--muted"); ctx.globalAlpha = 0.45; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    const px = x.getPixelForValue(o.stufe), py = y.getPixelForValue(70);
    if (px > ca.left && px < ca.right) { ctx.beginPath(); ctx.moveTo(px, ca.top); ctx.lineTo(px, ca.bottom); ctx.stroke(); }
    if (py > ca.top && py < ca.bottom) { ctx.beginPath(); ctx.moveTo(ca.left, py); ctx.lineTo(ca.right, py); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 0.75; ctx.fillStyle = css("--muted");
    ctx.font = "11px " + Chart.defaults.font.family; ctx.textAlign = "right"; ctx.textBaseline = "top";
    ctx.fillText("hoher Score, großer Rückgang", ca.right - 4, ca.top + 4);
    ctx.textAlign = "left";
    if (px > ca.left && px < ca.right) ctx.fillText(`ab hier Kaufstufe (−${o.stufe} %)`, px + 4, ca.bottom - 16);
    ctx.restore();
  },
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.font = "11px " + Chart.defaults.font.family; ctx.fillStyle = css("--text"); ctx.textBaseline = "middle";
    ctx.lineWidth = 3; ctx.strokeStyle = css("--card"); ctx.lineJoin = "round";
    // Beschriftungen nicht übereinander: bei Überschneidung etwas nach oben oder unten ausweichen
    const belegt = [];
    const ueberlappt = (r) => belegt.some((b) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0);
    const meta = chart.getDatasetMeta(0).data.map((p, i) => ({ p, w: chart.data.datasets[0].data[i].w })).sort((a, b) => a.p.y - b.p.y);
    meta.forEach(({ p, w }) => {
      const t = kurzName(w.name), tw = ctx.measureText(t).width;
      const rechts = p.x + 8 + tw < chart.chartArea.right;
      const tx = rechts ? p.x + 8 : p.x - 8;
      const box = (dy) => ({ x0: rechts ? tx : tx - tw, x1: rechts ? tx + tw : tx, y0: p.y + dy - 7, y1: p.y + dy + 7 });
      const dy = [0, -13, 13, -26, 26, -39, 39].find((d) => !ueberlappt(box(d))) ?? 0;
      belegt.push(box(dy));
      ctx.textAlign = rechts ? "left" : "right";
      ctx.strokeText(t, tx, p.y + dy); ctx.fillText(t, tx, p.y + dy);
    });
    ctx.restore();
  },
};

function drawScoreKarte(rows) {
  const box = document.getElementById("wlKarte");
  if (!box) return;
  if (wlChart) { wlChart.destroy(); charts = charts.filter((c) => c !== wlChart); wlChart = null; }
  const pkt = rows.filter((w) => w.screen && w.screen.score != null && w.stufe_rueckgang != null);
  const leer = document.getElementById("wlKarteLeer");
  leer.hidden = pkt.length > 0;
  box.hidden = !pkt.length;
  if (!pkt.length) return;
  const stufe1 = OV.regeln.stufen[0].ab_prozent;
  const farbe = (w) => (w.stufe > 0 ? css(`--t${Math.min(5, w.stufe)}`) : css("--card"));
  const rand = (w) => (w.stufe > 0 ? css(`--t${Math.min(5, w.stufe)}-text`) : css("--muted"));
  const maxX = Math.max(stufe1 * 2, ...pkt.map((w) => w.stufe_rueckgang)) * 1.08;
  const minY = Math.max(0, Math.floor((Math.min(...pkt.map((w) => w.screen.score)) - 8) / 10) * 10);
  chartDefaults();
  wlChart = new Chart(document.getElementById("cWl"), {
    type: "scatter",
    data: { datasets: [{ data: pkt.map((w) => ({ x: w.stufe_rueckgang, y: w.screen.score, w })),
      pointRadius: 7, pointHoverRadius: 9, pointBorderWidth: 2,
      pointBackgroundColor: pkt.map(farbe), pointBorderColor: pkt.map(rand) }] },
    plugins: [wlBeschriftung],
    options: {
      maintainAspectRatio: false, animation: false,
      layout: { padding: { right: 8, top: 4 } },
      onClick: (_e, el) => { if (el.length) location.hash = "#/wert/" + encodeURIComponent(pkt[el[0].index].symbol); },
      onHover: (e, el) => { e.native.target.style.cursor = el.length ? "pointer" : "default"; },
      plugins: {
        legend: { display: false },
        wlBeschriftung: { stufe: stufe1 },
        markierung: false,
        tooltip: { callbacks: {
          title: (it) => it[0].raw.w.name,
          label: (it) => { const w = it.raw.w; return [`Daten-Score ${w.screen.score} von 100`, `${fmtPct(-w.stufe_rueckgang, 1)} vom ${basisName(w)}`, w.stufe > 0 ? OV.regeln.stufen[w.stufe - 1].name : "keine Kaufstufe"]; },
        } },
      },
      scales: {
        x: { min: 0, max: Math.ceil(maxX / 5) * 5, title: { display: true, text: "Rückgang vom Hoch (%)" }, ticks: { callback: (v) => (v ? "−" + fmt(v, 0) : "0") }, grid: { display: false } },
        y: { min: minY, max: 100, title: { display: true, text: "Daten-Score" }, ticks: { stepSize: 10 } },
      },
    },
  });
  charts.push(wlChart);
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
