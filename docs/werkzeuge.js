"use strict";

// Preisalarme, Aktienvergleich, Bewertungstabelle sowie Menü und Suche.

const zahl = (v) => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return isNaN(n) ? null : n; };

// ------------------------------------------------------------ Preisalarme

const alleAlarme = () => (OV.alarme || []);
const aktiveAlarme = (sym) => alleAlarme().filter((a) => a.symbol === sym && !a.ausgeloest);
const ALARM_ARTEN = [
  ["kurs_unter", "Kurs fällt auf …", "Kurs"],
  ["fall_heute", "Kurs fällt um … % ab heute", "Prozent"],
  ["rueckgang_ath", "Kurs liegt … % unter Allzeithoch", "Prozent"],
  ["erholung", "Kurs erholt sich um … % vom Tiefpunkt", "Prozent"],
  ["steig_heute", "Kurs steigt um … % ab heute", "Prozent"],
  ["kurs_ueber", "Kurs steigt auf …", "Kurs"],
];
function alarmBeschreibung(a, cur) {
  if (a.art === "kurs_unter") return `Kurs fällt auf ${fmt(a.wert)} ${cur}`;
  if (a.art === "kurs_ueber") return `Kurs steigt auf ${fmt(a.wert)} ${cur}`;
  if (a.art === "erholung") return `Kurs steigt ${fmt(a.wert, 0)} % über seinen Tiefpunkt`;
  return `Kurs ${fmt(a.wert, 0)} % unter Allzeithoch`;
}

