/**
 * Conversion des anciennes clés JSON françaises (avant la migration `english_data_model`) vers
 * les noms anglais. Sert à la migration des données stockées et à l'import des anciens paquets.
 *
 * Chaque fonction ne renomme que les clés de la forme qu'elle connaît : les clés choisies par
 * l'utilisateur (mappings d'extraction, valeurs du comparateur, champs de credentials) ne
 * passent jamais par ici. Une valeur déjà en anglais est rendue telle quelle.
 */

type Obj = Record<string, unknown>;
const estObjet = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Renomme les clés `ancien → nouveau` d'un objet, sans écraser une clé anglaise déjà présente. */
function renommer(v: unknown, noms: Record<string, string>): unknown {
  if (!estObjet(v)) return v;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v)) {
    const cible = noms[k];
    if (cible && !(cible in v)) out[cible] = x;
    else if (!cible) out[k] = x;
  }
  return out;
}

const liste = (v: unknown, f: (x: unknown) => unknown) => (Array.isArray(v) ? v.map(f) : v);
function champ(o: unknown, nom: string, f: (x: unknown) => unknown): unknown {
  return estObjet(o) && nom in o ? { ...o, [nom]: f(o[nom]) } : o;
}

const enTetesAuth = (h: unknown) => liste(h, (x) => renommer(x, { nom: "name" }));

/** Définition d'une méthode d'authentification : `champs[].cle`, et `nom` des en-têtes (jeton, injection). */
export function authDefinition(v: unknown): unknown {
  const o = champ(renommer(v, { champs: "fields" }), "fields", (f) => liste(f, (c) => renommer(c, { cle: "key" })));
  return champ(champ(o, "token_request", (t) => champ(t, "headers", enTetesAuth)), "injection", (i) => champ(i, "headers", enTetesAuth));
}

/** En-têtes d'une requête : `[{ nom, valueTemplate }]`. */
export const headers = (v: unknown) => liste(v, (h) => renommer(h, { nom: "name" }));
/** Paramètres de query d'une requête : `[{ cle, valueTemplate }]`. */
export const queryParams = (v: unknown) => liste(v, (q) => renommer(q, { cle: "key" }));
/** Paramètres d'entrée d'une requête : `[{ cle, defaut }]`. */
export const params = (v: unknown) => liste(v, (p) => renommer(p, { cle: "key", defaut: "defaultValue" }));
/** Contrat d'une capability : `fields[].cle`. */
export const contract = (v: unknown) => champ(v, "fields", (f) => liste(f, (c) => renommer(c, { cle: "key" })));
/** Correspondances de valeurs d'un widget : `entries[].couleur`. */
export const valueMappings = (v: unknown) =>
  liste(v, (m) => champ(m, "entries", (e) => liste(e, (x) => renommer(x, { couleur: "color" }))));
/** Étapes d'un scénario d'opération en masse : `[{ nom }]`. */
export const bulkSteps = (v: unknown) => liste(v, (s) => renommer(s, { nom: "name" }));

/** Contenu d'un modèle de matrice de flux. */
export function templateContent(v: unknown): unknown {
  let o = renommer(v, { systemes: "systems", connexions: "connections" });
  o = champ(o, "zones", (z) => liste(z, (x) => renommer(x, { nom: "name", couleur: "color" })));
  o = champ(o, "systems", (s) => liste(s, (x) => renommer(x, { nom: "name", domaine: "domain" })));
  return champ(o, "connections", (c) => liste(c, (x) => renommer(x, { protocole: "protocol" })));
}

const EFFETS: Record<string, string> = { supprime: "deleted", detache: "detached", casse: "broken" };

function resultat(r: unknown): unknown {
  let o = renommer(r, {
    statut: "status",
    nom: "name",
    lien: "link",
    erreur: "error",
    decouverte: "discovery",
    dependances: "dependencies",
  });
  if (estObjet(o) && o.status === "erreur") o = { ...o, status: "error" };
  o = champ(o, "discovery", (d) => {
    const x = renommer(d, {
      implementeurId: "implementerId",
      implementeurType: "implementerType",
      implementeurNom: "implementerName",
      environnement: "environment",
      nouveaux: "newFields",
      absents: "missingFields",
      ajoutes: "addedFields",
    });
    return champ(x, "newFields", (n) => liste(n, (c) => renommer(c, { cle: "key" })));
  });
  return champ(o, "dependencies", (ds) =>
    liste(ds, (d) => {
      const x = renommer(d, { effet: "effect", noms: "names" });
      return estObjet(x) && typeof x.effect === "string" && EFFETS[x.effect] ? { ...x, effect: EFFETS[x.effect] } : x;
    })
  );
}

/** État des blocs d'actions d'un message de l'assistant : `{ [bloc]: { appliqueLe, resultats } }`. */
export function actionsState(v: unknown): unknown {
  if (!estObjet(v)) return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, b]) => [
      k,
      champ(renommer(b, { appliqueLe: "appliedAt", resultats: "results" }), "results", (rs) => liste(rs, resultat)),
    ])
  );
}

const chaque = (o: unknown, nom: string, f: (x: unknown) => unknown) => champ(o, nom, (l) => liste(l, f));
const NOM = { nom: "name", ordre: "position" };

/**
 * Package d'export antérieur à la version 17 (clés françaises) remis aux noms anglais avant
 * validation. Les paquets du marché enveloppent un package : ils passent aussi par ici.
 */
export function upgradeLegacyPackage(v: unknown): unknown {
  if (!estObjet(v) || typeof v.formatVersion !== "number" || v.formatVersion >= 17) return v;
  let p = renommer(v, { environnements: "environments" });
  p = chaque(p, "authMethods", (a) => champ(renommer(a, NOM), "definition", authDefinition));
  p = chaque(p, "solutions", (s) => renommer(s, NOM));
  p = chaque(p, "clients", (c) => renommer(c, { ...NOM, actif: "active" }));
  p = chaque(p, "environments", (e) => renommer(e, { nomTenant: "tenantName", actif: "active" }));
  p = chaque(p, "apiCapabilities", (c) => champ(renommer(c, { cle: "key" }), "contract", contract));
  p = chaque(p, "apiRequestFolders", (f) => renommer(f, NOM));
  p = chaque(p, "apiRequests", (r) => {
    let x = renommer(r, NOM);
    x = champ(x, "headers", headers);
    x = champ(x, "queryParams", queryParams);
    return champ(x, "params", params);
  });
  p = chaque(p, "apiSequences", (s) => renommer(s, NOM));
  p = chaque(p, "dashboards", (d) =>
    chaque(renommer(d, NOM), "widgets", (w) => champ(renommer(w, { titre: "title" }), "valueMappings", valueMappings))
  );
  p = chaque(p, "procedures", (x) => renommer(x, { ...NOM, contenu: "content" }));
  p = chaque(p, "flowMatrixTemplates", (t) => champ(renommer(t, { ...NOM, contenu: "content" }), "content", templateContent));
  return chaque(p, "bulkScenarios", (b) => champ(renommer(b, NOM), "steps", bulkSteps));
}
