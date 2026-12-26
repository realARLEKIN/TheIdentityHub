/**
 * Requêtes HTTP d'un connecteur Web Services, et réglages d'une source, sans leurs secrets.
 *
 * En cas de doute, rien ne sort : une valeur écrite en dur dans un champ sensible, ou qui ressemble
 * à une clé, est remplacée par HIDDEN ; un champ inconnu n'est que nommé (`unread`).
 */
type Row = Record<string, unknown>;
/** Tient la place d'une valeur tue, que le client traduit. */
export const HIDDEN = "@hidden";
export type RequestFact = {
  name: string;
  operation: string;
  method: string;
  url: string;
  headers: { name: string; value: string }[];
  body: string;
  response: { attribute: string; path: string }[];
  root: string;
  paging: { size: string; offset: string } | null;
  success: string[];
  before: string;
  after: string;
  parent: string;
  /** Définie par une commande cURL, qui n'est pas lue. */
  curl: boolean;
  /** Un secret semble écrit en dur dans la requête. */
  typed: boolean;
  /** Champs renseignés que l'on ne sait pas lire. */
  unread: string[];
};

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (typeof v === "object" && !Object.values(v as object).some((x) => x !== null && x !== ""));

const SECRET = "pass(?:word|wd|phrase|code)?|pwd|secret|token|credential|authori[sz]ation|authenticat|auth(?!ors?\\b)|signature|\\bsig\\b|cookie|session|assertion|(?:api|access|subscription|app|private|client|shared|account)[-_ ]?key";
const SECRET_NAME = new RegExp(`${SECRET}|^key$`, "i");
const SECRET_TYPED = new RegExp(`(?:${SECRET})[\\w-]*["']?\\s*[:=>]\\s*["']?[^\\s"'<$]`, "i");
const LOOKS_SECRET = /\b(?:bearer|basic)\s+[\w+/=.~-]{6,}|\beyJ[\w-]{8,}|(?=[\w+=-]*\d)[\w+=-]{32,}/i;
/** `$plan.x$` (ISC) et `${user.x}` (Saviynt). */
const PLACEHOLDER = /\$\{[\w.?[\]]+\}|\$(?:plan|response|application|getobject|authenticate|endpoint)\.[^$\s"']+\$/gi;
/** « Bearer $application.accesstoken$ » ne contient aucun secret : il ne reste qu'un schéma. */
const SCHEME_ONLY = /^\W*(?:bearer|basic|token|apikey|ssws)?\W*$/i;
const PLAIN_HEADER = /^(accept(-\w+)?|content-type|user-agent|x-requested-with|x-http-method-override|cache-control|prefer|consistencylevel|if-match|soapaction)$/i;

/** La valeur, ou HIDDEN. `name` : le champ qui la porte. */
export function safeValue(value: string, name = ""): string {
  const rest = value.replace(PLACEHOLDER, "");
  if (SCHEME_ONLY.test(rest)) return value;
  return SECRET_NAME.test(name) || LOOKS_SECRET.test(rest) || SECRET_TYPED.test(rest) ? HIDDEN : value;
}

const PROSE_SECRET = "(?:pass(?:word|wd|phrase|code)|pwd|secret|token|credentials?|(?:api|access|private|shared)[-_ ]?key|mots? de passe|mdp|jeton|pin)";
/** Une variable, un lien ou une balise n'est pas une valeur écrite en dur. */
const NOT_TYPED = "(?!\\$|\\{\\{|\\[|<|https?:|@hidden)";
const TYPED_IN_PROSE = new RegExp(`(\\b${PROSE_SECRET}\\b[)"'»]*\\s*[:=]\\s*["'«]?\\s*)${NOT_TYPED}[^\\s"'»<]+`, "gi");
const STATED_IN_PROSE = new RegExp(`(\\b${PROSE_SECRET}\\b[^.:=\\n]{0,40}?\\b(?:is|est|sera|will be)\\s+["'«]?\\s*)${NOT_TYPED}(?=[^\\s"'»<]*\\d)[^\\s"'»<]+`, "gi");

/** Comme LOOKS_SECRET, sans prendre « basic information » pour une clé. */
const KEY_IN_PROSE = /\b(?:bearer|basic)\s+(?=[\w+/.~-]*[\d=])[\w+/=.~-]{6,}|\beyJ[\w-]{8,}|(?=[\w+=-]*\d)[\w+=-]{32,}/gi;

/** Un texte rédigé, dont seules les valeurs qui ressemblent à un secret sont tues. */
export const safeText = (value: string): string =>
  value
    .replace(/([?&]([\w.-]+)=)([^&\s"'<>)]+)/g, (all, head: string, name: string, v: string) => (safeValue(v, name) === HIDDEN && !/^(\$|\{\{)/.test(v) ? head + HIDDEN : all))
    .replace(TYPED_IN_PROSE, `$1${HIDDEN}`)
    .replace(STATED_IN_PROSE, `$1${HIDDEN}`)
    .replace(KEY_IN_PROSE, HIDDEN);

/** Adresse sans identifiants ni paramètres ; tue si elle peut encore en contenir. */
export function safeAddress(value: string): string {
  const bare = value.replace(/\/\/[^/?#;@]*@/, "//").replace(/^(jdbc:\w+:(?:thin|oci8?):)[^@]*@/i, "$1@");
  if (/@(?!\/?\/?[\w.-]+(:|\/|$))/.test(bare) || /@.*@|[?;/].*@/.test(bare)) return HIDDEN;
  return bare.replace(/[?;].*$/s, "").split("/").map((s) => safeValue(s)).join("/");
}

function safeUrl(value: string): string {
  const [path, ...query] = value.split("?");
  const scheme = /^[a-z][a-z0-9+]*:\/\//i.test(path);
  const head = scheme ? safeAddress(path) : path.split("/").map((s) => safeValue(s)).join("/");
  if (!query.length) return head;
  const params = query.join("?").split("&").map((p) => {
    const i = p.indexOf("=");
    return i < 0 ? safeValue(p) : `${p.slice(0, i)}=${safeValue(p.slice(i + 1), p.slice(0, i))}`;
  });
  return `${head}?${params.join("&")}`;
}

/** `secret` : un champ sensible rend sensible tout ce qu'il contient. */
function safeJson(value: unknown, name: string): unknown {
  if (Array.isArray(value)) return value.map((v) => safeJson(v, name));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, safeJson(v, SECRET_NAME.test(name) ? name : k)]));
  if (typeof value === "string") return safeValue(value, name);
  return typeof value === "number" && SECRET_NAME.test(name) ? HIDDEN : value;
}

export function safeBody(text: string): string {
  // Un paramètre sans guillemets (`"active": $plan.active$`) n'est pas du JSON : on l'habille le temps de lire.
  const dressed = text.replace(/([:[,]\s*)(\$[^$\s"]+\$)(?=\s*[,}\]])/g, '$1"@@$2"');
  for (const candidate of [text, dressed]) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object") return JSON.stringify(safeJson(parsed, ""), null, 2).replace(/"@@(\$[^"]+\$)"/g, "$1");
    } catch {
      /* pas du JSON : traité en bloc */
    }
  }
  return new RegExp(SECRET, "i").test(text.replace(PLACEHOLDER, "")) || LOOKS_SECRET.test(text) ? HIDDEN : text;
}

const READ = new Set(["uniqueNameForEndPoint", "operationType", "httpMethodType", "contextUrl", "header", "body", "resMappingObj", "rootPath", "paginationSteps", "pagingInitialOffset", "pagingSize", "responseCode", "beforeRule", "afterRule", "parentEndpointName", "sequenceNumberForEndpoint", "curlEnabled", "curlCommand"]);
const ruleName = (v: unknown) => str(v) || str(obj(v).name);

export function requestFact(value: unknown): RequestFact {
  const e = obj(value);
  const unread = Object.keys(e).filter((k) => !READ.has(k) && !isEmpty(e[k]) && e[k] !== false);
  const map = (key: string): [string, string][] => {
    const v = e[key];
    if (isEmpty(v)) return [];
    if (typeof v !== "object" || Array.isArray(v)) {
      unread.push(key);
      return [];
    }
    return Object.entries(v as Row).map(([k, x]) => [k, typeof x === "string" ? x : isEmpty(x) ? "" : JSON.stringify(x)]);
  };
  let typed = false;
  const headers = map("header").map(([name, raw]) => {
    const safe = safeValue(raw, name);
    if (safe === HIDDEN) typed = true;
    // Un en-tête propre au système peut porter une clé sans le dire : sa valeur est tue, sans en faire une question.
    return { name, value: PLAIN_HEADER.test(name) || SCHEME_ONLY.test(raw.replace(PLACEHOLDER, "")) ? safe : HIDDEN };
  });

  const b = obj(e.body);
  let body = "";
  if (str(b.jsonBody) && (str(b.bodyFormat) === "raw" || isEmpty(b.bodyFormData))) body = safeBody(str(b.jsonBody));
  else if (!isEmpty(b.bodyFormData)) {
    if (Array.isArray(b.bodyFormData) || typeof b.bodyFormData !== "object") unread.push("body");
    else body = Object.entries(obj(b.bodyFormData)).map(([k, v]) => `${k}: ${safeValue(typeof v === "string" ? v : JSON.stringify(v ?? ""), k)}`).join("\n");
  } else if (!isEmpty(e.body) && typeof e.body !== "object") unread.push("body");
  const url = safeUrl(str(e.contextUrl));

  return {
    name: str(e.uniqueNameForEndPoint) || str(e.operationType),
    operation: str(e.operationType),
    method: str(e.httpMethodType),
    url,
    headers,
    body,
    response: map("resMappingObj").map(([attribute, path]) => ({ attribute, path })),
    root: str(e.rootPath),
    // Taille et départ sont renseignés d'office par ISC : sans étapes, il n'y a pas de pagination.
    paging: isEmpty(e.paginationSteps) ? null : { size: str(e.pagingSize), offset: str(e.pagingInitialOffset) },
    success: (Array.isArray(e.responseCode) ? e.responseCode : [e.responseCode]).map(str).filter(Boolean),
    before: ruleName(e.beforeRule),
    after: ruleName(e.afterRule),
    parent: str(e.parentEndpointName),
    curl: e.curlEnabled === true || e.curlEnabled === "true",
    typed: typed || body.includes(HIDDEN) || url.includes(HIDDEN),
    unread: [...new Set(unread)],
  };
}
