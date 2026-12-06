"use strict";

// Geldfluss-Diagramm (Sankey) für die Detailseite: Wohin fließt das Geld eines Geschäftsjahres?
// Zwei Ansichten: "Vom Umsatz zum Gewinn" (Gewinn- und Verlustrechnung) und "Wohin der Cashflow geht".
// Die Breite jedes Bands entspricht dem Betrag. Gezeichnet als SVG, ohne zusätzliche Bibliothek.

const GF = { f: null, cur: "", ansicht: "gewinn", jahr: null, beobachter: null };

const gfZahl = (v) => (v == null || !isFinite(v) ? null : +v);
const gfBetrag = (v) => {
  const a = Math.abs(v);
  if (a >= 1e12) return fmt(v / 1e12, 2) + " Bio.";
  if (a >= 1e9) return fmt(v / 1e9, a >= 1e11 ? 0 : 1) + " Mrd.";
  if (a >= 1e6) return fmt(v / 1e6, 0) + " Mio.";
  return fmt(v, 0);
};

// ---------------------------------------------------------------- Daten → Knoten und Bänder

// Gewinn- und Verlustrechnung. Gibt {knoten, baender, basis, hinweise, satz} oder null
function gfGewinn(e) {
  const U = gfZahl(e.umsatz), B = gfZahl(e.bruttogewinn), O = gfZahl(e.operatives_ergebnis), N = gfZahl(e.nettogewinn);
  let T = gfZahl(e.steuern);
  const F = gfZahl(e.forschung), V = gfZahl(e.vertrieb_verwaltung);
  if (!U || U <= 0 || N == null) return null;
  const k = [], b = [], hinweise = [];
  const knoten = (id, name, spalte, art) => k.push({ id, name, spalte, art });
  const band = (von, nach, wert) => { if (wert > U * 0.002) b.push({ von, nach, wert }); };
  const tol = U * 0.01;
  knoten("umsatz", "Umsatz", 0, "basis");

  if (T == null && e.steuerquote != null && e.steuerquote < 0.9 && N > 0) {
    T = Math.max(0, N / (1 - e.steuerquote) - N);
    hinweise.push(`Steuern geschätzt aus der Steuerquote (${fmt(e.steuerquote * 100, 0)} %).`);
  }
  if (T != null && T < 0) { hinweise.push(`Steuergutschrift von ${gfBetrag(-T)} (in „Sonstiges“ enthalten).`); T = 0; }

  const mitBrutto = B != null && B > 0 && B <= U && O != null;
  if (mitBrutto) {
    knoten("herstellung", "Herstellungskosten", 1, "kosten");
    knoten("brutto", "Bruttogewinn", 1, "gewinn");
    band("umsatz", "herstellung", U - B);
    band("umsatz", "brutto", B);
    if (O <= 0) {
      knoten("betrieb", "Betriebskosten", 2, "kosten");
      band("brutto", "betrieb", B);
      hinweise.push(`Operativer Verlust von ${gfBetrag(-O)}: Die Betriebskosten (${gfBetrag(B - O)}) sind höher als der Bruttogewinn.`);
      return { knoten: k, baender: b, basis: U, hinweise, satz: `Von 100 ${GF.cur} Umsatz bleiben ${fmt(B / U * 100, 0)} ${GF.cur} Bruttogewinn, die Betriebskosten sind aber höher. Operativ macht die Firma Verlust.` };
    }
    // Betriebskosten aufteilen, wenn Forschung und Vertrieb/Verwaltung zusammenpassen
    const betrieb = B - O;
    const fw = F > 0 ? F : 0, vw = V > 0 ? V : 0;
    const rest = betrieb - fw - vw;
    if ((fw || vw) && rest > -tol) {
      if (fw) { knoten("forschung", "Forschung & Entwicklung", 2, "kosten"); band("brutto", "forschung", fw); }
      if (vw) { knoten("vertrieb", "Vertrieb & Verwaltung", 2, "kosten"); band("brutto", "vertrieb", vw); }
      if (rest > U * 0.005) { knoten("sonstbetrieb", "Sonstige Betriebskosten", 2, "kosten"); band("brutto", "sonstbetrieb", rest); }
    } else if (betrieb > U * 0.002) {
      knoten("betrieb", "Betriebskosten", 2, "kosten"); band("brutto", "betrieb", betrieb);
    }
    knoten("operativ", "Operativer Gewinn", 2, "gewinn");
    band("brutto", "operativ", O);
    gfNachSteuern(k, b, band, knoten, O, T, N, 3, "operativ", hinweise);
  } else {
    // Banken, Versicherungen und Firmen ohne Bruttogewinn: Umsatz direkt aufteilen
    const t = T || 0;
    const kosten = U - t - N;
    if (N <= 0 || kosten < 0) return null;
    knoten("kosten", "Kosten, Zinsen & Sonstiges", 1, "kosten");
    if (t) knoten("steuern", "Steuern", 1, "kosten");
    knoten("netto", "Nettogewinn", 1, "gewinn");
    band("umsatz", "kosten", kosten); band("umsatz", "steuern", t); band("umsatz", "netto", N);
    hinweise.push("Ohne Aufteilung in Herstellungs- und Betriebskosten (bei Banken und Versicherungen üblich).");
  }
  const kostenKnoten = k.filter((x) => x.art === "kosten" && x.id !== "steuern" && x.id !== "zinsen");
  const groesste = kostenKnoten.map((x) => [x, b.filter((y) => y.nach === x.id).reduce((s, y) => s + y.wert, 0)]).sort((a, c) => c[1] - a[1])[0];
  const satz = N > 0
    ? `Von 100 ${GF.cur} Umsatz bleiben ${fmt(N / U * 100, 0)} ${GF.cur} als Nettogewinn übrig${groesste ? `, der größte Kostenblock ist „${groesste[0].name}“ mit ${fmt(groesste[1] / U * 100, 0)} ${GF.cur}` : ""}.`
    : `Unterm Strich steht ein Verlust von ${gfBetrag(-N)}.`;
  return { knoten: k, baender: b, basis: U, hinweise, satz };
}