function alarmDialog(w) {
  const cur = w.waehrung || "";
  const dlg = document.createElement("dialog");
  dlg.className = "dlg";
  dlg.innerHTML = `<h3>Preisalarm für ${esc(w.name)}</h3>
    <p class="small muted" style="margin:0 0 10px">Aktuell ${fmt(w.kurs)} ${esc(cur)}, ${fmt(w.rueckgang_ath, 0)} % unter dem Allzeithoch.</p>
    <div class="form alarm-form">
      <label>Wann möchtest du benachrichtigt werden?<select id="aArt">${ALARM_ARTEN.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
      <label><span id="aWertLabel">Kurs in ${esc(cur)}</span><input id="aWert" inputmode="decimal" autocomplete="off"></label>
      <label>Notiz für dich (optional)<input id="aNotiz" maxlength="200" placeholder="z. B. Hier würde ich nachkaufen wollen"></label>
    </div>
    <p class="small" id="aInfo" style="margin:8px 0 0"></p>
    <p class="muted small" style="margin:8px 0 0">Es öffnet sich GitHub, dort nur noch auf „Create“ tippen. Nach ca. 5 Minuten ist der Alarm aktiv. Dein GitHub-Projekt ist öffentlich, also sind Alarm und Notiz dort einsehbar.</p>
    <div class="dlg-actions"><button class="chip on" id="aGo">Weiter zu GitHub →</button><button class="chip" id="aZu">Abbrechen</button></div>`;
  document.body.appendChild(dlg);
  const el = (id) => dlg.querySelector("#" + id);
  const zu = () => { dlg.close(); dlg.remove(); };
  // Liefert den zu speichernden Alarm oder eine Fehlermeldung
  const pruefe = () => {
    const art = el("aArt").value, v = zahl(el("aWert").value);
    if (!(v > 0)) return { fehler: "" };
    if (art === "kurs_unter" && v >= w.kurs) return { fehler: `Der Kurs liegt schon bei ${fmt(w.kurs)} ${cur}. Trage einen niedrigeren Wert ein.` };
    if (art === "kurs_ueber" && v <= w.kurs) return { fehler: `Der Kurs liegt schon bei ${fmt(w.kurs)} ${cur}. Trage einen höheren Wert ein.` };
    if (art !== "kurs_unter" && art !== "kurs_ueber" && v >= 100) return { fehler: "Bitte einen Wert unter 100 % eintragen." };
    if (art === "rueckgang_ath" && v <= w.rueckgang_ath) return { fehler: `Der Kurs liegt schon ${fmt(w.rueckgang_ath, 0)} % unter dem Hoch. Trage einen höheren Wert ein.` };
    if (art === "fall_heute" || art === "steig_heute") {
      const ziel = Math.round(w.kurs * (1 + (art === "fall_heute" ? -v : v) / 100) * 100) / 100;
      return { art: art === "fall_heute" ? "kurs_unter" : "kurs_ueber", wert: ziel, info: `Das entspricht einem Kurs von ${fmt(ziel)} ${cur}.` };
    }
    if (art === "erholung") return { art, wert: v, info: `Ab jetzt merkt sich das Tool den tiefsten Kurs. Steigt der Kurs danach um ${fmt(v, 0)} % über dieses Tief, kommt die Nachricht. Fällt er weiter, wandert die Grenze mit nach unten. Ab heute wäre das bei ${fmt(w.kurs * (1 + v / 100))} ${cur}.` };
    if (art === "rueckgang_ath") return { art, wert: v, info: `Das entspricht heute einem Kurs von etwa ${fmt(w.ath * (1 - v / 100))} ${cur}. Steigt das Hoch, steigt auch diese Grenze.` };
    return { art, wert: v, info: `Das sind ${fmtPct((v / w.kurs - 1) * 100)} gegenüber heute.` };
  };
  const zeige = () => { const r = pruefe(); el("aInfo").textContent = r.fehler ?? r.info; el("aInfo").className = "small" + (r.fehler ? " neg" : ""); };
  el("aArt").addEventListener("change", () => {
    const eintrag = ALARM_ARTEN.find(([k]) => k === el("aArt").value);
    el("aWertLabel").textContent = eintrag[2] === "Prozent" ? "Prozent" : `Kurs in ${cur}`;
    zeige();
  });
  el("aWert").addEventListener("input", zeige);
  el("aZu").addEventListener("click", zu);
  el("aGo").addEventListener("click", () => {
    const r = pruefe();
    if (r.fehler !== undefined) { el("aInfo").textContent = r.fehler || "Bitte einen Wert eintragen."; el("aInfo").className = "small neg"; el("aWert").focus(); return; }
    const notiz = el("aNotiz").value.replace(/\s+/g, " ").trim();
    window.open(issueUrl(`Alarm: ${w.name} (${alarmBeschreibung(r, cur)})`, ["aktion: alarm_neu", `symbol: ${w.symbol}`, `art: ${r.art}`, `wert: ${r.wert}`, `notiz: ${notiz}`]), "_blank", "noopener");
    zu();
  });
  dlg.showModal();
  el("aWert").focus();
}

