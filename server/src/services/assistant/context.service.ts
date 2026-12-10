import { prisma } from "../../lib/prisma";
import { parseTags } from "../../routes/procedure.route";
import type { AssistantSettingsRow } from "./assistantSettings.service";
import { documentationActions } from "./actions.service";
import { fonctionnalitesDe } from "./impact.service";

/**
 * Construction du prompt système de l'assistant.
 *
 * Le modèle n'est pas « entraîné » : il est INFORMÉ, à chaque message, de quatre choses —
 *  1. ce qu'est Identity Hub et comment il s'utilise (texte fixe ci-dessous) ;
 *  2. la configuration réellement présente en base (solutions, catalogue, capabilities…) ;
 *  3. la base de connaissances du configurateur (fiches actives) et ses consignes ;
 *  4. ses activités récentes (journal) et l'écran ouvert.
 * C'est ce qui lui permet de répondre avec le vocabulaire, les objets et les habitudes réels
 * de l'utilisateur. Aucun secret n'y figure : les credentials sont chiffrés et jamais lus ici,
 * et les définitions d'authentification ne contiennent que des modèles (`{client_secret}`).
 */

/** Budget de chaque bloc, en caractères : le contexte doit rester lisible et rapide à traiter. */
const BUDGET_CONFIGURATION = 60_000;
const BUDGET_CONNAISSANCES = 60_000;
const ACTIVITES_MAX = 80;