// Operativer Gewinn → Steuern, Zinsen & Sonstiges, Nettogewinn (mit sonstigen Erträgen, falls der Nettogewinn höher ist)
function gfNachSteuern(k, b, band, knoten, O, T, N, spalte, quelle, hinweise) {
  const t = Math.min(T || 0, O);
  if (N <= 0) {
    if (t) { knoten("steuern", "Steuern", spalte, "kosten"); band(quelle, "steuern", t); }
    knoten("zinsen", "Zinsen, Abschreibungen & Sonstiges", spalte, "kosten"); band(quelle, "zinsen", O - t);
    hinweise.push(`Nettoverlust von ${gfBetrag(-N)}: Nach Zinsen, Sonderposten und Steuern bleibt kein Gewinn.`);
    return;
  }
  const rest = O - t - N;
  if (t) knoten("steuern", "Steuern", spalte, "kosten");
  if (rest > 0) knoten("zinsen", "Zinsen & Sonstiges", spalte, "kosten");
  knoten("netto", "Nettogewinn", spalte, "gewinn");
  band(quelle, "steuern", t);
  if (rest >= 0) {
    band(quelle, "zinsen", rest);
    band(quelle, "netto", N);
  } else {
    knoten("ertrag", "Sonstige Erträge", spalte - 1, "zufluss");
    band(quelle, "netto", O - t);
    band("ertrag", "netto", -rest);
    hinweise.push(`Der Nettogewinn ist höher als der operative Gewinn nach Steuern: ${gfBetrag(-rest)} kamen aus sonstigen Erträgen (z. B. Zinsen auf Guthaben, Beteiligungen, Verkäufe).`);
  }
}