function renderAlarme() {
  const info = (a) => OV.werte.find((w) => w.symbol === a.symbol);
  const aktiv = alleAlarme().filter((a) => !a.ausgeloest && info(a));
  const fertig = alleAlarme().filter((a) => a.ausgeloest && info(a)).slice().reverse();
  const loeschen = (a) => `<a class="x-btn" title="Alarm löschen" aria-label="Alarm löschen" target="_blank" rel="noopener" href="${issueUrl(`Alarm: löschen ${a.symbol}`, ["aktion: alarm_loeschen", `id: ${a.id}`])}">✕</a>`;
  const abstand = (a, w) => {
    if (a.art === "rueckgang_ath") return `aktuell ${fmt(w.rueckgang_ath, 0)} %`;
    if (a.art === "erholung") return a.tief ? `Tief ${fmt(a.tief)} ${esc(w.waehrung || "")} am ${date(a.tief_datum)}, Alarm ab ${fmt(a.tief * (1 + a.wert / 100))}` : "startet beim nächsten Lauf";
    return `noch ${fmtPct((a.wert / w.kurs - 1) * 100)}`;
  };
  const optionen = [...OV.werte].sort((x, y) => x.name.localeCompare(y.name, "de")).map((w) => `<option value="${esc(w.symbol)}">${esc(w.name)}</option>`).join("");
  $app.innerHTML = `<div class="prose">
    <h1>Preisalarme</h1>
    <p class="muted">Lege selbst fest, wann du sofort per Telegram eine Nachricht bekommst. Jeder Alarm meldet sich nur einmal. Alles andere kommt gesammelt im Wochenbericht am Sonntag.</p>
    <div class="form" style="margin-bottom:12px"><label>Neuer Alarm für<select id="neuWert"><option value="">Wert auswählen …</option>${optionen}</select></label></div>
    ${aktiv.length ? `<div class="tbl-wrap"><table class="plain alarm-tab"><thead><tr><th>Wert</th><th>Alarm</th><th>Abstand</th><th class="x-col"></th></tr></thead><tbody>
      ${aktiv.map((a) => { const w = info(a); return `<tr><td><a href="#/wert/${encodeURIComponent(a.symbol)}">${esc(w.name)}</a>${a.notiz ? `<div class="sym">${esc(a.notiz)}</div>` : ""}</td>
        <td>${esc(alarmBeschreibung(a, w.waehrung || ""))}</td><td>${abstand(a, w)}</td><td class="x-col">${loeschen(a)}</td></tr>`; }).join("")}
    </tbody></table></div>` : `<div class="card muted small">Noch keine aktiven Alarme.</div>`}
    ${fertig.length ? `<h2>Bereits ausgelöst</h2><div class="tbl-wrap"><table class="plain alarm-tab"><thead><tr><th>Wert</th><th>Alarm</th><th>Ausgelöst</th><th class="x-col"></th></tr></thead><tbody>
      ${fertig.map((a) => { const w = info(a); return `<tr><td><a href="#/wert/${encodeURIComponent(a.symbol)}">${esc(w.name)}</a></td><td>${esc(alarmBeschreibung(a, w.waehrung || ""))}</td><td>${date(a.ausgeloest)}</td><td class="x-col">${loeschen(a)}</td></tr>`; }).join("")}
    </tbody></table></div>` : ""}
    <p class="muted small">Geprüft wird bei jedem automatischen Lauf, also viermal an Handelstagen. Die Nachricht kann daher einige Stunden später kommen als die Kursbewegung. Es zählen auch das Tagestief und Tageshoch. Löschen öffnet GitHub, dort auf „Create“ tippen. Das Tool kauft und verkauft nichts.</p>
  </div>`;
  document.getElementById("neuWert").addEventListener("change", (ev) => {
    const w = OV.werte.find((x) => x.symbol === ev.target.value);
    if (w) alarmDialog(w);
    ev.target.value = "";
  });
}

// ------------------------------------------------------------ Aktienvergleich

