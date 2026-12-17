// Rend un gabarit HTML de ce dossier en PNG à 2x (net sur LinkedIn), à la taille de son <body>.
// Usage : node docs/marketing/linkedin/render.cjs <gabarit.html> [sortie.png]
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const [file, out] = process.argv.slice(2);
  if (!file) throw new Error("Usage: node render.cjs <template.html> [output.png]");
  const src = path.resolve(__dirname, file);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
  await page.goto("file://" + src);
  await page.evaluate(() => document.fonts.ready);
  const body = await page.locator("body").boundingBox();
  await page.setViewportSize({ width: Math.round(body.width), height: Math.round(body.height) });
  await page.screenshot({ path: out ?? src.replace(/\.html$/, ".png") });
  await browser.close();
})();
