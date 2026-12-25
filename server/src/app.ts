import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env";
import { clientsRouter } from "./routes/clients.route";
import { solutionsRouter } from "./routes/solutions.route";
import { environnementsRouter } from "./routes/environnements.route";
import { authMethodsRouter } from "./routes/authMethods.route";
import { appSettingsRouter } from "./routes/appSettings.route";
import { exportImportRouter } from "./routes/exportImport.route";
import { zonesRouter } from "./routes/zones.route";
import { systemesRouter } from "./routes/systemes.route";
import { connexionsRouter } from "./routes/connexions.route";
import { flowMatricesRouter } from "./routes/flowMatrices.route";
import { flowMatrixTemplatesRouter } from "./routes/flowMatrixTemplates.route";
import { apiCatalogRouter } from "./routes/apiCatalog.route";
import { dashboardRouter } from "./routes/dashboard.route";
import { dashboardWidgetRouter } from "./routes/dashboardWidget.route";
import { procedureRouter } from "./routes/procedure.route";
import { bulkScenarioRouter } from "./routes/bulkScenario.route";
import { homeRouter } from "./routes/home.route";
import { healthCheckRouter } from "./routes/healthCheck.route";
import { uploadsRouter } from "./routes/uploads.route";
import { assistantRouter } from "./routes/assistant.route";
import { visualizersRouter } from "./routes/visualizers.route";
import { kitsRouter } from "./routes/kits.route";
import { packsRouter } from "./routes/packs.route";
import { specificationsRouter } from "./routes/specifications.route";
import { comparatorRouter } from "./routes/comparator.route";
import { errorHandler } from "./middleware/errorHandler";
import { requestGuard } from "./middleware/requestGuard";
import { activityLog } from "./middleware/activityLog";
import { bootstrapApiCatalogSafe } from "./services/apiCatalog/bootstrap";

/**
 * Construit l'app Express sans l'écouter : l'appelant choisit le port.
 * Permet à l'hôte Electron de réserver un port libre et de connaître le port réel.
 */
/**
 * Empreintes `sha256-…` des scripts inline de `index.html`, pour la CSP.
 *
 * Calculées au démarrage à partir du fichier RÉELLEMENT servi : le script anti-flash du thème
 * doit rester autorisé, et une empreinte écrite en dur se périmerait à la première retouche
 * de `client/index.html` — la page s'afficherait alors en clair avant de basculer en sombre,
 * sans autre signe qu'une erreur en console.
 */