// Cashflow: operativer Cashflow → Investitionen, Free Cashflow → Dividenden, Rückkäufe, Rest
function gfCashflow(e) {
  const OCF = gfZahl(e.ocf);
  if (!OCF || OCF <= 0) return null;
  const C = Math.abs(gfZahl(e.capex) || 0), D = Math.abs(gfZahl(e.dividenden) || 0), R = Math.abs(gfZahl(e.rueckkaeufe) || 0);
  const k = [], b = [], hinweise = [];
  const knoten = (id, name, spalte, art) => k.push({ id, name, spalte, art });
  const band = (von, nach, wert) => { if (wert > OCF * 0.002) b.push({ von, nach, wert }); };
  const FCF = OCF - C;
  knoten("ocf", "Cashflow aus dem Geschäft", 0, "basis");
  let satz;
  if (FCF >= 0) {
    knoten("capex", "Investitionen", 1, "invest");
    knoten("fcf", "Free Cashflow", 1, "gewinn");
    band("ocf", "capex", C); band("ocf", "fcf", FCF);
    const ausD = Math.min(D, FCF), ausR = Math.min(R, FCF - ausD), rest = FCF - D - R;
    if (D) knoten("div", "Dividenden", 2, "aus");
    if (R) knoten("rk", "Aktienrückkäufe", 2, "aus");
    if (rest > OCF * 0.002) knoten("rest", "Bleibt übrig", 2, "gewinn");
    band("fcf", "div", ausD); band("fcf", "rk", ausR);
    if (rest > 0) band("fcf", "rest", rest);
    else if (rest < 0) {
      knoten("luecke", "Aus Rücklagen oder Schulden", 1, "zufluss");
      band("luecke", "div", D - ausD); band("luecke", "rk", R - ausR);
      hinweise.push(`Dividenden und Rückkäufe (${gfBetrag(D + R)}) waren höher als der Free Cashflow. Die Lücke von ${gfBetrag(-rest)} kam aus dem Guthaben oder aus neuen Schulden.`);
    }
    if (rest > 0) hinweise.push("„Bleibt übrig“ geht z. B. in die Kasse, in Schuldentilgung oder in Firmenkäufe.");
    satz = `Von 100 ${GF.cur} Cashflow aus dem Geschäft gehen ${fmt(C / OCF * 100, 0)} ${GF.cur} in Investitionen, ${fmt(FCF / OCF * 100, 0)} ${GF.cur} bleiben als Free Cashflow${D + R ? `. Davon fließen ${fmt((D + R) / OCF * 100, 0)} ${GF.cur} an die Aktionäre (Dividenden und Rückkäufe)` : ""}.`;
  } else {
    knoten("luecke", "Aus Rücklagen oder Schulden", 0, "zufluss");
    knoten("capex", "Investitionen", 1, "invest");
    band("ocf", "capex", OCF); band("luecke", "capex", -FCF);
    if (D) { knoten("div", "Dividenden", 1, "aus"); band("luecke", "div", D); }
    if (R) { knoten("rk", "Aktienrückkäufe", 1, "aus"); band("luecke", "rk", R); }
    hinweise.push(`Die Investitionen waren höher als der Cashflow aus dem Geschäft: Free Cashflow ${gfBetrag(FCF)}.`);
    satz = `Die Firma hat mehr investiert (${gfBetrag(C)}), als das Geschäft an Geld eingebracht hat (${gfBetrag(OCF)}).`;
  }
  const sbc = gfZahl(e.sbc);
  if (sbc && sbc / OCF > 0.1) hinweise.push(`${gfBetrag(sbc)} des Cashflows (${fmt(sbc / OCF * 100, 0)} %) stammen daraus, dass Mitarbeiter in Aktien statt in Geld bezahlt wurden. Das kostet kein Bargeld, verwässert aber die Aktionäre.`);
  return { knoten: k, baender: b, basis: OCF, hinweise, satz };
}

// ---------------------------------------------------------------- Zeichnen

const GF_FARBE = { basis: "--accent", gewinn: "--pos", kosten: "--neg", invest: "--amber", aus: "--violett", zufluss: "--muted" };
function gfFarbe(art) {
  const v = css(GF_FARBE[art] || "--muted");
  if (v) return v;
  return { invest: "#d97706", aus: "#8b5cf6" }[art] || css("--muted") || "#888";
}

const GF_KURZ = { herstellung: "Herstellung", brutto: "Brutto", forschung: "Forschung", vertrieb: "Vertrieb, Verw.", sonstbetrieb: "Sonstiges", betrieb: "Betriebskosten",
  operativ: "Operativ", zinsen: "Zinsen u. a.", ertrag: "Sonst. Erträge", netto: "Nettogewinn", kosten: "Kosten u. a.",
  ocf: "Cashflow", capex: "Investitionen", fcf: "Free Cashflow", div: "Dividenden", rk: "Rückkäufe", rest: "Bleibt übrig", luecke: "Aus Reserven" };