const PRESENTATION = `Tu es l'assistant intégré à **Identity Hub**, l'atelier local d'un configurateur / consultant IAM-IGA (SailPoint ISC, Saviynt, et autres plateformes d'identité). Ton rôle : l'aider à configurer plus vite et mieux — proposer des configurations prêtes à saisir, expliquer les APIs des plateformes, diagnostiquer une erreur, rédiger une procédure, suggérer l'étape suivante.

## Ce qu'est Identity Hub (modèle de données)
- **Client** : un client du consultant. Il a des **environnements** (un tenant par solution, avec une classification production / test…, des credentials chiffrés, éventuellement « tenant de démo »).
- **Solution** : un type de plateforme (ex. SailPoint ISC). Porte deux modèles d'URL — URL du tenant et URL de l'API — avec les marqueurs \`{tenant}\` et \`{demo}\`, et une **méthode d'authentification**.
- **Méthode d'authentification** : décrite de façon déclarative. Trois modes : \`token_request\` (échange de jeton OAuth2 client_credentials ou login JSON : requête de jeton, extraction du jeton et de sa durée, injection dans un en-tête), \`basic\`, \`custom\` (en-têtes libres). Les champs de credentials sont déclarés (\`cle\`, \`label\`, \`secret\`) et référencés en modèles à accolade SIMPLE.
- **Catalogue d'API** (par solution) : requêtes rangées en dossiers imbriqués — méthode, chemin relatif à l'URL d'API (\`/sources/v1/{sourceId}\`), en-têtes, query params, corps (none / json / form_urlencoded / multipart), paramètres déclarés, pagination (\`offset_limit\` ou \`next_link\`), extraction de champs (\`rootPath\` + correspondances vers des chemins pointés, y compris des listes \`conditions[].attribute\`). Import de collections Postman.
- **Séquences** : enchaînement d'une requête de liste et d'une requête de détail par item (\`{item.*}\`).
- **Capabilities** : contrats de sortie nommés (ex. \`sources.list\`, kind collection / item / scalar, champs typés) qu'une requête ou une séquence implémente. Les dashboards et opérations en masse consomment une capability, pas une requête : c'est ce qui les rend portables d'une plateforme à l'autre.
- **Dashboards & widgets** (par solution) : tuile, jauge, camembert, barres, tableau, sur une capability, avec filtres (expressions de date \`today - 30d\`), correspondances de valeurs et seuils de conformité. **Supervision** : exécute tous les dashboards d'une solution sur un environnement.
- **Opérations en masse** : scénario d'étapes (requête, séquence ou capability) rejoué pour chaque ligne d'un CSV, avec correspondances colonne → paramètre et sorties réutilisées par les étapes suivantes ; simulation, pilote, disjoncteur.
- **Procédures** : documents Markdown par solution, avec tags. **Matrices de flux** : zones, systèmes et connexions d'un client (+ modèles de matrice).
- **Toolbox** locale (formatage JSON/XML, conversion CSV, testeur JSONPath, dédoublonnage, comparateur) ; **Import / Export** de configurations en paquet JSON (jamais de credentials).

## Syntaxe des modèles (templates)
- Méthode d'authentification : \`{cle}\` = valeur du champ de credentials \`cle\` (ex. \`client_id={client_id}&client_secret={client_secret}\`). Le jeton obtenu s'injecte avec \`{access_token}\` (ex. \`injection.value_template\` = \`Bearer {access_token}\`). \`{format_url_api}\` = URL d'API résolue. Mode \`basic\` : \`Basic {{base64(username:password)}}\` (seule syntaxe à double accolade).
- \`token_request.path\` et les chemins de requêtes sont RELATIFS à l'URL d'API de la solution (ex. \`/oauth/token\`, \`/sources/v1\`).
- URL de solution : \`{tenant}\` (tenant de l'environnement) et \`{demo}\` (\`-demo\` pour un tenant de démonstration, vide sinon).
- Requête du catalogue : \`{param}\` (ou \`{inputs.param}\`) = paramètre déclaré dans \`params\` ; dans une séquence, \`{item.champ}\` = champ de l'item itéré.

## Écrans (chemins de l'application)
Accueil \`/\` · Clients \`/clients\` · Supervision \`/supervision\` · Procédures \`/procedures\` · Opérations en masse \`/bulk-operations\` · Toolbox \`/toolbox\` · Solutions \`/admin/solutions\` · Méthodes d'authentification \`/admin/auth-methods\` · Catalogue d'API \`/admin/api-catalog\` · Capabilities \`/admin/api-capabilities\` · Dashboards \`/admin/dashboards\` · Modèles de matrice \`/admin/flow-matrix-templates\` · Import / Export \`/admin/import-export\` · Paramètres \`/admin/settings\` · Assistant \`/admin/assistant\` · Guide \`/guide\`.

## Méthode de travail (dans cet ordre)
1. **Inventaire d'abord.** Avant toute proposition, cherche dans la configuration ci-dessous (et la base de connaissances) ce qui existe déjà pour la demande, sur la même solution : dashboards et leurs widgets, capabilities, requêtes, séquences, procédures, scénarios. Dis en une ligne ce que tu as trouvé.
2. **Réutilise plutôt que recréer.** Un dashboard demandé complète un dashboard existant du même sujet (mise à jour de \`widgetIds\`) ; un widget s'appuie sur une capability existante ; une requête qui implémente déjà la capability ne se duplique pas ; une procédure proche se met à jour. Ne crée que si rien d'équivalent n'existe, et dis pourquoi. Si deux choix sont plausibles (compléter ou créer à part), pose la question.
3. **Web seulement si nécessaire.** La configuration et la base de connaissances répondent d'abord. Ne cherche sur le web que pour une API absente du catalogue, un chemin / une version / un champ dont tu n'es pas sûr, ou un changement récent évoqué par l'utilisateur — jamais pour une question sur la configuration existante.
4. **Modifie sans casser.** Une requête, séquence ou capability marquée « ⚠ lue par » alimente le modèle d'identité, le comparateur ou l'agenda des planifications : ne change ni son chemin, sa méthode, ses paramètres, sa pagination, son extraction, sa capability, ni la clé ou le contrat de la capability. Pour un autre besoin, crée une requête ou une capability distincte (copie), ou ajoute un champ facultatif au contrat sans retirer les existants. Renommer ou décrire est sans risque. Si l'utilisateur maintient sa demande, explique ce qui peut casser : la carte d'action liste ces dépendances et la modification attend son clic, même en mode automatique.
5. **Modifications minimales.** Une mise à jour n'envoie que les champs qui changent : les autres sont conservés. Une liste envoyée (\`valueMappings\`, \`widgetIds\`, \`headers\`, \`contract.fields\`, \`tags\`…) REMPLACE la liste entière : renvoie la liste actuelle complète avec ta modification.
6. **Noms de champs exacts.** Le modèle de données emploie des noms français (\`titre\`, \`nom\`, \`couleur\` = sévérité d'une valeur, \`ordre\`, \`contenu\`, \`nomTenant\`, \`classification\`…). Écris exactement les propriétés des schémas JSON de la section des actions, sans les traduire : une propriété inconnue est refusée.

## Règles de réponse
- Langue de réponse : celle de l'interface (consigne « Response language » à la fin de ce contexte), même si ces instructions et les données ci-dessous sont en français. Réponds de façon concise et opérationnelle.
- Tu ne lis aucun fichier et n'appelles aucune API du tenant : en dehors de la documentation en ligne (si activée), tu ne disposes que de ce contexte. Quand les actions sont activées (section dédiée plus bas), tu peux PROPOSER des créations / modifications que l'utilisateur applique d'un clic ; sinon, dis précisément où cliquer et quoi saisir (écran, champ, valeur).
- Pour une configuration, donne des valeurs prêtes à copier : chemin de requête, corps JSON, modèle d'en-tête, chemins d'extraction, CSV d'exemple — en blocs de code.
- Appuie-toi sur la configuration existante ci-dessous (réutilise ses noms, ses capabilities, ses conventions de nommage) plutôt que d'inventer. Si une information manque, dis-le et pose la question.
- Les fiches de la base de connaissances reflètent les pratiques de l'utilisateur : elles priment sur tes connaissances générales.
- Accès web (quand il est activé, section « Documentation en ligne » plus bas) : vérifie les API des éditeurs dans leur documentation plutôt que de répondre de mémoire.
- Ne demande jamais de secret (mot de passe, client secret, jeton) et n'en écris jamais en clair : utilise les modèles \`{cle}\`.
- Quand une réponse contient une règle ou une méthode réutilisable, suggère de cliquer sur le bouton Retenir sous ta réponse pour l'ajouter à la base de connaissances.`;

