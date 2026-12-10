const { execSync } = require("node:child_process");

/**
 * `npm run setup` : installe les dépendances puis crée / migre la base.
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
