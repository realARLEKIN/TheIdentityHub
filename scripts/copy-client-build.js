const fs = require("node:fs");
const path = require("node:path");

/**
 * Recopie le build du frontend là où le serveur le sert.
 *
 * app.ts sert `path.join(__dirname, "../public")`, soit server/public depuis server/dist.
 * C'est la même convention que le Dockerfile (qui copie client/dist vers ./public).
 */
const source = path.join(__dirname, "../client/dist");
const destination = path.join(__dirname, "../server/public");

if (!fs.existsSync(source)) {
  console.error(`Build du client introuvable : ${source}\nLancez d'abord "npm run build:client".`);
  process.exit(1);
}

fs.rmSync(destination, { recursive: true, force: true });
fs.cpSync(source, destination, { recursive: true });

console.log(`Frontend copié : ${path.relative(process.cwd(), source)} -> ${path.relative(process.cwd(), destination)}`);
