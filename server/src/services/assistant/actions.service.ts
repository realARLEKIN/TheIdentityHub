import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { authDefinitionSchema } from "../../schemas/authDefinition.schema";
import { ACTION_TYPES, ACTION_TYPE_KEYS, typeAction, type TypeAction } from "./actions.registry";
import { impactModification, type ImpactItem } from "./impact.service";
import { planSuppression, resumeDependances, type Dependance } from "./deletion.service";
import { reglagesAssistant } from "./assistantSettings.service";
import { lancerDecouverte, resoudreDecouverte, resumeDecouverte, discoverDataSchema, type ResultatDecouverte } from "./discovery.service";

/**
 * Actions proposées par l'assistant : « proposer → appliquer ».
 *
 * L'assistant termine sa réponse par un bloc ```ih-actions contenant un lot JSON. L'interface en
 * fait une carte : aperçu (validation, champs modifiés), puis bouton « Appliquer ». Rien n'est
 * écrit sans ce clic.
 *
 * L'application rejoue chaque action sur l'API HTTP de l'application elle-même : mêmes routes,
 * mêmes schémas, mêmes contrôles d'unicité et de dépendances, même journal d'activité que les
 * formulaires. Les actions sont jouées dans l'ordre et le lot s'arrête à la première erreur.
 */

export const BLOC_ACTIONS = "ih-actions";

/** `$ref:<nom>` désigne l'identifiant d'un objet créé plus haut dans le même lot. */
const REF = /^\$ref:([A-Za-z0-9_-]{1,40})$/;
/** Identifiant fictif substitué aux `$ref` le temps de la validation (forme cuid). */
const ID_FICTIF = "cassistantref000000000000";

const actionSchema = z.object({
  // "discover" : échantillonne une capability sur un environnement (lecture seule, voir discovery.service).
  // "delete" : suppression de l'objet ET de ses dépendances (réglage « Suppressions », voir deletion.service).
  op: z.enum(["create", "update", "discover", "delete", "duplicate"]),
  type: z.enum(ACTION_TYPE_KEYS),
  ref: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,40}$/)
    .optional(),
  id: z.string().min(1).optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

export const lotSchema = z.object({
  title: z.string().max(300).optional(),
  actions: z.array(actionSchema).min(1).max(100),
});

export type Lot = z.infer<typeof lotSchema>;
export type ActionLot = Lot["actions"][number];

/** Remplace récursivement les `$ref:x` d'une valeur. */
function substituer(value: unknown, resoudre: (name: string) => string | undefined): unknown {
  if (typeof value === "string") {
    const m = value.match(REF);
    if (!m) return value;
    return resoudre(m[1]) ?? value;
  }
  if (Array.isArray(value)) return value.map((v) => substituer(v, resoudre));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substituer(v, resoudre)]));
  }
  return value;
}

function refsUtilisees(value: unknown, acc: string[] = []): string[] {
  if (typeof value === "string") {
    const m = value.match(REF);
    if (m) acc.push(m[1]);
  } else if (Array.isArray(value)) value.forEach((v) => refsUtilisees(v, acc));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => refsUtilisees(v, acc));
  return acc;
}

/** Les credentials ne passent JAMAIS par l'assistant : retirés de toute proposition. */
function sansSecrets(action: ActionLot): Record<string, unknown> {
  const { credentials: _ignore, ...reste } = action.data;
  return reste;
}

