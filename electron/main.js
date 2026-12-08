const path = require("node:path");
const { app, BrowserWindow, dialog, shell, Menu, nativeTheme, session } = require("electron");
const { resolveDataDir, assertWritable, loadOrCreateMasterKey, toSqliteUrl } = require("./paths");

let mainWindow = null;
let httpServer = null;

function fatal(title, error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  dialog.showErrorBox(title, detail);
  process.exit(1);
}

const dataDir = resolveDataDir(app.getAppPath());

// Vérifié dès le chargement, avant toute écriture d'Electron : posée dans un dossier
// en lecture seule (Program Files…), l'app doit le dire clairement plutôt que d'échouer
// plus tard sur une erreur SQLite obscure.
try {
  assertWritable(dataDir);
} catch (error) {
  fatal(
    "Dossier de données non inscriptible",
    new Error(
      `Impossible d'écrire dans :\n${dataDir}\n\n` +
        `L'application portable stocke sa base et ses fichiers à côté de l'exécutable. ` +
        `Déplacez l'exe dans un dossier inscriptible (Bureau, Documents, clé USB) — ` +
        `un emplacement comme "Program Files" exige des droits administrateur.\n\n` +
        `Cause : ${error.message}`
    )
  );
}

// Le cache/localStorage d'Electron atterrit dans %APPDATA% par défaut. On le rapatrie
// dans /data : la préférence de langue (stockée en localStorage) voyage ainsi avec
// l'exe, et l'app ne laisse aucune trace ailleurs sur la machine.
//
// À faire AVANT requestSingleInstanceLock() : le verrou écrit son lockfile dans le
// userData courant, et le poserait donc dans %APPDATA% si on inversait l'ordre.
app.setPath("userData", path.join(dataDir, "app-profile"));

/*
 * Plafond du cache HTTP de Chromium, en octets.
 *
 * Sans plafond, ce cache a atteint 199 Mo chez un utilisateur pour 2 Mo de données réelles
 * (base, clé, logos, préférences). Cause : Vite donne à chaque build un nom de fichier
 * horodaté par empreinte, si bien que chaque nouvelle version de l'exe se sert des URL
 * INÉDITES — Chromium les met en cache À CÔTÉ des précédentes, sans jamais rien évincer.
 * Une soixantaine de versions lancées = une soixantaine de copies du bundle.
 *
 * Le plafond seul ne suffirait pas à revenir en arrière : il borne, il ne vide pas. D'où
 * aussi le nettoyage au démarrage ci-dessous.
 */
const TAILLE_MAX_CACHE = 32 * 1024 * 1024;
app.commandLine.appendSwitch("disk-cache-size", String(TAILLE_MAX_CACHE));

// Une seule instance : deux processus sur le même fichier SQLite se marcheraient dessus.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const PORT_FIXE = 47823;

/**
 * Prépare l'environnement puis démarre le serveur Express embarqué.
 * Renvoie le port réellement attribué.
 */
async function startServer() {
  const uploadDir = path.join(dataDir, "uploads");
  const dbPath = path.join(dataDir, "app.db");

  // Ces variables DOIVENT être définies avant de charger le serveur : config/env.ts et
  // lib/prisma.ts les lisent au moment de l'import (et env.ts fait un process.exit si
  // la config est invalide).
  process.env.NODE_ENV = process.env.NODE_ENV ?? "production";
  process.env.DATABASE_URL = toSqliteUrl(dbPath);
  process.env.UPLOAD_DIR = uploadDir;
  process.env.MASTER_KEY = loadOrCreateMasterKey(dataDir);
  process.env.MIGRATIONS_DIR = path.join(__dirname, "../server/prisma/migrations");

  const { runMigrations } = require("../server/dist/lib/migrate");
  const applied = await runMigrations();
  if (applied.length > 0) {
    console.log(`Migrations appliquées : ${applied.join(", ")}`);
  }

  const { createApp } = require("../server/dist/app");
  const expressApp = createApp();

  /*
   * Port FIXE, et non port 0 (port libre aléatoire) : le localStorage est rattaché à
   * l'ORIGINE, port compris. Avec un port différent à chaque lancement, l'application
   * repartait d'un stockage vide — écran de bienvenue réaffiché, langue, thème, raccourcis
   * et favoris de la Toolbox perdus.
   *
   * Port peu courant (évite le serveur de dev sur 3000 et les ports usuels). S'il est déjà
   * pris, repli sur un port libre : l'application démarre quand même, au prix de ses
   * préférences pour cette session seulement.
   */
  const listen = (port) =>
    new Promise((resolve, reject) => {
      const server = expressApp.listen(port, "127.0.0.1", () => resolve(server));
      server.once("error", reject);
    });

  try {
    httpServer = await listen(PORT_FIXE);
  } catch (err) {
    if (err.code !== "EADDRINUSE") throw err;
    console.warn(`Port ${PORT_FIXE} occupé : repli sur un port libre (préférences d'interface non conservées).`);
    httpServer = await listen(0);
  }
  return httpServer.address().port;
}

