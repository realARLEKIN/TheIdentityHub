const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

/**
 * Fabrique l'exécutable portable Windows, de bout en bout.
 *
 * Regroupe ici ce qu'il fallait sinon enchaîner à la main : vérifier qu'aucune instance ne
 * tient le fichier, lancer la chaîne de build (client → copie dans le serveur → serveur →
 * electron-builder), puis annoncer le fichier produit et sa taille.
 *
 *   npm run build:exe            construit
 *   npm run build:exe -- --smoke construit puis VÉRIFIE que l'exe démarre et répond
 *
 * Le double-clic sur `build-exe.cmd`, à la racine, fait la même chose avec le contrôle de
 * démarrage activé.
 */

const racine = path.join(__dirname, "..");
const dossierRelease = path.join(racine, "release");

/** Le port que l'hôte Electron réserve — lu à la source pour ne pas diverger de lui. */
function portDeLApplication() {
  const defaut = 47823;
  try {
    const source = fs.readFileSync(path.join(racine, "electron/main.js"), "utf8");
    const trouve = source.match(/const PORT_FIXE = (\d+);/);
    return trouve ? Number(trouve[1]) : defaut;
  } catch {
    return defaut;
  }
}

/** Nom du fichier produit, tel que la configuration `build` d'electron-builder le nomme. */
function cheminDeLExe() {
  const pkg = JSON.parse(fs.readFileSync(path.join(racine, "package.json"), "utf8"));
  const modele = pkg.build?.portable?.artifactName ?? "${productName}-${version}.exe";
  const nom = modele
    .replace(/\$\{version\}/g, pkg.version)
    .replace(/\$\{productName\}/g, pkg.build?.productName ?? pkg.name);
  return path.join(dossierRelease, nom);
}

/**
 * Un exe en cours d'exécution est VERROUILLÉ par Windows : electron-builder échouerait au
 * moment d'écrire, après plusieurs minutes de build. On le dit tout de suite.
 */
function refuserSiVerrouille(exe) {
  if (!fs.existsSync(exe)) return;
  try {
    fs.closeSync(fs.openSync(exe, "r+"));
  } catch (e) {
    if (e.code === "EBUSY" || e.code === "EPERM") {
      console.error(
        `\n✗ ${path.basename(exe)} est verrouillé : l'application est probablement ouverte.\n` +
          `  Fermez-la, puis relancez.\n`
      );
      process.exit(1);
    }
  }
}

function formaterTaille(octets) {
  return `${(octets / 1024 / 1024).toFixed(1)} Mo`;
}

function formaterDuree(ms) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** Interroge l'application tant qu'elle ne répond pas, dans la limite du délai imparti. */
function attendreReponse(port, delaiMs) {
  const echeance = Date.now() + delaiMs;
  return new Promise((resolve) => {
    const essayer = () => {
      const requete = http.get(
        { host: "127.0.0.1", port, path: "/", headers: { Host: `localhost:${port}` }, timeout: 2000 },
        (reponse) => {
          reponse.resume();
          resolve(reponse.statusCode === 200);
        }
      );
      const reessayer = () => {
        requete.destroy();
        if (Date.now() > echeance) resolve(false);
        else setTimeout(essayer, 1000);
      };
      requete.on("error", reessayer);
      requete.on("timeout", reessayer);
    };
    essayer();
  });
}

/** Quelque chose écoute-t-il déjà sur ce port ? Une seule tentative, courte. */
function portOccupe(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
  });
}

/**
 * Le contrôle de démarrage est IMPOSSIBLE si une instance d'Identity Hub tourne déjà.
 *
 * Elle tient le port fixe, et la version portable s'extrait dans un dossier temporaire commun à
 * toutes ses copies : le nouvel exe ne peut alors pas démarrer, mais la page servie par
 * l'instance déjà ouverte faisait conclure au succès. Le contrôle passait AU VERT sans avoir
 * rien vérifié (constaté le 2026-10-07, une copie lancée depuis le Bureau tenait le port).
 * Mieux vaut refuser clairement qu'affirmer un démarrage qui n'a pas eu lieu.
 */
async function refuserSiInstanceOuverte(port) {
  if (!(await portOccupe(port))) return;
  console.error(
    `✗ Contrôle de démarrage impossible : une instance d'Identity Hub tourne déjà (port ${port}).\n` +
      "  Fermez-la puis relancez — sinon le contrôle verrait CETTE instance, pas le nouvel exe.\n" +
      "  Pour construire sans contrôle de démarrage, relancez sans --smoke."
  );
  process.exit(1);
}