function nomAffiche(data: Record<string, unknown>): string | null {
  for (const key of ["name", "title", "label", "key", "tenantName", "classification"]) {
    const v = data[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/**
 * Messages de validation lisibles. Une union (les trois modes d'authentification, par exemple)
 * ne dit que « Invalid input » : on descend dans la variante la plus proche — celle qui a le
 * moins d'erreurs — pour nommer le champ réellement fautif.
 */
function messagesZod(err: z.ZodError): string[] {
  return formatIssues(err.issues, []);
}

function formatIssues(issues: z.core.$ZodIssue[], prefix: PropertyKey[]): string[] {
  return issues.flatMap((i) => {
    const path = [...prefix, ...i.path];
    // zod 4 : une union donne une liste d'erreurs PAR VARIANTE, chemins relatifs à l'union.
    if (i.code === "invalid_union" && i.errors.length) {
      const proche = [...i.errors].sort((x, y) => x.length - y.length)[0];
      return formatIssues(proche, path);
    }
    return [`${path.map(String).join(".") || "(racine)"} : ${i.message}`];
  });
}

/** Valeur stockée en JSON (convention SQLite du projet) rendue lisible pour l'aperçu. */
function lisible(v: unknown): unknown {
  if (typeof v === "string" && /^[[{]/.test(v.trim())) {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

/** Corps réellement envoyé : une mise à jour se complète de l'état actuel quand le type le permet. */
async function corpsEcriture(def: TypeAction, op: string, id: string | undefined, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (op !== "update" || !id || !def.complet) return data;
  const actuel = await def.complet(id);
  return actuel ? { ...actuel, ...data } : data;
}

/** Propriétés que le schéma ne connaît pas : refusées, plutôt qu'ignorées sans le dire. */
function clesInconnues(schema: z.ZodType, data: Record<string, unknown>): string[] {
  const props = (z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, unknown> }).properties;
  return props ? Object.keys(data).filter((k) => !(k in props)) : [];
}

const estObjet = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/**
 * Feuilles réellement modifiées : un champ JSON (définition d'authentification, extraction…)
 * réécrit en entier ne doit pas s'afficher comme un bloc illisible, mais champ par champ.
 */
function differences(chemin: string, before: unknown, after: unknown): { field: string; before: unknown; after: unknown }[] {
  if (estObjet(before) && estObjet(after)) {
    const cles = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...cles].flatMap((k) => differences(`${chemin}.${k}`, before[k], after[k]));
  }
  if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return [];
  return [{ field: chemin, before, after }];
}

export type ChampCredential = { key: string; label: string; secret: boolean };

export type ApercuAction = {
  index: number;
  op: "create" | "update" | "discover" | "delete" | "duplicate";
  type: string;
  typeLabel: string;
  name: string | null;
  errors: string[];
  changes?: { field: string; before: unknown; after: unknown }[];
  /** Création d'environnement : champs que l'utilisateur doit saisir lui-même. */
  credentials?: ChampCredential[];
  /** Découverte : ce qui sera exécuté, et où. */
  discovery?: { implementer: string; call: string | null; environment: string; confirmation: boolean };
  /** Suppression : dépendances supprimées, détachées ou laissées orphelines. */
  dependencies?: Dependance[];
  /** Modification : ce qui s'appuie sur l'objet (fonctionnalités clés, widgets, scénarios…). */
  impacts?: ImpactItem[];
  /** Une fonctionnalité clé (modèle d'identité, comparateur, agenda) dépend de l'objet modifié. */
  critical?: boolean;
  /** Création : objets existants qui semblent faire la même chose (à réutiliser plutôt). */
  warnings?: string[];
};

/**
 * Champs de credentials d'un environnement à créer : on remonte de la solution (existante ou
 * créée dans le lot) à sa méthode d'authentification (existante ou créée dans le lot).
 */
async function champsCredentials(lot: Lot, solutionId: unknown): Promise<ChampCredential[] | null> {
  const parRef = (name: string) => lot.actions.find((a) => a.op === "create" && a.ref === name);
  let definition: unknown = null;

  const refSol = typeof solutionId === "string" ? solutionId.match(REF)?.[1] : undefined;
  let authMethodId: unknown;
  if (refSol) authMethodId = parRef(refSol)?.data.authMethodId;
  else if (typeof solutionId === "string") {
    authMethodId = (await prisma.solution.findUnique({ where: { id: solutionId }, select: { authMethodId: true } }))?.authMethodId;
  }

  const refAm = typeof authMethodId === "string" ? authMethodId.match(REF)?.[1] : undefined;
  if (refAm) definition = parRef(refAm)?.data.definition ?? null;
  else if (typeof authMethodId === "string") {
    const am = await prisma.authMethod.findUnique({ where: { id: authMethodId }, select: { definition: true } });
    definition = am ? lisible(am.definition) : null;
  }
  if (!definition) return null;
  try {
    return authDefinitionSchema.parse(typeof definition === "string" ? JSON.parse(definition) : definition).fields.map((c) => ({
      key: c.key,
      label: c.label,
      secret: c.secret,
    }));
  } catch {
    return null;
  }
}

/**
 * Objets existants qui font sans doute déjà ce que la création propose : signalés sur la carte,
 * sans bloquer (l'utilisateur peut vouloir un second objet). Rien n'est vérifié contre une
 * référence `$ref` : un objet créé dans le lot n'a encore rien en base.
 */
async function doublons(type: string, data: Record<string, unknown>): Promise<string[]> {
  const str = (v: unknown) => (typeof v === "string" && !REF.test(v) ? v : undefined);
  const solutionId = str(data.solutionId);
  const name = str(data.name);
  const memeNom = (n: string | null | undefined) => Boolean(name && n && n.trim().toLowerCase() === name.trim().toLowerCase());
  const deja = (o: { name?: string | null; title?: string | null; key?: string; id: string }) => `"${o.name ?? o.title ?? o.key}" (id ${o.id})`;
  switch (type) {
    case "request": {
      const pathTemplate = str(data.pathTemplate);
      if (!solutionId || !pathTemplate) return [];
      const method = str(data.method) ?? "GET";
      const r = await prisma.apiRequest.findMany({ where: { solutionId, method, pathTemplate } });
      return r.map((o) => `une requête ${method} ${pathTemplate} existe déjà : ${deja(o)}`);
    }
    case "capability": {
      const key = str(data.key);
      const c = key ? await prisma.apiCapability.findUnique({ where: { key } }) : null;
      return c ? [`la capability \`${key}\` existe déjà : ${deja(c)}`] : [];
    }
    case "dashboard":
    case "procedure":
    case "sequence": {
      if (!solutionId || !name) return [];
      const where = { where: { solutionId } };
      const l: { id: string; name: string }[] =
        type === "dashboard" ? await prisma.dashboard.findMany(where) : type === "procedure" ? await prisma.procedure.findMany(where) : await prisma.apiSequence.findMany(where);
      return l.filter((o) => memeNom(o.name)).map((o) => `un objet du même nom existe déjà : ${deja(o)}`);
    }
    case "widget": {
      const capabilityKey = str(data.capabilityKey);
      if (!solutionId || !capabilityKey) return [];
      const w = await prisma.dashboardWidget.findMany({ where: { solutionId, capabilityKey, type: str(data.type) } });
      // Clés triées : l'ordre des propriétés écrites par le modèle ne doit pas masquer un doublon.
      const canonique = (v: unknown): string =>
        JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
      const aggregation = canonique(data.aggregation ?? null);
      return w.filter((o) => canonique(lisible(o.aggregation)) === aggregation).map((o) => `un widget identique sur \`${capabilityKey}\` existe déjà : ${deja(o)}`);
    }
    default:
      return [];
  }
}

export async function apercuLot(lot: Lot): Promise<ApercuAction[]> {
  const refsDeclarees = new Set<string>();
  const apercus: ApercuAction[] = [];

  for (const [index, action] of lot.actions.entries()) {
    const def = typeAction(action.type) as TypeAction;
    const data = sansSecrets(action);
    const errors: string[] = [];

    if (action.op === "delete") {
      const plan = await planSuppression(action.type, action.id);
      errors.push(...plan.errors);
      if (!(await reglagesAssistant()).deletionsEnabled) {
        errors.push("les suppressions sont désactivées : activez « Suppressions » dans Administration → Assistant");
      }
      apercus.push({ index, op: action.op, type: action.type, typeLabel: def.label, name: plan.name, errors, dependencies: plan.dependencies });
      continue;
    }

    if (action.op === "discover") {
      const apercu: ApercuAction = { index, op: action.op, type: action.type, typeLabel: def.label, name: null, errors };
      if (action.type !== "capability") errors.push("la découverte de champs ne s'applique qu'à une capability");
      else {
        const { errors: e, cible } = await resoudreDecouverte(action.id, data);
        errors.push(...e);
        if (cible) {
          apercu.name = cible.capability.label;
          apercu.discovery = {
            implementer: cible.implementer.name,
            call: cible.implementer.call,
            environment: cible.environment.label,
            confirmation: cible.implementer.confirmation,
          };
        }
      }
      apercus.push(apercu);
      continue;
    }

    if (action.op === "duplicate") {
      const apercu: ApercuAction = { index, op: action.op, type: action.type, typeLabel: def.label, name: null, errors };
      if (!def.duplicable) errors.push(`${def.label} : duplication non disponible`);
      else if (!action.id || REF.test(action.id)) errors.push("une duplication doit désigner un objet existant par son « id »");
      else {
        const actuel = await def.lire(action.id);
        if (!actuel) errors.push(`aucun objet ${def.label} d'id ${action.id}`);
        else apercu.name = nomAffiche(actuel);
      }
      if (action.ref) {
        if (refsDeclarees.has(action.ref)) errors.push(`ref « ${action.ref} » déclarée deux fois`);
        refsDeclarees.add(action.ref);
      }
      apercus.push(apercu);
      continue;
    }

    // Une modification peut viser un objet créé ou dupliqué plus haut dans le lot (`"id": "$ref:copie"`).
    const refId = action.op === "update" ? action.id?.match(REF)?.[1] : undefined;
    if (refId && !refsDeclarees.has(refId)) errors.push(`$ref:${refId} ne désigne aucun objet créé plus haut dans le lot`);

    for (const ref of refsUtilisees(data)) {
      if (!refsDeclarees.has(ref)) errors.push(`$ref:${ref} ne désigne aucun objet créé plus haut dans le lot`);
    }
    if (action.op === "create" && action.ref) {
      if (refsDeclarees.has(action.ref)) errors.push(`ref « ${action.ref} » déclarée deux fois`);
      refsDeclarees.add(action.ref);
    }

    const ecriture = action.op === "create" ? def.create : def.update;
    const inconnues = clesInconnues(ecriture.schema, data);
    if (inconnues.length) errors.push(`propriété(s) inconnue(s) pour ${def.label} : ${inconnues.join(", ")}`);
    const corps = action.op === "update" && action.id && !REF.test(action.id) ? await corpsEcriture(def, action.op, action.id, data) : data;
    // Objet pas encore créé : un schéma complet (widget) ne se vérifie qu'une fois fusionné, à l'application.
    if (!(refId && def.complet)) {
      const parse = ecriture.schema.safeParse(substituer(corps, () => ID_FICTIF));
      if (!parse.success) errors.push(...messagesZod(parse.error));
    }

    const apercu: ApercuAction = {
      index,
      op: action.op,
      type: action.type,
      typeLabel: def.label,
      name: nomAffiche(data),
      errors,
    };

    if (action.op === "update" && !refId) {
      if (!action.id) errors.push("une modification doit désigner un objet existant par son « id »");
      else {
        const actuel = await def.lire(action.id);
        if (!actuel) errors.push(`aucun objet ${def.label} d'id ${action.id}`);
        else {
          apercu.name = apercu.name ?? nomAffiche(actuel);
          apercu.changes = Object.entries(data).flatMap(([field, after]) => differences(field, lisible(actuel[field]), after));
          const { impacts, critical } = await impactModification(action.type, action.id, data);
          if (impacts.length) Object.assign(apercu, { impacts, critical });
        }
      }
    }

    if (action.op === "create") {
      const warnings = await doublons(action.type, data);
      if (warnings.length) apercu.warnings = warnings;
    }

    if (action.op === "create" && action.type === "environment") {
      apercu.credentials = (await champsCredentials(lot, action.data.solutionId)) ?? undefined;
    }

    apercus.push(apercu);
  }
  return apercus;
}

export type ResultatAction = {
  index: number;
  status: "ok" | "error" | "ignore";
  id?: string;
  name?: string | null;
  link?: string | null;
  error?: string;
  discovery?: ResultatDecouverte;
  dependencies?: Dependance[];
};

/** Adresse du serveur lui-même, pour rejouer les actions sur sa propre API. */
export function adresseLocale(adresse: string | undefined, port: number | undefined): string {
  // En écoute sur toutes les interfaces (Docker : HOST=0.0.0.0), on passe par la boucle locale :
  // l'IP du conteneur n'est pas dans ALLOWED_HOSTS et requestGuard refuserait cet en-tête Host.
  let hote = env.HOST === "0.0.0.0" ? "127.0.0.1" : env.HOST === "::" ? "::1" : (adresse ?? "127.0.0.1");
  if (hote.startsWith("::ffff:")) hote = hote.slice(7);
  if (hote === "::" || hote === "0.0.0.0") hote = "127.0.0.1";
  return `http://${hote.includes(":") ? `[${hote}]` : hote}:${port ?? env.PORT}`;
}

export async function appliquerLot(
  lot: Lot,
  base: string,
  credentials: Record<string, Record<string, string>> = {},
  /** Résultats d'une tentative précédente : les actions déjà réussies ne sont pas rejouées. */
  deja: ResultatAction[] = []
): Promise<ResultatAction[]> {
  const ids = new Map<string, string>();
  const results: ResultatAction[] = [];
  let arret = false;

  for (const [index, action] of lot.actions.entries()) {
    const precedent = deja.find((r) => r.index === index && r.status === "ok");
    if (precedent) {
      if ((action.op === "create" || action.op === "duplicate") && action.ref && precedent.id) ids.set(action.ref, precedent.id);
      results.push(precedent);
      continue;
    }
    if (arret) {
      results.push({ index, status: "ignore" });
      continue;
    }
    const def = typeAction(action.type) as TypeAction;
    const data = substituer(sansSecrets(action), (name) => ids.get(name)) as Record<string, unknown>;
    const cibleId = action.id ? (substituer(action.id, (name) => ids.get(name)) as string) : undefined;

    if (action.op === "delete") {
      try {
        if (!(await reglagesAssistant()).deletionsEnabled) throw new Error("les suppressions sont désactivées");
        // Plan recalculé au moment du clic : il reflète l'état réel, pas celui de l'aperçu.
        const plan = await planSuppression(action.type, action.id);
        if (plan.errors.length) throw new Error(plan.errors.join(" ; "));
        for (const etape of plan.etapes) {
          const res = await fetch(`${base}${etape.chemin}`, {
            method: etape.method,
            headers: {
              "Content-Type": "application/json",
              ...(env.ACCESS_TOKEN ? { Authorization: `Bearer ${env.ACCESS_TOKEN}` } : {}),
            },
            ...(etape.corps !== undefined ? { body: JSON.stringify(etape.corps) } : {}),
          });
          if (!res.ok) {
            const corps = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            throw new Error(`${etape.method} ${etape.chemin} : ${String(corps.error ?? res.statusText)}`);
          }
        }
        results.push({ index, status: "ok", id: action.id, name: plan.name, link: null, dependencies: plan.dependencies });
      } catch (err) {
        results.push({ index, status: "error", error: err instanceof Error ? err.message : String(err) });
        arret = true;
      }
      continue;
    }

    if (action.op === "discover") {
      try {
        const { errors, cible } = await resoudreDecouverte(action.id, data);
        if (!cible || errors.length) throw new Error(errors.join(" ; ") || "découverte impossible");
        const discovery = await lancerDecouverte(base, cible, discoverDataSchema.parse(data).inputs);
        results.push({ index, status: "ok", id: cible.capability.id, name: cible.capability.label, link: def.link?.(cible.capability.id, {}) ?? null, discovery });
      } catch (err) {
        results.push({ index, status: "error", error: err instanceof Error ? err.message : String(err) });
        arret = true;
      }
      continue;
    }
    if (action.op === "duplicate") {
      try {
        if (!def.duplicable || !cibleId) throw new Error("duplication impossible");
        const res = await fetch(`${base}${def.create.chemin()}/${encodeURIComponent(cibleId)}/duplicate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(env.ACCESS_TOKEN ? { Authorization: `Bearer ${env.ACCESS_TOKEN}` } : {}),
          },
          body: JSON.stringify(typeof data.suffix === "string" ? { suffix: data.suffix } : {}),
        });
        const corps = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) throw new Error(String(corps.error ?? res.statusText));
        const id = String(corps.id);
        if (action.ref) ids.set(action.ref, id);
        results.push({ index, status: "ok", id, name: nomAffiche(corps), link: def.link ? def.link(id, corps) : null });
      } catch (err) {
        results.push({ index, status: "error", error: err instanceof Error ? err.message : String(err) });
        arret = true;
      }
      continue;
    }

    // Saisis par l'utilisateur dans la carte, jamais par l'assistant — et seulement à la création.
    if (action.op === "create" && action.type === "environment") data.credentials = credentials[String(index)] ?? {};

    const ecriture = action.op === "create" ? def.create : def.update;
    try {
      if (action.op === "update" && !cibleId) throw new Error("« id » manquant");
      const res = await fetch(`${base}${ecriture.chemin(cibleId)}`, {
        method: ecriture.method,
        headers: {
          "Content-Type": "application/json",
          ...(env.ACCESS_TOKEN ? { Authorization: `Bearer ${env.ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(await corpsEcriture(def, action.op, cibleId, data)),
      });
      const corps = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const details = corps.details as { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | undefined;
        const precisions = details
          ? [...(details.formErrors ?? []), ...Object.entries(details.fieldErrors ?? {}).map(([k, v]) => `${k} : ${v.join(", ")}`)]
          : [];
        throw new Error([String(corps.error ?? res.statusText), ...precisions].join(" — "));
      }
      const id = typeof corps.id === "string" ? corps.id : cibleId;
      if (action.op === "create" && action.ref && id) ids.set(action.ref, id);
      results.push({ index, status: "ok", id, name: nomAffiche(corps) ?? nomAffiche(data), link: id && def.link ? def.link(id, corps) : null });
    } catch (err) {
      results.push({ index, status: "error", error: err instanceof Error ? err.message : String(err) });
      arret = true;
    }
  }
  return results;
}

/** Résumé d'une application, rejoué à l'assistant dans l'historique de la conversation. */
export function resumeApplication(lot: Lot, results: ResultatAction[]): string {
  return results
    .map((r) => {
      const a = lot.actions[r.index];
      const quoi = `${a.op} ${a.type}${r.name ? ` "${r.name}"` : ""}`;
      if (r.status === "ok" && a.op === "delete") return `- ${quoi}: DELETED${r.dependencies?.length ? ` — ${resumeDependances(r.dependencies)}` : ""}`;
      if (r.status === "ok" && r.discovery) return `- ${quoi}: ${resumeDecouverte(r.discovery)}`;
      if (r.status === "ok") return `- ${quoi}: applied (id ${r.id})`;
      if (r.status === "error") return `- ${quoi}: FAILED — ${r.error}`;
      return `- ${quoi}: not applied (batch stopped)`;
    })
    .join("\n");
}

const docCache = new Map<boolean, string>();

/** Mode d'emploi des actions pour le prompt système, schémas JSON compris (générés des schémas Zod). */
export function documentationActions(suppressions = false): string {
  const enCache = docCache.get(suppressions);
  if (enCache) return enCache;
  const types = Object.entries(ACTION_TYPES as Record<string, TypeAction>)
    .map(([key, def]) => {
      // Schéma d'ENTRÉE (ce que le modèle doit écrire) ; une transformation n'y est pas représentable.
      const js = (s: z.ZodType) => JSON.stringify(z.toJSONSchema(s, { io: "input", unrepresentable: "any", target: "openapi-3.0" }));
      return (
        `### \`${key}\` — ${def.label}\n` +
        (def.note ? `${def.note}\n` : "") +
        `create (${def.create.method}): ${js(def.create.schema)}\n` +
        `update (${def.update.method}, partial fields: absent fields are kept): ${js(def.update.schema)}`
      );
    })
    .join("\n\n");

  const regleSuppression = suppressions
    ? `- Deletion ("Deletions" option ON): \`{ "op": "delete", "type": "<type>", "id": "<existing id>" }\` deletes the object AND its dependents. Propose it ONLY if the user explicitly asks to delete. Before the block, list clearly what will disappear with the object (a solution takes its environments, requests, sequences, folders, dashboards, widgets and procedures; a client its environments and matrices; an authentication method its solutions and everything in them; a request the sequences using it), what will only be detached (a capability's implementations, a folder's content) and what will point to a missing object (widgets, scenarios). The card shows this plan, computed by the application; the user clicks "Delete" — a deletion is NEVER applied automatically. Do not mix deletions and creations in one block.`
    : `- Deletion IMPOSSIBLE: the "Deletions" option is off in the assistant settings. NEVER emit a "delete" action. If the user asks to delete something, tell them this option is off and suggest turning it on in Administration → Assistant (\`/admin/assistant\`, "Deletions" switch), then asking again; otherwise, point them to the screen where they can delete the object themselves.`;

  const doc = `## Creating and changing objects (actions)
You can PROPOSE creations and changes; the user reviews them, then clicks "Apply". When the user asks you to create, configure, add, rename or change something, end your answer with ONE code block of language \`${BLOC_ACTIONS}\` holding a JSON object:

\`\`\`${BLOC_ACTIONS}
{
  "title": "Short summary of the batch",
  "actions": [
    { "op": "create", "type": "authMethod", "ref": "am", "data": { "name": "…", "definition": { … } } },
    { "op": "create", "type": "solution", "ref": "sol", "data": { "name": "…", "authMethodId": "$ref:am", "formatUrlTenant": "…", "formatUrlApi": "…" } },
    { "op": "update", "type": "request", "id": "<existing id>", "data": { "pathTemplate": "/v3/accounts" } }
  ]
}
\`\`\`

Rules:
- \`op\`: "create", "update", "duplicate", "discover"${suppressions ? ' or "delete"' : ""}. \`type\`: one of the types below.
- \`data\` follows EXACTLY the type's JSON schema (field names, enum values, required fields). For an update, put ONLY the fields that change, and \`id\` = the existing object's id (given in the configuration above, \`id:…\`).
- To reference an object created earlier in the same batch, give it a \`ref\` and use the string \`"$ref:<ref>"\` instead of its id. Order the actions so that each reference is created before it is used.
- Duplicate: \`{ "op": "duplicate", "type": "<type>", "id": "<existing id>", "ref": "copy", "data": { "suffix": "v2" } }\` copies an object (\`suffix\` is optional, appended to the name; a copied request or sequence is not linked to any capability). Types: ${Object.entries(ACTION_TYPES as Record<string, TypeAction>).filter(([, d]) => d.duplicable).map(([k]) => k).join(", ")}. To change an object that a key feature reads (step 4 of the working method), duplicate it, then update the copy in the same batch with \`"id": "$ref:copy"\`.
- The card warns when a creation looks like an existing object (same request method and path, same capability key, same name, identical widget): prefer reusing or updating the existing one.
- JSON fields (authentication definition, params, extraction, steps…) are given as JSON objects/arrays, not strings.
- One \`${BLOC_ACTIONS}\` block per answer, after your explanations. None if the user only asks a question.
- Never any credentials or secret in \`data\`.
- Field discovery: to update a capability with the fields an environment's API ACTUALLY returns (new fields of an API version, fields added by the vendor…), propose \`{ "op": "discover", "type": "capability", "id": "<capability id>", "data": { "environmentId": "<environment id>", "implementerId": "<request or sequence id, optional>", "inputs": { } } }\`. The card's button is then "Run" (not "Apply") when the batch holds only discoveries; it runs the sampling (a real read call on their tenant); only field names and types come back, never values. The card then lets them, in a second click, add the new fields to the contract (as optional, with the request's extraction mapping). The result is reported to you in the history: build on it to propose the next step (field to make required, labels, other implementations to map). Pick an environment of the request's solution; without \`implementerId\`, the first request of that solution implementing the capability is used. You can group several discoveries in one batch.
${regleSuppression}
- If a previous batch failed (result reported in the history), propose a corrected batch that does not recreate what was already applied.

${types}`;
  docCache.set(suppressions, doc);
  return doc;
}

const BLOC_REGEX = new RegExp("```" + BLOC_ACTIONS + "[^\\n]*\\n([\\s\\S]*?)```", "g");

export type BlocExtrait = { lot: Lot; error?: undefined } | { lot?: undefined; error: string };

/** Bloc écrit avant le passage aux noms anglais : titre et types renommés, pour le relire. */
function lotAncien(brut: unknown): unknown {
  if (!brut || typeof brut !== "object" || !("titre" in brut)) return brut;
  const { titre, actions, ...reste } = brut as { titre: unknown; actions?: unknown };
  const types: Record<string, string> = { environnement: "environment", systeme: "system", connexion: "connection" };
  const liste = Array.isArray(actions) ? actions.map((a) => (a && typeof a === "object" && types[(a as { type?: string }).type ?? ""] ? { ...a, type: types[(a as { type: string }).type] } : a)) : actions;
  return { ...reste, title: titre, actions: liste };
}

/** Blocs d'actions d'une réponse de l'assistant, dans leur ordre d'apparition. */
export function extraireLots(content: string): BlocExtrait[] {
  const blocs: BlocExtrait[] = [];
  for (const m of content.matchAll(BLOC_REGEX)) {
    let brut: unknown;
    try {
      brut = JSON.parse(m[1]);
    } catch (err) {
      blocs.push({ error: `JSON illisible : ${err instanceof Error ? err.message : String(err)}` });
      continue;
    }
    const parse = lotSchema.safeParse(lotAncien(brut));
    blocs.push(parse.success ? { lot: parse.data } : { error: messagesZod(parse.error).join(" ; ") });
  }
  return blocs;
}

export type EtatBloc = {
  appliedAt: string;
  results: ResultatAction[];
  /** Appliqué par le mode automatique, sans clic de l'utilisateur. */
  auto?: boolean;
  /** Mode automatique : raison pour laquelle ce bloc a été laissé à la validation de l'utilisateur. */
  autoIgnore?: "errors" | "credentials" | "confirmation" | "delete" | "critical";
};
export type EtatActions = Record<string, EtatBloc>;

export function lireEtat(raw: string | null | undefined): EtatActions {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as EtatActions) : {};
  } catch {
    return {};
  }
}
