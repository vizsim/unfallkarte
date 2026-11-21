// og-image.mjs — Share-Vorschau der Unfallkarte (og:image, 1200 × 630): links Logo und Text,
// rechts Deutschland mit allen Unfällen der Kartenjahre als einfarbige Punktdichte (grau — die
// Farbe trägt allein das Logo).
//
//   npm run og                                  (nach jedem neuen Unfalljahr, dann og.png committen)
//   node tools/og/og-image.mjs [latest.json als Pfad oder URL]
//
// Daten: dieselbe GeoParquet-Datei wie der Export der Karte (`unfallkarte publish`), ohne
// Argument wie dort zuerst lokal (data/publish/unfallorte/latest.json), sonst data.vizsim.de.
// hyparquet liest nur die drei nötigen Spalten, online per HTTP-Range. Jahre wie die Karte:
// alle der Datei außer denen mit `karte: false` in pipeline/config/accidents.yaml.
//
// Gerendert wird im Chromium von Playwright (wie `npm run test:web`). Schrift: Inter 4.1
// (SIL OFL), beim ersten Lauf von GitHub geladen und in node_modules/.cache/og/ abgelegt.
// Schreibt public/og.png.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { decompress } from "fzstd";
import { asyncBufferFromFile, asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from "hyparquet";
import { LATEST_URLS } from "../../js/export/accidentExport.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = join(ROOT, "public/og.png");
const W = 1200;
const H = 630;
const MAP = { x: 660, y: 22, w: 520, h: 572 }; // Deutschland wird darin zentriert
const SS = 2; // Punkte mit doppelter Auflösung zeichnen, dann verkleinern (Kantenglättung)

const BACKGROUND = "#eef0f3";
const LAND = "#ffffff";
const LAND_EDGE = "#cfd4db";
const INK = "#1f2937";
const MUTED = "#6b7280";
// Quellenvermerk wie unter der Karte (js/mapdata/addSources.js) — dl-de/by-2-0 verlangt ihn,
// und das Bild wird ohne die Seite weitergereicht.
const ATTRIBUTION = "Unfalldaten: Unfallatlas © Statistische Ämter des Bundes und der Länder (dl-de/by-2-0)";

// Alle Unfälle in EINER Farbe: Punktgröße (Sigma in Pixeln der doppelten Auflösung), Deckkraft
// je Unfall und Jahr (k) und höchste Deckkraft (max). Je Jahr gerechnet, damit das Bild mit
// jedem weiteren Jahr nicht dunkler wird; max lässt die Städte nicht zu Flecken zulaufen.
// Verglichen 2026-11-21: k 3/max 0,9 lief in Ballungsräumen zu und drängte vor die Schrift;
// #4b5563 und #6b7280 waren zu blass. Dunkler wird es über die Farbe, nicht über k/max.
const DOTS = { color: "#374151", sigma: 0.8, k: 2, max: 0.8 };

const FONT_URL = "https://raw.githubusercontent.com/rsms/inter/v4.1/docs/font-files/InterVariable.woff2";
const FONT_SHA256 = "693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3";
const FONT_CACHE = join(ROOT, "node_modules/.cache/og/InterVariable-4.1.woff2");

const compressors = { ZSTD: (input, outputLength) => decompress(input, new Uint8Array(outputLength)) };

// ---------------------------------------------------------------------------------------
// Daten

async function openDataset(source) {
  if (/^https?:/.test(source)) {
    const res = await fetch(source).catch((err) => {
      throw new Error(`${source} nicht erreichbar (${err.cause?.message ?? err.message})`);
    });
    if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`);
    const latest = await res.json();
    const url = new URL(latest.datei, source).href;
    return { latest, name: url, file: await asyncBufferFromUrl({ url, byteLength: latest.bytes }) };
  }
  const latest = JSON.parse(readFileSync(source, "utf8"));
  const path = join(dirname(source), latest.datei);
  return { latest, name: path, file: await asyncBufferFromFile(path) };
}

/** Jahr und Lage aller Unfälle als Spalten (Typed Arrays). */
async function readAccidents({ file, latest }) {
  const metadata = await parquetMetadataAsync(
    file, latest.footer_bytes ? { initialFetchSize: latest.footer_bytes + 8 } : {});
  const n = Number(metadata.num_rows);
  const cols = {
    UJAHR: new Int16Array(n),
    XGCSWGS84: new Float64Array(n),
    YGCSWGS84: new Float64Array(n),
  };
  let values = 0;
  await parquetRead({
    file, metadata, compressors, columns: Object.keys(cols),
    onChunk: ({ columnName, columnData, rowStart }) => {
      cols[columnName].set(columnData, rowStart);
      values += columnData.length;
    },
  });
  const expected = Object.keys(cols).length * n;
  if (values !== expected) throw new Error(`${values} von ${expected} Werten gelesen`);
  return cols;
}

/** Jahre der Karte: die der Datei ohne die mit `karte: false` (derzeit 2016). */
function mapYears(inFile) {
  const skip = new Set();
  let year = null;
  for (const line of readFileSync(join(ROOT, "pipeline/config/accidents.yaml"), "utf8").split("\n")) {
    const key = line.match(/^\s+"(\d{4})":\s*$/);
    if (key) year = Number(key[1]);
    else if (/^[^\s#]/.test(line)) year = null; // nächster Abschnitt der Datei
    else if (year && /^\s+karte:\s*false\b/.test(line)) skip.add(year);
  }
  return [...inFile].filter((y) => !skip.has(y)).sort((a, b) => a - b);
}

const spanOf = (years) => (years.length > 1 ? `${years[0]}–${years.at(-1)}` : `${years[0]}`);

// ---------------------------------------------------------------------------------------
// Karte

const mercX = (lon) => (lon * Math.PI) / 180;
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** Web-Mercator wie die Karte, Deutschland zentriert in MAP; liefert Bildpixel. */
function projector(polygons) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polygons) {
    for (const [lon, lat] of poly[0]) {
      x0 = Math.min(x0, mercX(lon));
      x1 = Math.max(x1, mercX(lon));
      y0 = Math.min(y0, mercY(lat));
      y1 = Math.max(y1, mercY(lat));
    }
  }
  const s = Math.min(MAP.w / (x1 - x0), MAP.h / (y1 - y0));
  const ox = MAP.x + (MAP.w - (x1 - x0) * s) / 2;
  const oy = MAP.y + (MAP.h - (y1 - y0) * s) / 2;
  return (lon, lat) => [ox + (mercX(lon) - x0) * s, oy + (y1 - mercY(lat)) * s];
}

const pathOf = (polygons, project) => polygons.map((poly) => poly.map((ring) =>
  `M${ring.map(([lon, lat]) => project(lon, lat).map((v) => v.toFixed(1)).join(" ")).join("L")}Z`,
).join("")).join("");

/** Separierbarer Gauß-Weichzeichner. */
function blur(grid, gw, gh, sigma) {
  const r = Math.ceil(3 * sigma);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma ** 2)));
  const sum = k.reduce((a, b) => a + b);
  const kernel = k.map((v) => v / sum);
  const pass = (src, step, len, lines, lineStep) => {
    const dst = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      for (let i = 0; i < len; i++) {
        let acc = 0;
        for (let j = Math.max(-r, -i); j <= Math.min(r, len - 1 - i); j++) {
          acc += src[base + (i + j) * step] * kernel[j + r];
        }
        dst[base + i * step] = acc;
      }
    }
    return dst;
  };
  return pass(pass(grid, 1, gw, gh, gw), gw, gh, gw, 1);
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Alle Unfälle der Jahre als PNG in der Größe von MAP (transparent außerhalb der Punkte). */
function dotsPng(cols, years, project) {
  const gw = MAP.w * SS;
  const gh = MAP.h * SS;
  const keep = new Set(years);
  const grid = new Float32Array(gw * gh);
  let count = 0;
  for (let i = 0; i < cols.UJAHR.length; i++) {
    if (!keep.has(cols.UJAHR[i])) continue;
    const [px, py] = project(cols.XGCSWGS84[i], cols.YGCSWGS84[i]);
    const x = (px - MAP.x) * SS - 0.5;
    const y = (py - MAP.y) * SS - 0.5;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix + 1 >= gw || iy + 1 >= gh) continue;
    const fx = x - ix;
    const fy = y - iy;
    const o = iy * gw + ix;
    grid[o] += (1 - fx) * (1 - fy);
    grid[o + 1] += fx * (1 - fy);
    grid[o + gw] += (1 - fx) * fy;
    grid[o + gw + 1] += fx * fy;
    count += 1;
  }
  // Eine Farbe, die Dichte steckt allein in der Deckkraft; verkleinert wird über deren Mittel.
  const density = blur(grid, gw, gh, DOTS.sigma);
  const [cr, cg, cb] = rgb(DOTS.color);
  const rgba = new Uint8Array(MAP.w * MAP.h * 4);
  for (let y = 0; y < MAP.h; y++) {
    for (let x = 0; x < MAP.w; x++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const d = density[(y * SS + dy) * gw + x * SS + dx];
          if (d >= 1e-6) sum += DOTS.max * (1 - Math.exp((-DOTS.k * d) / years.length));
        }
      }
      if (sum <= 0) continue;
      const o = (y * MAP.w + x) * 4;
      rgba.set([cr, cg, cb, Math.round((sum / SS ** 2) * 255)], o);
    }
  }
  return { png: png(MAP.w, MAP.h, rgba), count };
}

// ---------------------------------------------------------------------------------------
// PNG schreiben (RGBA, 8 bit)

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // Bit je Kanal
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------------------
// Zusammensetzen und rendern

function compose({ dots, land, years }) {
  const mark = readFileSync(join(ROOT, "public/logo-wordmark-light.svg"));
  const [, , vw, vh] = mark.toString().match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const markW = 470;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${BACKGROUND}"/>
<path d="${land}" fill="${LAND_EDGE}" stroke="${LAND_EDGE}" stroke-width="3" stroke-linejoin="round"/>
<path d="${land}" fill="${LAND}" stroke="${LAND}" stroke-width="1" stroke-linejoin="round"/>
<image href="data:image/png;base64,${dots.toString("base64")}" x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}"/>
<image href="data:image/svg+xml;base64,${mark.toString("base64")}" x="56" y="213" width="${markW}" height="${(markW * vh) / vw}"/>
<g font-family="Inter og" fill="${MUTED}">
<text x="66" y="386" font-size="36" font-weight="600" fill="${INK}">Verkehrsunfälle in Deutschland</text>
<text x="66" y="432" font-size="30">aus dem Unfallatlas, ${spanOf(years)}</text>
<text x="66" y="560" font-size="22">Mit Kontextlayern, Szenarien und Analyse</text>
<text x="${W - 24}" y="619" font-size="12" text-anchor="end">${ATTRIBUTION}</text>
</g>
</svg>`;
}

async function interFont() {
  if (!existsSync(FONT_CACHE)) {
    const res = await fetch(FONT_URL);
    if (!res.ok) throw new Error(`Inter: HTTP ${res.status} (${FONT_URL})`);
    mkdirSync(dirname(FONT_CACHE), { recursive: true });
    writeFileSync(FONT_CACHE, Buffer.from(await res.arrayBuffer()));
  }
  const font = readFileSync(FONT_CACHE);
  const sha = createHash("sha256").update(font).digest("hex");
  if (sha !== FONT_SHA256) throw new Error(`Inter: unerwartete Datei ${FONT_CACHE} (${sha})`);
  return font;
}

async function launch() {
  try {
    return await chromium.launch();
  } catch (err) {
    try {
      return await chromium.launch({ channel: "chrome" }); // installiertes Chrome als Ersatz
    } catch {
      throw new Error(`Kein Browser für Playwright — npx playwright install chromium\n${err.message}`);
    }
  }
}

async function render(svg, font) {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>`);
    await page.evaluate(async ({ font, svg }) => {
      const face = new FontFace("Inter og", `url(data:font/woff2;base64,${font})`, { weight: "100 900" });
      document.fonts.add(await face.load());
      document.body.innerHTML = svg;
      await Promise.all([...document.querySelectorAll("image")].map((img) => new Promise((ok, fail) => {
        img.addEventListener("load", ok);
        img.addEventListener("error", () => fail(new Error("Bild nicht geladen")));
      })));
      await document.fonts.ready;
    }, { font: font.toString("base64"), svg });
    return await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: W, height: H } });
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------------------

const local = join(ROOT, LATEST_URLS.local);
const source = process.argv[2] ?? (existsSync(local) ? local : LATEST_URLS.remote);
const dataset = await openDataset(source);
console.log(`Daten: ${dataset.name}`);
const cols = await readAccidents(dataset);
const years = mapYears(new Set(cols.UJAHR));
const laender = Object.values(
  JSON.parse(readFileSync(join(ROOT, "public/report/laender.json"), "utf8")).laender).flat();
const project = projector(laender);
const { png: dots, count } = dotsPng(cols, years, project);
console.log(`${spanOf(years)}: ${count.toLocaleString("de-DE")} Unfälle`);
const image = await render(compose({ dots, land: pathOf(laender, project), years }), await interFont());
writeFileSync(OUT, image);
console.log(`${OUT} (${Math.round(image.length / 1024)} KB)`);