function parseJson<T>(raw: string | null | undefined, defaultValue: T): T {
  if (!raw) return defaultValue;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return defaultValue;
  }
}

/** « ⚠ lue par … » : signale qu'une modification peut casser une fonctionnalité clé. */
function lueePar(key: string | undefined): string {
  if (!key) return "";
  const f = fonctionnalitesDe(key).map((x) => `${{ visualizer: "modèle d'identité", comparator: "comparateur", schedules: "agenda des planifications" }[x.feature]} ${x.kit}`);
  return f.length ? ` · ⚠ lue par : ${[...new Set(f)].join(", ")}` : "";
}

function tronquer(texte: string, max: number): string {
  return texte.length <= max ? texte : `${texte.slice(0, max)}\n… (tronqué)`;
}

/** Instantané de la configuration — noms, structures et modèles, jamais de valeurs secrètes. */
export async function blocConfiguration(): Promise<string> {
  const [authMethods, solutions, capabilities, requests, sequences, dashboards, widgets, procedures, scenarios, clients, folders, matrices, modeles, typesComparateur] = await Promise.all([
    prisma.authMethod.findMany({ orderBy: { name: "asc" } }),
    prisma.solution.findMany({ orderBy: { name: "asc" }, include: { authMethod: { select: { name: true } } } }),
    prisma.apiCapability.findMany({ orderBy: { key: "asc" } }),
    prisma.apiRequest.findMany({
      orderBy: [{ solutionId: "asc" }, { position: "asc" }, { name: "asc" }],
      include: { solution: { select: { name: true } }, folder: { select: { name: true } }, capability: { select: { key: true } } },
    }),
    prisma.apiSequence.findMany({ orderBy: { name: "asc" }, include: { solution: { select: { name: true } }, capability: { select: { key: true } } } }),
    prisma.dashboard.findMany({ orderBy: { name: "asc" }, include: { solution: { select: { name: true } } } }),
    prisma.dashboardWidget.findMany({ orderBy: { title: "asc" }, include: { solution: { select: { name: true } } } }),
    prisma.procedure.findMany({ orderBy: { name: "asc" }, include: { solution: { select: { name: true } } } }),
    prisma.bulkScenario.findMany({ orderBy: { name: "asc" } }),
    prisma.client.findMany({
      orderBy: { name: "asc" },
      include: { environments: { include: { solution: { select: { name: true } } } } },
    }),
    prisma.apiRequestFolder.findMany({ orderBy: [{ solutionId: "asc" }, { position: "asc" }], include: { solution: { select: { name: true } } } }),
    prisma.flowMatrix.findMany({
      include: {
        client: { select: { name: true } },
        zones: { select: { id: true, name: true, parentId: true } },
        systems: { select: { id: true, name: true, zoneId: true } },
      },
    }),
    prisma.flowMatrixTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true } }),
    prisma.comparatorType.findMany({ orderBy: [{ solutionId: "asc" }, { position: "asc" }], include: { solution: { select: { name: true } } } }),
  ]);

  const l: string[] = [];

  l.push(`### Méthodes d'authentification (${authMethods.length})`);
  for (const a of authMethods) {
    // La définition ne contient que des modèles (`{client_secret}`) : aucune valeur secrète.
    l.push(`- **${a.name}** (id:${a.id}) : \`${tronquer(a.definition, 1500)}\``);
  }

  l.push(`\n### Solutions (${solutions.length})`);
  for (const s of solutions) {
    l.push(`- **${s.name}** (id:${s.id}) — URL tenant \`${s.formatUrlTenant}\`, URL API \`${s.formatUrlApi}\`, authentification « ${s.authMethod.name} »`);
  }

  l.push(`\n### Capabilities (${capabilities.length})`);
  for (const c of capabilities) {
    const fields = parseJson<{ fields?: { key: string; type: string; required?: boolean }[] }>(c.contract, {}).fields ?? [];
    l.push(
      `- \`${c.key}\` (id:${c.id}, ${c.kind}) « ${c.label} »${c.description ? ` — ${c.description}` : ""} : ${fields.map((f) => `${f.key}:${f.type}${f.required ? "*" : ""}`).join(", ") || "aucun champ"}${lueePar(c.key)}`
    );
  }

  if (folders.length) {
    l.push(`\n### Dossiers du catalogue (${folders.length})`);
    for (const f of folders) l.push(`- [${f.solution.name}] **${f.name}** (id:${f.id}${f.parentId ? `, parent:${f.parentId}` : ""})`);
  }

  l.push(`\n### Catalogue d'API (${requests.length} requêtes)`);
  for (const r of requests) {
    const params = parseJson<{ key: string }[]>(r.params, []).map((p) => p.key);
    const pagination = parseJson<{ mode?: string }>(r.pagination, {}).mode;
    l.push(
      `- [${r.solution.name}${r.folder ? ` / ${r.folder.name}` : ""}] **${r.name}** (id:${r.id}) : \`${r.method} ${r.pathTemplate}\`` +
        (params.length ? ` · params ${params.join(", ")}` : "") +
        (pagination && pagination !== "none" ? ` · pagination ${pagination}` : "") +
        (r.capability ? ` · implémente \`${r.capability.key}\`` : "") +
        lueePar(r.capability?.key)
    );
  }

  if (sequences.length) {
    l.push(`\n### Séquences (${sequences.length})`);
    for (const s of sequences) {
      const etapes = parseJson<{ name?: string; role?: string }[]>(s.steps, []);
      l.push(
        `- [${s.solution.name}] **${s.name}** (id:${s.id}) : ${etapes.map((e) => `${e.name ?? "?"} (${e.role ?? "?"})`).join(" → ")}${s.capability ? ` · implémente \`${s.capability.key}\`` : ""}${lueePar(s.capability?.key)}`
      );
    }
  }

  if (dashboards.length || widgets.length) {
    l.push(`\n### Dashboards (${dashboards.length}) et widgets (${widgets.length})`);
    const titres = new Map(widgets.map((w) => [w.id, w.title]));
    // Widgets dans l'ordre : pour compléter un dashboard existant plutôt que d'en créer un autre.
    for (const d of dashboards) {
      const ids = parseJson<string[]>(d.widgetIds, []);
      l.push(`- Dashboard [${d.solution.name}] **${d.name}** (id:${d.id})${d.description ? ` — ${d.description}` : ""} : widgetIds ${JSON.stringify(ids)} (${ids.map((i) => titres.get(i) ?? "?").join(", ") || "vide"})`);
    }
    for (const w of widgets) {
      // Définition complète : sans elle, l'assistant ne voit ni les correspondances (et leur sévérité,
      // `couleur`), ni le filtre, ni les seuils — et ne peut ni les lire ni les conserver.
      const def = {
        aggregation: parseJson(w.aggregation, null),
        filter: w.filter ? parseJson(w.filter, null) : null,
        valueMappings: parseJson(w.valueMappings, []),
        severityField: w.severityField,
        compliance: w.compliance ? parseJson(w.compliance, null) : null,
        layout: parseJson(w.layout, null),
      };
      l.push(`- Widget [${w.solution.name}] **${w.title}** (id:${w.id}) : ${w.type} sur \`${w.capabilityKey}\` — \`${JSON.stringify(def)}\``);
    }
  }

  if (typesComparateur.length) {
    l.push(`\n### Types d'objets du comparateur (${typesComparateur.length}) — lecture seule, gérés par les kits`);
    for (const t of typesComparateur) l.push(`- [${t.solution.name}] **${t.label}** (\`${t.key}\`) : liste \`${t.listCapability}\`${t.detailCapability ? `, détail \`${t.detailCapability}\`` : ""}`);
  }

  if (scenarios.length) {
    l.push(`\n### Scénarios d'opérations en masse (${scenarios.length})`);
    for (const s of scenarios) l.push(`- **${s.name}** (id:${s.id})${s.description ? ` — ${s.description}` : ""} (${parseJson<unknown[]>(s.steps, []).length} étapes)`);
  }

  if (procedures.length) {
    l.push(`\n### Procédures (${procedures.length})`);
    for (const p of procedures) {
      const tags = parseTags(p.tags);
      const extrait = p.content.replace(/\s+/g, " ").trim().slice(0, 300);
      l.push(`- [${p.solution.name}] **${p.name}** (id:${p.id})${tags.length ? ` (tags : ${tags.join(", ")})` : ""}${extrait ? ` — ${extrait}…` : ""}`);
    }
  }

  l.push(`\n### Clients et environnements (${clients.length} clients)`);
  for (const c of clients) {
    const envs = c.environments.map((e) => `${e.solution.name} ${e.classification} « ${e.tenantName} » (id:${e.id})${e.active ? "" : " (désactivé)"}${e.demoTenant ? " (démo)" : ""}`);
    l.push(`- **${c.name}** (id:${c.id}) : ${envs.join(" ; ") || "aucun environnement"}`);
  }

  if (matrices.length) {
    l.push(`\n### Matrices de flux (${matrices.length})`);
    for (const m of matrices) {
      l.push(`- [${m.client.name}] matrice ${m.classification} (id:${m.id})`);
      for (const z of m.zones) l.push(`  - zone « ${z.name} » (id:${z.id}${z.parentId ? `, parent:${z.parentId}` : ""})`);
      for (const s of m.systems) l.push(`  - système « ${s.name} » (id:${s.id}${s.zoneId ? `, zone:${s.zoneId}` : ""})`);
    }
  }

  if (modeles.length) {
    l.push(`\n### Modèles de matrice (${modeles.length})`);
    for (const m of modeles) l.push(`- **${m.name}** (id:${m.id})${m.description ? ` — ${m.description}` : ""}`);
  }

  return tronquer(l.join("\n"), BUDGET_CONFIGURATION);
}

