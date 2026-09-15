import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { fetchWithTimeout, ProxyTimeoutError } from "../services/httpClient";
import { buildAuthHeaders } from "../services/proxyAuth.service";
import { loadEnvironnementExecutionContext } from "../services/apiCatalog/executor.service";
import { env } from "../config/env";

export const proxyRouter = Router();

const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

proxyRouter.all(
  "/:environnementId/*",
  asyncHandler(async (req, res) => {
    // Résolution de l'environnement, des credentials et de l'URL API : logique commune
    // au proxy, au health check et au runner du catalogue (contrôles et messages inchangés).
    const { environnementId, authDefinition, credentials, resolvedApiUrl } =
      await loadEnvironnementExecutionContext(req.params.environnementId);

    const authHeaders = await buildAuthHeaders(
      environnementId,
      authDefinition,
      credentials,
      resolvedApiUrl,
      env.PROXY_TIMEOUT_MS
    );

    const wildcard = (req.params as Record<string, string>)[0] ?? "";
    const queryIndex = req.originalUrl.indexOf("?");
    const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
    const targetUrl = `${resolvedApiUrl.replace(/\/+$/, "")}/${wildcard.replace(/^\/+/, "")}${queryString}`;

    const forwardHeaders: Record<string, string> = {};
    if (req.headers["accept"]) forwardHeaders["accept"] = String(req.headers["accept"]);

    const hasBody = BODY_METHODS.has(req.method) && req.body && Object.keys(req.body).length > 0;
    if (hasBody) forwardHeaders["content-type"] = "application/json";

    Object.assign(forwardHeaders, authHeaders);

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchWithTimeout(
        targetUrl,
        {
          method: req.method,
          headers: forwardHeaders,
          body: hasBody ? JSON.stringify(req.body) : undefined,
        },
        env.PROXY_TIMEOUT_MS
      );
    } catch (err) {
      if (err instanceof ProxyTimeoutError) {
        return res.status(504).json({ error: "Timeout lors de l'appel à l'API cible" });
      }
      return res.status(502).json({ error: `Erreur réseau lors de l'appel à l'API cible : ${(err as Error).message}` });
    }

    const contentType = upstreamResponse.headers.get("content-type");
    if (contentType) res.setHeader("content-type", contentType);
    const bodyText = await upstreamResponse.text();
    res.status(upstreamResponse.status).send(bodyText);
  })
);
