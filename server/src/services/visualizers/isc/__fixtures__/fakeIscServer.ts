import http from "node:http";
import { ACME } from "./acme";

/**
 * Faux tenant ISC pour le développement : sert la fixture ACME sur http://127.0.0.1:4010
 * (`npm run dev:fake-isc`). Créer une Solution dont l'URL d'API est cette adresse, avec une
 * méthode d'authentification token_request sur /oauth/token (n'importe quels identifiants).
 */
const raw = (rows: Record<string, unknown>[]) => rows.map((r) => (r.raw as object) ?? r);
const sources = raw(ACME.sources);
http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (u.pathname === "/oauth/token") return send(200, { access_token: "tok", expires_in: 600 });
  const page = (all: unknown[]) => { const off = +(u.searchParams.get("offset") || 0), lim = +(u.searchParams.get("limit") || 1000); return send(200, all.slice(off, off + lim)); };
  if (u.pathname === "/v3/sources") return page(sources);
  if (u.pathname === "/v3/identity-profiles") return page(raw(ACME.identityProfiles));
  if (u.pathname === "/v2024/identity-attributes") return send(200, raw(ACME.identityAttributes));
  if (u.pathname === "/v3/transforms") return page(raw(ACME.transforms));
  if (u.pathname === "/beta/connector-rules") return send(200, []);
  let m;
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/schemas$/))) return send(200, raw(ACME.schemasBySource[m[1]] ?? []));
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/provisioning-policies$/))) return send(200, raw(ACME.provisioningPoliciesBySource[m[1]] ?? []));
  if ((m = u.pathname.match(/^\/beta\/sources\/([^/]+)\/attribute-sync-config$/))) {
    const c = ACME.attributeSyncBySource[m[1]];
    return send(200, { source: { id: m[1], name: m[1], type: "SOURCE" }, attributes: c?.attributes ?? [] });
  }
  send(404, { error: u.pathname });
}).listen(Number(process.env.FAKE_ISC_PORT ?? 4010), () => console.log("fake ISC (ACME fixture) on 4010"));
