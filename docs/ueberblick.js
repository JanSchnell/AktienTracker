"use strict";

// Detailseite: Überblick oben (Daten-Score, Kaufstufe, letzte Zahlen, Bewertung, dafür/dagegen)
// und Seitenleiste für breite Bildschirme (Abschnitte mit Markierung beim Scrollen, Watchlist zum Springen).

// Platz in der Watchlist nach Daten-Score (nur Aktien mit Score)
function watchlistRang(sym) {
  const liste = (OV.werte || []).filter((x) => x.screen && x.screen.score != null).sort((a, b) => b.screen.score - a.screen.score);
  const i = liste.findIndex((x) => x.symbol === sym);
  return i < 0 ? null : { platz: i + 1, von: liste.length };
}

function ubKarte(ziel, titel, inhalt) {
  return `<div class="card ub-karte" role="link" tabindex="0" data-goto="s-${ziel}"><span class="ub-titel">${titel}</span>${inhalt}</div>`;
}

function ubScore(w) {
  const s = w.screen;
  if (!s || s.score == null) return "";
  const b = s.bausteine || {}, farbe = urteilFarbe(s.score), rang = watchlistRang(w.symbol);
  const balken = BAUSTEINE.filter(([k]) => b[k] != null).map(([k, l]) => `<span class="ub-bau" title="${l}: ${b[k]} von 20 Punkten"><span class="ub-spur"><i style="width:${b[k] * 5}%"></i></span><small>${l}</small></span>`).join("");
  return ubKarte("urteil", "Daten-Score", `
    <span class="ub-zeile"><span class="ub-ring u-${farbe}" style="--p:${s.score}"><b>${s.score}</b></span>
      <span class="ub-sub">von 100${rang ? `<br>Platz ${rang.platz} von ${rang.von} in der Watchlist` : ""}${s.score_rang != null ? `<br>besser als ${fmt(s.score_rang, 0)} % der Index-Aktien` : ""}</span></span>
    <span class="ub-baus">${balken}</span>`);
}

function ubStufe(w) {
  const naechste = OV.regeln.stufen.find((s) => s.ab_prozent > w.stufe_rueckgang);
  const kursNaechste = naechste ? basisKurs(w) * (1 - naechste.ab_prozent / 100) : null;
  const badges = [rutschBadge(w), heatBadge(w)].filter(Boolean).join(" ");
  return ubKarte("kurs", term("stufe", "Kaufstufe"), `
    <span class="ub-wert">${tierBadge(w)}${w.zusatzkauf ? ` <span class="small">${fmt(w.zusatzkauf, 0)} ${esc(OV.regeln.waehrung_grundbetrag)}</span>` : ""}</span>
    <span class="ub-text ${w.stufe_rueckgang > 0.05 ? "neg" : ""}">${fmtPct(-w.stufe_rueckgang)} vom ${basisName(w)}</span>
    <span class="ub-sub">${naechste ? `${esc(naechste.name)} bei ${fmt(kursNaechste)} (−${naechste.ab_prozent} %)` : "höchste Stufe erreicht"}<br>200-Tage-Linie ${fmtPct(w.abstand_sma200, 1)}</span>
    ${badges ? `<span class="ub-badges">${badges}</span>` : ""}`);
}

function ubZahlen(f) {
  const a = f.ampel, zTage = daysUntil(f.naechste_zahlen);
  const naechste = zTage != null && zTage >= 0 ? `Nächste Zahlen: ${f.naechste_zahlen_geschaetzt ? "ca. " : ""}${date(f.naechste_zahlen)} (in ${zTage} T.)` : "";
  if (!a || !a.farbe) return naechste ? ubKarte("zahlen", "Letzte Zahlen", `<span class="ub-sub">${naechste}</span>`) : "";
  const jahr = a.basis === "jahr";
  return ubKarte("urteil", term("ampel", "Letzte Zahlen"), `
    <span class="ub-wert"><span class="dot ${a.farbe}"></span> ${{ gruen: "Stark", gelb: "Gemischt", rot: "Schwach" }[a.farbe]}</span>
    <span class="ub-text">${esc((a.gruende || [])[0] || (jahr ? `Geschäftsjahr ${a.jahr}` : "letztes Quartal"))}</span>
    <span class="ub-sub">${naechste || (jahr ? `Geschäftsjahr ${a.jahr}` : "")}</span>`);
}

function ubBewertung(f, x) {
  const v = f.bewertung_vergleich || {}, g = x && x.gewinnlinie;
  const erw = f.kgv_erwartet > 0, wert = erw ? f.kgv_erwartet : f.kgv > 0 ? f.kgv : null;
  const bezug = erw && v.branche_median ? `Branchenmedian ${fmt(v.branche_median, 1)} (${abweichung(v.verhaeltnis_branche)})`
    : !erw && v.kgv_median_hist ? `eigener Median ${fmt(v.kgv_median_hist, 1)} (${abweichung(v.verhaeltnis_hist)})` : "";
  return ubKarte("kennzahlen", "Bewertung", `
    <span class="ub-wert">${wert == null ? "kein KGV" : `${erw ? "KGV erwartet" : "KGV"} ${fmt(wert, 1)}`}</span>
    <span class="ub-text">${bezug || (wert == null ? "meist Verlust" : erw ? "nächstes Geschäftsjahr" : "letzte 12 Monate")}</span>
    <span class="ub-sub">${g && g.abstand != null ? `Kurs ${fmtPct(g.abstand, 0)} zur ${term("gewinnlinie", "Gewinnlinie")}` : f.kgv > 0 && erw ? `KGV aktuell ${fmt(f.kgv, 1)}` : ""}</span>`);
}

