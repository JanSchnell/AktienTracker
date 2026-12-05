"use strict";

// Weitere Rechner: Rebalancing, gesetzliche Rente, ETF oder private Rentenversicherung, Haus leisten, Firmenwagen.
// Werden an RECHNER (rechner.js) angehängt. Baukasten in rechner-kern.js.

// Sozialversicherung 2026, Arbeitnehmeranteile (ohne Gewähr)
const SV = { rv: 9.3, av: 1.3, kv: 7.3, pv: 1.8, pvKinderlos: 0.6, bbgKv: 69750 };
// Besteuerungsanteil der gesetzlichen Rente nach Jahr des Rentenbeginns (Wachstumschancengesetz: ab 2023 +0,5 Pp. pro Jahr, 100 % ab 2058)
const besteuerungsAnteil = (jahr) => Math.min(100, Math.max(82.5, 82.5 + 0.5 * (jahr - 2023)));
// Ertragsanteil privater Renten nach Alter bei Rentenbeginn (§ 22 EStG)
const ERTRAGSANTEIL = { 60: 22, 61: 22, 62: 21, 63: 20, 64: 19, 65: 18, 66: 18, 67: 17, 68: 16, 69: 15, 70: 15, 71: 14, 72: 13, 73: 13, 74: 12, 75: 11 };
const ertragsAnteil = (alter) => ERTRAGSANTEIL[Math.min(75, Math.max(60, Math.round(alter)))];

// Arbeitnehmeranteile Sozialversicherung pro Jahr
function svJahr(brutto, o = {}) {
  const rv = Math.min(brutto, BBG_RENTE) * (SV.rv + SV.av) / 100;
  const kvpv = o.privat ? 0 : Math.min(brutto, SV.bbgKv) * (SV.kv + (o.zusatz ?? 2.9) / 2 + SV.pv + (o.kinder === false ? SV.pvKinderlos : 0)) / 100;
  return { rv, kvpv, summe: rv + kvpv };
}
// Grob: zu versteuerndes Einkommen eines Arbeitnehmers (Werbungskostenpauschale, Vorsorgeaufwendungen, Sonderausgaben)
const zveArbeit = (brutto, sv) => Math.max(0, brutto - 1230 - 36 - sv.rv / (SV.rv + SV.av) * SV.rv - sv.kvpv);

// Gleichmäßig auffüllen: neues Geld so verteilen, dass die untergewichteten Positionen sich dem Ziel nähern, ohne zu verkaufen
function auffuellen(pos, geld) {
  if (geld <= 0) return pos.map(() => 0);
  const kauf = (X) => pos.reduce((s, p) => s + Math.max(0, p.z / 100 * X - p.w), 0);
  let lo = 0, hi = 1;
  while (kauf(hi) < geld) hi *= 2;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (kauf(m) < geld) lo = m; else hi = m; }
  return pos.map((p) => Math.max(0, p.z / 100 * hi - p.w));
}

const POS_STD = [["Aktien Welt", 42000, 60], ["Schwellenländer", 6500, 10], ["Anleihen", 21000, 25], ["Gold", 3500, 5], ["", 0, 0], ["", 0, 0]];

