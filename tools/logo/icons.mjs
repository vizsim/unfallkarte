// icons.mjs — die PNG-Icons aus den SVGs von tools/logo/logo.py rendern, im Chromium von
// Playwright (wie `npm run test:web`, kein rsvg-convert nötig):
//   public/favicon-32.png         Ausweich-Favicon für Browser ohne SVG-Favicon (transparent)
//   public/apple-touch-icon.png   180 × 180 auf Weiß (iOS-Startbildschirm, rundet selbst ab)
//
//   node tools/logo/icons.mjs            (oder beides zusammen: npm run logo)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const PUBLIC = fileURLToPath(new URL("../../public/", import.meta.url));
const ICONS = [
  { from: "favicon.svg", to: "favicon-32.png", size: 32, background: null },
  { from: "logo-light.svg", to: "apple-touch-icon.png", size: 180, background: "#ffffff" },
];

const browser = await chromium.launch();
try {
  // Hell erzwingen: favicon.svg schaltet per prefers-color-scheme um, das PNG bleibt hell.
  const page = await browser.newPage({ deviceScaleFactor: 1, colorScheme: "light" });
  for (const { from, to, size, background } of ICONS) {
    const svg = readFileSync(join(PUBLIC, from)).toString("base64");
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<!DOCTYPE html><style>html,body{margin:0;background:${background ?? "transparent"}}
      img{display:block}</style><img src="data:image/svg+xml;base64,${svg}" width="${size}" height="${size}">`);
    await page.locator("img").evaluate((img) => img.decode());
    const png = await page.screenshot({ omitBackground: !background });
    writeFileSync(join(PUBLIC, to), png);
    console.log(`public/${to}: ${size} × ${size}, ${png.length.toLocaleString("de-DE")} Bytes`);
  }
} finally {
  await browser.close();
}
