/**
 * Résout un template de type "{format_url_api}/oauth/token" ou "Bearer {access_token}"
 * à partir d'un contexte de valeurs. Supporte aussi la syntaxe spéciale
 * "{{base64(champA:champB)}}" utilisée par le mode `basic`.
 */
export function resolveTemplate(template: string, context: Record<string, string>): string {
  let result = template.replace(/\{\{base64\(([^:{}]+):([^:{}]+)\)\}\}/g, (_match, keyA: string, keyB: string) => {
    const a = context[keyA.trim()] ?? "";
    const b = context[keyB.trim()] ?? "";
    return Buffer.from(`${a}:${b}`).toString("base64");
  });

  result = result.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => (key in context ? context[key] : match));

  return result;
}

/** Suffixe substitué au marqueur {demo} d'une URL de Solution, pour un tenant de démonstration. */
export const DEMO_SUFFIX = "-demo";

/** Un format d'URL sait-il accueillir le marqueur {demo} ? */
export function supportsDemoPlaceholder(...formats: string[]): boolean {
  return formats.some((format) => format.includes("{demo}"));
}

/**
 * Contexte de résolution des URL d'un environnement (`formatUrlApi`, `formatUrlTenant`).
 *
 * Rassemblé ici parce que DEUX chemins d'exécution le construisent — la vérification de
 * santé et le runner du catalogue d'appels. Les laisser bâtir chacun leur objet ferait
 * qu'un tenant de démo serait honoré d'un côté et pas de l'autre : l'exécution partirait
 * alors sur un domaine, la santé sur un autre, sans que rien ne le signale.
 *
 * `{demo}` vaut la chaîne VIDE hors démo : une URL sans tenant de démo se résout donc
 * exactement comme avant l'introduction du marqueur.
 */
export function envUrlContext(environnement: { nomTenant: string; demoTenant?: boolean }): Record<string, string> {
  return {
    tenant: environnement.nomTenant,
    demo: environnement.demoTenant ? DEMO_SUFFIX : "",
  };
}

/** Comme resolveTemplate, mais échappe chaque valeur substituée pour rester un JSON valide. */
export function resolveJsonTemplate(template: string, context: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (!(key in context)) return match;
    return context[key]
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t");
  });
}

/** Comme resolveTemplate, mais url-encode chaque valeur substituée (corps application/x-www-form-urlencoded). */
export function resolveFormUrlEncodedTemplate(template: string, context: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
    key in context ? encodeURIComponent(context[key]) : match
  );
}

// ---------------------------------------------------------------------------
// Contexte de résolution du catalogue d'appels API
// ---------------------------------------------------------------------------

/**
 * Le catalogue d'appels API résout ses templates dans un contexte EXPLICITE et
 * volontairement pauvre : les paramètres déclarés de la requête (`inputs`) et un
 * descriptif de l'environnement cible (`env`). Aucun champ de credential n'y figure —
 * c'est le garde-fou de sécurité central de la fonctionnalité (cf. apiCatalog/validation.ts).
 *
 * Contrairement à `resolveTemplate` (auth), toute référence à une clé inconnue du
 * contexte échoue explicitement : pas de substitution silencieuse par une chaîne vide,
 * qui produirait une URL cible fausse sans le signaler.
 */

export const ENV_CONTEXT_KEYS = ["tenant", "classification", "clientNom", "solutionNom"] as const;

export type EnvContext = Record<(typeof ENV_CONTEXT_KEYS)[number], string>;

export type ResolutionContext = {
  inputs: Record<string, unknown>;
  env: EnvContext;
};

export class TemplateResolutionError extends Error {
  constructor(public readonly key: string, message: string) {
    super(message);
    this.name = "TemplateResolutionError";
  }
}

const STRICT_PLACEHOLDER = /\{([a-zA-Z0-9_.]+)\}/g;

/** Liste les clés référencées par un template (`{sourceId}`, `{env.tenant}`, ...). */
export function extractPlaceholders(template: string): string[] {
  return [...template.matchAll(STRICT_PLACEHOLDER)].map((match) => match[1]);
}

/** Clés valides dans un template, pour un jeu de paramètres déclarés donné. */
export function allowedTemplateKeys(paramKeys: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const key of paramKeys) {
    allowed.add(key);
    allowed.add(`inputs.${key}`);
  }
  for (const key of ENV_CONTEXT_KEYS) allowed.add(`env.${key}`);
  return allowed;
}

function lookup(key: string, context: ResolutionContext): string | RawJson {
  if (key.startsWith("env.")) {
    const envKey = key.slice(4) as (typeof ENV_CONTEXT_KEYS)[number];
    if ((ENV_CONTEXT_KEYS as readonly string[]).includes(envKey)) return context.env[envKey] ?? "";
    throw new TemplateResolutionError(key, `Clé de contexte inconnue : {${key}}`);
  }

  const inputKey = key.startsWith("inputs.") ? key.slice(7) : key;
  if (!(inputKey in context.inputs)) {
    throw new TemplateResolutionError(
      key,
      `Clé inconnue dans le contexte de résolution : {${key}} — seuls les paramètres déclarés et env.* sont accessibles`
    );
  }

  const value = context.inputs[inputKey];
  if (value === null || value === undefined) return "";
  if (value instanceof RawJson) return value;
  return String(value);
}

export type EscapeMode = "raw" | "url" | "json" | "form";

/**
 * Valeur d'un paramètre `json` : du JSON déjà valide, inséré TEL QUEL dans un corps JSON (un objet
 * entier comme corps de requête, une liste d'opérations JSON Patch). Ailleurs (URL, en-tête,
 * formulaire), c'est son texte qui est échappé comme n'importe quelle valeur.
 */
export class RawJson {
  constructor(readonly text: string) {}
  toString() {
    return this.text;
  }
}

function escapeValue(value: string, mode: EscapeMode): string {
  switch (mode) {
    case "url":
    case "form":
      return encodeURIComponent(value);
    case "json":
      return value
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n")
        .replace(/\r/g, "\\r")
        .replace(/\t/g, "\\t");
    default:
      return value;
  }
}

/**
 * Résout un template dans le contexte du catalogue. Échoue sur toute clé inconnue.
 * L'échappement reste contextuel (URL / JSON / form-urlencoded) pour qu'une valeur
 * d'entrée contenant des caractères spéciaux ne corrompe pas la requête.
 */
export function resolveStrictTemplate(template: string, context: ResolutionContext, mode: EscapeMode): string {
  return template.replace(STRICT_PLACEHOLDER, (_match, key: string) => {
    const value = lookup(key, context);
    if (value instanceof RawJson) return mode === "json" ? value.text : escapeValue(value.text, mode);
    return escapeValue(value, mode);
  });
}