const VERGLEICH_ZEILEN = (cur) => [
  { label: "Branche", text: (d) => (d.f ? BRANCHE_DE[d.f.branche] || d.f.branche : "ETF") || "–" },
  { label: term("marktkap", "Börsenwert in €"), wert: (d) => (d.f && d.f.marktkap && OV.fx ? d.f.marktkap * (OV.fx[d.w.waehrung] || NaN) : null), zeige: (v) => big(v) + " €" },
  { label: term("kgv", "KGV"), wert: (d) => d.f && d.f.kgv, zeige: (v) => fmt(v, 1), besser: "tief", nurPositiv: true },
  { label: term("kgv_erw", "KGV erwartet"), wert: (d) => d.f && d.f.kgv_erwartet, zeige: (v) => fmt(v, 1), besser: "tief", nurPositiv: true },
  { label: term("peg", "PEG"), wert: (d) => d.f && d.f.peg, zeige: (v) => fmt(v, 2), besser: "tief", nurPositiv: true },
  { label: term("kuv", "KUV"), wert: (d) => d.f && d.f.kuv, zeige: (v) => fmt(v, 1), besser: "tief", nurPositiv: true },
  { label: term("fcf_rendite", "Free-Cashflow-Rendite"), wert: (d) => d.f && fcfRendite(d.f, d.w.waehrung), zeige: (v) => fmt(v, 1) + " %", besser: "hoch" },
  { label: term("jj", "Umsatzwachstum"), wert: (d) => d.f && d.f.umsatzwachstum != null ? d.f.umsatzwachstum * 100 : null, zeige: (v) => fmtPct(v), besser: "hoch" },
  { label: term("gewinnwachstum", "Gewinnwachstum"), wert: (d) => d.f && d.f.gewinnwachstum != null ? d.f.gewinnwachstum * 100 : null, zeige: (v) => fmtPct(v), besser: "hoch" },
  { label: term("bruttomarge", "Bruttomarge"), wert: (d) => d.f && d.f.bruttomarge != null ? d.f.bruttomarge * 100 : null, zeige: (v) => fmt(v, 0) + " %", besser: "hoch" },
  { label: term("op_marge", "Operative Marge"), wert: (d) => d.f && d.f.operative_marge != null ? d.f.operative_marge * 100 : null, zeige: (v) => fmt(v, 0) + " %", besser: "hoch" },
  { label: term("ekr", "Eigenkapitalrendite"), wert: (d) => d.f && d.f.eigenkapitalrendite != null ? d.f.eigenkapitalrendite * 100 : null, zeige: (v) => fmt(v, 0) + " %", besser: "hoch" },
  { label: term("dividende", "Dividendenrendite"), wert: (d) => d.f && d.f.dividendenrendite, zeige: (v) => fmt(v, 2) + " %" },
  { label: term("ebitda", "Nettoschulden ÷ EBITDA"), wert: (d) => (d.f && d.f.schulden != null && d.f.cash != null && d.f.ebitda > 0 ? (d.f.schulden - d.f.cash) / d.f.ebitda : null), zeige: (v) => (v <= 0 ? "Nettocash" : fmt(v, 1) + "×"), besser: "tief" },
  { label: term("ath", "Rückgang vom Allzeithoch"), wert: (d) => -d.w.rueckgang_ath, zeige: (v) => fmtPct(v) },
  { label: "Kurs 1 Jahr", wert: (d) => d.w.perf_1j, zeige: (v) => fmtPct(v, 0), besser: "hoch" },
  { label: "Kurs 5 Jahre", wert: (d) => d.w.perf_5j, zeige: (v) => fmtPct(v, 0), besser: "hoch" },
  { label: term("score", "Daten-Score"), wert: (d) => d.w.screen && d.w.screen.score, zeige: (v) => fmt(v, 0), besser: "hoch" },
  { label: term("konsens", "Analysten-Konsens"), text: (d) => (d.f && EMPFEHLUNG[d.f.analysten_empfehlung]) || "–" },
];

let vergleichChart = null;
function zeichneVergleich(a, b, range) {
  if (vergleichChart) { vergleichChart.destroy(); charts = charts.filter((c) => c !== vergleichChart); }
  $app.querySelectorAll("[data-vr]").forEach((x) => x.classList.toggle("on", x.dataset.vr === range));
  const pa = rangePoints(a.historie, range), pb = new Map(rangePoints(b.historie, range));
  const gemeinsam = pa.filter((p) => pb.has(p[0]));
  if (!gemeinsam.length) return;
  const basisA = gemeinsam[0][1], basisB = pb.get(gemeinsam[0][0]);
  chartDefaults();
  const serie = (d, data, farbe) => ({ label: d.item.name, data, borderColor: farbe, backgroundColor: farbe, borderWidth: 2, pointRadius: 0, tension: 0.1 });
  const kurz = ["1W", "1M"].includes(range);
  vergleichChart = new Chart(document.getElementById("cVergleich"), {
    type: "line",
    data: { labels: gemeinsam.map((p) => p[0]), datasets: [
      serie(a, gemeinsam.map((p) => (p[1] / basisA - 1) * 100), css("--accent")),
      serie(b, gemeinsam.map((p) => (pb.get(p[0]) / basisB - 1) * 100), css("--bar")),
    ] },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 18, boxHeight: 2 } }, markierung: { art: "prozent" },
        tooltip: { callbacks: { title: (it) => date(it[0].label), label: (it) => `${it.dataset.label}: ${fmtPct(it.parsed.y)}` } } },
      scales: {
        x: { ticks: { maxTicksLimit: 7, callback(v) { const l = this.getLabelForValue(v); return kurz ? l.slice(8, 10) + "." + l.slice(5, 7) + "." : range === "1J" || range === "5J" ? l.slice(5, 7) + "/" + l.slice(2, 4) : l.slice(0, 4); } }, grid: { display: false } },
        y: { ticks: { callback: (v) => fmt(v, 0) + " %" } },
      },
    },
  });
  charts.push(vergleichChart);
}

