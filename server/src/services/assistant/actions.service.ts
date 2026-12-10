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
  op: z.enum(["create", "update", "discover", "delete"]),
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
  op: "create" | "update" | "discover" | "delete";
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
    const parse = ecriture.schema.safeParse(substituer(corps, () => ID_FICTIF));
    if (!parse.success) errors.push(...messagesZod(parse.error));

    const apercu: ApercuAction = {
      index,
      op: action.op,
      type: action.type,
      typeLabel: def.label,
      name: nomAffiche(data),
      errors,
    };

    if (action.op === "update") {
      if (!action.id || REF.test(action.id)) errors.push("une modification doit désigner un objet existant par son « id »");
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
      if (action.op === "create" && action.ref && precedent.id) ids.set(action.ref, precedent.id);
      results.push(precedent);
      continue;
    }
    if (arret) {
      results.push({ index, status: "ignore" });
      continue;
    }
    const def = typeAction(action.type) as TypeAction;
    const data = substituer(sansSecrets(action), (name) => ids.get(name)) as Record<string, unknown>;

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
    // Saisis par l'utilisateur dans la carte, jamais par l'assistant — et seulement à la création.
    if (action.op === "create" && action.type === "environment") data.credentials = credentials[String(index)] ?? {};

    const ecriture = action.op === "create" ? def.create : def.update;
    try {
      if (action.op === "update" && !action.id) throw new Error("« id » manquant");
      const res = await fetch(`${base}${ecriture.chemin(action.id)}`, {
        method: ecriture.method,
        headers: {
          "Content-Type": "application/json",
          ...(env.ACCESS_TOKEN ? { Authorization: `Bearer ${env.ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(await corpsEcriture(def, action.op, action.id, data)),
      });
      const corps = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const details = corps.details as { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | undefined;
        const precisions = details
          ? [...(details.formErrors ?? []), ...Object.entries(details.fieldErrors ?? {}).map(([k, v]) => `${k} : ${v.join(", ")}`)]
          : [];
        throw new Error([String(corps.error ?? res.statusText), ...precisions].join(" — "));
      }
      const id = typeof corps.id === "string" ? corps.id : action.id;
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
      const quoi = `${a.op} ${a.type}${r.name ? ` « ${r.name} »` : ""}`;
      if (r.status === "ok" && a.op === "delete") return `- ${quoi} : SUPPRIMÉ${r.dependencies?.length ? ` — ${resumeDependances(r.dependencies)}` : ""}`;
      if (r.status === "ok" && r.discovery) return `- ${quoi} : ${resumeDecouverte(r.discovery)}`;
      if (r.status === "ok") return `- ${quoi} : appliqué (id ${r.id})`;
      if (r.status === "error") return `- ${quoi} : ÉCHEC — ${r.error}`;
      return `- ${quoi} : non appliqué (lot interrompu)`;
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
        `create (${def.create.method}) : ${js(def.create.schema)}\n` +
        `update (${def.update.method}, champs partiels : les champs absents sont conservés) : ${js(def.update.schema)}`
      );
    })
    .join("\n\n");

  const regleSuppression = suppressions
    ? `- Suppression (option « Suppressions » ACTIVÉE) : \`{ "op": "delete", "type": "<type>", "id": "<id existant>" }\` supprime l'objet ET ses dépendances. Propose-la UNIQUEMENT si l'utilisateur demande explicitement de supprimer. Avant le bloc, liste clairement ce qui disparaîtra avec l'objet (une solution emporte ses environnements, requêtes, séquences, dossiers, dashboards, widgets et procédures ; un client ses environnements et matrices ; une méthode d'authentification ses solutions et tout ce qu'elles contiennent ; une requête les séquences qui l'utilisent), ce qui sera seulement détaché (implémentations d'une capability, contenu d'un dossier) et ce qui pointera vers un objet disparu (widgets, scénarios). La carte affiche ce plan, calculé par l'application ; l'utilisateur clique sur « Supprimer » — une suppression n'est JAMAIS appliquée automatiquement. Ne mélange pas suppressions et créations dans un même bloc.`
    : `- Suppression IMPOSSIBLE : l'option « Suppressions » est désactivée dans les réglages de l'assistant. N'émets JAMAIS d'action "delete". Si l'utilisateur demande de supprimer quelque chose, dis-lui que cette option est désactivée et propose-lui de l'activer dans Administration → Assistant (\`/admin/assistant\`, interrupteur « Suppressions »), puis de reformuler sa demande ; à défaut, indique-lui l'écran où il peut supprimer l'objet lui-même.`;

  const doc = `## Créer et modifier des objets (actions)
Tu peux PROPOSER des créations et des modifications ; l'utilisateur les vérifie puis clique sur « Appliquer ». Quand l'utilisateur te demande de créer, configurer, ajouter, renommer ou modifier quelque chose, termine ta réponse par UN bloc de code de langage \`${BLOC_ACTIONS}\` contenant un objet JSON :

\`\`\`${BLOC_ACTIONS}
{
  "titre": "Résumé court du lot",
  "actions": [
    { "op": "create", "type": "authMethod", "ref": "am", "data": { "nom": "…", "definition": { … } } },
    { "op": "create", "type": "solution", "ref": "sol", "data": { "nom": "…", "authMethodId": "$ref:am", "formatUrlTenant": "…", "formatUrlApi": "…" } },
    { "op": "update", "type": "request", "id": "<id existant>", "data": { "pathTemplate": "/v3/accounts" } }
  ]
}
\`\`\`

Règles :
- \`op\` : "create", "update", "discover"${suppressions ? ' ou "delete"' : ""}. \`type\` : l'un des types ci-dessous.
- \`data\` respecte EXACTEMENT le schéma JSON du type (noms de champs, valeurs d'énumération, champs requis). Pour un update, ne mets QUE les champs qui changent, et \`id\` = l'identifiant de l'objet existant (donnés dans la configuration ci-dessus, \`id:…\`).
- Pour référencer un objet créé plus haut dans le même lot, donne-lui un \`ref\` et utilise la chaîne \`"$ref:<ref>"\` à la place de son id. Ordonne les actions pour que chaque référence soit créée avant d'être utilisée.
- Les champs JSON (définition d'authentification, params, extraction, étapes…) se donnent en objets/tableaux JSON, pas en chaînes.
- Un seul bloc \`${BLOC_ACTIONS}\` par réponse, après tes explications. N'en mets pas si l'utilisateur pose seulement une question.
- Jamais de credentials ni de secret dans \`data\`.
- Découverte de champs : pour mettre une capability à jour avec les champs RÉELLEMENT renvoyés par l'API d'un environnement (nouveaux champs d'une version d'API, champs ajoutés par l'éditeur…), propose \`{ "op": "discover", "type": "capability", "id": "<id de la capability>", "data": { "environnementId": "<id d'environnement>", "implementerId": "<id de requête ou séquence, facultatif>", "inputs": { } } }\`. Le bouton de la carte est alors « Lancer » (et non « Appliquer ») quand le lot ne contient que des découvertes ; il lance l'échantillonnage (un vrai appel sur son tenant, en lecture) ; seuls les noms et types de champ reviennent, jamais les valeurs. La carte lui permet ensuite, d'un second clic, d'ajouter les nouveaux champs au contrat (en facultatif, avec le mapping d'extraction de la requête). Le résultat t'est rapporté dans l'historique : appuie-toi dessus pour proposer la suite (champ à rendre obligatoire, libellés, autres implémentations à mapper). Choisis un environnement de la solution de la requête ; sans \`implementerId\`, la première requête de cette solution qui implémente la capability est utilisée. Tu peux grouper plusieurs découvertes dans un même lot.
${regleSuppression}
- Si un lot précédent a échoué (résultat rapporté dans l'historique), propose un lot corrigé qui ne recrée pas ce qui a déjà été appliqué.

${types}`;
  docCache.set(suppressions, doc);
  return doc;
}

const BLOC_REGEX = new RegExp("```" + BLOC_ACTIONS + "[^\\n]*\\n([\\s\\S]*?)```", "g");

export type BlocExtrait = { lot: Lot; error?: undefined } | { lot?: undefined; error: string };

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
    const parse = lotSchema.safeParse(brut);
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
