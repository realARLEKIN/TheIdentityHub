const { execSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const ENV_FILE = path.join(ROOT, "server", ".env");

/**
 * `npm run setup` : prépare `server/.env` (clé maître comprise), installe les dépendances puis
 * crée / migre la base. Relançable sans risque : rien d'existant n'est écrasé.
 *
 * Derrière un proxy d'entreprise qui inspecte le HTTPS, npm et le téléchargement des moteurs
 * Prisma échouent avec « unable to get local issuer certificate » : Node n'a que sa propre liste
 * d'autorités, sans le CA interne que le service informatique a installé dans le magasin du
 * système. `--use-system-ca` (Node 22.15+) lui fait aussi lire ce magasin. La vérification TLS
 * reste entière : on n'ajoute que des autorités déjà approuvées par la machine.
 */
const env = { ...process.env };
if (process.allowedNodeEnvironmentFlags.has("--use-system-ca") && !/--use-system-ca/.test(env.NODE_OPTIONS ?? "")) {
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --use-system-ca`.trim();
}

/**
 * Crée `server/.env` depuis `.env.example` s'il n'existe pas, et y met une MASTER_KEY neuve si
 * elle est vide. Une clé déjà présente n'est jamais remplacée : elle chiffre les credentials
 * enregistrés, la changer les rendrait illisibles. La clé n'est jamais affichée.
 */
function ensureEnvFile() {
  const created = !fs.existsSync(ENV_FILE);
  let content = created ? fs.readFileSync(path.join(ROOT, ".env.example"), "utf8") : fs.readFileSync(ENV_FILE, "utf8");
  const keyLine = /^MASTER_KEY=[ \t]*(?:""|'')?[ \t]*$/m;
  const keyCreated = keyLine.test(content) || !/^MASTER_KEY=/m.test(content);
  if (keyCreated) {
    const line = `MASTER_KEY=${crypto.randomBytes(32).toString("hex")}`;
    content = keyLine.test(content) ? content.replace(keyLine, line) : `${content.replace(/\n?$/, "\n")}${line}\n`;
  }
  if (created || keyCreated) fs.writeFileSync(ENV_FILE, content, { mode: 0o600 });
  console.log(
    created
      ? "Created server/.env with a new encryption key (MASTER_KEY). Back up this file: without the key, saved credentials cannot be read."
      : keyCreated
        ? "Added a new encryption key (MASTER_KEY) to server/.env. Back up this file."
        : "server/.env already has an encryption key: kept as is."
  );
}

ensureEnvFile();

const steps = [
  "npm install",
  "npm --prefix server install",
  "npm --prefix client install",
  "npm --prefix server run prisma:generate",
  "npm --prefix server run prisma:migrate:deploy",
];

for (const step of steps) {
  try {
    execSync(step, { stdio: "inherit", env });
  } catch {
    console.error(
      `\nSetup failed at: ${step}\n` +
        "If the error above is \"unable to get local issuer certificate\" (or another certificate error),\n" +
        "a proxy is intercepting HTTPS: see \"Behind a corporate proxy\" in README.md."
    );
    process.exit(1);
  }
}