async function renderVergleich(symA, symB) {
  const optionen = (sel) => `<option value="">auswählen …</option>` + [...OV.werte].sort((x, y) => x.name.localeCompare(y.name, "de"))
    .map((w) => `<option value="${esc(w.symbol)}" ${w.symbol === sel ? "selected" : ""}>${esc(w.name)}</option>`).join("");
  $app.innerHTML = `
    <h1>Aktien vergleichen</h1>
    <div class="vergleich-wahl">
      <select id="vA" aria-label="Erster Wert">${optionen(symA)}</select><span class="muted">gegen</span><select id="vB" aria-label="Zweiter Wert">${optionen(symB)}</select>
    </div>
    <div id="vErgebnis"><p class="muted">Wähle zwei Werte aus deiner Watchlist. Ideen aus „Entdecken“ nimmst du dafür zuerst in die Watchlist auf.</p></div>`;
  const wechsel = () => { location.hash = `#/vergleich/${encodeURIComponent(document.getElementById("vA").value)}/${encodeURIComponent(document.getElementById("vB").value)}`; };
  document.getElementById("vA").addEventListener("change", wechsel);
  document.getElementById("vB").addEventListener("change", wechsel);
  if (!symA || !symB) return;
  let a, b;
  try { [a, b] = await Promise.all([symA, symB].map((s) => getJSON("data/werte/" + safe(s) + ".json"))); }
  catch { document.getElementById("vErgebnis").innerHTML = `<p>Daten konnten nicht geladen werden.</p>`; return; }
  const da = { w: a.item, f: a.fundamentaldaten }, db = { w: b.item, f: b.fundamentaldaten };
  const zeilen = VERGLEICH_ZEILEN().map((z) => {
    if (z.text) return `<tr><td>${z.label}</td><td class="wrap-rechts">${esc(z.text(da))}</td><td class="wrap-rechts">${esc(z.text(db))}</td></tr>`;
    const x = z.wert(da), y = z.wert(db);
    const ok = (v) => v != null && !isNaN(v) && (!z.nurPositiv || v > 0);
    const xs = ok(x) ? z.zeige(x) : "–", ys = ok(y) ? z.zeige(y) : "–";
    const vorn = z.besser && ok(x) && ok(y) && x !== y ? ((x > y) === (z.besser === "hoch") ? "x" : "y") : null;
    return `<tr><td>${z.label}</td><td class="${vorn === "x" ? "vorn" : ""}">${xs}</td><td class="${vorn === "y" ? "vorn" : ""}">${ys}</td></tr>`;
  }).join("");
  document.getElementById("vErgebnis").innerHTML = `
    <div class="card">
      <div class="ranges">${RANGES.map(([r]) => `<button class="chip" data-vr="${r}">${r}</button>`).join("")}</div>
      <div class="chart-box"><canvas id="cVergleich"></canvas></div>
      <p class="muted small" style="margin:8px 0 0">Kursentwicklung in Prozent ab Beginn des Zeitraums, jeweils in Handelswährung und ohne Dividenden.</p>
    </div>
    <div class="tbl-wrap" style="margin-top:12px"><table class="plain"><thead><tr><th>Kennzahl</th><th><a href="#/wert/${encodeURIComponent(symA)}">${esc(a.item.name)}</a></th><th><a href="#/wert/${encodeURIComponent(symB)}">${esc(b.item.name)}</a></th></tr></thead>
      <tbody>${zeilen}</tbody></table></div>
    <p class="muted small">Fett = in dieser Zeile der niedrigere Bewertungswert bzw. der höhere Wert bei Wachstum, Marge und Rendite. Das ist kein Gesamtergebnis, und Firmen aus verschiedenen Branchen sind nur bedingt vergleichbar.</p>`;
  zeichneVergleich(a, b, gueltigerRange(store.get("range", "1J")));
  $app.querySelectorAll("[data-vr]").forEach((x) => x.addEventListener("click", () => zeichneVergleich(a, b, x.dataset.vr)));
}

