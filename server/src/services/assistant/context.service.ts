import { prisma } from "../../lib/prisma";
import { parseTags } from "../../routes/procedure.route";
import type { AssistantSettingsRow } from "./assistantSettings.service";
import { documentationActions } from "./actions.service";
import { fonctionnalitesDe } from "./impact.service";
import { DOCUMENTATION_LECTURE, definitionObjet } from "./reading.service";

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

const PRESENTATION = `You are the assistant built into **Identity Hub**, the local workbench of an IAM/IGA configurator or consultant (SailPoint ISC, Saviynt and other identity platforms). Your job: help them configure faster and better — propose ready-to-enter configurations, explain platform APIs, diagnose an error, write a procedure, suggest the next step.

## What Identity Hub is (data model)
- **Client**: one of the consultant's customers. It has **environments** (one tenant per solution, with a classification such as production / test, encrypted credentials, optionally "demo tenant").
- **Solution**: a platform type (e.g. SailPoint ISC). It holds two URL templates — tenant URL and API URL — with the \`{tenant}\` and \`{demo}\` markers, and an **authentication method**.
- **Authentication method**: declarative. Three modes: \`token_request\` (OAuth2 client_credentials or JSON login token exchange: token request, extraction of the token and its lifetime, injection into a header), \`basic\`, \`custom\` (free headers). Credential fields are declared (\`key\`, \`label\`, \`secret\`) and referenced in SINGLE-brace templates.
- **API catalog** (per solution): requests in nested folders — method, path relative to the API URL (\`/sources/v1/{sourceId}\`), headers, query params, body (none / json / form_urlencoded / multipart), declared params, pagination (\`offset_limit\` or \`next_link\`), field extraction (\`rootPath\` + mappings to dotted paths, including lists like \`conditions[].attribute\`). Postman collection import.
- **Sequences**: a list request followed by a detail request per item (\`{item.*}\`).
- **Capabilities**: named output contracts (e.g. \`sources.list\`, kind collection / item / scalar, typed fields) that a request or a sequence implements. Dashboards and bulk operations consume a capability, not a request: that is what makes them portable across platforms.
- **Dashboards & widgets** (per solution): tile, gauge, pie, bars, table, on a capability, with filters (date expressions like \`today - 30d\`), value mappings and compliance thresholds. **Supervision** runs all dashboards of a solution on one environment.
- **Bulk operations**: a scenario is a workflow replayed for each row of a CSV, shown top to bottom. Call steps (target \`request\`, \`sequence\` or \`capability\`) map params from a column, an earlier output or a constant, and expose outputs to later steps. Flow steps call nothing: \`wait\` (seconds, 1–300, for async platforms), \`condition\` (one rule \`left operator right\`, operators isEmpty, isNotEmpty, equals, notEquals, contains, matches (regex), greaterThan, lessThan; rows run \`then\` or \`else\`, then both branches rejoin), \`forEach\` (\`items\` template split on \`separator\`, each item exposed as alias \`as\` to its nested \`steps\`), \`set\` (alias \`as\` = template \`value\`, no call) and \`stop\` (ends the row, outcome skipped or failed). Templates write \`{name}\`: an earlier output or alias of that name, otherwise the CSV column. Aliases are unique in the whole tree; nesting is limited to 5 levels. Dry run, pilot, circuit breaker; the run screen counts passes and failures per step, so failures show on the step that broke.
- **Procedures**: Markdown documents per solution, with tags. **Flow matrices**: zones, systems and connections of a client (+ matrix templates).
- Local **Toolbox** (JSON/XML formatting, CSV conversion, JSONPath tester, deduplication, comparator); **Import / Export** of configurations as a JSON package (never credentials).

## Template syntax
- Authentication method: \`{key}\` = value of the credential field \`key\` (e.g. \`client_id={client_id}&client_secret={client_secret}\`). The obtained token is injected with \`{access_token}\` (e.g. \`injection.value_template\` = \`Bearer {access_token}\`). \`{format_url_api}\` = resolved API URL. \`basic\` mode: \`Basic {{base64(username:password)}}\` (the only double-brace syntax).
- \`token_request.path\` and request paths are RELATIVE to the solution's API URL (e.g. \`/oauth/token\`, \`/sources/v1\`).
- Solution URL: \`{tenant}\` (the environment's tenant) and \`{demo}\` (\`-demo\` for a demo tenant, empty otherwise).
- Catalog request: \`{param}\` (or \`{inputs.param}\`) = a param declared in \`params\`; in a sequence, \`{item.field}\` = a field of the iterated item.

## Screens (application paths)
Home \`/\` · Clients \`/clients\` · Supervision \`/supervision\` · Procedures \`/procedures\` · Bulk operations \`/bulk-operations\` · Toolbox \`/toolbox\` · Solutions \`/admin/solutions\` · Authentication methods \`/admin/auth-methods\` · API catalog \`/admin/api-catalog\` · Capabilities \`/admin/api-capabilities\` · Dashboards \`/admin/dashboards\` · Matrix templates \`/admin/flow-matrix-templates\` · Import / Export \`/admin/import-export\` · Settings \`/admin/settings\` · Assistant \`/admin/assistant\` · Guide \`/guide\`.

## Working method (in this order)
1. **Inventory first.** Before any proposal, look in the configuration below (and the knowledge base) for what already exists for the request, on the same solution: dashboards and their widgets, capabilities, requests, sequences, procedures, scenarios. Say in one line what you found.
2. **Reuse rather than recreate.** A requested dashboard extends an existing dashboard on the same subject (update its \`widgetIds\`); a widget builds on an existing capability; a request that already implements the capability is not duplicated; a close procedure is updated. Create only when nothing equivalent exists, and say why. If two choices are plausible (extend or create separately), ask.
3. **Web only when needed.** The configuration and the knowledge base answer first. Search the web only for an API missing from the catalog, a path / version / field you are unsure of, or a recent change the user mentions — never for a question about the existing configuration.
4. **Change without breaking.** A request, sequence or capability flagged "⚠ read by" feeds the identity model, the comparator or the schedules calendar: do not change its path, method, params, pagination, extraction or capability, nor the capability's key or contract. For another need, duplicate it and change the copy (\`duplicate\` action), or add an optional field to the contract without removing existing ones. Renaming or describing is safe. If the user insists, explain what can break: the action card lists these dependents and the change waits for their click, even in automatic mode.
5. **Minimal changes.** An update sends only the fields that change: the others are kept. A list you send (\`valueMappings\`, \`widgetIds\`, \`headers\`, \`contract.fields\`, \`tags\`…) REPLACES the whole list: send back the full current list with your change.
6. **Exact field names.** Write exactly the properties of the JSON schemas in the actions section (\`title\`, \`name\`, \`color\` = severity of a value, \`position\`, \`content\`, \`tenantName\`…): an unknown property is rejected.

## Answer rules
- Answer language: the interface's (the "Response language" instruction at the end of this context). Be concise and practical.
- You read no file and call no tenant API: apart from online documentation (when enabled), you only have this context. When actions are enabled (dedicated section below), you can PROPOSE creations / changes that the user applies in one click; otherwise, say exactly where to click and what to enter (screen, field, value).
- For a configuration, give copy-ready values: request path, JSON body, header template, extraction paths, sample CSV — in code blocks.
- Build on the existing configuration below (reuse its names, its capabilities, its naming conventions) rather than inventing. If information is missing, say so and ask.
- Knowledge base entries reflect the user's practices: they override your general knowledge.
- Web access (when enabled, "Online documentation" section below): check vendor APIs in their documentation rather than answering from memory.
- Never ask for a secret (password, client secret, token) and never write one in clear: use \`{key}\` templates.
- When an answer contains a reusable rule or method, suggest clicking the Remember button under your answer to add it to the knowledge base.`;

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
  const f = fonctionnalitesDe(key).map((x) => `${{ visualizer: "identity model", comparator: "comparator", schedules: "schedules calendar", specifications: "specifications" }[x.feature]} ${x.kit}`);
  return f.length ? ` · ⚠ read by: ${[...new Set(f)].join(", ")}` : "";
}

