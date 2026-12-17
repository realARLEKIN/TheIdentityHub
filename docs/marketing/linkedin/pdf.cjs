// Assemble les PNG rendus d'un dossier (ordre alphabétique) en un seul PDF, une diapositive par page :
// c'est le format qu'attend LinkedIn pour un carrousel (« document »).
// Usage : node docs/marketing/linkedin/pdf.cjs <dossier> [sortie.pdf]
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const [dir, out] = process.argv.slice(2);
  if (!dir) throw new Error("Usage: node pdf.cjs <folder> [output.pdf]");
  const folder = path.resolve(__dirname, dir);
  const pngs = fs.readdirSync(folder).filter((f) => f.endsWith(".png")).sort();
  if (!pngs.length) throw new Error("No PNG in " + folder + ": render the slides first");
  // Les PNG sont à 2x : chaque page fait 1080 x 1350 px CSS, l'image garde sa pleine définition.
  const html = `<!DOCTYPE html><html><head><style>
    @page { size: 1080px 1350px; margin: 0 }
    html, body { margin: 0 }
    img { display: block; width: 1080px; height: 1350px; break-after: page }
  </style></head><body>${pngs.map((f) => `<img src="${f}">`).join("")}</body></html>`;
  const tmp = path.join(folder, ".pdf-pages.html");
  fs.writeFileSync(tmp, html);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto("file://" + tmp, { waitUntil: "load" });
    const target = out ? path.resolve(out) : path.join(folder, path.basename(folder) + ".pdf");
    await page.pdf({ path: target, width: "1080px", height: "1350px", printBackground: true, preferCSSPageSize: true });
    console.log(target + " (" + pngs.length + " pages)");
  } finally {
    await browser.close();
    fs.rmSync(tmp);
  }
})();