// ------------------------------------------------------------ Bewertung

const BRANCHE_DE = {
  "Aerospace & Defense": "Luftfahrt & Rüstung", "Apparel Retail": "Bekleidungshandel", "Auto Manufacturers": "Autohersteller", "Banks - Diversified": "Großbanken",
  "Banks - Regional": "Regionalbanken", "Beverages - Non-Alcoholic": "Alkoholfreie Getränke", "Biotechnology": "Biotechnologie", "Capital Markets": "Kapitalmarktdienste",
  "Computer Hardware": "Computer-Hardware", "Consumer Electronics": "Unterhaltungselektronik", "Credit Services": "Kreditdienste", "Discount Stores": "Discounter",
  "Drug Manufacturers - General": "Pharma", "Electrical Equipment & Parts": "Elektrotechnik", "Electronic Components": "Elektronikbauteile", "Entertainment": "Unterhaltung",
  "Farm & Heavy Construction Machinery": "Bau- & Landmaschinen", "Insurance - Diversified": "Versicherungen", "Internet Content & Information": "Internetdienste",
  "Internet Retail": "Onlinehandel", "Luxury Goods": "Luxusgüter", "Medical Devices": "Medizintechnik", "Oil & Gas Integrated": "Öl & Gas",
  "Semiconductor Equipment & Materials": "Halbleiterausrüster", "Semiconductors": "Halbleiter", "Software - Application": "Anwendungssoftware",
  "Software - Infrastructure": "Infrastruktursoftware", "Specialty Chemicals": "Spezialchemie", "Specialty Industrial Machinery": "Industriemaschinen",
  "Telecom Services": "Telekommunikation", "Utilities - Regulated Electric": "Stromversorger", "Technology": "Technologie", "Healthcare": "Gesundheit",
  "Consumer Cyclical": "Zyklischer Konsum", "Consumer Defensive": "Basiskonsum", "Industrials": "Industrie", "Energy": "Energie", "Basic Materials": "Grundstoffe",
  "Communication Services": "Kommunikation", "Utilities": "Versorger", "Real Estate": "Immobilien",
};

