// areaViews.js — HTML des Reports für ein Gebiet (gezeichnet) oder eine Gemeinde. REIN wie
// views.js: kein DOM, main.js setzt das Ergebnis ein; Namen aus den Daten gehen durch esc().
//
// Für Gebiete gibt es KEINEN Rechtsteil, auch nicht mit REPORT_LEGAL: Wege A–C, Maßnahmen und der
// Brief gehören zu einer Stelle, nicht zu einer Fläche (tests/unit/report-area.test.js prüft das).
// Wortwahl neutral: „Stellen mit den meisten Unfällen", nie „Unfallschwerpunkt".
import { esc, fmt, origin, pctOr, stIcon } from "./common.js";
import { chartYears, chartHBars, chartHours } from "./charts.js";
import { areaMapWithLegend } from "./areaMap.js";
import { yearSelects } from "./views.js";
import { BET, TYP, ART, WT } from "../model.js";
import { RADIUS, formatReportLink, mapLinkFor } from "../reportLink.js";

const LICHT = { 0: "Tageslicht", 1: "Dämmerung", 2: "Dunkelheit" };
const STRZ = { 0: "trocken", 1: "nass/feucht/schlüpfrig", 2: "winterglatt" };
const MONAT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const WT_ORDER = [2, 3, 4, 5, 6, 7, 1];   // Mo … So (Unfallatlas: 1 = Sonntag)
const STADTSTAATEN = { "11000000": "Berlin", "02000000": "Hamburg" };

const km2 = (v) => `${fmt(v, v < 10 ? 2 : 1)} km²`;
const dateDe = (iso) => (iso ? iso.split("-").reverse().join(".") : "");
const share = (k, n) => (n >= 20 ? `${Math.round((100 * k) / n)} %` : k);

/** Kopfzeilen je Art: Titel, Zeile darunter, Beschriftung des Umrisses. */
export function areaTitle(V) {
  const { AM, doc } = V;
  if (doc) {
    // Kreisfreie Städte heißen wie ihr Kreis — dann nur einmal.
    const kreis = doc.kreis;
    const kreisTxt = kreis?.name && kreis.name !== doc.name ? `${kreis.bez ? `${kreis.bez} ` : ""}${kreis.name}` : null;
    return {
      kind: "Gemeinde",
      titel: doc.name,
      // Stadtstaaten heißen wie ihr Land — dann nur einmal.
      meta: [doc.bez, kreisTxt, doc.land?.name !== doc.name ? doc.land?.name : null,
        doc.ewz != null ? `${fmt(doc.ewz)} Einwohner (${dateDe(doc.stand)})` : null,
        km2(doc.flaeche_km2 ?? AM.areaKm2), `Gebietsstand ${dateDe(doc.stand)}`].filter(Boolean),
      outline: "Gemeindegrenze",
    };
  }
  return { kind: "Gebiet", titel: "Gezeichnetes Gebiet", meta: [km2(AM.areaKm2)], outline: "Gebiet" };
}

/** Kennzahl je 10.000 Einwohner und Jahr (nur Gemeinde, nur mit Einwohnerzahl). */
const rateOf = (V) => {
  const ewz = V.doc?.ewz;
  const { n, nYears } = V.AM.accidents;
  return ewz > 0 ? (n / nYears / ewz) * 10_000 : null;
};

export function areaFacts(V) {
  const { AM, st } = V;
  const A = AM.accidents;
  const out = [{
    t: `${fmt(A.n)} ${A.n === 1 ? "Unfall" : "Unfälle"} mit Personenschaden ${st.years.from}–${st.years.to}`,
    n: `Ø ${fmt(A.perYear, A.perYear < 10 ? 1 : 0)} je Jahr · Unfallatlas, nur Unfälle mit Personenschaden`,
  }];
  if (A.n) {
    out.push({ t: `${fmt(A.nSP)} mit Getöteten oder Schwerverletzten`, n: `${pctOr(A.nSP, A.n)}${A.nT ? ` · ${fmt(A.nT)} mit Getöteten` : ""}` });
    out.push({ t: `${fmt(A.fr)} mit Fuß- oder Radbeteiligung`, n: pctOr(A.fr, A.n) });
  }
  const rate = rateOf(V);
  if (rate != null) {
    out.push({
      t: `${fmt(rate, 1)} Unfälle je 10.000 Einwohner und Jahr`,
      n: `bei ${fmt(V.doc.ewz)} Einwohnern${A.n < 20 ? " · kleine Zahl, schwankt von Jahr zu Jahr stark" : ""} · ein Vergleichswert folgt später`,
    });
  }
  const s = AM.spots[0];
  out.push(s
    ? { t: `Stelle mit den meisten Unfällen: ${s.n} im ${RADIUS.k.def}-m-Umkreis`, n: `Nr. 1 in Abschnitt 3 · gezählt wie im Kreuzungs-Report · keine Feststellung im Sinne der M Uko` }
    : { t: `Keine Stelle mit ${3} oder mehr Unfällen im ${RADIUS.k.def}-m-Umkreis`, n: `im Zeitfenster ${st.years.from}–${st.years.to}` });
  if (A.n >= 5) {
    const [typ, v] = Object.entries(A.byTyp).sort((a, b) => b[1] - a[1])[0];
    out.push({ t: `Häufigster Unfalltyp: ${TYP[typ]}`, n: `${share(v, A.n)}${A.n >= 20 ? "" : ` von ${A.n}`}` });
  }
  return out;
}

