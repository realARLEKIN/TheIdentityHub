/**
 * Analyse statique (au mieux) du code BeanShell d'une règle ISC : quelles données lit-elle ?
 *
 * Reconnaît les appels usuels des règles IdentityAttribute, AttributeGenerator et de connecteur :
 *
 *   link.getAttribute("X")                       → attribut de compte X (source du compte lu)
 *   identity.getAttribute("X"), getStringAttribute  → attribut d'identité X
 *   idn.getAccountAttribute("Source", id, "X")   → attribut de compte X de « Source »
 *   idn.getRawAccountAttribute("Source", id, "X")
 *
 * Les commentaires sont ignorés (une ligne commentée n'est pas une lecture) et les chaînes sont
 * respectées (une URL « http://… » n'ouvre pas de commentaire). Un argument qui est une variable
 * initialisée par une constante (`String a = "mail";`) est résolu ; tout autre argument calculé
 * rend l'entrée « dynamique » : elle ne peut pas être lue, et c'est signalé.
 */

/** Position [début, fin) de l'appel dans le code d'origine — pour le surligner. */
export type Span = [number, number];

export type RuleInput =
  | { kind: "account"; attribute: string; source?: string; call: string; span: Span }
  | { kind: "identity"; attribute: string; call: string; span: Span };

export type RuleAnalysis = {
  inputs: RuleInput[];
  /** Appels reconnus dont un argument n'a pas pu être résolu en constante. */
  dynamicCalls: { call: string; span: Span }[];
  /** Valeurs littérales retournées (`return "active";`). */
  returnedValues: string[];
};

/**
 * Neutralise les commentaires `//` et `/* … *\/` (remplacés par des espaces, sauts de ligne
 * conservés) sans toucher aux chaînes : la longueur est préservée, donc les positions trouvées
 * dans le texte nettoyé valent aussi dans le code d'origine.
 */
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '"' || c === "'") {
      const quote = c;
      let j = i + 1;
      while (j < src.length && src[j] !== quote && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") {
        out += " ";
        i++;
      }
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      // Les sauts de ligne sont conservés : les positions de ligne restent comparables.
      out += src.slice(i, end < 0 ? src.length : end + 2).replace(/[^\n]/g, " ");
      i = end < 0 ? src.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Arguments d'un appel à partir de la parenthèse ouvrante (parenthèses imbriquées et chaînes gérées). */
function readArgs(src: string, open: number): { args: string[]; end: number } | null {
  const args: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      cur += src.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === "(") {
      depth++;
      if (depth === 1) continue;
    } else if (c === ")") {
      depth--;
      if (depth === 0) {
        if (cur.trim() || args.length) args.push(cur.trim());
        return { args, end: i };
      }
    } else if (c === "," && depth === 1) {
      args.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  return null;
}

const STRING_LITERAL = /^"((?:[^"\\]|\\.)*)"$/;
const unescape = (s: string) => s.replace(/\\(.)/g, "$1");

/** Constantes `String x = "…";` (y compris `final`) — pour résoudre un argument passé par variable. */
function constants(src: string): Map<string, string> {
  const map = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const m of src.matchAll(/\b(?:final\s+)?String\s+([A-Za-z_]\w*)\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g)) {
    map.set(m[1], unescape(m[2]));
    seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
  }
  // Une variable réaffectée n'est plus une constante fiable.
  for (const m of src.matchAll(/\b([A-Za-z_]\w*)\s*=(?!=)/g)) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
  for (const [k, n] of seen) if (n > 2) map.delete(k);
  return map;
}

const CALLS: Record<string, { receiver: "link" | "identity" | "idn"; account?: boolean }> = {
  "link.getAttribute": { receiver: "link", account: true },
  "link.getAttributeValue": { receiver: "link", account: true },
  "identity.getAttribute": { receiver: "identity" },
  "identity.getStringAttribute": { receiver: "identity" },
  "identity.getAttributeValue": { receiver: "identity" },
  "idn.getAccountAttribute": { receiver: "idn", account: true },
  "idn.getRawAccountAttribute": { receiver: "idn", account: true },
};

export function analyzeRuleSource(source: string | null | undefined): RuleAnalysis {
  const result: RuleAnalysis = { inputs: [], dynamicCalls: [], returnedValues: [] };
  if (!source) return result;
  const src = stripComments(source);
  const consts = constants(src);
  const literal = (arg: string | undefined): string | null => {
    if (arg === undefined) return null;
    const m = arg.match(STRING_LITERAL);
    if (m) return unescape(m[1]);
    if (/^[A-Za-z_]\w*$/.test(arg) && consts.has(arg)) return consts.get(arg)!;
    return null;
  };

  const seen = new Set<string>();
  for (const m of src.matchAll(/\b(link|identity|idn)\s*\.\s*(getAttribute|getStringAttribute|getAttributeValue|getAccountAttribute|getRawAccountAttribute)\s*\(/g)) {
    const key = `${m[1]}.${m[2]}`;
    const spec = CALLS[key];
    if (!spec) continue;
    const parsed = readArgs(src, m.index! + m[0].length - 1);
    if (!parsed) continue;
    const call = `${key}(${parsed.args.join(", ")})`;
    const span: Span = [m.index!, parsed.end + 1];
    let input: RuleInput | null = null;
    if (spec.receiver === "idn") {
      // getAccountAttribute(applicationName, nativeIdentity, attributeName)
      const source = literal(parsed.args[0]);
      const attribute = literal(parsed.args[parsed.args.length - 1]);
      if (parsed.args.length >= 2 && attribute) input = { kind: "account", attribute, source: source ?? undefined, call, span };
      if (!attribute || !source) result.dynamicCalls.push({ call, span });
    } else {
      const attribute = literal(parsed.args[0]);
      if (attribute) input = spec.account ? { kind: "account", attribute, call, span } : { kind: "identity", attribute, call, span };
      else result.dynamicCalls.push({ call, span });
    }
    if (!input) continue;
    const id = `${input.kind}:${input.kind === "account" ? (input.source ?? "") : ""}:${input.attribute}`;
    if (seen.has(id)) continue;
    seen.add(id);
    result.inputs.push(input);
  }

  for (const m of src.matchAll(/\breturn\s+"((?:[^"\\]|\\.)*)"\s*;/g)) {
    const v = unescape(m[1]);
    if (!result.returnedValues.includes(v)) result.returnedValues.push(v);
  }
  return result;
}