/**
 * Contrôle de démarrage : lance l'exe produit, attend qu'il serve la page, puis le referme.
 *
 * Construire un exe qui ne démarre pas est le seul échec que le build lui-même ne voit pas —
 * les migrations, par exemple, ne tournent qu'au premier lancement. Le dossier `data/` créé
 * ici vit à côté de l'exe, dans `release/`, et ne touche donc pas aux données de travail.
 */
async function controlerDemarrage(exe, port) {
  console.log(`\n→ Contrôle de démarrage (port ${port})…`);
  // Revérifié ici : une instance a pu être ouverte pendant la minute de construction.
  await refuserSiInstanceOuverte(port);
  const processus = spawn(exe, [], { detached: true, stdio: "ignore" });
  processus.unref();

  const repond = await attendreReponse(port, 60000);
  spawnSync("taskkill", ["/PID", String(processus.pid), "/F", "/T"], { stdio: "ignore" });

  if (!repond) {
    console.error("✗ L'application n'a pas répondu dans les 60 s — l'exe produit ne démarre pas.");
    process.exit(1);
  }
  console.log("✓ L'application démarre et sert sa page.");
}

async function main() {
  const smoke = process.argv.includes("--smoke");
  const exe = cheminDeLExe();

  if (process.platform !== "win32") {
    console.error("✗ Cible Windows uniquement (electron-builder --win portable).");
    process.exit(1);
  }

  refuserSiVerrouille(exe);
  // Avant la construction : inutile de faire attendre une minute pour annoncer ensuite que le
  // contrôle ne pouvait pas avoir lieu.
  if (smoke) await refuserSiInstanceOuverte(portDeLApplication());

  /*
   * Client Prisma régénéré à CHAQUE construction, depuis le schéma courant.
   *
   * Le client généré vit dans `server/node_modules/.prisma`, que git ne suit pas, et c'est LUI
   * que l'exe embarque. Après un `git pull` qui modifie le schéma (une colonne ajoutée sur une
   * autre machine), il est donc périmé : la compilation échoue sur des champs « inconnus » — et
   * si elle passait, l'exe partirait avec un client qui ignore la nouvelle colonne et
   * échouerait à l'exécution. Régénérer coûte quelques secondes ; l'oublier, un exe cassé.
   */
  console.log("→ Client Prisma régénéré depuis le schéma courant…\n");
  const genere = spawnSync("npm run prisma:generate", { cwd: path.join(racine, "server"), stdio: "inherit", shell: true });
  if (genere.status !== 0) {
    console.error("\n✗ La génération du client Prisma a échoué (voir la sortie ci-dessus).");
    process.exit(genere.status ?? 1);
  }

  console.log("\n→ Construction (client, serveur, puis empaquetage)…\n");
  const debut = Date.now();
  /*
   * Passé en UNE commande littérale, sans tableau d'arguments.
   *
   * Sous Windows, `npm` est un script `.cmd` : Node refuse de le lancer sans shell (EINVAL
   * depuis les correctifs de sécurité), et lui passer des arguments AVEC un shell déclenche
   * un avertissement de dépréciation — les arguments y sont concaténés sans échappement.
   * Une commande fixe, sans rien d'interpolé, échappe aux deux.
   */
  const build = spawnSync("npm run dist", { cwd: racine, stdio: "inherit", shell: true });

  if (build.status !== 0) {
    console.error("\n✗ La construction a échoué (voir la sortie ci-dessus).");
    process.exit(build.status ?? 1);
  }
  if (!fs.existsSync(exe)) {
    console.error(`\n✗ Construction terminée, mais ${path.basename(exe)} est introuvable.`);
    process.exit(1);
  }

  const taille = fs.statSync(exe).size;
  console.log(`\n✓ ${path.basename(exe)} — ${formaterTaille(taille)} — ${formaterDuree(Date.now() - debut)}`);
  console.log(`  ${exe}`);

  if (smoke) await controlerDemarrage(exe, portDeLApplication());

  console.log(
    "\nÀ la première exécution, l'application crée son dossier `data/` à côté de l'exe.\n" +
      "Copiez l'exe seul : il se suffit à lui-même.\n"
  );
}

main();