export function areaNotices(V) {
  const { AM, warnings = [], doc } = V;
  const n = [...warnings, ...AM.coverage];
  if (doc && STADTSTAATEN[doc.ags]) n.push(`${STADTSTAATEN[doc.ags]} ist als Stadtstaat eine einzige Gemeinde. Eine Aufteilung nach Bezirken folgt später.`);
  return n.map((t) => `<div class="notice">${esc(t)}</div>`).join("");
}

const spotLinks = (s, years) => {
  const rep = `./report.html?${formatReportLink({ sel: { kind: "k", lat: s.lat, lng: s.lng }, years })}`;
  const map = `./index.html?${mapLinkFor({ lat: s.lat, lng: s.lng, years })}`;
  return `<a href="${esc(rep)}">Kreuzung analysieren →</a> · <a href="${esc(map)}">Karte ↗</a>`;
};

function spotTable(V) {
  const { AM, st } = V;
  if (!AM.spots.length) return `<div class="empty">Keine Stelle mit 3 oder mehr Unfällen im ${RADIUS.k.def}-m-Umkreis im Zeitfenster.</div>`;
  const rows = AM.spots.map((s) => `<tr><td class="num">${s.rank}</td><td class="r num">${s.n}${s.inside < s.n ? ` <span class="muted small">(${s.inside} im Gebiet)</span>` : ""}</td><td class="r num">${s.nSP}</td><td class="r num">${s.fr}</td><td>${esc(TYP[s.typ] ?? "–")}</td><td class="small">${spotLinks(s, st.years)}</td></tr>`).join("");
  return `<div class="tablewrap"><table class="t"><thead><tr><th>Nr.</th><th class="r">Unfälle</th><th class="r">schwer</th><th class="r">Fuß/Rad</th><th>häufigster Typ</th><th>weiter</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Waagerechte Balken in einer Hülle mit Höchstbreite: in der breiten linken Spalte wüchse die
// Schrift sonst mit (viewBox 400 px).
const hbars = (items, n) => `<div class="hbars">${chartHBars(items, n, (v) => share(v, n))}</div>`;
const bars = (obj, keys, labels, n) => hbars(keys.map((k) => ({ l: labels[k], v: obj[k] ?? 0 })), n);

function sourcesItems(V) {
  const { doc, citation, meta } = V;
  const vint = meta?.accidents?.vintage;
  const items = [`${origin("AMT")} ${esc(citation ?? "Unfallatlas der Statistischen Ämter (dl-de/by-2-0)")}${vint ? ` Karte: Unfallatlas bis ${esc(vint)}.` : ""}`];
  if (doc?.quelle) {
    for (const q of [doc.quelle.geometrie, doc.quelle.einwohner].filter(Boolean)) items.push(`${origin("AMT")} ${esc(q)}`);
    if (doc.quelle.veraenderung) items.push(esc(doc.quelle.veraenderung));
  } else {
    items.push("Gebiet: selbst gezeichnet, steht als Polygon im Link.");
  }
  return items;
}

export function areaAnnex(V) {
  const { AM, st, doc, link } = V;
  const A = AM.accidents;
  return {
    format: "unfallkarte-report", version: 1, erstellt: V.today, link,
    auswahl: doc
      ? { art: "gemeinde", ags: doc.ags, name: doc.name, einwohner: doc.ewz ?? null, flaeche_km2: doc.flaeche_km2 ?? null, gebietsstand: doc.stand ?? null, jahre: [st.years.from, st.years.to] }
      : { art: "gebiet", flaeche_km2: Math.round(AM.areaKm2 * 1000) / 1000, jahre: [st.years.from, st.years.to] },
    unfaelle: {
      n: A.n, u_sp: A.nSP, getoetete: A.nT, fuss_rad: A.fr, je_jahr: A.byYear, typen: A.byTyp, arten: A.byArt,
      beteiligung: A.bet, licht: A.light, strassenzustand: A.surface,
    },
    stellen: AM.spots.map(({ rank, lat, lng, n, nSP, fr }) => ({ nr: rank, lat, lng, n, u_sp: nSP, fuss_rad: fr, radius_m: RADIUS.k.def })),
    hinweise: AM.coverage,
    datenstand: V.latestVersion ?? null,
  };
}

export function renderAreaReport(V) {
  const { st, AM, dataYears, mapLink } = V;
  const A = AM.accidents;
  const T = areaTitle(V);
  const betItems = Object.entries(BET).map(([k, l]) => ({ l, v: A.bet[k] }));
  const topTyp = Object.entries(A.byTyp).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  const topArt = Object.entries(A.byArt).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const facts = areaFacts(V).map((f) => `<div class="finding">${stIcon("hinweis")}<div><p><b>${esc(f.t)}</b></p><p class="norm">${esc(f.n)}</p></div></div>`).join("");
  const few = (min, what) => `<div class="empty">${what} erst ab ${min} Unfällen (hier ${A.n}).</div>`;
  return `
    <div class="panel controls">
      ${yearSelects(st, dataYears, "rep")}
      <span style="flex:1"></span>
      ${mapLink ? `<a class="btn" href="${esc(mapLink)}">In der Karte ↗</a>` : ""}
      <button class="btn" id="rep-copy-link" type="button">Link kopieren</button>
      <button class="btn primary" data-go="pdf">Druckansicht →</button>
    </div>
    ${areaNotices(V)}
    <div class="grid-2">
      <div class="panel rhead">
        <div class="eyebrow">Analyse-Report · ${esc(T.kind)} · ${esc(km2(AM.areaKm2))}</div>
        <h1>${esc(T.titel)}</h1>
        <div class="metaline">${T.meta.map((m) => `<span>${esc(m)}</span>`).join("")}<span>erstellt ${esc(V.today)}</span></div>
        <div class="stamp"><span>Datenbasierte Auswertung</span><span>kein Gutachten</span><span>keine amtliche Feststellung</span></div>
        <div class="metaline small">${V.latestVersion ? `<span>Unfalldatei Stand ${esc(V.latestVersion)}</span>` : ""}</div>
        <div class="mapbox" id="map-report">${areaMapWithLegend(AM, { width: V.mapWidth ?? 760, years: st.years, kindLabel: T.outline, attribution: V.doc ? "Grenzen © BKG (CC BY 4.0)" : "" })}</div>
      </div>
      <div class="panel glance">
        <div class="eyebrow">1 · Auf einen Blick</div>
        ${facts}
      </div>
    </div>

    <details class="sec" open><summary><span class="no">2</span><h2>Unfalllage</h2><span class="sum num">${fmt(A.n)} U(P) · ${fmt(A.nSP)} U(SP) · ${fmt(A.fr)} mit Fuß/Rad · ${st.years.from}–${st.years.to}</span></summary>
      <div class="body">
        <div class="charts">
          <div class="chart"><h3>Unfälle je Jahr und Schwere</h3><div class="legend"><span><i style="background:var(--sev1)"></i>Getötete</span><span><i style="background:var(--sev2)"></i>Schwerverletzte</span><span><i style="background:var(--sev3)"></i>Leichtverletzte</span><span class="muted">blass = außerhalb des Zeitfensters</span></div>${chartYears(A.byYear, dataYears, st.years)}</div>
          <div class="chart"><h3>Beteiligung (${fmt(A.n)} Unfälle)</h3>${hbars(betItems, A.n)}</div>
        </div>
        <div class="charts">
          <div class="chart"><h3>Tageszeit</h3>${A.n >= 10 ? chartHours(A.hours) : few(10, "Die Verteilung nach Stunde erscheint")}</div>
          <div class="chart"><h3>Unfalltypen</h3>${A.n >= 5 ? hbars(topTyp.map(([k, v]) => ({ l: TYP[k], v })), A.n) : few(5, "Unfalltypen")}</div>
        </div>
        <div class="charts">
          <div class="chart"><h3>Wochentag</h3>${A.n >= 10 ? bars(A.weekdays, WT_ORDER, WT, A.n) : few(10, "Wochentage")}</div>
          <div class="chart"><h3>Monat</h3>${A.n >= 10 ? hbars(MONAT.map((l, i) => ({ l, v: A.months[i + 1] ?? 0 })), A.n) : few(10, "Monate")}</div>
        </div>
        <div class="charts">
          <div class="chart"><h3>Unfallart (häufigste)</h3>${A.n >= 5 ? hbars(topArt.map(([k, v]) => ({ l: ART[k], v })), A.n) : few(5, "Unfallarten")}</div>
          <div class="chart"><h3>Licht und Straßenzustand</h3>${A.n >= 5 ? bars(A.light, [0, 1, 2], LICHT, A.n) + bars(A.surface, [0, 1, 2], STRZ, A.n) : few(5, "Licht und Straßenzustand")}</div>
        </div>
        <div class="srcline">${origin("AMT")} Unfallatlas der Statistischen Ämter (dl-de/by-2-0), nur Unfälle mit Personenschaden · Anteile erst ab n = 20 · Lage im Gebiet per Punkt-in-Polygon</div>
      </div>
    </details>

    <details class="sec" open><summary><span class="no">3</span><h2>Stellen mit den meisten Unfällen</h2><span class="sum">${AM.spots.length ? `${AM.spots.length} Stellen · Kreise mit ${RADIUS.k.def} m Radius` : "keine ab 3 Unfällen"}</span></summary>
      <div class="body">
        <p class="small muted" style="margin:0">Kreise mit ${RADIUS.k.def} m Radius um Unfallorte im Gebiet, ohne Überlappung, ab 3 Unfällen im Zeitfenster. Gezählt wie im Kreuzungs-Report – auch Unfälle knapp außerhalb des Gebiets. Eine Rangliste der Daten, keine Unfallhäufung im Sinne der M Uko und keine Feststellung; ob eine Stelle auffällig ist, zeigt der Kreuzungs-Report.</p>
        ${spotTable(V)}
      </div>
    </details>

    <details class="sec"><summary><span class="no">4</span><h2>Datengrundlage und Grenzen</h2><span class="sum">Quellen · Lizenzen · Download</span></summary>
      <div class="body">
        <ul class="plain small">${sourcesItems(V).map((s) => `<li>${s}</li>`).join("")}
          <li>Methode: Unfälle aus der veröffentlichten Unfalldatei (data.vizsim.de/unfallorte), Lage im Gebiet per Punkt-in-Polygon${V.doc ? "; Gemeindegrenzen aus VG25, gemeinsam vereinfacht auf etwa 2 m (Nachbargrenzen bleiben deckungsgleich)" : ""}.</li>
          <li>Grenzen: keine Sachschäden im Unfallatlas; einzelne Länder fehlen in einzelnen Jahren (Hinweise oben); Straßen, Einrichtungen, Tempo und Lärm wertet der Gebiets-Report nicht aus – dafür eine Kreuzung oder Einrichtung analysieren.</li>
        </ul>
        <div class="actions" style="margin:4px 0 10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" type="button" data-dl="geojson">Unfälle als GeoJSON</button><button class="btn" type="button" data-dl="csv">Unfälle als CSV</button><span class="hint" style="align-self:center">die ${fmt(A.n)} Unfälle im Gebiet und Zeitfenster, mit allen Spalten der Datei</span></div>
        <details><summary class="small">Maschinenlesbarer Anhang (JSON)</summary><pre class="json" id="jsonout">${esc(JSON.stringify(areaAnnex(V), null, 2))}</pre><div class="actions" style="margin-top:8px"><button class="btn" data-copy="#jsonout">JSON kopieren</button></div></details>
      </div>
    </details>`;
}

/** Bevor geladen wird: große Gebiete erst auf Nachfrage (wie der Export). */
export function renderAreaConfirm({ bytes, max }) {
  const mb = (b) => `${(b / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
  if (bytes > max) {
    return `<div class="panel loading">Das Gebiet ist zu groß für den Browser: Hier wären ${mb(bytes)} Unfalldaten zu laden (Grenze ${mb(max)}).<p class="hint">Zeichne ein kleineres Gebiet oder nimm die Gesamtdatei: <a href="https://data.vizsim.de/unfallorte/" target="_blank" rel="noopener">data.vizsim.de/unfallorte</a></p></div>`;
  }
  return `<div class="panel loading">Für dieses Gebiet sind ${mb(bytes)} Unfalldaten zu laden.<p><button class="btn primary" type="button" id="area-load">${mb(bytes)} laden</button></p></div>`;
}

export function renderAreaPrint(V, { framed = false } = {}) {
  return `
    <div class="panel pdfbar">
      <div class="small" style="max-width:70ch">So sieht der Report beim Drucken aus. „Drucken“ öffnet den Druckdialog des Browsers – dort „Als PDF speichern“ wählen. Hintergrundgrafiken einschalten, falls Farben fehlen.</div>
      ${framed ? "" : '<button class="btn primary" id="doprint">Drucken / Als PDF speichern</button>'}
    </div>
    <div class="docstack">${areaPrintDoc(V)}</div>`;
}

export function areaPrintDoc(V) {
  const { st, AM, dataYears, link } = V;
  const A = AM.accidents;
  const T = areaTitle(V);
  const total = (y) => A.byYear[y][1] + A.byYear[y][2] + A.byYear[y][3];
  const row = (label, obj, keys, labels) => `<tr><td>${label}</td><td>${keys.map((k) => `${esc(labels[k])} ${obj[k] ?? 0}`).join(" · ")}</td></tr>`;
  return `<article class="doc">
    <div class="dmeta">Unfallkarte · Analyse-Report · ${esc(T.kind)} · ${esc(km2(AM.areaKm2))} · erstellt ${esc(V.today)}</div>
    <h1>${esc(T.titel)}</h1>
    <div class="dmeta">${T.meta.map(esc).join(" · ")}</div>
    <div class="dstamp">Datenbasierte Auswertung · kein Gutachten · keine amtliche Feststellung</div>
    <div class="map keep">${areaMapWithLegend(AM, { width: 700, years: st.years, print: true, aspect: 1.5, kindLabel: T.outline, attribution: V.doc ? "Grenzen © BKG (CC BY 4.0)" : "" })}</div>
    <h2>1 · Auf einen Blick</h2>
    <table class="glance"><tbody>${areaFacts(V).map((f) => `<tr><td><b>${esc(f.t)}</b><br><span class="dmeta">${esc(f.n)}</span></td></tr>`).join("")}</tbody></table>
    ${AM.coverage.length ? `<p class="dmeta">${AM.coverage.map(esc).join(" · ")}</p>` : ""}
    <h2>2 · Unfalllage</h2>
    <table><thead><tr><th>Jahr</th>${dataYears.map((y) => `<th class="r">${y}</th>`).join("")}</tr></thead><tbody><tr><td>U(P) im Gebiet</td>${dataYears.map((y) => `<td class="r">${total(y)}</td>`).join("")}</tr></tbody></table>
    <table><tbody>
      ${row("Beteiligung", A.bet, Object.keys(BET), BET)}
      ${row("Unfalltyp", A.byTyp, Object.keys(TYP), TYP)}
      ${row("Licht", A.light, [0, 1, 2], LICHT)}
      ${row("Straßenzustand", A.surface, [0, 1, 2], STRZ)}
    </tbody></table>
    <h2>3 · Stellen mit den meisten Unfällen</h2>
    ${AM.spots.length ? `<table><thead><tr><th>Nr.</th><th class="r">Unfälle</th><th class="r">schwer</th><th class="r">Fuß/Rad</th><th>häufigster Typ</th><th>Lage</th></tr></thead><tbody>${AM.spots.map((s) => `<tr class="keep"><td>${s.rank}</td><td class="r">${s.n}</td><td class="r">${s.nSP}</td><td class="r">${s.fr}</td><td>${esc(TYP[s.typ] ?? "–")}</td><td class="mono">${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}</td></tr>`).join("")}</tbody></table>` : "<p>Keine Stelle ab 3 Unfällen.</p>"}
    <p class="dmeta">Kreise mit ${RADIUS.k.def} m Radius, ohne Überlappung, gezählt wie im Kreuzungs-Report. Rangliste der Daten, keine Feststellung.</p>
    <h2>4 · Datengrundlage und Grenzen</h2>
    <p class="dmeta">${sourcesItems(V).map((s) => s.replace(/<[^>]+>/g, "")).join(" · ")} · Report-Link: <span class="mono wrap-any">${esc(link)}</span></p>
    <div class="foot">Erstellt mit der Unfallkarte · Datenbasierte Auswertung, kein Gutachten, keine amtliche Feststellung.</div>
  </article>`;
}