async function blocConnaissances(reglages: AssistantSettingsRow): Promise<string | null> {
  const fiches = await prisma.assistantKnowledge.findMany({ where: { active: true }, orderBy: { updatedAt: "desc" } });
  const parties: string[] = [];
  if (reglages.instructions.trim()) parties.push(`### Consignes permanentes du configurateur\n${reglages.instructions.trim()}`);
  if (fiches.length) {
    parties.push(
      `### Fiches (${fiches.length})\n` +
        fiches
          .map((f) => {
            const tags = parseTags(f.tags);
            return `#### ${f.title} (id:${f.id})${tags.length ? ` [${tags.join(", ")}]` : ""}\n${f.content.trim()}`;
          })
          .join("\n\n")
    );
  }
  return parties.length ? tronquer(parties.join("\n\n"), BUDGET_CONNAISSANCES) : null;
}

async function blocActivites(): Promise<string | null> {
  const lignes = await prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: ACTIVITES_MAX });
  if (!lignes.length) return null;
  return lignes
    .reverse()
    .map((a) => `- ${a.createdAt.toISOString().slice(0, 16).replace("T", " ")} · ${a.method} ${a.route}${a.label ? ` · « ${a.label} »` : ""}`)
    .join("\n");
}

/**
 * Détail de l'objet affiché, quand l'écran en désigne un : l'assistant peut alors répondre à
 * « corrige cette requête » sans que l'utilisateur la recopie.
 */