/**
 * Crée la fenêtre et y affiche IMMÉDIATEMENT l'écran d'attente.
 *
 * L'app met quelques secondes à être servie (migrations, Prisma, puis chargement de
 * la SPA). Attendre `ready-to-show` laisserait l'utilisateur devant un écran vide sans
 * signe de vie : on montre donc la fenêtre tout de suite, et la SPA remplacera cette
 * page quand le serveur répondra.
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1024,
    minHeight: 700,
    // Titre porté par la fenêtre AVANT le chargement de la SPA (écran d'attente) ; celui de
    // client/index.html prend ensuite le relais. Les deux doivent concorder, sinon le nom
    // change sous les yeux de l'utilisateur pendant le démarrage.
    title: "Identity Hub by FALARYS",
    // Fond de fenêtre accordé au thème de l'OS : c'est la couleur peinte AVANT que la page
    // ne s'affiche. Laissée en blanc, elle produisait un flash blanc au lancement sur un
    // poste en thème sombre. On suit l'OS car le choix de l'utilisateur dans l'app vit dans
    // le localStorage du renderer, inaccessible ici (pas de preload, contextIsolation).
    // Reste donc un bref décalage si l'utilisateur force un thème contraire à celui de l'OS.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#252525" : "#ffffff",
    show: true,
    webPreferences: {
      // Le renderer n'affiche que notre SPA locale et n'a besoin d'aucune API Node.
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  /*
   * Liens externes : ouverts dans le navigateur du système, jamais dans la fenêtre app, et
   * UNIQUEMENT en http(s) ou mailto.
   *
   * `shell.openExternal` confie l'URL au système : un schéma comme `file:`, `ms-msdt:` ou tout
   * protocole applicatif enregistré sur le poste lancerait un programme local. Le contenu
   * affiché vient de procédures et de packages importés, qui ne sont pas des sources de
   * confiance — d'où une liste blanche de schémas plutôt qu'un simple filtrage de
   * `javascript:`.
   */
  const SCHEMAS_EXTERNES = new Set(["http:", "https:", "mailto:"]);
  const ouvrirDehors = (url) => {
    let cible;
    try {
      cible = new URL(url);
    } catch {
      return;
    }
    if (SCHEMAS_EXTERNES.has(cible.protocol)) shell.openExternal(url);
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    ouvrirDehors(url);
    return { action: "deny" };
  });

  // La fenêtre ne doit JAMAIS quitter l'application : un lien qui navigue ailleurs remplacerait
  // la SPA (et son origine) par une page tierce dans une fenêtre sans barre d'adresse.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin === new URL(mainWindow.webContents.getURL() || "http://127.0.0.1").origin) return;
    event.preventDefault();
    ouvrirDehors(url);
  });

  // Aucune permission navigateur n'est utile ici (caméra, micro, géolocalisation, notifications) :
  // tout refuser évite qu'un contenu importé en réclame.
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  return mainWindow.loadFile(path.join(__dirname, "loading.html"));
}

/**
 * Durée d'affichage minimale de l'écran d'attente, en millisecondes.
 *
 * Le démarrage ne prend plus que ~0,2 s (migrations + montage du serveur mesurés à 219 ms,
 * et la SPA se sert en quelques millisecondes depuis 127.0.0.1 depuis son découpage par
 * route). Sans ce plancher, l'écran apparaît et disparaît dans le même souffle : on ne
 * perçoit plus une page d'attente mais un clignotement, ce qui se remarque bien davantage
 * que l'attente elle-même. Le plancher ne RETARDE rien tant que le démarrage est plus long
 * que lui — sur une machine lente ou à la première migration, il ne coûte rien du tout.
 */
const DUREE_MIN_ECRAN_ATTENTE = 700;

const pause = (ms) => new Promise((resoudre) => setTimeout(resoudre, ms));

/**
 * Vide le cache HTTP au démarrage.
 *
 * Les ressources de l'application sont servies par le serveur embarqué, sur 127.0.0.1, où
 * elles reviennent en 1 à 4 ms (mesuré) : les garder sur disque n'apporte rien de perceptible
 * et coûtait ici jusqu'à 199 Mo. On repart donc d'un cache vide à chaque lancement — ce qui
 * assainit du même coup, dès la première ouverture, les dossiers déjà gonflés par les
 * versions précédentes.
 *
 * `clearCache()` et RIEN D'AUTRE : `clearStorageData()` emporterait le localStorage, donc la
 * langue et le thème choisis — précisément ce qu'on avait rapatrié dans /data pour qu'il
 * voyage avec l'exe.
 *
 * Jamais bloquant : un cache impossible à vider ne doit pas empêcher l'application d'ouvrir.
 */
async function viderCacheHttp() {
  try {
    const octetsAvant = await session.defaultSession.getCacheSize();
    await session.defaultSession.clearCache();
    if (octetsAvant > 0) {
      console.log(`Cache HTTP vidé : ${(octetsAvant / 1024 / 1024).toFixed(1)} Mo libérés`);
    }
  } catch (error) {
    console.warn("Cache HTTP non vidé :", error?.message ?? error);
  }
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  // Pas de barre de menu : l'app n'expose aucune action de menu propre.
  Menu.setApplicationMenu(null);

  try {
    // La fenêtre d'abord : l'utilisateur voit quelque chose pendant que le serveur monte.
    await createWindow();
    // Chronométré APRÈS le chargement de l'écran d'attente : c'est de là qu'il est visible.
    const afficheDepuis = Date.now();
    // Pendant que l'écran d'attente est affiché, et AVANT de charger la SPA : vider le cache
    // après son chargement reviendrait à jeter ce qu'on vient tout juste de mettre dedans.
    await viderCacheHttp();
    const port = await startServer();
    console.log(`Identity Hub prêt sur http://127.0.0.1:${port}`);
    await pause(DUREE_MIN_ECRAN_ATTENTE - (Date.now() - afficheDepuis));
    mainWindow.loadURL(`http://127.0.0.1:${port}`);
  } catch (error) {
    fatal("Démarrage impossible", error);
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && httpServer) {
      createWindow().then(() => mainWindow.loadURL(`http://127.0.0.1:${httpServer.address().port}`));
    }
  });
});

app.on("window-all-closed", () => {
  if (httpServer) httpServer.close();
  app.quit();
});
