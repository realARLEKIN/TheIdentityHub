const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/**
 * Racine "portable" : le dossier qui contient l'exécutable.
 *
 * La cible `portable` d'electron-builder décompresse l'app dans un dossier temporaire
 * à chaque lancement : `__dirname` et `process.execPath` pointent donc vers le temp,
 * et non vers l'endroit où l'utilisateur a rangé l'exe. `PORTABLE_EXECUTABLE_DIR` est
 * la seule variable qui donne le vrai dossier de l'exe — c'est ce qui rend les données
 * persistantes d'un lancement à l'autre.
 */
function resolvePortableRoot(appPath) {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  // Mode développement (`npm run electron:dev`) : on reste dans le dépôt.
  return appPath;
}

function resolveDataDir(appPath) {
  return path.join(resolvePortableRoot(appPath), "data");
}

/**
 * Vérifie que le dossier de données est réellement inscriptible.
 * C'est le point de rupture d'une app portable : posée dans "Program Files" ou sur un
 * support en lecture seule, l'écriture échoue et il vaut mieux le dire clairement que
 * de planter plus tard sur une erreur SQLite obscure.
 */
function assertWritable(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const probe = path.join(dataDir, `.write-test-${process.pid}`);
  fs.writeFileSync(probe, "ok");
  fs.unlinkSync(probe);
}

/**
 * Charge la clé de chiffrement, ou en génère une au premier lancement.
 * Elle protège les credentials en base : si ce fichier est perdu, les credentials
 * déjà stockés deviennent illisibles. Il vit donc à côté de la base, dans /data.
 */
function loadOrCreateMasterKey(dataDir) {
  const keyPath = path.join(dataDir, "master.key");

  if (fs.existsSync(keyPath)) {
    const existing = fs.readFileSync(keyPath, "utf8").trim();
    if (!/^[0-9a-fA-F]{64}$/.test(existing)) {
      throw new Error(
        `Le fichier de clé est corrompu : ${keyPath}\n` +
          `Attendu : 64 caractères hexadécimaux. Supprimez le fichier pour en régénérer un ` +
          `(les credentials déjà enregistrés deviendront alors illisibles).`
      );
    }
    return existing;
  }

  const generated = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(keyPath, generated, { encoding: "utf8", mode: 0o600 });
  return generated;
}

/**
 * Prisma attend une URL `file:`. Sous Windows, les antislashes sont interprétés comme
 * des échappements : on normalise en slashes avant.
 */
function toSqliteUrl(dbPath) {
  return `file:${dbPath.split(path.sep).join("/")}`;
}

module.exports = { resolvePortableRoot, resolveDataDir, assertWritable, loadOrCreateMasterKey, toSqliteUrl };