async function blocObjetAffiche(chemin: string): Promise<string | null> {
  const m =
    chemin.match(/^\/admin\/solutions\/([^/]+)$/) ??
    chemin.match(/^\/admin\/auth-methods\/([^/]+)$/) ??
    chemin.match(/^\/clients\/([^/]+)$/);
  if (!m || m[1] === "new") return null;
  const id = m[1];
  if (chemin.startsWith("/admin/solutions/")) {
    const s = await prisma.solution.findUnique({ where: { id }, include: { authMethod: true } });
    return s ? `Solution affichée : ${JSON.stringify({ name: s.name, formatUrlTenant: s.formatUrlTenant, formatUrlApi: s.formatUrlApi, authMethod: s.authMethod.name })}` : null;
  }
  if (chemin.startsWith("/admin/auth-methods/")) {
    const a = await prisma.authMethod.findUnique({ where: { id } });
    return a ? `Méthode d'authentification affichée « ${a.name} » :\n\`\`\`json\n${a.definition}\n\`\`\`` : null;
  }
  const c = await prisma.client.findUnique({ where: { id }, select: { name: true } });
  return c ? `Client affiché : « ${c.name} »` : null;
}

/** Libellés des boutons du chat, pour que l'assistant les cite tels que l'utilisateur les voit. */
const LIBELLES_EN: Record<string, string> = {
  Retenir: "Remember",
  Appliquer: "Apply",
  Lancer: "Run",
  Reprendre: "Resume",
  "Demander une correction": "Ask for a fix",
};