// Die stärksten Plus- und Minuspunkte aus dem Score, bei fehlenden Minuspunkten die Risiken aus dem Profil
function ubDafuerDagegen(w, p) {
  const s = w.screen || {};
  const plus = (s.plus || []).slice(0, 3);
  let minus = (s.minus || []).slice(0, 3), ausProfil = false;
  if (minus.length < 2 && p && (p.risiken || []).length) {
    minus = minus.concat(p.risiken.slice(0, 3 - minus.length)); ausProfil = true;
  }
  if (!plus.length && !minus.length) return "";
  const liste = (l, leer) => (l.length ? `<ul class="clean small">${l.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p class="small muted">${leer}</p>`);
  return `<div class="grid two ub-pc">
    <div class="card ub-plus"><h3>Dafür spricht</h3>${liste(plus, "Nichts Auffälliges in den Zahlen.")}</div>
    <div class="card ub-minus"><h3>Dagegen spricht</h3>${liste(minus, "Nichts Auffälliges in den Zahlen.")}
      ${ausProfil ? `<p class="small muted ub-quelle">Zahlen ohne Auffälligkeiten, die Punkte stammen aus dem Unternehmensprofil (Risiken).</p>` : ""}</div>
  </div>`;
}

function ueberblick(w, f, x, p) {
  const karten = [ubScore(w), ubStufe(w), f ? ubZahlen(f) : "", f ? ubBewertung(f, x) : ""].filter(Boolean);
  return `<div class="ub-grid n${karten.length}">${karten.join("")}</div>${ubDafuerDagegen(w, p)}`;
}

// ---------------------------------------------------------------- Seitenleiste

function detailRand(w, sections) {
  const werte = (OV.werte || []).slice().sort((a, b) => (b.screen ? b.screen.score : -1) - (a.screen ? a.screen.score : -1));
  return `<aside class="detail-rand" aria-label="Abschnitte">
    <div class="rand-kopf">Abschnitte</div>
    <nav class="rand-nav">
      <button type="button" data-goto="oben" class="aktiv">Überblick</button>
      ${sections.map(([id, nav]) => `<button type="button" data-goto="s-${id}">${nav}</button>`).join("")}
    </nav>
    ${werte.length > 1 ? `<div class="rand-kopf">Watchlist</div>
    <nav class="rand-werte">${werte.map((x) => `<a href="#/wert/${encodeURIComponent(x.symbol)}"${x.symbol === w.symbol ? ' class="aktiv" aria-current="page"' : ""}>
      <span class="rw-name">${esc(x.name)}</span><span class="rw-zahl ${cls(x.tag_pct)}">${fmtPct(x.tag_pct, 1)}</span>${x.screen && x.screen.score != null ? urteilBadge(x.screen.score) : `<span class="urteil">–</span>`}</a>`).join("")}</nav>` : ""}
  </aside>`;
}

// Aktiven Abschnitt in Seitenleiste und Chip-Leiste markieren
let ubLetzter = null;
function ubMarkieren() {
  const secs = [...document.querySelectorAll("#app section[id^='s-']")];
  if (!secs.length) return;
  let aktiv = "oben";
  secs.forEach((s) => { if (s.getBoundingClientRect().top < 150) aktiv = s.id; });
  if (aktiv === ubLetzter && document.querySelector(`.rand-nav [data-goto="${aktiv}"].aktiv`)) return;
  ubLetzter = aktiv;
  document.querySelectorAll(".rand-nav [data-goto]").forEach((b) => b.classList.toggle("aktiv", b.dataset.goto === aktiv));
  const chips = document.querySelector(".secnav");
  if (chips) {
    let gewaehlt = null;
    chips.querySelectorAll("[data-goto]").forEach((b) => { const an = b.dataset.goto === aktiv; b.classList.toggle("on", an); if (an) gewaehlt = b; });
    // Chip sichtbar halten, ohne die Seite zu verschieben
    if (gewaehlt && chips.scrollWidth > chips.clientWidth) {
      const l = gewaehlt.offsetLeft - chips.clientWidth / 2 + gewaehlt.offsetWidth / 2;
      chips.scrollTo({ left: Math.max(0, l), behavior: "smooth" });
    }
  }
}
let ubRahmen = 0;
window.addEventListener("scroll", () => { if (!ubRahmen) ubRahmen = requestAnimationFrame(() => { ubRahmen = 0; ubMarkieren(); }); }, { passive: true });