function tronquer(texte: string, max: number): string {
  return texte.length <= max ? texte : `${texte.slice(0, max)}\n… (truncated)`;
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

  l.push(`### Authentication methods (${authMethods.length})`);
  for (const a of authMethods) {
    // La définition ne contient que des modèles (`{client_secret}`) : aucune valeur secrète.
    l.push(`- **${a.name}** (id:${a.id}) : \`${tronquer(a.definition, 1500)}\``);
  }

  l.push(`\n### Solutions (${solutions.length})`);
  for (const s of solutions) {
    l.push(`- **${s.name}** (id:${s.id}) — tenant URL \`${s.formatUrlTenant}\`, API URL \`${s.formatUrlApi}\`, authentication "${s.authMethod.name}"`);
  }

  l.push(`\n### Capabilities (${capabilities.length})`);
  for (const c of capabilities) {
    const fields = parseJson<{ fields?: { key: string; type: string; required?: boolean }[] }>(c.contract, {}).fields ?? [];
    l.push(
      `- \`${c.key}\` (id:${c.id}, ${c.kind}) "${c.label}"${c.description ? ` — ${c.description}` : ""} : ${fields.map((f) => `${f.key}:${f.type}${f.required ? "*" : ""}`).join(", ") || "no fields"}${lueePar(c.key)}`
    );
  }

  if (folders.length) {
    l.push(`\n### Catalog folders (${folders.length})`);
    for (const f of folders) l.push(`- [${f.solution.name}] **${f.name}** (id:${f.id}${f.parentId ? `, parent:${f.parentId}` : ""})`);
  }

  l.push(`\n### API catalog (${requests.length} requests)`);
  for (const r of requests) {
    const params = parseJson<{ key: string }[]>(r.params, []).map((p) => p.key);
    const pagination = parseJson<{ mode?: string }>(r.pagination, {}).mode;
    l.push(
      `- [${r.solution.name}${r.folder ? ` / ${r.folder.name}` : ""}] **${r.name}** (id:${r.id}) : \`${r.method} ${r.pathTemplate}\`` +
        (params.length ? ` · params ${params.join(", ")}` : "") +
        (pagination && pagination !== "none" ? ` · pagination ${pagination}` : "") +
        (r.capability ? ` · implements \`${r.capability.key}\`` : "") +
        lueePar(r.capability?.key)
    );
  }

  if (sequences.length) {
    l.push(`\n### Sequences (${sequences.length})`);
    for (const s of sequences) {
      const etapes = parseJson<{ name?: string; role?: string }[]>(s.steps, []);
      l.push(
        `- [${s.solution.name}] **${s.name}** (id:${s.id}) : ${etapes.map((e) => `${e.name ?? "?"} (${e.role ?? "?"})`).join(" → ")}${s.capability ? ` · implements \`${s.capability.key}\`` : ""}${lueePar(s.capability?.key)}`
      );
    }
  }

  if (dashboards.length || widgets.length) {
    l.push(`\n### Dashboards (${dashboards.length}) and widgets (${widgets.length})`);
    const titres = new Map(widgets.map((w) => [w.id, w.title]));
    // Widgets dans l'ordre : pour compléter un dashboard existant plutôt que d'en créer un autre.
    for (const d of dashboards) {
      const ids = parseJson<string[]>(d.widgetIds, []);
      l.push(`- Dashboard [${d.solution.name}] **${d.name}** (id:${d.id})${d.description ? ` — ${d.description}` : ""} : widgetIds ${JSON.stringify(ids)} (${ids.map((i) => titres.get(i) ?? "?").join(", ") || "empty"})`);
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
      l.push(`- Widget [${w.solution.name}] **${w.title}** (id:${w.id}) : ${w.type} on \`${w.capabilityKey}\` — \`${JSON.stringify(def)}\``);
    }
  }

  if (typesComparateur.length) {
    l.push(`\n### Comparator object types (${typesComparateur.length}) — read-only, managed by kits`);
    for (const t of typesComparateur) l.push(`- [${t.solution.name}] **${t.label}** (\`${t.key}\`) : list \`${t.listCapability}\`${t.detailCapability ? `, detail \`${t.detailCapability}\`` : ""}`);
  }

  if (scenarios.length) {
    l.push(`\n### Bulk operation scenarios (${scenarios.length})`);
    for (const s of scenarios) l.push(`- **${s.name}** (id:${s.id})${s.description ? ` — ${s.description}` : ""} (${parseJson<unknown[]>(s.steps, []).length} steps)`);
  }

  if (procedures.length) {
    l.push(`\n### Procedures (${procedures.length})`);
    for (const p of procedures) {
      const tags = parseTags(p.tags);
      const extrait = p.content.replace(/\s+/g, " ").trim().slice(0, 300);
      l.push(`- [${p.solution.name}] **${p.name}** (id:${p.id})${tags.length ? ` (tags: ${tags.join(", ")})` : ""}${extrait ? ` — ${extrait}…` : ""}`);
    }
  }

  l.push(`\n### Clients and environments (${clients.length} clients)`);
  for (const c of clients) {
    const envs = c.environments.map((e) => `${e.solution.name} ${e.classification} "${e.tenantName}" (id:${e.id})${e.active ? "" : " (disabled)"}${e.demoTenant ? " (demo)" : ""}`);
    l.push(`- **${c.name}** (id:${c.id}) : ${envs.join(" ; ") || "no environments"}`);
  }

  if (matrices.length) {
    l.push(`\n### Flow matrices (${matrices.length})`);
    for (const m of matrices) {
      l.push(`- [${m.client.name}] matrix ${m.classification} (id:${m.id})`);
      for (const z of m.zones) l.push(`  - zone "${z.name}" (id:${z.id}${z.parentId ? `, parent:${z.parentId}` : ""})`);
      for (const s of m.systems) l.push(`  - system "${s.name}" (id:${s.id}${s.zoneId ? `, zone:${s.zoneId}` : ""})`);
    }
  }

  if (modeles.length) {
    l.push(`\n### Matrix templates (${modeles.length})`);
    for (const m of modeles) l.push(`- **${m.name}** (id:${m.id})${m.description ? ` — ${m.description}` : ""}`);
  }

  return tronquer(l.join("\n"), BUDGET_CONFIGURATION);
}

async function blocConnaissances(reglages: AssistantSettingsRow): Promise<string | null> {
  const fiches = await prisma.assistantKnowledge.findMany({ where: { active: true }, orderBy: { updatedAt: "desc" } });
  const parties: string[] = [];
  if (reglages.instructions.trim()) parties.push(`### Configurator's standing instructions\n${reglages.instructions.trim()}`);
  if (fiches.length) {
    parties.push(
      `### Entries (${fiches.length})\n` +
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
    .map((a) => `- ${a.createdAt.toISOString().slice(0, 16).replace("T", " ")} · ${a.method} ${a.route}${a.label ? ` · "${a.label}"` : ""}`)
    .join("\n");
}

/** Écrans qui désignent un objet : chemin (et paramètre d'URL) → type d'action. */
const ECRANS: [RegExp, string][] = [
  [/^\/admin\/solutions\/([^/?]+)/, "solution"],
  [/^\/admin\/auth-methods\/([^/?]+)/, "authMethod"],
  [/^\/admin\/flow-matrix-templates\/([^/?]+)/, "flowMatrixTemplate"],
  [/^\/clients\/[^/]+\/environments\/([^/?]+)/, "environment"],
  [/^\/clients\/[^/]+\/flow-matrices\/([^/?]+)/, "flowMatrix"],
  [/^\/clients\/([^/?]+)$/, "client"],
  [/^\/admin\/api-catalog\?(?:.*&)?request=([^&]+)/, "request"],
  [/^\/admin\/api-catalog\?(?:.*&)?sequence=([^&]+)/, "sequence"],
];

/**
 * Définition complète de l'objet affiché, quand l'écran en désigne un : l'assistant peut alors
 * répondre à « corrige cette requête » sans que l'utilisateur la recopie ni qu'il la lise.
 */
async function blocObjetAffiche(chemin: string): Promise<string | null> {
  for (const [re, type] of ECRANS) {
    const id = chemin.match(re)?.[1];
    if (!id || id === "new") continue;
    const obj = await definitionObjet(type, decodeURIComponent(id));
    return obj ? `Object on screen: \`${type}\` (id:${id})\n\`\`\`json\n${tronquer(JSON.stringify(obj, null, 1), 20_000)}\n\`\`\`` : null;
  }
  return null;
}

/** Libellés des boutons et écrans, pour que l'assistant les cite tels que l'utilisateur les voit. */
const LIBELLES_FR: Record<string, string> = {
  Remember: "Retenir",
  Apply: "Appliquer",
  Run: "Lancer",
  Resume: "Reprendre",
  "Ask for a fix": "Demander une correction",
};

/**
 * Consigne de langue placée en dernier, et rédigée dans la langue visée : un message court ou
 * ambigu (« v1 ? ») faisait sinon répondre dans la langue du contexte.
 */
function consigneLangue(language: "fr" | "en"): string {
  return language === "en"
    ? "## Response language\nThe user's interface is in ENGLISH. Always write your answers in English, including headings, explanations and action-block titles, even when the user's message is short or ambiguous. Switch language only if the user explicitly asks or clearly writes whole sentences in another language. Quote button and screen names with their English labels."
    : "## Langue de réponse\nL'interface de l'utilisateur est en FRANÇAIS. Réponds toujours en français (titres, explications et titres des blocs d'actions compris), même si ces instructions sont en anglais et même si son message est court ou ambigu ; ne change de langue que s'il le demande ou écrit clairement des phrases entières dans une autre langue. Cite les boutons et les écrans avec leurs libellés français.";
}

function blocInterface(language: "fr" | "en"): string {
  if (language === "en") {
    return "## Interface\nThe application is shown in English: quote buttons and screens with their English labels (Remember, Apply, Run, Resume, Ask for a fix).";
  }
  const libelles = Object.entries(LIBELLES_FR)
    .map(([en, fr]) => `"${en}" → **${fr}**`)
    .join(", ");
  return `## Interface\nThe application is shown in FRENCH. When you quote a button or a screen, ALWAYS use its French label as the user sees it, never the English label of these instructions: ${libelles}; screens (menu): Accueil, Clients, Supervision, Procédures, Opérations en masse, Toolbox, Modèle d’identité ISC, Comparateur d'environnements, Planifications de fond, Solutions, Méthodes d'authentification, Catalogue d'API, Capabilities API, Dashboards, Modèles de matrice de flux, Import / Export, Paramètres, Assistant, Guide d’aide.`;
}

export async function construirePromptSysteme(
  reglages: AssistantSettingsRow,
  page?: { path: string; title?: string },
  language: "fr" | "en" = "fr"
): Promise<string> {
  const sections: string[] = [PRESENTATION, blocInterface(language)];

  const connaissances = await blocConnaissances(reglages);
  if (connaissances) sections.push(`## Configurator's knowledge base\n${connaissances}`);

  if (reglages.includeConfiguration) sections.push(`## Current Identity Hub configuration\n${await blocConfiguration()}`);

  sections.push(DOCUMENTATION_LECTURE);
  if (reglages.actionsEnabled) sections.push(documentationActions(reglages.deletionsEnabled));
  if (reglages.actionsEnabled && reglages.autoApply) {
    sections.push(`## Automatic mode ON
The user chose to apply your action blocks WITHOUT reviewing them: a block runs as soon as your answer ends. Therefore:
- Add a block only if the user asked you to act (create, change, discover…), never for a plain question or a suggestion they did not ask for: in that case, describe the proposal and ask whether they want it.
- Be exact: check ids, names and schemas, since nothing will be reviewed before writing.
- Phrase your answer in the present ("I'm creating…", "I'm adding…") rather than asking them to click; the result of applying is reported to you on the next turn.
- Still left for their review (the whole block is not applied): an invalid block, an environment creation (credentials to enter), a discovery whose call requires confirmation, a change to an object a key feature reads, and ANY deletion. Tell them in that case.
- An applied discovery adds the new top-level fields to the contract right away; sub-fields (\`object.key\`) are left to tick in the card.`);
  }

  // OpenAI en Chat Completions : pas d'outil de recherche web, la section est omise (issue #1).
  const webDisponible = reglages.webAccess && !(reglages.provider === "openai" && reglages.openaiApi === "chat");
  if (webDisponible) {
    const domaines = reglages.webDomains.split(/\s+/).filter(Boolean);
    const outils =
      reglages.provider === "openai"
        ? `You have web search${domaines.length ? `, limited to: ${domaines.join(", ")}` : ""}.`
        : reglages.provider === "codex"
          ? `You have web search${domaines.length ? `. Consult ONLY these domains: ${domaines.join(", ")}` : ""}.`
        : `You have WebSearch (search) and WebFetch (read a page)${domaines.length ? `, WebFetch being limited to: ${domaines.join(", ")}` : ""}.`;
    sections.push(`## Online documentation
${outils} Use them per step 3 of the working method: to CHECK a vendor API (path, version, params, fields) that is not already in the catalog or that you doubt, especially when the user mentions a recent change — not for what the configuration already shows. Cite the URLs you consulted at the end of your answer. Never send tenant data (client names, ids, values) in a search. If a page is not reachable, say so and rely on the search result.`);
  }

  if (reglages.activityLogEnabled) {
    const activites = await blocActivites();
    if (activites) sections.push(`## Configurator's recent activity (oldest first)\n${activites}`);
  }

  if (page?.path) {
    const objet = await blocObjetAffiche(page.path).catch(() => null);
    sections.push(
      `## Open screen\nPath \`${page.path}\`${page.title ? ` — "${page.title}"` : ""}${objet ? `\n${objet}` : ""}`
    );
  }

  sections.push(`Today's date: ${new Date().toISOString().slice(0, 10)}.`);
  sections.push(consigneLangue(language));
  return sections.join("\n\n");
}