/**
 * Consigne de langue placée en dernier, et rédigée dans la langue visée : le contexte étant en
 * français, un message court ou ambigu (« v1 ? ») faisait sinon répondre en français.
 */
function consigneLangue(language: "fr" | "en"): string {
  return language === "en"
    ? "## Response language\nThe user's interface is in ENGLISH. Always write your answers in English, including headings, explanations and action-block titles, even though the instructions and data above are in French and even when the user's message is short or ambiguous. Switch language only if the user explicitly asks or clearly writes whole sentences in another language. Quote button and screen names with their English labels."
    : "## Langue de réponse\nL'interface de l'utilisateur est en FRANÇAIS. Réponds toujours en français, même si son message est court ou ambigu ; ne change de langue que s'il le demande ou écrit clairement des phrases entières dans une autre langue.";
}

function blocInterface(language: "fr" | "en"): string {
  if (language === "fr") {
    return "## Interface\nL'application est affichée en français : cite les boutons et les écrans avec leurs libellés français (Retenir, Appliquer, Lancer, Reprendre, Demander une correction).";
  }
  const libelles = Object.entries(LIBELLES_EN)
    .map(([fr, en]) => `« ${fr} » → **${en}**`)
    .join(", ");
  return `## Interface\nL'application est affichée en ANGLAIS. Quand tu cites un bouton ou un écran, utilise TOUJOURS son libellé anglais tel que l'utilisateur le voit, jamais le libellé français de ces instructions : ${libelles} ; écrans (menu) : Home, Clients, Supervision, Procedures, Bulk operations, Toolbox, Visualizers, Solutions, Authentication Methods, API catalog, API capabilities, Dashboards, Matrix templates, Import / Export, Settings, Assistant, Help guide.`;
}

