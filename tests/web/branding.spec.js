// Logo, Favicons und Share-Vorschau (tools/logo/, tools/og/): zeigen die Verweise in index.html
// und report.html auf Dateien, die im Build liegen? Vite schreibt die `/…`-Pfade aus public/ auf
// `./…` um — ein Tippfehler gäbe nur einen 404, keinen JS-Fehler, den smoke.spec.js bemerkte.
// Und passt public/og.png zu den Größen in den og-Tags?
import { test, expect } from "@playwright/test";

/** Alle Tags einer Sorte aus dem gebauten HTML (Vite schreibt sie vorhersehbar). */
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? [];
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

for (const doc of ["index.html", "report.html"]) {
  test(`${doc}: Favicons und Logo liegen im Build`, async ({ request, baseURL }) => {
    const html = await (await request.get(`/${doc}`)).text();
    const icons = tags(html, "link")
      .filter((t) => /\srel="(icon|apple-touch-icon)"/.test(t)).map((t) => attr(t, "href"));
    const logos = tags(html, "img")
      .filter((t) => /\sclass="(legend|brand)-logo"/.test(t)).map((t) => attr(t, "src"));
    expect(icons).toHaveLength(3);  // SVG, PNG-Ausweich, Apple-Touch
    expect(logos).toHaveLength(1);
    for (const href of [...icons, ...logos]) {
      const res = await request.get(new URL(href, `${baseURL}/${doc}`).href);
      expect(res.status(), href).toBe(200);
      expect(res.headers()["content-type"], href).toMatch(/^image\/(svg\+xml|png)\b/);
    }
  });
}

test("og:image: og.png liegt im Build und hat die Größe aus den og-Tags", async ({ request }) => {
  const html = await (await request.get("/index.html")).text();
  const og = Object.fromEntries(tags(html, "meta")
    .map((t) => [attr(t, "property"), attr(t, "content")]).filter(([k]) => k?.startsWith("og:")));
  // Crawler führen kein JS aus: absolute URL auf die kanonische Instanz, die Datei heißt lokal gleich.
  expect(og["og:image"].startsWith(og["og:url"]), og["og:image"]).toBe(true);
  const res = await request.get(`/${og["og:image"].slice(og["og:url"].length)}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toMatch(new RegExp(`^${og["og:image:type"]}\\b`));
  const png = await res.body();  // IHDR: Breite und Höhe ab Byte 16
  expect([png.readUInt32BE(16), png.readUInt32BE(20)])
    .toEqual([Number(og["og:image:width"]), Number(og["og:image:height"])]);
});

test("Legendenkopf: das Logo ist geladen und steht links vom Titel", async ({ page }) => {
  await page.goto("/index.html");
  const logo = page.locator(".legend-title .legend-logo");
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  const [box, heading] = await Promise.all([logo.boundingBox(), page.locator(".legend-heading").boundingBox()]);
  expect(box.x + box.width).toBeLessThanOrEqual(heading.x);
});