RECHNER.push(
  // ---------------------------------------------------------------- Rebalancing
  {
    id: "rebalancing", gruppe: "sparen", titel: "Rebalancing", icon: "⚖️",
    kurz: "Depot wieder auf die Zielaufteilung bringen: was kaufen, was verkaufen, oder wie die Sparrate aufteilen, ganz ohne Verkauf.",
    felder: [
      wahl("modus", "Wie möchtest du umschichten?", "kauf", [["kauf", "nur mit neuem Geld kaufen (keine Verkäufe, keine Steuer)"], ["voll", "kaufen und verkaufen (genau aufs Ziel)"], ["rate", "Sparrate passend aufteilen"]]),
      feld("geld", "Neues Geld (Einmalbetrag)", 3000, "€", { wenn: (v) => v.modus !== "rate", regler: [0, 50000, 500], hilfe: "Beim Verkaufen optional, 0 heißt nur umschichten" }),
      feld("rate", "Sparrate pro Monat", 500, "€", { wenn: (v) => v.modus === "rate", regler: [0, 5000, 25] }),
      ...POS_STD.flatMap(([n, w, z], i) => [
        textFeld(`n${i + 1}`, `Position ${i + 1}`, n, { zeile: "p" + i, platzhalter: "z. B. Anleihen" }),
        feld(`w${i + 1}`, "Wert heute", w, "€", { zeile: "p" + i }),
        feld(`z${i + 1}`, "Ziel", z, "%", { zeile: "p" + i }),
      ]),
      feld("toleranz", "Umschichten erst ab einer Abweichung von", 5, "Prozentpunkten", { erweitert: true, regler: [0, 15, 0.5], hilfe: "Viele schichten nur um, wenn eine Position mehr als 5 Prozentpunkte vom Ziel abweicht" }),
      haken("steuer", "Steuer auf Verkäufe schätzen", true, { erweitert: true, wenn: (v) => v.modus === "voll" }),
      feld("gewinn", "Anteil Kursgewinn am Wert", 30, "%", { erweitert: true, wenn: (v) => v.modus === "voll" && v.steuer, hilfe: "Wie viel vom heutigen Wert sind Gewinne? Steht im Depot als Gewinn/Verlust" }),
      ...steuerFelder((v) => v.modus === "voll" && v.steuer),
    ],
    rechnen(v) {
      const pos = [];
      for (let i = 1; i <= POS_STD.length; i++) {
        const name = String(v["n" + i] || "").trim(), w = Math.max(0, v["w" + i]), z = Math.max(0, v["z" + i]);
        if (!name && !w && !z) continue;
        pos.push({ name: name || `Position ${i}`, w, z });
      }
      if (pos.length < 2) return { fehler: "Bitte mindestens zwei Positionen mit Wert oder Zielanteil eintragen." };
      const zs = pos.reduce((s, p) => s + p.z, 0);
      if (Math.abs(zs - 100) > 0.05) return { fehler: `Die Zielanteile ergeben zusammen ${fmt(zs, 1)} %. Bitte so anpassen, dass es genau 100 % sind.` };
      const W = pos.reduce((s, p) => s + p.w, 0);
      const E = v.modus === "rate" ? Math.max(0, v.rate) : Math.max(0, v.geld);
      if (W + E <= 0) return { fehler: "Bitte Werte für die Positionen eintragen." };
      pos.forEach((p) => { p.ist = W ? p.w / W * 100 : 0; p.ab = p.ist - p.z; });
      const maxAb = pos.reduce((a, p) => (Math.abs(p.ab) > Math.abs(a.ab) ? p : a));
      const T = W + E;
      const d = v.modus === "voll" ? pos.map((p) => p.z / 100 * T - p.w) : auffuellen(pos, E);
      pos.forEach((p, i) => { p.d = d[i]; p.nach = (p.w + p.d) / T * 100; });
      const maxNach = Math.max(...pos.map((p) => Math.abs(p.nach - p.z)));
      const verk = pos.reduce((s, p) => s + Math.max(0, -p.d), 0), kauf = pos.reduce((s, p) => s + Math.max(0, p.d), 0);
      let steuer = 0;
      if (v.modus === "voll" && v.steuer && verk > 0) steuer = Math.max(0, verk * v.gewinn / 100 * (1 - tfQuote(v.fonds)) - +v.pausch) * steuerSatz(v.kirche);
      // Ohne Verkauf ganz aufs Ziel: so viel Geld wäre nötig
      const voll = pos.some((p) => p.w > 0 && p.z === 0) ? null : Math.max(...pos.filter((p) => p.z > 0).map((p) => p.w / (p.z / 100))) - W;
      // Sparrate: Monate, bis alle Positionen in der Toleranz liegen (ohne Kursbewegung)
      let monate = null;
      if (v.modus === "rate" && E > 0) {
        const sim = pos.map((p) => ({ ...p }));
        for (let m = 0; m <= 600; m++) {
          const S = sim.reduce((s, p) => s + p.w, 0);
          if (S > 0 && sim.every((p) => Math.abs(p.w / S * 100 - p.z) <= v.toleranz)) { monate = m; break; }
          auffuellen(sim, E).forEach((b, i) => { sim[i].w += b; });
        }
      }
      const inTol = Math.abs(maxAb.ab) <= v.toleranz;
      const aktionen = pos.filter((p) => Math.abs(p.d) >= 1).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
        .map((p) => `${p.d > 0 ? "kaufe" : "verkaufe"} <strong>${eur(Math.abs(p.d))}</strong> ${esc(p.name)}`);
      const liste = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " und " + a[a.length - 1] : a[0] || "");
      let satz;
      if (v.modus === "rate") satz = `Teile deine ${eur(E)} im Monat so auf: ${liste(aktionen)}. ${monate === 0 ? "Alle Positionen liegen schon im Rahmen." : monate != null ? `Ohne Kursbewegungen liegt dann nach etwa <strong>${jahreMonatenDat(monate)}</strong> jede Position höchstens ${fmt(v.toleranz, 1)} Prozentpunkte vom Ziel entfernt.` : "Mit dieser Sparrate dauert es sehr lange, bis das Ziel erreicht ist."}`;
      else if (v.modus === "voll") satz = aktionen.length ? `${inTol && !E ? `Alle Positionen liegen innerhalb von ±${fmt(v.toleranz, 1)} Prozentpunkten, nach deiner Regel ist Umschichten nicht nötig. Genau aufs Ziel kämst du so: ` : "Für die genaue Zielaufteilung: "}${liste(aktionen)}.${steuer > 0 ? ` Auf die Verkäufe fallen geschätzt <strong>${eur(steuer)}</strong> Steuer an.` : ""}` : "Dein Depot entspricht schon der Zielaufteilung.";
      else satz = E > 0 ? `Mit ${eur(E)} neuem Geld: ${liste(aktionen)}. Danach weicht keine Position mehr als <strong>${fmt(maxNach, 1)} Prozentpunkte</strong> vom Ziel ab.${voll != null && voll > E ? ` Um ganz ohne Verkauf genau aufs Ziel zu kommen, bräuchtest du ${eur(voll)}.` : ""}` : "Trage neues Geld ein, das verteilt werden soll.";
      const kacheln = [
        ["Größte Abweichung heute", `${maxAb.ab > 0 ? "+" : ""}${fmt(maxAb.ab, 1)} Pp.`, `${esc(maxAb.name)}: ${fmt(maxAb.ist, 1)} % statt ${fmt(maxAb.z, 1)} %`, inTol ? "pos" : "neg"],
        ["Größte Abweichung danach", `${fmt(maxNach, 1)} Pp.`, v.modus === "rate" ? "nach dem ersten Monat" : "nach dem Umschichten", "stark"],
        ["Depotwert danach", eur(T), E ? `davon ${eur(E)} neu` : "ohne neues Geld"],
      ];
      if (v.modus === "voll") kacheln.push(["Verkaufen", eur(verk)], ["Kaufen", eur(kauf)]);
      if (steuer > 0) kacheln.push(["Steuer auf Verkäufe ca.", eur(steuer), "Abgeltungsteuer nach Teilfreistellung und Pauschbetrag", "neg"]);
      else if (v.modus === "voll" && v.steuer && verk > 0) kacheln.push(["Steuer auf Verkäufe", eur(0), "der Gewinn bleibt im Sparer-Pauschbetrag", "pos"]);
      if (v.modus === "kauf" && voll != null) kacheln.push(["Für das genaue Ziel ohne Verkauf nötig", eur(Math.max(0, voll)), "neues Geld insgesamt"]);
      if (v.modus === "rate") kacheln.push(["Im Rahmen nach", monate == null ? "über 50 Jahre" : monate === 0 ? "schon jetzt" : jahreMonate(monate), `±${fmt(v.toleranz, 1)} Pp., ohne Kursbewegungen`]);
      return {
        satz, kacheln,
        chart: { typ: "bar", format: "pct", markierung: false, labels: pos.map((p) => p.name), reihen: [
          { name: "Heute", daten: pos.map((p) => p.ist), farbe: "--muted" },
          { name: "Ziel", daten: pos.map((p) => p.z), farbe: "--accent" },
          { name: v.modus === "rate" ? "Nach 1 Monat" : "Danach", daten: pos.map((p) => p.nach), farbe: "--pos" },
        ] },
        tabelle: {
          titel: "Tabelle je Position", kopf: ["Position", "Wert heute", "Anteil heute", "Ziel", "Abweichung (Pp.)", v.modus === "rate" ? "Pro Monat kaufen" : "Kaufen (+) / Verkaufen (−)", "Anteil danach"],
          formate: ["text", "eur", "pct1", "pct1", "zahl1", "eur", "pct1"], zeilen: pos.map((p) => [p.name, p.w, p.ist, p.z, p.ab, p.d, p.nach]),
        },
      };
    },
    erklaerung: `<p>Mit der Zeit laufen die Teile eines Depots auseinander: Was gut lief, wird größer, das Risiko verschiebt sich. Rebalancing bringt die Aufteilung zurück aufs Ziel.</p>
      <p><strong>Nur kaufen:</strong> Das neue Geld geht an die untergewichteten Positionen, und zwar so, dass sie sich alle gleichmäßig dem Ziel nähern. Es wird nichts verkauft, also fällt keine Steuer an. <strong>Sparrate aufteilen</strong> funktioniert genauso, nur jeden Monat. Kursbewegungen sind dabei nicht eingerechnet.</p>
      <p><strong>Kaufen und verkaufen:</strong> Jede Position wird genau auf den Zielanteil gebracht. Auf den Gewinnanteil der Verkäufe fällt Abgeltungsteuer an (nach Teilfreistellung und Sparer-Pauschbetrag). Verkäufe sind deshalb im Depot meist die letzte Wahl.</p>
      <p>Verbreitete Regeln: einmal im Jahr prüfen, oder umschichten, sobald eine Position mehr als 5 Prozentpunkte vom Ziel abweicht.</p>`,
  },

  // ---------------------------------------------------------------- Gesetzliche Rente
  {
    id: "grente", gruppe: "vorsorge", titel: "Gesetzliche Rente", icon: "🏛️",
    kurz: "Wie hoch wird deine gesetzliche Rente und was bleibt netto nach Kranken-, Pflegeversicherung und Steuer? Mit Abschlägen bei frühem Rentenbeginn.",
    felder: [
      feld("alter", "Alter heute", 35, "Jahre", { regler: [16, 66, 1] }),
      feld("brutto", "Jahresbrutto heute", 55000, "€", { regler: [0, 150000, 1000] }),
      wahl("quelle", "Bisherige Rentenpunkte", "schaetzen", [["schaetzen", "aus dem Berufsbeginn schätzen"], ["info", "aus meiner Renteninformation"]]),
      feld("punkte", "Entgeltpunkte bisher", 12, "Punkte", { wenn: (v) => v.quelle === "info", hilfe: "Steht in der Renteninformation oder Rentenauskunft" }),
      feld("start", "Berufsbeginn mit", 22, "Jahren", { wenn: (v) => v.quelle === "schaetzen" }),
      feld("renteMit", "Rentenbeginn mit", 67, "Jahren", { regler: [63, 70, 1], hilfe: "Regelaltersgrenze 67 (Jahrgang 1964 und jünger). Früher geht es mit Abschlag, später mit Zuschlag" }),
      haken("j45", "Bis dahin 45 Beitragsjahre (dann ab 65 ohne Abschlag)", false),
      haken("kinder", "Ich habe Kinder (niedrigerer Pflegebeitrag)", true),
      feld("gehaltReal", "Gehalt steigt stärker als der Durchschnitt um", 0, "% pro Jahr", { erweitert: true, regler: [-2, 4, 0.25], hilfe: "0 heißt: du bleibst im Verhältnis zum Durchschnittsverdienst gleich" }),
      feld("rentenReal", "Renten steigen stärker als die Preise um", 0, "% pro Jahr", { erweitert: true, regler: [-1, 2, 0.1], hilfe: "0 heißt: die Rente behält ihre heutige Kaufkraft. Negativ, wenn das Rentenniveau sinkt" }),
      feld("zusatz", "Zusatzbeitrag der Krankenkasse", 2.9, "%", { erweitert: true, hilfe: "Durchschnitt 2026: 2,9 %. Rentner zahlen die Hälfte" }),
      feld("weitere", "Weitere steuerpflichtige Einkünfte im Alter", 0, "€ / Jahr", { erweitert: true, hilfe: "z. B. Betriebsrente, Mieteinnahmen. Erhöht die Steuer auf die Rente" }),
      wahl("splitting", "Veranlagung", "einzel", [["einzel", "allein"], ["splitting", "verheiratet, Partner ohne Einkünfte"]], { erweitert: true }),
      wahl("kirche", "Kirchensteuer", "0", KIRCHE, { erweitert: true }),
    ],
    rechnen(v) {
      if (v.renteMit <= v.alter) return { fehler: "Der Rentenbeginn muss nach dem heutigen Alter liegen." };
      const kappe = BBG_RENTE / DURCHSCHNITTSENTGELT;
      const bisher = v.quelle === "info" ? v.punkte : Math.min(v.brutto / DURCHSCHNITTSENTGELT, kappe) * Math.max(0, v.alter - v.start);
      const rechne = (mit) => {
        const jahre = Math.max(0, mit - v.alter);
        let neu = 0;
        const verlauf = [{ alter: v.alter, punkte: bisher }];
        for (let t = 0; t < jahre; t++) {
          neu += Math.min(v.brutto / DURCHSCHNITTSENTGELT * Math.pow(1 + v.gehaltReal / 100, t), kappe);
          verlauf.push({ alter: v.alter + t + 1, punkte: bisher + neu });
        }
        const monateFrueh = Math.max(0, (67 - mit) * 12), monateSpaet = Math.max(0, (mit - 67) * 12);
        const abschlag = v.j45 && mit >= 65 ? 0 : monateFrueh * 0.3;
        const zf = 1 - abschlag / 100 + monateSpaet * 0.5 / 100;
        const punkte = bisher + neu;
        const brutto = punkte * RENTENWERT * Math.pow(1 + v.rentenReal / 100, jahre) * zf;
        const kvpv = brutto * (SV.kv + v.zusatz / 2 + 3.6 + (v.kinder ? 0 : SV.pvKinderlos)) / 100;
        const jahr = 2026 + Math.ceil(jahre);
        const anteil = besteuerungsAnteil(jahr);
        const sp = v.splitting === "splitting";
        const zve = (mitRente) => Math.max(0, (mitRente ? brutto * 12 * anteil / 100 - 102 - kvpv * 12 : 0) + v.weitere - 36);
        const steuer = (steuerGesamt(zve(true), sp, v.kirche) - steuerGesamt(zve(false), sp, v.kirche)) / 12;
        return { mit, punkte, brutto, kvpv, steuer, netto: brutto - kvpv - steuer, zf, abschlag, zuschlag: monateSpaet * 0.5, anteil, jahr, verlauf };
      };
      const r = rechne(v.renteMit);
      const vgl = [63, 64, 65, 66, 67, 68, 69, 70].filter((a) => a > v.alter).map(rechne);
      const zfText = r.abschlag ? `−${fmt(r.abschlag, 1)} % Abschlag` : r.zuschlag ? `+${fmt(r.zuschlag, 1)} % Zuschlag` : "ohne Abschlag";
      return {
        satz: `Mit ${fmt(v.renteMit, 0)} bekommst du voraussichtlich <strong>${eur(r.brutto)} Rente brutto</strong> im Monat (heutige Kaufkraft). Nach Kranken- und Pflegeversicherung (${eur(r.kvpv)}) und Einkommensteuer (${eur(r.steuer)}) bleiben <strong>${eur(r.netto)} netto</strong>. Das sind ${fmt(r.netto / (v.brutto / 12) * 100, 0)} % deines heutigen Monatsbruttos.`,
        kacheln: [
          ["Rente netto", eur(r.netto) + " / Monat", "in heutiger Kaufkraft", "stark"],
          ["Rente brutto", eur(r.brutto) + " / Monat", `${fmt(r.punkte, 1)} Punkte × ${fmt(RENTENWERT, 2)} €${r.zf !== 1 ? ` × ${fmt(r.zf, 3)}` : ""}`],
          ["Kranken- und Pflegeversicherung", eur(r.kvpv) + " / Monat", `${fmt(r.kvpv / r.brutto * 100, 1)} % der Rente`, "neg"],
          ["Einkommensteuer", eur(r.steuer) + " / Monat", `${fmt(r.anteil, 1)} % der Rente steuerpflichtig (Rentenbeginn ${r.jahr})`, r.steuer > 0 ? "neg" : ""],
          ["Rentenpunkte", fmt(r.punkte, 1), `davon ${fmt(bisher, 1)} schon erworben`],
          ["Zu- oder Abschlag", zfText, r.abschlag ? "dauerhaft, für die ganze Rentenzeit" : ""],
        ],
        ansichten: [
          { name: "Je Rentenbeginn", chart: { typ: "bar", markierung: false, gestapelt: true, labels: vgl.map((x) => "mit " + x.mit), reihen: [
            { name: "Netto", daten: vgl.map((x) => x.netto), farbe: "--accent" },
            { name: "Kranken- und Pflegeversicherung", daten: vgl.map((x) => x.kvpv), farbe: "--muted" },
            { name: "Steuer", daten: vgl.map((x) => x.steuer), farbe: "--neg" },
          ] } },
          { name: "Rentenpunkte", chart: { typ: "line", labels: r.verlauf.map((p) => fmt(p.alter, 0)), markierung: false, reihen: [{ name: "Rentenpunkte", daten: r.verlauf.map((p) => p.punkte), farbe: "--accent", flaeche: true, haupt: true }] } },
        ],
        tabelle: { titel: "Vergleich nach Rentenbeginn", kopf: ["Rentenbeginn mit", "Zu-/Abschlag", "Brutto", "Netto", "Steuerpflichtig"], formate: ["zahl0", "text", "eur", "eur", "pct1"],
          zeilen: vgl.map((x) => [x.mit, x.abschlag ? `−${fmt(x.abschlag, 1)} %` : x.zuschlag ? `+${fmt(x.zuschlag, 1)} %` : "–", x.brutto, x.netto, x.anteil]) },
      };
    },
    erklaerung: `<p><strong>Rentenpunkte:</strong> Jedes Jahr gibt es Gehalt ÷ Durchschnittsentgelt (2026 vorläufig 51.944 €) Punkte, höchstens bis zur Beitragsbemessungsgrenze (101.400 €, also rund 1,95 Punkte). Ein Punkt bringt 42,52 € Monatsrente (ab Juli 2026). Gerechnet wird in heutiger Kaufkraft: Gehalt und Rentenwert wachsen wie der Durchschnitt, wenn du nichts anderes einstellst. Zeiten wie Studium, Kindererziehung oder Arbeitslosigkeit sind nicht eingerechnet, die Renteninformation ist genauer.</p>
      <p><strong>Früher oder später:</strong> Pro Monat vor 67 gibt es 0,3 % Abschlag, frühestens ab 63 mit 35 Versicherungsjahren (höchstens 14,4 %). Mit 45 Beitragsjahren geht es ab 65 ohne Abschlag. Pro Monat nach 67 gibt es 0,5 % Zuschlag.</p>
      <p><strong>Abzüge:</strong> Krankenversicherung 7,3 % plus halber Zusatzbeitrag, Pflegeversicherung voll mit 3,6 % (kinderlos 4,2 %). Steuerpflichtig ist ein Anteil, der vom Jahr des Rentenbeginns abhängt: 2026 sind es 84 %, jedes Jahr 0,5 Prozentpunkte mehr, ab 2058 100 %. Die Steuer wird mit dem Tarif 2026 berechnet, abzüglich Kranken- und Pflegebeiträgen und Pauschbeträgen. Weil Grundfreibetrag und Renten mit der Zeit steigen, ist das eine Näherung in heutigem Geld.</p>`,
  },

  // ---------------------------------------------------------------- ETF oder private Rentenversicherung
  {
    id: "etfrv", gruppe: "vorsorge", titel: "ETF oder private Rentenversicherung", icon: "🆚",
    kurz: "ETF-Sparplan gegen fondsgebundene Rentenversicherung: Kosten, Steuern, lebenslange Rente und die Kombination aus beidem.",
    felder: [
      feld("beitrag", "Beitrag pro Monat", 200, "€", { regler: [25, 2000, 25] }),
      feld("alter", "Alter heute", 35, "Jahre", { regler: [18, 60, 1] }),
      feld("rentenalter", "Auszahlung ab", 67, "Jahren", { regler: [62, 72, 1] }),
      feld("rendite", "Rendite des Fonds vor Kosten", 6, "%", { regler: [0, 10, 0.1], hilfe: "Gleicher Fonds in beiden Fällen, z. B. ein Welt-ETF" }),
      wahl("auszahlung", "Versicherung zahlt aus als", "rente", [["rente", "lebenslange Rente"], ["kapital", "Kapital auf einmal"]]),
      feld("rentenfaktor", "Rentenfaktor der Versicherung", 28, "€ je 10.000 €", { wenn: (v) => v.auszahlung === "rente", hilfe: "Monatsrente je 10.000 € Guthaben. Steht im Vertrag, oft 25–32 €" }),
      feld("persSatz", "Persönlicher Steuersatz im Alter", 20, "%", { hilfe: "Grenzsteuersatz im Ruhestand, oft 15–30 %" }),
      feld("ter", "ETF: laufende Kosten (TER)", 0.2, "% pro Jahr", { erweitert: true }),
      feld("abschluss", "Versicherung: Abschluss- und Vertriebskosten", 2.5, "% der Beitragssumme", { erweitert: true, hilfe: "Werden in den ersten 5 Jahren abgezogen. Nettopolicen ohne Provision: 0" }),
      feld("verwaltung", "Versicherung: Verwaltungskosten", 4, "% jedes Beitrags", { erweitert: true }),
      feld("vertragKosten", "Versicherung: Kosten auf das Guthaben", 0.4, "% pro Jahr", { erweitert: true, hilfe: "Zusätzlich zu den Fondskosten. Effektivkosten stehen im Basisinformationsblatt" }),
      feld("fondsKosten", "Versicherung: Fondskosten", 0.2, "% pro Jahr", { erweitert: true }),
      feld("renditeAlter", "Rendite in der Auszahlphase", 3.5, "%", { erweitert: true, hilfe: "Für die Entnahme aus dem ETF-Depot, eher vorsichtig" }),
      feld("bis", "ETF-Entnahme reicht bis zum Alter von", 90, "Jahren", { erweitert: true }),
      haken("kombi", "Kombination zeigen: ETF ansparen, bei Rentenbeginn einen Teil in eine Sofortrente", true, { erweitert: true }),
      feld("kombiAnteil", "Anteil für die Sofortrente", 50, "%", { erweitert: true, wenn: (v) => v.kombi, regler: [0, 100, 5] }),
      feld("sofortFaktor", "Rentenfaktor Sofortrente", 40, "€ je 10.000 €", { erweitert: true, wenn: (v) => v.kombi, hilfe: "Sofortrenten gegen Einmalbeitrag zahlen mit 67 oft 35–45 € je 10.000 €" }),
      wahl("pausch", "Sparer-Pauschbetrag", "1000", PAUSCH, { erweitert: true }),
    ],
    rechnen(v) {
      const jahre = v.rentenalter - v.alter;
      if (jahre < 1) return { fehler: "Die Auszahlung muss nach dem heutigen Alter beginnen." };
      const M = Math.round(jahre * 12);
      // ETF mit Vorabpauschale
      const etf = sparSim({ start: 0, rate: v.beitrag, jahre, rendite: v.rendite, kosten: v.ter, steuerArt: "vorab", fonds: "aktien", pausch: v.pausch, kirche: 0 });
      // Versicherung: Abschlusskosten über max. 5 Jahre, Verwaltungskosten vom Beitrag, Kosten aufs Guthaben
      const rmV = monatsZins(v.rendite - v.fondsKosten - v.vertragKosten);
      const abschlussGes = v.abschluss / 100 * v.beitrag * M, abschlussMonate = Math.min(60, M);
      let rv = 0, kosten = 0;
      const jahrRv = [0];
      for (let m = 1; m <= M; m++) {
        const k = v.beitrag * v.verwaltung / 100 + (m <= abschlussMonate ? abschlussGes / abschlussMonate : 0);
        rv = (rv + v.beitrag - Math.min(v.beitrag, k)) * (1 + rmV);
        kosten += Math.min(v.beitrag, k);
        if (m % 12 === 0) jahrRv.push(rv);
      }
      if (M % 12) jahrRv.push(rv);
      const ein = v.beitrag * M;
      const satz = v.persSatz / 100;
      // Versicherung bei Auszahlung
      const halb = jahre >= 12 && v.rentenalter >= 62;
      const rvKapitalSteuer = Math.max(0, rv - ein) * 0.85 * (halb ? 0.5 * satz : STEUER);
      const rvKapitalNetto = rv - rvKapitalSteuer;
      const rvRenteBrutto = rv / 1e4 * v.rentenfaktor;
      const rvRenteNetto = rvRenteBrutto * (1 - ertragsAnteil(v.rentenalter) / 100 * satz);
      // ETF in der Auszahlphase: Entnahmeplan bis „bis“, Steuer auf den Gewinnanteil
      const gewinnQuote = etf.wert > 0 ? Math.max(0, 1 - etf.ein / etf.wert) : 0;
      const steuerQuoteEntnahme = gewinnQuote * 0.7 * STEUER;
      const rmA = monatsZins(v.renditeAlter), n = Math.max(1, (v.bis - v.rentenalter) * 12);
      const annu = (k) => (rmA === 0 ? k / n : k * rmA / (1 - Math.pow(1 + rmA, -n)));
      const etfEntnahme = annu(etf.wert) * (1 - steuerQuoteEntnahme);
      // Wie lange reicht das ETF-Depot, wenn es dieselbe Netto-Rente wie die Versicherung zahlt?
      const rvVergleich = v.auszahlung === "rente" ? rvRenteNetto : null;
      const verlaufAus = [];
      let reichtBis = null;
      if (rvVergleich) {
        let k = etf.wert;
        const brutto = rvVergleich / (1 - steuerQuoteEntnahme);
        for (let m = 0; m <= (105 - v.rentenalter) * 12; m++) {
          if (m % 12 === 0) verlaufAus.push({ alter: v.rentenalter + m / 12, etf: Math.max(0, k) });
          if (k <= 0 && reichtBis == null) reichtBis = v.rentenalter + m / 12;
          k = k * (1 + rmA) - brutto;
        }
      }
      // Kombination
      let kombi = null;
      if (v.kombi) {
        const teil = etf.netto * v.kombiAnteil / 100;
        const rente = teil / 1e4 * v.sofortFaktor * (1 - ertragsAnteil(v.rentenalter) / 100 * satz);
        const rest = annu(etf.wert * (1 - v.kombiAnteil / 100)) * (1 - steuerQuoteEntnahme);
        kombi = { rente, rest };
      }
      const etfVorne = etf.netto >= (v.auszahlung === "rente" ? rv : rvKapitalNetto);
      const labels = etf.jahre.map((x) => fmt(v.alter + x.j, 0));
      const kacheln = [
        ["ETF-Depot zu Rentenbeginn", eurKurz(etf.wert), `nach Steuer beim Verkauf ${eurKurz(etf.netto)}`, "stark"],
        ["Versicherung: Guthaben", eurKurz(rv), `Kosten in der Ansparphase ca. ${eurKurz(kosten)} plus laufende Kosten`],
        ["Unterschied beim Ansparen", eurKurz(etf.wert - rv), `${fmt((1 - rv / etf.wert) * 100, 0)} % weniger Guthaben in der Versicherung`, etf.wert > rv ? "neg" : "pos"],
      ];
      if (v.auszahlung === "rente") {
        kacheln.push(["Versicherung: Rente netto", eur(rvRenteNetto) + " / Monat", `lebenslang, brutto ${eur(rvRenteBrutto)}, ${ertragsAnteil(v.rentenalter)} % davon steuerpflichtig`, "stark"]);
        kacheln.push(["ETF: Entnahme netto", eur(etfEntnahme) + " / Monat", `bis zum Alter von ${fmt(v.bis, 0)}, danach ist das Depot leer`]);
        kacheln.push(["Versicherung liegt vorne, wenn du älter wirst als", reichtBis ? fmt(reichtBis, 0) + " Jahre" : "nie", reichtBis ? "so lange zahlt das ETF-Depot dieselbe Netto-Rente" : "das ETF-Depot zahlt dieselbe Netto-Rente dauerhaft"]);
      } else {
        kacheln.push(["Versicherung: Kapital netto", eurKurz(rvKapitalNetto), halb ? "Halbeinkünfte: die Hälfte des Gewinns (nach 15 % Teilfreistellung) mit deinem Steuersatz" : "Gewinn mit Abgeltungsteuer, weil weniger als 12 Jahre oder vor 62", "stark"]);
        kacheln.push(["ETF: Kapital netto", eurKurz(etf.netto), "nach Abgeltungsteuer und Teilfreistellung"]);
      }
      if (kombi) kacheln.push(["Kombination: Sofortrente + ETF", eur(kombi.rente + kombi.rest) + " / Monat", `${eur(kombi.rente)} lebenslang plus ${eur(kombi.rest)} aus dem ETF bis ${fmt(v.bis, 0)}`]);
      const ansichten = [{ name: "Ansparen", chart: { typ: "line", labels, reihen: [
        { name: "ETF-Depot", daten: etf.jahre.map((x) => x.wert), farbe: "--accent", haupt: true },
        { name: "Rentenversicherung", daten: jahrRv, farbe: "--neg" },
        { name: "Eingezahlt", daten: etf.jahre.map((x) => x.ein), farbe: "--muted", gestrichelt: true },
      ] } }];
      if (verlaufAus.length) ansichten.push({ name: "Auszahlen", chart: { typ: "line", labels: verlaufAus.map((p) => fmt(p.alter, 0)), markierung: false, reihen: [
        { name: `ETF-Depot, zahlt ${eur(rvRenteNetto)} netto im Monat`, daten: verlaufAus.map((p) => p.etf), farbe: "--accent", flaeche: true, haupt: true },
      ] } });
      return {
        satz: `Bei gleichem Fonds und ${eur(v.beitrag)} im Monat hat das ETF-Depot mit ${fmt(v.rentenalter, 0)} etwa <strong>${eurKurz(etf.wert)}</strong>, die Versicherung wegen ihrer Kosten <strong>${eurKurz(rv)}</strong>. ${v.auszahlung === "rente"
          ? `Dafür zahlt die Versicherung lebenslang <strong>${eur(rvRenteNetto)} netto</strong> im Monat. ${reichtBis ? `Dieselbe Summe könnte das ETF-Depot bis zum Alter von etwa <strong>${fmt(reichtBis, 0)}</strong> zahlen. Wer älter wird, fährt mit der Versicherung besser, wer früher stirbt, mit dem ETF (der Rest wird vererbt).` : `Dieselbe Summe könnte das ETF-Depot dauerhaft zahlen, ohne leer zu werden, weil die Erträge die Entnahme decken. Mit diesen Annahmen bietet die Versicherung keinen Vorteil, erst ein höherer Rentenfaktor oder eine niedrigere Rendite im Alter ändert das.`}`
          : `Nach Steuern bleiben ${eurKurz(rvKapitalNetto)} aus der Versicherung gegen ${eurKurz(etf.netto)} aus dem ETF. ${etfVorne ? "Die Kosten wiegen schwerer als der Steuervorteil." : "Hier gleicht der Steuervorteil die Kosten aus."}`}`,
        kacheln, ansichten,
        tabelle: { titel: "Tabelle Jahr für Jahr", kopf: ["Alter", "Eingezahlt", "ETF-Depot", "Versicherung"], formate: ["zahl0", "eur", "eur", "eur"],
          zeilen: etf.jahre.map((x, i) => [v.alter + x.j, x.ein, x.wert, jahrRv[i]]) },
      };
    },
    erklaerung: `<p>Beide Varianten investieren hier in denselben Fonds, damit nur Kosten und Steuern den Unterschied machen.</p>
      <p><strong>ETF-Sparplan:</strong> Jedes Jahr fällt auf thesaurierende Fonds die Vorabpauschale an, beim Verkauf die Abgeltungsteuer auf den Gewinn, 30 % davon sind steuerfrei. In der Auszahlphase wird ein Entnahmeplan gerechnet, der das Depot bis zum gewählten Alter aufbraucht. Stirbt man vorher, bleibt der Rest für die Erben.</p>
      <p><strong>Fondsgebundene Rentenversicherung:</strong> Abschluss- und Vertriebskosten (verteilt auf 5 Jahre), Verwaltungskosten vom Beitrag und laufende Kosten auf das Guthaben schmälern die Rendite. Steuern fallen erst bei der Auszahlung an. Als Kapital gilt nach 12 Jahren und ab 62 das Halbeinkünfteverfahren (die Hälfte des Gewinns, nach 15 % Teilfreistellung, mit dem persönlichen Steuersatz). Als Rente ist nur der Ertragsanteil steuerpflichtig, mit 67 sind das 17 %. Gesetzlich Krankenversicherte zahlen auf eine private Rente keine Krankenkassenbeiträge.</p>
      <p><strong>Der eigentliche Vorteil der Versicherung</strong> ist die lebenslange Rente: Sie schützt davor, dass das Geld im hohen Alter ausgeht (Langlebigkeitsrisiko). Der Rentenfaktor entscheidet, wie viel das wert ist. <strong>Kombination:</strong> Günstig mit ETFs ansparen und erst bei Rentenbeginn einen Teil in eine Sofortrente gegen Einmalbeitrag stecken. So zahlt man die hohen Kosten der Ansparphase nicht und sichert trotzdem ein lebenslanges Grundeinkommen ab.</p>
      <p>Vereinfachungen: Steuern im ETF-Entnahmeplan grob über den Gewinnanteil, Soli und Kirchensteuer nicht eingerechnet, Rentenfaktoren sind nur Beispiele. Keine Anlage- oder Versicherungsberatung.</p>`,
  },

  // ---------------------------------------------------------------- Wie viel Haus kann ich mir leisten?
  {
    id: "haus", gruppe: "wohnen", titel: "Wie viel Haus kann ich mir leisten?", icon: "🏡",
    kurz: "Aus Einkommen oder Wunschrate, Eigenkapital und Zins: welcher Kaufpreis möglich ist, inklusive Nebenkosten.",
    felder: [
      wahl("ziel", "Ausgangspunkt", "einkommen", [["einkommen", "mein Nettoeinkommen"], ["rate", "meine Wunschrate"]]),
      feld("netto", "Haushaltsnetto pro Monat", 4500, "€", { wenn: (v) => v.ziel === "einkommen", regler: [1000, 15000, 100] }),
      feld("quote", "Davon höchstens für Wohnen", 35, "%", { wenn: (v) => v.ziel === "einkommen", regler: [20, 50, 1], hilfe: "Banken rechnen meist mit 30–40 % des Nettos, inklusive Rücklage" }),
      feld("rate", "Wunschrate für den Kredit", 1500, "€ / Monat", { wenn: (v) => v.ziel === "rate", regler: [300, 6000, 50] }),
      feld("ek", "Eigenkapital", 80000, "€", { regler: [0, 500000, 5000] }),
      feld("zins", "Sollzins", 3.6, "%", { regler: [1, 7, 0.05] }),
      feld("tilgung", "Anfängliche Tilgung", 2, "%", { regler: [1, 5, 0.25] }),
      wahl("land", "Bundesland", "Nordrhein-Westfalen", GRUNDERWERB.map(([l, p]) => [l, `${l} (${p.toFixed(1).replace(".", ",")} %)`])),
      haken("maklerAn", "Mit Makler", true),
      feld("ruecklage", "Rücklage für Instandhaltung", 250, "€ / Monat", { wenn: (v) => v.ziel === "einkommen", hilfe: "Faustregel 1–1,5 € je m² und Monat, bei Wohnungen das Hausgeld" }),
      feld("makler", "Maklerprovision", 3.57, "%", { erweitert: true, wenn: (v) => v.maklerAn }),
      feld("notar", "Notar und Grundbuch", 2, "%", { erweitert: true }),
    ],
    rechnen(v) {
      const rate = v.ziel === "einkommen" ? v.netto * v.quote / 100 - v.ruecklage : v.rate;
      if (rate <= 0) return { fehler: "Nach der Rücklage bleibt keine Rate für den Kredit übrig." };
      const nkq = (grunderwerbSatz(v.land) + (v.maklerAn ? v.makler : 0) + v.notar) / 100;
      const fuer = (zins) => {
        const darlehen = rate * 12 / ((zins + v.tilgung) / 100);
        const preis = (darlehen + v.ek) / (1 + nkq);
        const i = zins / 1200, x = 1 - darlehen * i / rate;
        const monate = x > 0 ? Math.log(x) / -Math.log(1 + i) : null;
        return { darlehen, preis, nk: preis * nkq, monate };
      };
      const r = fuer(v.zins), hoch = fuer(v.zins + 1), tief = fuer(Math.max(0.5, v.zins - 1));
      const ekQuote = v.ek / (r.preis + r.nk) * 100;
      const zinsen = [];
      for (let z = 1; z <= 7.001; z += 0.25) zinsen.push(+z.toFixed(2));
      return {
        satz: `Mit einer Rate von <strong>${eur(rate)} im Monat</strong> und ${eur(v.ek)} Eigenkapital kannst du bei ${fmt(v.zins, 2)} % Zins etwa <strong>${eurKurz(r.preis)}</strong> Kaufpreis stemmen. Dazu kommen ${eurKurz(r.nk)} Nebenkosten, finanziert werden ${eurKurz(r.darlehen)}. Bei einem Prozentpunkt mehr Zins wären es nur noch ${eurKurz(hoch.preis)}.`,
        kacheln: [
          ["Möglicher Kaufpreis", eurKurz(r.preis), `bei ${fmt(v.zins, 2)} % Zins und ${fmt(v.tilgung, 2)} % Tilgung`, "stark"],
          ["Darlehen", eurKurz(r.darlehen), `Rate ${eur(rate)} im Monat`],
          ["Kaufnebenkosten", eurKurz(r.nk), `${fmt(nkq * 100, 1)} % in ${esc(v.land)}`],
          ["Schuldenfrei nach", r.monate ? jahreMonate(Math.ceil(r.monate)) : "–", "wenn der Zins gleich bleibt"],
          ["Eigenkapitalquote", fmt(ekQuote, 0) + " %", "von Kaufpreis plus Nebenkosten", v.ek < r.nk ? "neg" : ekQuote >= 20 ? "pos" : ""],
          ["Zins ±1 Prozentpunkt", `${eurKurz(hoch.preis)} – ${eurKurz(tief.preis)}`, "möglicher Kaufpreis"],
        ],
        chart: { typ: "line", markierung: false, labels: zinsen.map((z) => fmt(z, 2) + " %"), reihen: [
          { name: "Möglicher Kaufpreis", daten: zinsen.map((z) => fuer(z).preis), farbe: "--accent", flaeche: true, haupt: true },
          { name: "Darlehen", daten: zinsen.map((z) => fuer(z).darlehen), farbe: "--muted", gestrichelt: true },
        ] },
        text: `<p class="small ${v.ek < r.nk ? "neg" : "muted"}">${v.ek < r.nk ? "Das Eigenkapital deckt nicht einmal die Nebenkosten. Viele Banken verlangen mindestens die Nebenkosten aus eigenem Geld, sonst steigt der Zins deutlich." : "Die Rate allein reicht nicht: Plane zusätzlich einen Puffer für Reparaturen, Möbel und den Umzug ein."} Die Grafik zeigt, wie stark der Zins den möglichen Kaufpreis bewegt.</p>`,
      };
    },
    erklaerung: `<p>Aus der Rate ergibt sich das mögliche Darlehen: Rate × 12 ÷ (Zins + Tilgung). Kaufpreis plus Nebenkosten dürfen höchstens Darlehen plus Eigenkapital sein. Die Nebenkosten (Grunderwerbsteuer des Bundeslands, Notar und Grundbuch, Makler) werden vom Kaufpreis gerechnet.</p>
      <p>Beim Ausgangspunkt Einkommen wird vom Wohnbudget die Rücklage für Instandhaltung abgezogen, der Rest ist die Kreditrate. Banken prüfen zusätzlich die Haushaltsrechnung im Detail, Sicherheiten und die Zinsbindung. Nach der Zinsbindung kann der Zins höher sein.</p>`,
  },

  // ---------------------------------------------------------------- Firmenwagen
  {
    id: "firmenwagen", gruppe: "auto", titel: "Firmenwagen (1-%-Regel)", icon: "🚘",
    kurz: "Was dich ein Dienstwagen netto wirklich kostet: geldwerter Vorteil, Steuer und Sozialabgaben, für Verbrenner, Hybrid und Elektroauto.",
    felder: [
      feld("blp", "Bruttolistenpreis", 50000, "€", { regler: [15000, 150000, 500], hilfe: "Listenpreis bei Erstzulassung inklusive Sonderausstattung und Mehrwertsteuer, nicht der Kaufpreis" }),
      wahl("antrieb", "Antrieb", "verbrenner", [["verbrenner", "Benzin oder Diesel (1 %)"], ["hybrid", "Plug-in-Hybrid (0,5 %)"], ["elektro", "Elektroauto (0,25 %, über 100.000 € 0,5 %)"]]),
      feld("km", "Entfernung Wohnung – Arbeit", 20, "km", { regler: [0, 100, 1] }),
      wahl("weg", "Fahrten zur Arbeit", "monat", [["monat", "pauschal (0,03 % je km im Monat)"], ["tage", "nach Tagen (0,002 % je km und Tag)"]], { hilfe: "Nach Tagen lohnt sich oft bei Homeoffice, höchstens 180 Tage im Jahr" }),
      feld("tage", "Fahrten zur Arbeit pro Jahr", 100, "Tage", { wenn: (v) => v.weg === "tage", regler: [0, 180, 5] }),
      feld("brutto", "Dein Jahresbrutto", 70000, "€", { regler: [20000, 200000, 1000] }),
      feld("zuzahlung", "Eigene Zuzahlung an den Arbeitgeber", 0, "€ / Monat", { hilfe: "Mindert den geldwerten Vorteil" }),
      feld("alternative", "Kosten eines eigenen Autos zum Vergleich", 550, "€ / Monat", { hilfe: "Wertverlust, Versicherung, Sprit, Wartung. Siehe Rechner Auto-Gesamtkosten" }),
      haken("gkv", "Gesetzlich krankenversichert", true, { erweitert: true }),
      haken("kinder", "Ich habe Kinder (niedrigerer Pflegebeitrag)", true, { erweitert: true, wenn: (v) => v.gkv }),
      feld("zusatz", "Zusatzbeitrag der Krankenkasse", 2.9, "%", { erweitert: true, wenn: (v) => v.gkv }),
      wahl("splitting", "Veranlagung", "einzel", [["einzel", "allein (Steuerklasse I)"], ["splitting", "verheiratet, Partner ohne Einkommen"]], { erweitert: true }),
      wahl("kirche", "Kirchensteuer", "0", KIRCHE, { erweitert: true }),
    ],
    rechnen(v) {
      const faktorFuer = (a) => (a === "elektro" ? (v.blp <= 100000 ? 0.25 : 0.5) : a === "hybrid" ? 0.5 : 1);
      const sv = { privat: !v.gkv, kinder: v.kinder, zusatz: v.zusatz };
      const sp = v.splitting === "splitting";
      const belastung = (b) => { const s = svJahr(b, sv); return { sv: s.summe, steuer: steuerGesamt(zveArbeit(b, s), sp, v.kirche) }; };
      const ohne = belastung(v.brutto);
      const fuer = (a) => {
        const basis = Math.floor(v.blp / 100) * 100 * faktorFuer(a);
        const weg = v.weg === "monat" ? basis * 0.0003 * v.km : basis * 0.00002 * v.km * Math.min(180, v.tage) / 12;
        const gv = Math.max(0, basis * 0.01 + weg - v.zuzahlung);
        const mit = belastung(v.brutto + gv * 12);
        const steuer = (mit.steuer - ohne.steuer) / 12, abgaben = (mit.sv - ohne.sv) / 12;
        return { a, gv, steuer, abgaben, netto: steuer + abgaben + v.zuzahlung };
      };
      const r = fuer(v.antrieb);
      const alle = ["verbrenner", "hybrid", "elektro"].map(fuer);
      const name = { verbrenner: "Verbrenner", hybrid: "Plug-in-Hybrid", elektro: "Elektroauto" };
      const diff = v.alternative - r.netto;
      return {
        satz: `Der Firmenwagen erhöht dein zu versteuerndes Gehalt um <strong>${eur(r.gv)} im Monat</strong> (geldwerter Vorteil). Das kostet dich etwa <strong>${eur(r.netto)} netto im Monat</strong>${v.zuzahlung ? " inklusive Zuzahlung" : ""}. ${v.alternative ? `Ein eigenes Auto für ${eur(v.alternative)} im Monat wäre ${diff > 0 ? `<strong>${eur(diff)}</strong> mehr` : `${eur(-diff)} weniger`}.` : ""} Sprit oder Strom zahlt dabei meist der Arbeitgeber.`,
        kacheln: [
          ["Kostet dich netto", eur(r.netto) + " / Monat", `${fmt(r.netto / r.gv * 100, 0)} % des geldwerten Vorteils`, "stark"],
          ["Geldwerter Vorteil", eur(r.gv) + " / Monat", `${fmt(faktorFuer(v.antrieb), 2)} % vom Listenpreis plus Fahrten zur Arbeit`],
          ["Davon Lohnsteuer", eur(r.steuer) + " / Monat", "mit Soli und Kirchensteuer, falls gewählt", "neg"],
          ["Davon Sozialabgaben", eur(r.abgaben) + " / Monat", v.brutto >= BBG_RENTE ? "über der Beitragsbemessungsgrenze fallen keine mehr an" : "Renten-, Arbeitslosen-, Kranken- und Pflegeversicherung", "neg"],
          ["Eigenes Auto im Vergleich", v.alternative ? eur(diff) + " / Monat" : "–", diff > 0 ? "sparst du mit dem Firmenwagen" : "mehr als ein eigenes Auto", diff > 0 ? "pos" : "neg"],
        ],
        chart: { typ: "bar", horizontal: true, markierung: false, gestapelt: true, labels: alle.map((x) => name[x.a]), reihen: [
          { name: "Lohnsteuer", daten: alle.map((x) => x.steuer), farbe: "--neg" },
          { name: "Sozialabgaben", daten: alle.map((x) => x.abgaben), farbe: "--muted" },
          ...(v.zuzahlung ? [{ name: "Zuzahlung", daten: alle.map(() => v.zuzahlung), farbe: "--accent" }] : []),
        ] },
        tabelle: { titel: "Vergleich der Antriebe", kopf: ["Antrieb", "Geldwerter Vorteil", "Lohnsteuer", "Sozialabgaben", "Kostet dich netto"], formate: ["text", "eur", "eur", "eur", "eur"],
          zeilen: alle.map((x) => [name[x.a], x.gv, x.steuer, x.abgaben, x.netto]) },
      };
    },
    erklaerung: `<p><strong>1-%-Regel:</strong> Jeden Monat wird 1 % des Bruttolistenpreises (auf volle 100 € abgerundet) als geldwerter Vorteil zum Gehalt gerechnet, dazu 0,03 % je Kilometer zur Arbeit. Alternativ 0,002 % je Kilometer und tatsächlichem Arbeitstag, höchstens 180 Tage. Plug-in-Hybride mit genug elektrischer Reichweite zählen zur Hälfte (0,5 %), reine Elektroautos zu einem Viertel (0,25 %) bis 100.000 € Listenpreis (für Anschaffungen ab Juli 2025, vorher 70.000 €), darüber zur Hälfte.</p>
      <p>Auf den geldwerten Vorteil fallen Lohnsteuer (Tarif 2026, mit Soli und Kirchensteuer) und Sozialabgaben an, Letztere nur bis zu den Beitragsbemessungsgrenzen (Kranken- und Pflegeversicherung 69.750 €, Rente 101.400 € im Jahr). Der Rechner vergleicht die Abzüge mit und ohne Firmenwagen. Zuzahlungen an den Arbeitgeber mindern den Vorteil. Die Entfernungspauschale ist nicht eingerechnet, weil sie auch mit eigenem Auto gilt. Wer wenig privat fährt, zahlt mit einem Fahrtenbuch oft weniger Steuer.</p>`,
  },
);