export async function construirePromptSysteme(
  reglages: AssistantSettingsRow,
  page?: { path: string; title?: string },
  language: "fr" | "en" = "fr"
): Promise<string> {
  const sections: string[] = [PRESENTATION, blocInterface(language)];

  const connaissances = await blocConnaissances(reglages);
  if (connaissances) sections.push(`## Base de connaissances du configurateur\n${connaissances}`);

  if (reglages.includeConfiguration) sections.push(`## Configuration actuelle d'Identity Hub\n${await blocConfiguration()}`);

  if (reglages.actionsEnabled) sections.push(documentationActions(reglages.deletionsEnabled));
  if (reglages.actionsEnabled && reglages.autoApply) {
    sections.push(`## Mode automatique ACTIVÉ
L'utilisateur a choisi d'appliquer tes blocs d'actions SANS les valider : un bloc est exécuté dès la fin de ta réponse. En conséquence :
- N'ajoute un bloc que si l'utilisateur t'a demandé d'agir (créer, modifier, découvrir…), jamais pour une simple question ou une suggestion qu'il n'a pas demandée : dans ce cas, décris la proposition et demande-lui s'il la veut.
- Sois exact : vérifie les identifiants, les noms et les schémas, car rien ne sera relu avant écriture.
- Formule ta réponse au passé proche (« je crée… », « j'ajoute… ») plutôt que de lui demander de cliquer ; le résultat de l'application t'est rapporté au tour suivant.
- Restent soumis à sa validation (le bloc entier n'est pas appliqué) : un bloc invalide, une création d'environnement (credentials à saisir), une découverte dont l'appel exige une confirmation, et TOUTE suppression. Dis-le-lui dans ce cas.
- Une découverte appliquée ajoute d'office au contrat les nouveaux champs de premier niveau ; les sous-champs (\`objet.cle\`) restent à cocher dans la carte.`);
  }

  // OpenAI en Chat Completions : pas d'outil de recherche web, la section est omise (issue #1).
  const webDisponible = reglages.webAccess && !(reglages.provider === "openai" && reglages.openaiApi === "chat");
  if (webDisponible) {
    const domaines = reglages.webDomains.split(/\s+/).filter(Boolean);
    const outils =
      reglages.provider === "openai"
        ? `Tu disposes de la recherche web${domaines.length ? `, limitée à : ${domaines.join(", ")}` : ""}.`
        : reglages.provider === "codex"
          ? `Tu disposes de la recherche web${domaines.length ? `. Ne consulte QUE ces domaines : ${domaines.join(", ")}` : ""}.`
        : `Tu disposes de WebSearch (recherche) et de WebFetch (lecture d'une page)${domaines.length ? `, WebFetch étant limité à : ${domaines.join(", ")}` : ""}.`;
    sections.push(`## Documentation en ligne
${outils} Utilise-les selon l'étape 3 de la méthode de travail : pour VÉRIFIER une API d'éditeur (chemin, version, paramètres, champs) qui n'est pas déjà dans le catalogue ou dont tu doutes, en particulier quand l'utilisateur évoque un changement récent — pas pour ce que la configuration montre déjà. Cite les URL consultées à la fin de ta réponse. N'envoie jamais de donnée du tenant (noms de clients, identifiants, valeurs) dans une recherche. Si une page n'est pas accessible, dis-le et appuie-toi sur le résultat de recherche.`);
  }

  if (reglages.activityLogEnabled) {
    const activites = await blocActivites();
    if (activites) sections.push(`## Activités récentes du configurateur (de la plus ancienne à la plus récente)\n${activites}`);
  }

  if (page?.path) {
    const objet = await blocObjetAffiche(page.path).catch(() => null);
    sections.push(
      `## Écran ouvert\nChemin \`${page.path}\`${page.title ? ` — « ${page.title} »` : ""}${objet ? `\n${objet}` : ""}`
    );
  }

  sections.push(`Date du jour : ${new Date().toISOString().slice(0, 10)}.`);
  sections.push(consigneLangue(language));
  return sections.join("\n\n");
}