function empreintesScriptsInline(publicDir: string): string[] {
  const indexHtml = path.join(publicDir, "index.html");
  if (!fs.existsSync(indexHtml)) return [];
  const html = fs.readFileSync(indexHtml, "utf8");
  const empreintes: string[] = [];
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    empreintes.push(`'sha256-${crypto.createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  }
  return empreintes;
}

export function createApp() {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

  const publicDir = path.join(__dirname, "../public");

  // Amorçage du catalogue : référentiel des capabilities système (upsert idempotent) puis
  // migration idempotente des health checks historiques vers des requêtes `health.probe`.
  // Non bloquant volontairement — createApp() est synchrone (l'hôte Electron l'appelle
  // ainsi) et ces opérations de confort ne doivent jamais empêcher l'app de démarrer.
  bootstrapApiCatalogSafe();

  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          "default-src": ["'self'"],
          // Empreintes des scripts inline de `index.html` (thème anti-flash) plutôt que
          // `'unsafe-inline'`, qui rouvrirait la porte à tout script injecté.
          "script-src": ["'self'", ...empreintesScriptsInline(publicDir)],
          // Les styles en attribut (`style="…"`) sont omniprésents : React Flow positionne
          // ses nœuds ainsi, et le Branding injecte la couleur primaire. Aucun équivalent
          // par empreinte n'existe pour un attribut de style.
          "style-src": ["'self'", "'unsafe-inline'"],
          // `data:` pour les logos encodés et les icônes ; `blob:` pour les aperçus locaux.
          "img-src": ["'self'", "data:", "blob:"],
          "font-src": ["'self'", "data:"],
          // Tout appel sortant passe par le serveur : le navigateur n'a aucune raison de
          // joindre un tiers directement.
          "connect-src": ["'self'"],
          "worker-src": ["'self'", "blob:"],
          "object-src": ["'none'"],
          "frame-ancestors": ["'none'"],
          "base-uri": ["'self'"],
          "form-action": ["'self'"],
          // Jamais `upgrade-insecure-requests` : l'application est servie en http sur la
          // boucle locale, la directive la rendrait injoignable.
        },
      },
    })
  );
  // Avant toute route, fichiers statiques compris : Host, origine et jeton d'accès.
  app.use(requestGuard);
  app.use(morgan("dev"));
  // Les deux routes d'exécution transportent les fichiers fournis à l'appel (base64, plafonnés
  // à 50 Mo au total côté schéma) : limite élargie, comme pour une
  // spécification, qui porte les contrats d'interface de toutes les sources.
  const jsonLarge = express.json({ limit: "80mb" });
  const jsonStandard = express.json({ limit: "2mb" });
  app.use((req, res, next) =>
    req.path === "/api/api-catalog/run" || req.path === "/api/bulk-operations/run" || req.path.startsWith("/api/specifications") ? jsonLarge(req, res, next) : jsonStandard(req, res, next)
  );

  // Journal des activités de configuration (nourrit le contexte de l'assistant).
  app.use(activityLog);

  app.use("/api/clients", clientsRouter);
  app.use("/api/solutions", solutionsRouter);
  app.use("/api/environments", environnementsRouter);
  app.use("/api/auth-methods", authMethodsRouter);
  app.use("/api/settings", appSettingsRouter);
  app.use("/api", exportImportRouter);
  app.use("/api/zones", zonesRouter);
  app.use("/api/systems", systemesRouter);
  app.use("/api/connections", connexionsRouter);
  app.use("/api/flow-matrices", flowMatricesRouter);
  app.use("/api/flow-matrix-templates", flowMatrixTemplatesRouter);
  app.use("/api/api-catalog", apiCatalogRouter);
  app.use("/api/dashboards", dashboardRouter);
  app.use("/api/dashboard-widgets", dashboardWidgetRouter);
  app.use("/api/procedures", procedureRouter);
  app.use("/api/bulk-operations", bulkScenarioRouter);
  app.use("/api/home", homeRouter);
  app.use("/api", healthCheckRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/assistant", assistantRouter);
  app.use("/api/visualizers", visualizersRouter);
  app.use("/api/comparator", comparatorRouter);
  app.use("/api/kits", kitsRouter);
  app.use("/api/packs", packsRouter);
  app.use("/api/specifications", specificationsRouter);

  /*
   * Fichiers déposés (logos). Un SVG est un document : ouvert directement, son `<script>`
   * s'exécuterait dans l'ORIGINE de l'application. On ne se contente donc pas de filtrer les
   * extensions au dépôt :
   *  - `sandbox` (sans `allow-scripts`) neutralise tout script du fichier, SVG compris ;
   *  - `default-src 'none'` empêche le fichier d'aller chercher quoi que ce soit ;
   *  - `Content-Disposition: attachment` fait qu'un lien ouvert mène à un téléchargement, pas
   *    à un rendu dans l'origine — l'affichage en `<img>` dans l'application n'en souffre pas.
   */
  app.use(
    "/uploads",
    express.static(env.UPLOAD_DIR, {
      setHeaders: (res) => {
        res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        res.setHeader("Content-Disposition", "attachment");
        res.setHeader("X-Content-Type-Options", "nosniff");
      },
    })
  );

  // Une route d'API inconnue répond 404 en JSON, au lieu de tomber dans le repli SPA
  // ci-dessous qui renverrait `index.html` en 200 — trompeur pour un appelant d'API.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Unknown API route" });
  });

  app.use(express.static(publicDir));
  app.get("*", (req, res) => {
    const indexHtml = path.join(publicDir, "index.html");
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send("Frontend not built (public/index.html not found)");
    }
  });

  app.use(errorHandler);

  return app;
}
