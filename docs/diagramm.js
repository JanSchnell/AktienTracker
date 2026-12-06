"use strict";

// ------------------------------------------------------------ Interaktive Diagramme
// Für alle Liniendiagramme (und Balken, die es einschalten): Zeitraum markieren durch Ziehen,
// Auswertung des Zeitraums, Hineinzoomen und ein senkrechtes Fadenkreuz.
// Einstellung je Diagramm über options.plugins.markierung:
//   false            abschalten
//   { an: true }     auch für Balkendiagramme
//   { art: "kurs" }  Werte sind Kurse oder Vermögen: Veränderung in %, pro Jahr, größter Rückgang
//   { art: "eur" }   wie "kurs", zusätzlich die Veränderung in Euro
//   { art: "prozent" } Werte sind schon aufgelaufene Renditen in %
//   { summe: true }  gestapelte Reihen zusammenzählen
// Reihen mit mkAus: true (Bandbreiten) und waagerechte Linien (Allzeithoch, Stufen) werden nicht ausgewertet.
// Nutzt fmt, fmtPct, date, css und store aus app.js erst beim Aufruf.

function mkZeit(l) {
  const s = String(l ?? "");
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return new Date(s.length === 7 ? s + "-01" : s).getTime() / (365.25 * 864e5);
  const m = s.match(/^J?(\d+(?:,\d+)?)$/);
  return m ? parseFloat(m[1].replace(",", ".")) : null;
}
function mkText(l) {
  const s = String(l ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return date(s);
  if (/^\d{4}-\d{2}$/.test(s)) return s.slice(5, 7) + "/" + s.slice(0, 4);
  if (/^J\d+$/.test(s)) return "Jahr " + s.slice(1);
  return s;
}
function mkDauer(j) {
  if (j == null || !isFinite(j) || j <= 0) return "";
  const monate = Math.round(j * 12);
  if (monate < 1) return `${Math.max(1, Math.round(j * 365))} Tage`;
  const jj = Math.floor(monate / 12), mm = monate % 12;
  return [jj ? `${jj} J.` : "", mm ? `${mm} M.` : ""].filter(Boolean).join(" ");
}

// Beim Start gibt es die Achsen noch nicht, dann nur Typ und Einstellung prüfen
function mkAktiv(chart, o, ohneAchse) {
  if (o === false || !o || chart.options.indexAxis === "y") return false;
  if (!(chart.config.type === "line" || o.an === true)) return false;
  if (ohneAchse) return true;
  const x = chart.scales && chart.scales.x;
  return !!x && x.type === "category";
}

function mkReihen(chart, o, i0, i1) {
  const ds = chart.data.datasets;
  const sichtbar = ds.map((d, k) => ({ d, k })).filter(({ d, k }) => chart.isDatasetVisible(k) && !d.mkAus && d.type !== "scatter" && Array.isArray(d.data) && typeof d.data[0] !== "object");
  if (o.summe) {
    const daten = chart.data.labels.map((_, i) => sichtbar.reduce((s, { d }) => s + (+d.data[i] || 0), 0));
    return [{ name: "Gesamt", farbe: css("--accent"), daten }];
  }
  return sichtbar
    .filter(({ d }) => { const w = d.data.slice(i0, i1 + 1).filter((v) => v != null); return w.length > 1 && Math.max(...w) !== Math.min(...w); })
    .map(({ d }) => ({ name: d.label, farbe: typeof d.borderColor === "string" ? d.borderColor : css("--accent"), daten: d.data }));
}

function mkAuswerten(chart, o, i0, i1) {
  const labels = chart.data.labels;
  const t0 = mkZeit(labels[i0]), t1 = mkZeit(labels[i1]);
  const jahre = t0 != null && t1 != null ? t1 - t0 : null;
  const art = o.art || "kurs";
  const zeilen = mkReihen(chart, o, i0, i1).map((r) => {
    let a = i0, b = i1;
    while (a < b && r.daten[a] == null) a++;
    while (b > a && r.daten[b] == null) b--;
    const v0 = +r.daten[a], v1 = +r.daten[b];
    if (!isFinite(v0) || !isFinite(v1)) return null;
    // Vermögensindex: bei "prozent" aus den aufgelaufenen Renditen
    const idx = (v) => (art === "prozent" ? 1 + v / 100 : v);
    const f = idx(v0) > 0 ? idx(v1) / idx(v0) : null;
    let spitze = -Infinity, rueck = 0;
    for (let i = a; i <= b; i++) {
      const v = r.daten[i]; if (v == null) continue;
      const x = idx(+v); spitze = Math.max(spitze, x);
      if (spitze > 0) rueck = Math.min(rueck, x / spitze - 1);
    }
    const pa = f != null && f > 0 && jahre >= 0.9 ? (Math.pow(f, 1 / jahre) - 1) * 100 : null;
    const ch = f != null ? (f - 1) * 100 : null;
    const teile = [];
    teile.push(`<span class="${ch > 0 ? "pos" : ch < 0 ? "neg" : ""}"><strong>${ch == null ? "–" : fmtPct(ch, 1)}</strong></span>`);
    if (art === "eur") teile.push(`${v1 - v0 >= 0 ? "+" : "−"}${fmt(Math.abs(v1 - v0), 0)} €`);
    else if (art === "kurs") teile.push(`${fmt(v0, v0 < 100 ? 2 : 0)} → ${fmt(v1, v1 < 100 ? 2 : 0)}`);
    if (pa != null && art !== "eur") teile.push(`${fmtPct(pa, 1)} p. a.`);
    if (art !== "eur" && rueck < -0.0005) teile.push(`größter Rückgang ${fmtPct(rueck * 100, 1)}`);
    return `<div class="mk-zeile"><i style="background:${r.farbe}"></i><span>${esc(r.name || "")}</span> ${teile.join(" · ")}</div>`;
  }).filter(Boolean);
  return { jahre, zeilen };
}

function mkBox(chart, klasse) {
  const p = chart.canvas.parentNode;
  if (getComputedStyle(p).position === "static") p.style.position = "relative";
  let el = p.querySelector(":scope > ." + klasse);
  if (!el) { el = document.createElement("div"); el.className = klasse; p.appendChild(el); }
  return el;
}
function mkEntfernen(chart, klasse) {
  const el = chart.canvas && chart.canvas.parentNode && chart.canvas.parentNode.querySelector(":scope > ." + klasse);
  if (el) el.remove();
}

function mkInfo(chart, o) {
  const st = chart.$mk;
  const i0 = Math.min(st.a, st.b), i1 = Math.max(st.a, st.b);
  const { jahre, zeilen } = mkAuswerten(chart, o, i0, i1);
  const box = mkBox(chart, "mk-info");
  box.style.left = Math.max(4, chart.chartArea.left) + "px";
  box.style.top = Math.max(4, chart.chartArea.top) + "px";
  box.innerHTML = `<div class="mk-kopf"><span>${esc(mkText(chart.data.labels[i0]))} → ${esc(mkText(chart.data.labels[i1]))}${jahre ? ` <span class="muted">(${mkDauer(jahre)})</span>` : ""}</span>
      <button type="button" class="mk-x" aria-label="Markierung entfernen">×</button></div>
    ${zeilen.join("") || `<div class="muted small">Keine auswertbaren Werte im Zeitraum.</div>`}
    <div class="mk-aktionen"><button type="button" class="mk-zoom-btn">🔍 Hineinzoomen</button></div>`;
  box.querySelector(".mk-x").onclick = (ev) => { ev.stopPropagation(); box.remove(); mkLeeren(chart); };
  box.querySelector(".mk-zoom-btn").onclick = (ev) => { ev.stopPropagation(); mkZoom(chart, i0, i1); };
  ["pointerdown", "pointerup", "click"].forEach((t) => box.addEventListener(t, (ev) => ev.stopPropagation()));
}

function mkLeeren(chart) {
  const st = chart.$mk; if (!st) return;
  st.a = st.b = null; st.fertig = false;
  mkEntfernen(chart, "mk-info");
  if (chart.canvas) chart.draw();
}

function mkZoom(chart, i0, i1) {
  const st = chart.$mk;
  if (!st.zoomStart) st.zoomStart = { min: chart.options.scales.x.min, max: chart.options.scales.x.max };
  chart.options.scales.x.min = i0; chart.options.scales.x.max = i1;
  st.a = st.b = null; st.fertig = false;
  mkEntfernen(chart, "mk-info");
  chart.update("none");
  const z = mkBox(chart, "mk-zurueck");
  z.innerHTML = `<button type="button">Zoom zurücksetzen</button>`;
  z.querySelector("button").onclick = (ev) => { ev.stopPropagation(); mkZoomZurueck(chart); };
  ["pointerdown", "pointerup", "click"].forEach((t) => z.addEventListener(t, (ev) => ev.stopPropagation()));
}
function mkZoomZurueck(chart) {
  const st = chart.$mk; if (!st || !st.zoomStart) return;
  chart.options.scales.x.min = st.zoomStart.min; chart.options.scales.x.max = st.zoomStart.max;
  st.zoomStart = null;
  mkEntfernen(chart, "mk-zurueck");
  mkLeeren(chart);
  chart.update("none");
}

const markierungPlugin = {
  id: "markierung",
  defaults: { art: "kurs" },
  afterInit(chart, _args, o) {
    if (!mkAktiv(chart, o, true)) return;
    const canvas = chart.canvas;
    const st = chart.$mk = { a: null, b: null, ziehen: false, bewegt: false, fertig: false, zoomStart: null };
    canvas.style.touchAction = "pan-y";
    const index = (ev) => {
      const r = canvas.getBoundingClientRect(), ca = chart.chartArea, sc = chart.scales.x;
      const x = Math.min(Math.max(ev.clientX - r.left, ca.left), ca.right);
      return Math.min(Math.max(Math.round(sc.getValueForPixel(x)), sc.min), sc.max);
    };
    const imBereich = (ev) => { const r = canvas.getBoundingClientRect(), ca = chart.chartArea, x = ev.clientX - r.left, y = ev.clientY - r.top; return x >= ca.left - 2 && x <= ca.right + 2 && y >= ca.top - 2 && y <= ca.bottom + 2; };
    st.down = (ev) => {
      if (ev.button > 0 || !mkAktiv(chart, chart.options.plugins.markierung) || !imBereich(ev)) return;
      st.ziehen = true; st.bewegt = false; st.x0 = ev.clientX; st.y0 = ev.clientY; st.start = index(ev);
    };
    st.move = (ev) => {
      if (!st.ziehen) return;
      const dx = Math.abs(ev.clientX - st.x0), dy = Math.abs(ev.clientY - st.y0);
      if (!st.bewegt) {
        if (ev.pointerType !== "mouse" && dy > dx + 4) { st.ziehen = false; return; } // senkrecht: Seite scrollt
        if (dx < 6) return;
        st.bewegt = true; st.a = st.start; st.fertig = false;
        mkEntfernen(chart, "mk-info");
        try { canvas.setPointerCapture(ev.pointerId); } catch {}
      }
      st.b = index(ev);
      chart.draw();
    };
    st.up = () => {
      if (!st.ziehen) return;
      st.ziehen = false;
      if (st.bewegt && st.a !== st.b) {
        st.fertig = true;
        mkInfo(chart, chart.options.plugins.markierung || {});
        try { store.set("mk_tipp", true); } catch {}
        mkEntfernen(chart, "mk-tipp");
      } else if (st.fertig || st.bewegt) { mkLeeren(chart); }
      chart.draw();
    };
    st.dbl = () => mkZoomZurueck(chart);
    canvas.addEventListener("pointerdown", st.down);
    canvas.addEventListener("pointermove", st.move);
    canvas.addEventListener("pointerup", st.up);
    canvas.addEventListener("pointercancel", st.up);
    canvas.addEventListener("dblclick", st.dbl);
    let gesehen = false; try { gesehen = store.get("mk_tipp", false); } catch {}
    if (!gesehen && o.tipp !== false) {
      setTimeout(() => {
        if (!chart.canvas || !chart.chartArea || !mkAktiv(chart, chart.options.plugins.markierung)) return;
        const t = mkBox(chart, "mk-tipp");
        t.textContent = "↔ Zum Auswerten über das Diagramm ziehen";
        t.style.top = Math.max(4, chart.chartArea.top) + "px";
      }, 0);
    }
  },
  afterDatasetsDraw(chart, _args, o) {
    const st = chart.$mk;
    if (!st || !mkAktiv(chart, o)) return;
    const { ctx, chartArea: ca, scales: { x } } = chart;
    if (st.a != null && st.b != null && (st.fertig || (st.ziehen && st.bewegt))) {
      const x0 = x.getPixelForValue(Math.min(st.a, st.b)), x1 = x.getPixelForValue(Math.max(st.a, st.b));
      ctx.save();
      ctx.fillStyle = css("--accent"); ctx.globalAlpha = 0.12;
      ctx.fillRect(x0, ca.top, x1 - x0, ca.bottom - ca.top);
      ctx.globalAlpha = 0.7; ctx.strokeStyle = css("--accent"); ctx.lineWidth = 1;
      [x0, x1].forEach((px) => { ctx.beginPath(); ctx.moveTo(px, ca.top); ctx.lineTo(px, ca.bottom); ctx.stroke(); });
      ctx.restore();
    }
    // Fadenkreuz an der Stelle des Tooltips
    const akt = chart.tooltip && chart.tooltip.getActiveElements ? chart.tooltip.getActiveElements() : [];
    if (chart.config.type === "line" && akt.length && !(st.ziehen && st.bewegt)) {
      const px = akt[0].element.x;
      ctx.save();
      ctx.strokeStyle = css("--muted"); ctx.globalAlpha = 0.55; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px, ca.top); ctx.lineTo(px, ca.bottom); ctx.stroke();
      ctx.restore();
    }
  },
  // vor dem Abbau: hier gibt es chart.canvas noch, danach ist es null und die Kästen blieben stehen
  beforeDestroy(chart) {
    const st = chart.$mk; if (!st) return;
    const c = chart.canvas;
    if (c) {
      c.removeEventListener("pointerdown", st.down); c.removeEventListener("pointermove", st.move);
      c.removeEventListener("pointerup", st.up); c.removeEventListener("pointercancel", st.up); c.removeEventListener("dblclick", st.dbl);
      ["mk-info", "mk-zurueck", "mk-tipp"].forEach((k) => mkEntfernen(chart, k));
    }
    chart.$mk = null;
  },
};
if (window.Chart) Chart.register(markierungPlugin);