function gfSvg(d, breite) {
  const knoten = d.knoten.filter((n) => d.baender.some((x) => x.von === n.id || x.nach === n.id));
  const nach = (id) => knoten.find((n) => n.id === id);
  knoten.forEach((n) => {
    const ein = d.baender.filter((x) => x.nach === n.id).reduce((s, x) => s + x.wert, 0);
    const aus = d.baender.filter((x) => x.von === n.id).reduce((s, x) => s + x.wert, 0);
    n.wert = Math.max(ein, aus); n.ein = 0; n.aus = 0;
  });
  const spalten = Math.max(...knoten.map((n) => n.spalte)) + 1;
  // Schmal (Handy): ganze Breite nutzen, kurze Namen, Beträge ohne Währung
  const schmal = breite < 600;
  const W = schmal ? Math.max(breite, 300) : breite;
  const nodeB = schmal ? 9 : 12, rechts = schmal ? 84 : 168, links = 2, oben = 8, luecke = schmal ? 12 : 14, labelH = schmal ? 30 : 32;
  const flussH = schmal ? 250 : Math.min(340, Math.max(220, W * 0.32));
  // Gewinne oben, Kosten darunter, Zuflüsse von außen unten
  const rang = { basis: 0, gewinn: 1, kosten: 2, invest: 2, aus: 2, zufluss: 3 };
  const proSpalte = [...Array(spalten)].map((_, i) => knoten.filter((n) => n.spalte === i).sort((a, c) => rang[a.art] - rang[c.art]));
  const maxSumme = Math.max(...proSpalte.map((s) => s.reduce((a, n) => a + n.wert, 0)));
  const k = flussH / maxSumme;
  const dx = spalten > 1 ? (W - links - rechts - nodeB) / (spalten - 1) : 0;
  let H = 0;
  proSpalte.forEach((s, i) => {
    let y = oben;
    s.forEach((n) => {
      n.h = Math.max(2, n.wert * k);
      n.dreizeilig = schmal && i < spalten - 1; // Handy, mittlere Spalten: Betrag und Anteil untereinander
      const platz = Math.max(n.h, n.dreizeilig ? 40 : labelH);
      n.x = links + i * dx; n.y = y + (platz - n.h) / 2;
      y += platz + luecke;
    });
    H = Math.max(H, y);
  });
  // Bänder an Quelle und Ziel stapeln (Reihenfolge nach Lage des Gegenübers)
  const baender = d.baender.filter((x) => nach(x.von) && nach(x.nach));
  [...baender].sort((a, c) => nach(a.nach).y - nach(c.nach).y).forEach((x) => { const q = nach(x.von); x.y0 = q.y + q.aus; q.aus += x.wert * k; });
  [...baender].sort((a, c) => nach(a.von).y - nach(c.von).y).forEach((x) => { const z = nach(x.nach); x.y1 = z.y + z.ein; z.ein += x.wert * k; });
  const pfade = baender.map((x) => {
    const q = nach(x.von), z = nach(x.nach), h = x.wert * k;
    const x0 = q.x + nodeB, x1 = z.x, xm = (x0 + x1) / 2;
    const p = `M${x0},${x.y0} C${xm},${x.y0} ${xm},${x.y1} ${x1},${x.y1} L${x1},${x.y1 + h} C${xm},${x.y1 + h} ${xm},${x.y0 + h} ${x0},${x.y0 + h} Z`;
    return `<path d="${p}" fill="${gfFarbe(z.art === "basis" ? q.art : z.art)}" fill-opacity=".28"><title>${esc(q.name)} → ${esc(z.name)}: ${gfBetrag(x.wert)} ${esc(GF.cur)}</title></path>`;
  }).join("");
  const anteil = (v) => `${fmt(v / d.basis * 100, v / d.basis < 0.1 ? 1 : 0)} %`;
  const bloecke = knoten.map((n) => {
    const ly = n.y + n.h / 2, tx = n.x + nodeB + (schmal ? 4 : 6);
    const name = schmal ? GF_KURZ[n.id] || n.name : n.name;
    const zeilen = n.dreizeilig ? [gfBetrag(n.wert), anteil(n.wert)]
      : [schmal ? `${gfBetrag(n.wert)} · ${anteil(n.wert)}` : `${gfBetrag(n.wert)} ${esc(GF.cur)} · ${anteil(n.wert)}`];
    const zh = schmal ? 11 : 15, y0 = ly - (zeilen.length * zh) / 2 + (schmal ? 3 : 0);
    return `<g class="gf-knoten"><rect x="${n.x}" y="${n.y}" width="${nodeB}" height="${n.h}" rx="2" fill="${gfFarbe(n.art)}"><title>${esc(n.name)}: ${gfBetrag(n.wert)} ${esc(GF.cur)}</title></rect>
      <text x="${tx}" y="${y0}" class="gf-name">${esc(name)}</text>
      ${zeilen.map((z, j) => `<text x="${tx}" y="${y0 + (j + 1) * zh}" class="gf-wert">${z}</text>`).join("")}</g>`;
  }).join("");
  return `<svg class="gf-svg${schmal ? " schmal" : ""}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Geldfluss-Diagramm">${pfade}${bloecke}</svg>`;
}

