import http from "node:http";
import { ACME as ACME_FIXTURE } from "./acme";
import { bigTenant } from "./big";

/**
 * Faux tenant ISC pour le développement : sert la fixture ACME sur http://127.0.0.1:4010
 * (`npm run dev:fake-isc`). Créer une Solution dont l'URL d'API est cette adresse, avec une
 * méthode d'authentification token_request sur /oauth/token (n'importe quels identifiants).
 * `FAKE_ISC_TENANT=big` sert un tenant synthétique de grande taille (80 sources, 400 transforms).
 */
const ACME = process.env.FAKE_ISC_TENANT === "big" ? bigTenant() : ACME_FIXTURE;
const LEGACY: Record<string, string> = {
  sources: "/v3/sources",
  "identity-profiles": "/v3/identity-profiles",
  "identity-attributes": "/v2024/identity-attributes",
  transforms: "/v3/transforms",
  "connector-rules": "/beta/connector-rules",
  "sp-config": "/beta/sp-config",
  search: "/v3/search",
  accounts: "/v3/accounts",
  workflows: "/beta/workflows",
};
function legacyPath(p: string): string {
  const m = p.match(/^\/([a-z-]+)\/v1(\/.*)?$/);
  if (!m || !LEGACY[m[1]]) return p;
  const rest = m[2] ?? "";
  if (m[1] === "sources" && rest.endsWith("/attribute-sync-config")) return `/beta/sources${rest}`;
  return `${LEGACY[m[1]]}${rest}`;
}
const raw = (rows: Record<string, unknown>[]) => rows.map((r) => (r.raw as object) ?? r);
const sources = raw(ACME.sources);
let polls = 0;
http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  // Chemins de l'« Identity Security API » (`/sources/v1`, `/sp-config/v1/export`…) ramenés aux
  // anciens (`/v3/sources`, `/beta/sp-config/export`…) : le faux tenant sert les deux.
  u.pathname = legacyPath(u.pathname);
  const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (u.pathname === "/oauth/token") return send(200, { access_token: "tok", expires_in: 600 });
  const page = (all: unknown[]) => { const off = +(u.searchParams.get("offset") || 0), lim = +(u.searchParams.get("limit") || 1000); return send(200, all.slice(off, off + lim)); };
  if (u.pathname === "/v3/sources") return page(sources);
  if (u.pathname === "/v3/identity-profiles") return page(raw(ACME.identityProfiles));
  if (u.pathname === "/v2024/identity-attributes") return send(200, raw(ACME.identityAttributes));
  if (u.pathname === "/v3/transforms") return page(raw(ACME.transforms));
  if (u.pathname === "/beta/connector-rules") return send(200, []);
  // Export SP-Config : « en cours » au premier suivi, « terminé » ensuite.
  if (u.pathname === "/beta/sp-config/export" && req.method === "POST") {
    polls = 0;
    return send(202, { jobId: "job-1", status: "NOT_STARTED", type: "EXPORT" });
  }
  if (u.pathname === "/beta/sp-config/export/job-1") return send(200, { jobId: "job-1", status: polls++ === 0 ? "IN_PROGRESS" : "COMPLETE" });
  if (u.pathname === "/beta/sp-config/export/job-1/download") {
    return send(200, {
      version: 1,
      objects: (ACME.rules ?? []).map((r) => ({ version: 1, self: { type: "RULE", name: r.name }, object: { name: r.name, type: r.type, sourceCode: { version: "1.0", script: r.script } } })),
    });
  }
  let m;
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/schemas$/))) return send(200, raw(ACME.schemasBySource[m[1]] ?? []));
  if ((m = u.pathname.match(/^\/v3\/sources\/([^/]+)\/provisioning-policies$/))) return send(200, raw(ACME.provisioningPoliciesBySource[m[1]] ?? []));
  if ((m = u.pathname.match(/^\/beta\/sources\/([^/]+)\/attribute-sync-config$/))) {
    const c = ACME.attributeSyncBySource[m[1]];
    return send(200, { source: { id: m[1], name: m[1], type: "SOURCE" }, attributes: c?.attributes ?? [] });
  }
  send(404, { error: u.pathname });
}).listen(Number(process.env.FAKE_ISC_PORT ?? 4010), () => console.log("fake ISC (ACME fixture) on 4010"));