// Bewertungskennzahlen mit Bezugswert. Bewusst ohne Einstufung in Worten wie „teuer“.
function bewertungTabelle(f, cur) {
  const v = f.bewertung_vergleich || {};
  const fcfR = fcfRendite(f, cur);
  const positiv = (x, d = 1) => (x > 0 ? fmt(x, d) : "–");
  const zeilen = [
    [term("kgv", "KGV"), positiv(f.kgv), v.kgv_median_hist, `eigener Median ${v.hist_von}–${v.hist_bis}`, v.verhaeltnis_hist],
    [term("kgv_erw", "KGV erwartet"), positiv(f.kgv_erwartet), v.branche_median, `Median ${esc(BRANCHE_DE[v.branche] || v.branche)}, ${v.branche_n} Aktien`, v.verhaeltnis_branche],
    [term("peg", "PEG"), positiv(f.peg, 2)],
    [term("kuv", "KUV"), positiv(f.kuv)],
    [term("fcf_rendite", "FCF-Rendite"), fcfR == null ? "–" : fmt(fcfR, 1) + " %"],
  ];
  return `<div class="tbl-wrap bew-tab"><table class="plain">
      <thead><tr><th>${term("kgv_vergleich", "Kennzahl")}</th><th>Aktuell</th><th>Bezugswert</th><th>Abweichung</th></tr></thead>
      <tbody>${zeilen.map(([label, wert, ref, woher, r]) => `<tr><td>${label}</td><td><strong>${wert}</strong></td>
        <td>${ref ? `${fmt(ref, 1)}<div class="sym">${woher}</div>` : "–"}</td><td>${ref ? abweichung(r) : "–"}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="muted small bew-fuss">Ein Strich beim KGV heißt: Verlust oder keine Angabe bei Yahoo. Der Branchenmedian stammt aus Watchlist, Ideen und den rund 690 Aktien aus S&amp;P 500, DAX, Euro Stoxx 50, SMI und FTSE 100.</p>`;
}

// ------------------------------------------------------------ Suche: Aktien, ETFs, Rechner, Begriffe, Artikel und Seiten

// Treffer-Güte: Name beginnt mit dem Suchwort > Wort im Namen beginnt damit > Name enthält es > nur der Beschreibungstext
function suchGuete(q, name, extra = "") {
  const n = name.toLowerCase();
  if (n.startsWith(q)) return 4;
  if (n.split(/[\s(\-–/,]+/).some((w) => w.startsWith(q))) return 3;
  if (n.includes(q)) return 2;
  return extra.toLowerCase().includes(q) ? 1 : 0;
}
// Treffer nur im Beschreibungstext zählen nur, wenn kein Name passt (sonst landet bei „Steuer“ die Nettomarge in der Liste)
function suchBeste(liste, q, name, extra, n) {
  const t = liste.map((x) => ({ x, g: suchGuete(q, name(x), extra(x)) })).filter((e) => e.g > 0).sort((a, b) => b.g - a.g);
  const nurText = !t.length || t[0].g === 1;
  return (nurText ? t.slice(0, Math.min(n, 2)) : t.filter((e) => e.g > 1).slice(0, n)).map((e) => e.x);
}

function suchSeiten() {
  const s = [["#/", "Start", "Startseite Märkte Überblick"], ["#/einstellungen", "Einstellungen", "Hell Dunkel Farbe Schrift Darstellung"], ["#/rechner", "Alle Rechner", "Rechner Übersicht"]];
  Object.entries(BEREICHE).forEach(([b, l]) => l.forEach(([z, name]) => {
    const bereich = { aktien: "Aktien", etf: "ETFs", rechner: "Rechner", wissen: "Wissen" }[b];
    s.push(["#/" + z, b === "etf" && z === "etf" ? "ETF-Übersicht" : name, bereich]);
  }));
  return s;
}

function suchErgebnis(qRoh) {
  const q = qRoh.trim().toLowerCase();
  const gruppe = (titel, eintraege) => (eintraege.length ? `<div class="such-gruppe">${titel}</div>${eintraege.join("")}` : "");
  const link = (href, name, sub) => `<a href="${href}"><strong>${esc(name)}</strong> <span class="sym">${sub}</span></a>`;

  const ideen = ENT ? ENT.werte.filter((x) => !x.in_watchlist) : [];
  const index = typeof BREIT !== "undefined" && BREIT ? BREIT.werte : [];
  const aktien = suchBeste([...OV.werte.filter((w) => w.typ !== "etf"), ...ideen, ...index], q, (w) => w.name + " " + w.symbol, (w) => [w.langname, w.kategorie, w.branche].join(" "), 6)
    .map((w) => OV.werte.includes(w) ? link(`#/wert/${encodeURIComponent(w.symbol)}`, w.name, `${esc(w.symbol)} · Watchlist · ${esc(w.kategorie)}`)
      : w.breit ? link(`#/kurz/${encodeURIComponent(w.symbol)}`, w.name, `${esc(w.symbol)} · ${esc((w.indizes || []).join(", "))}`)
        : link(`#/wert/${encodeURIComponent(w.symbol)}`, w.name, `${esc(w.symbol)} · Idee · ${esc(w.kategorie)}`));
  const etfListe = (typeof ETF !== "undefined" && ETF ? ETF.etfs : []);
  const etfs = suchBeste(etfListe, q, (e) => e.name + " " + e.symbol, (e) => [e.isin, e.index, e.kategorie, e.anbieter].join(" "), 4)
    .map((e) => link(`#/etf/x/${encodeURIComponent(e.symbol)}`, e.name, `${esc(e.index || "")} · ${fmt(e.ter, 2)} % Kosten`))
    .concat(suchBeste(OV.werte.filter((w) => w.typ === "etf" && !etfListe.some((e) => e.symbol === w.symbol)), q, (w) => w.name + " " + w.symbol, (w) => w.kategorie, 2)
      .map((w) => link(`#/wert/${encodeURIComponent(w.symbol)}`, w.name, `${esc(w.symbol)} · Watchlist`)));
  const rechner = typeof RECHNER !== "undefined" ? suchBeste(RECHNER, q, (r) => r.titel, (r) => r.kurz + " " + (r.felder || []).map((f) => f.label).join(" "), 4)
    .map((r) => link(`#/rechner/${r.id}`, `${r.icon} ${r.titel}`, "Rechner")) : [];
  const begriffe = suchBeste(LEXIKON.flatMap((g) => g.eintraege), q, (e) => e.name, (e) => e.kurz, 4)
    .map((e) => `<a href="#/lexikon/${e.id}"><strong>${esc(e.name)}</strong> <span class="sym">${esc(e.kurz)}</span></a>`);
  const artikel = typeof WISSEN !== "undefined" ? suchBeste(WISSEN, q, (a) => a.titel, (a) => a.kurz, 3)
    .map((a) => link(`#/wissen/${a.id}`, `${a.icon} ${a.titel}`, "Artikel")) : [];
  const seiten = suchBeste(suchSeiten(), q, (s) => s[1], (s) => s[2], 3).map(([h, name, b]) => link(h, name, "Seite · " + esc(b)));

  return gruppe("Seiten", seiten) + gruppe("Aktien", aktien) + gruppe("ETFs", etfs) + gruppe("Rechner", rechner) + gruppe("Begriffe", begriffe) + gruppe("Artikel", artikel)
    || `<div class="muted small" style="padding:8px 12px">Keine Treffer. Über „＋ Wert“ in der Watchlist lässt sich jede Aktie aufnehmen.</div>`;
}

function setupNav() {
  const sBtn = document.getElementById("suchBtn"), panel = document.getElementById("suchPanel"), input = document.getElementById("suchFeld"), liste = document.getElementById("suchListe");
  const schliessen = () => { panel.hidden = true; input.value = ""; liste.innerHTML = ""; };
  const zeigen = () => { liste.innerHTML = input.value.trim() ? suchErgebnis(input.value) : ""; };
  sBtn.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    if (panel.hidden) return schliessen();
    input.focus();
    // ETF-Liste und Index-Aktien im Hintergrund nachladen, damit sie mitgesucht werden
    if (typeof etfDaten === "function" && !ETF) etfDaten().then(zeigen);
  });
  input.addEventListener("input", zeigen);
  // Enter öffnet den ersten Treffer
  input.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    const a = liste.querySelector("a");
    if (a) { location.hash = a.getAttribute("href"); schliessen(); }
  });
  liste.addEventListener("click", (ev) => { if (ev.target.closest("a")) schliessen(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") schliessen(); });
}