// ---------------------------------------------------------------- Abschnitt und Steuerung

function geldflussJahre(f) {
  return (f.jahre || []).filter((e) => (gfZahl(e.umsatz) > 0 && e.nettogewinn != null) || gfZahl(e.ocf) > 0);
}

function geldflussSection(f, cur) {
  if (!f || !geldflussJahre(f).length) return "";
  return `<h3 class="sub-h">Wohin fließt das Geld?</h3>
    <div class="card gf-karte" id="geldfluss">
      <div class="gf-steuerung">
        <div class="chips" role="tablist">
          <button type="button" class="chip" data-gf-ansicht="gewinn">Vom Umsatz zum Gewinn</button>
          <button type="button" class="chip" data-gf-ansicht="cashflow">Wohin der Cashflow geht</button>
        </div>
        <div class="chips gf-jahre"></div>
      </div>
      <p class="gf-satz"></p>
      <div class="gf-flaeche"></div>
      <div class="gf-hinweise muted small"></div>
    </div>`;
}

function geldflussStart(f, cur) {
  const box = document.getElementById("geldfluss");
  if (!box) return;
  const jahre = geldflussJahre(f);
  // neues Unternehmen: mit dem letzten Geschäftsjahr beginnen
  if (GF.f !== f || !jahre.some((e) => e.jahr === GF.jahr)) GF.jahr = jahre[jahre.length - 1].jahr;
  GF.f = f; GF.cur = f.bilanzwaehrung || cur || "";
  GF.ansicht = store.get("gf_ansicht", "gewinn");
  box.querySelector(".gf-jahre").innerHTML = jahre.map((e) => `<button type="button" class="chip" data-gf-jahr="${e.jahr}" title="Geschäftsjahr bis ${date(e.stichtag)}">${e.jahr}</button>`).join("");
  box.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-gf-ansicht]"), j = ev.target.closest("[data-gf-jahr]");
    if (a) { GF.ansicht = a.dataset.gfAnsicht; store.set("gf_ansicht", GF.ansicht); }
    else if (j) GF.jahr = +j.dataset.gfJahr;
    else return;
    geldflussZeichnen();
  });
  if (GF.beobachter) GF.beobachter.disconnect();
  let letzteBreite = 0;
  GF.beobachter = new ResizeObserver(() => {
    const w = box.querySelector(".gf-flaeche").clientWidth;
    if (Math.abs(w - letzteBreite) > 24) { letzteBreite = w; geldflussZeichnen(); }
  });
  GF.beobachter.observe(box);
  geldflussZeichnen();
}

function geldflussZeichnen() {
  const box = document.getElementById("geldfluss");
  if (!box || !GF.f) return;
  const e = (GF.f.jahre || []).find((x) => x.jahr === GF.jahr);
  box.querySelectorAll("[data-gf-ansicht]").forEach((b) => { const an = b.dataset.gfAnsicht === GF.ansicht; b.classList.toggle("on", an); b.setAttribute("aria-selected", String(an)); });
  box.querySelectorAll("[data-gf-jahr]").forEach((b) => b.classList.toggle("on", +b.dataset.gfJahr === GF.jahr));
  const d = e && (GF.ansicht === "cashflow" ? gfCashflow(e) : gfGewinn(e));
  const flaeche = box.querySelector(".gf-flaeche");
  if (!d || !d.baender.length) {
    box.querySelector(".gf-satz").textContent = "";
    flaeche.innerHTML = `<p class="muted small">Für ${GF.jahr} fehlen die Zahlen für diese Ansicht.</p>`;
    box.querySelector(".gf-hinweise").innerHTML = "";
    return;
  }
  box.querySelector(".gf-satz").textContent = d.satz;
  flaeche.innerHTML = gfSvg(d, flaeche.clientWidth || 700);
  const quelle = `Geschäftsjahr ${GF.jahr}${e.stichtag ? ` (bis ${date(e.stichtag)})` : ""}, Beträge in ${esc(GF.cur)} laut Yahoo Finance. Die Breite jedes Bands entspricht dem Betrag, Prozent vom ${GF.ansicht === "cashflow" ? "Cashflow aus dem Geschäft" : "Umsatz"}.`;
  box.querySelector(".gf-hinweise").innerHTML = [...d.hinweise, quelle].map((h) => `<p>${esc(h)}</p>`).join("");
}
