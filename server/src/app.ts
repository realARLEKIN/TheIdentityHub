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
import { homeRouter } from "./routes/home.route";
import { healthCheckRouter } from "./routes/healthCheck.route";
import { uploadsRouter } from "./routes/uploads.route";
import { errorHandler } from "./middleware/errorHandler";
import { requestGuard } from "./middleware/requestGuard";
import { bootstrapApiCatalogSafe } from "./services/apiCatalog/bootstrap";

/**
 * Construit l'app Express sans l'écouter : l'appelant choisit le port.
 * Permet à l'hôte Electron de réserver un port libre et de connaître le port réel.
 */
export function createApp() {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

  // Amorçage du catalogue : référentiel des capabilities système (upsert idempotent) puis
  // migration idempotente des health checks historiques vers des requêtes `health.probe`.
  // Non bloquant volontairement — createApp() est synchrone (l'hôte Electron l'appelle
  // ainsi) et ces opérations de confort ne doivent jamais empêcher l'app de démarrer.
  bootstrapApiCatalogSafe();

  const app = express();

  // CSP désactivée : SPA locale mono-utilisateur, pas d'exposition publique
  app.use(helmet({ contentSecurityPolicy: false }));
  // Avant toute route, fichiers statiques compris : Host, origine et jeton d'accès.
  app.use(requestGuard);
  app.use(morgan("dev"));
  app.use(express.json({ limit: "2mb" }));

  app.use("/api/clients", clientsRouter);
  app.use("/api/solutions", solutionsRouter);
  app.use("/api/environnements", environnementsRouter);
  app.use("/api/auth-methods", authMethodsRouter);
  app.use("/api/settings", appSettingsRouter);
  app.use("/api", exportImportRouter);
  app.use("/api/zones", zonesRouter);
  app.use("/api/systemes", systemesRouter);
  app.use("/api/connexions", connexionsRouter);
  app.use("/api/flow-matrices", flowMatricesRouter);
  app.use("/api/flow-matrix-templates", flowMatrixTemplatesRouter);
  app.use("/api/api-catalog", apiCatalogRouter);
  app.use("/api/dashboards", dashboardRouter);
  app.use("/api/dashboard-widgets", dashboardWidgetRouter);
  app.use("/api/procedures", procedureRouter);
  app.use("/api/home", homeRouter);
  app.use("/api", healthCheckRouter);
  app.use("/api/uploads", uploadsRouter);

  app.use("/uploads", express.static(env.UPLOAD_DIR));

  // Une route d'API inconnue répond 404 en JSON, au lieu de tomber dans le repli SPA
  // ci-dessous qui renverrait `index.html` en 200 — trompeur pour un appelant d'API.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Route d'API inconnue" });
  });

  const publicDir = path.join(__dirname, "../public");
  app.use(express.static(publicDir));
  app.get("*", (req, res) => {
    const indexHtml = path.join(publicDir, "index.html");
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send("Frontend non construit (public/index.html introuvable)");
    }
  });

  app.use(errorHandler);

  return app;
}
