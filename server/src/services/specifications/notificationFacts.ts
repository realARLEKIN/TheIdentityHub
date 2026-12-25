import { safeText } from "./requestFacts";
import { walkSteps } from "./workflowFacts";

/**
 * Qui est prévenu, et comment : les emails envoyés par les workflows, et les modèles d'ISC que le
 * client a changés, coupés ou mis en copie. Un modèle laissé tel quel n'est que nommé.
 *
 * Les textes sortent sans mise en forme ; une valeur qui ressemble à un secret est tue (HIDDEN).
 */
type Row = Record<string, unknown>;
/** `path` : chemin dont on ne sait pas dire qui il désigne ; `value` y porte l'adresse, l'identifiant ou le chemin. */
export type Recipient = { kind: "address" | "person" | "manager" | "path" | "identity" | "group" | "managerOf" | "admins"; value: string };
/** `cards` : la mise en page (Teams, Slack, boîte de réception) n'est pas lue. */
export type MessageFact = { medium: string; locale: string; subject: string; body: string; cards: boolean };
export type EmailFact = {
  id: string;
  /** Rang du workflow dans `TenantFacts.workflows`. */
  workflow: number;
  step: string;
  /** Une condition, une attente ou une boucle précède l'envoi. */
  gated: boolean;
  to: Recipient[];
  from: string;
  replyTo: string;
  message: MessageFact;
  /** Ce que désigne chaque variable du texte : chemin écrit, chemin suivi jusqu'à l'identité lue. */
  variables: { name: string; path: string; means: string }[];
  /** Champs renseignés que l'on ne sait pas lire. */
  unread: string[];
};
export type TemplateFact = {
  key: string;
  name: string;
  description: string;
  /** `null` : le tenant ne le dit pas ; vide : la notification est coupée. */
  mediums: string[] | null;
  cc: Recipient[];
  bcc: Recipient[];
  from: string;
  /** Seulement les textes qui diffèrent de ceux de SailPoint. */
  messages: MessageFact[];
};
export type NotificationFacts = { sender: string; emails: EmailFact[]; templates: TemplateFact[]; /** Celles qui gardent le texte de SailPoint ; `null` : non lu. */ standard: { key: string; name: string }[] | null };
/** `null` : la lecture n'a pas abouti. */
export type NotificationReads = { templates: Row[] | null; defaults: Row[] | null; preferences: Row[] | null; brandings: Row[] | null };

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []);

/** Entités nommées de Latin-1, de 160 à 255 dans l'ordre : un texte français en est plein. */
const LATIN = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const ENTITIES: Record<string, string> = { ...Object.fromEntries(LATIN.split(" ").map((n, i) => [n, String.fromCharCode(160 + i)])), amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", bull: "•", euro: "€", rarr: "→", oelig: "œ", OElig: "Œ" };
const TAG = /<\/?([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

/** Retire « #set(…) » et ses parenthèses imbriquées : un calcul, pas du texte. */
function withoutSet(text: string): string {
  let out = "";
  let at = 0;
  for (const m of text.matchAll(/#set\s*\(/g)) {
    if (m.index < at) continue;
    let end = m.index + m[0].length;
    for (let depth = 1; depth && end < text.length; end++) depth += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
    out += text.slice(at, m.index);
    at = end;
  }
  return out + text.slice(at);
}

/** Le texte d'un message HTML, un paragraphe par ligne ; les liens gardent leur adresse. */
export function plainText(html: string): string {
  let text = withoutSet(html.slice(0, 200_000).replace(/<!--.*?-->|#\*.*?\*#|<(style|script|head)\b.*?<\/\1\s*>/gis, "").replace(/^[ \t]*##.*$/gm, ""));
  if (/<(p|br|div|table|li|h\d|html|body)\b/i.test(text)) text = text.replace(/\s+/g, " ");
  const links: string[] = [];
  text = text.replace(TAG, (_, name: string, attributes: string) => {
    const tag = name.toLowerCase();
    const closing = _.startsWith("</");
    if (tag === "a") {
      if (!closing) links.push(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributes)?.slice(1).find(Boolean) ?? "");
      const href = closing ? links.pop() : "";
      return href ? ` (${href.replace(/^mailto:/i, "")})` : "";
    }
    if (tag === "li") return closing ? "" : "\n- ";
    if (tag === "td" || tag === "th") return closing ? " | " : "";
    return tag === "br" || (closing && /^(p|div|tr|ul|ol|h\d|table)$/.test(tag)) ? "\n" : "";
  });
  text = text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
  text = text.split("\n").map((l) => l.replace(/[^\S\n]+/g, " ").replace(/( \|)+ ?$/, "").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // « https://x (https://x) » : le texte du lien était déjà son adresse.
  return safeText(text.replace(/(\S+) \(\1\)/g, "$1")).slice(0, 20_000);
}

/* ─── Emails des workflows ─── */

/** « $.getIdentity1 » désigne l'étape « Get Identity 1 ». */
export const stepKey = (name: string) => name.replace(/[^a-z0-9]/gi, "").toLowerCase();
const PATH = /^\$[.[]/;
const EMAIL_FIELDS = new Set(["body", "subject", "context", "recipientEmailList", "from", "replyTo"]);

/** Remplace une étape « Get Identity » par l'identité qu'elle va chercher, de proche en proche. */
export function follow(path: string, identities: Map<string, string>): string {
  for (let i = 0; i < 10; i++) {
    const m = /^\$\.([\w-]+)(?:\.attributes)?(?=\.|$)/.exec(path);
    const id = m && identities.get(stepKey(m[1]));
    if (!id) break;
    path = `${id.replace(/\.id$/, "")}${path.slice(m[0].length)}`;
  }
  return path;
}

export function recipientOf(value: string, identities: Map<string, string>): Recipient {
  const path = /^\{\{\s*(.*?)\s*\}\}$/.exec(value)?.[1] ?? value;
  if (!PATH.test(path)) return { kind: "address", value: safeText(value) };
  const who = follow(path, identities).replace(/\.(?:attributes\.)?(?:email|emailAddress|mail|id)$/i, "");
  if (/(?:^|\.)manager(?:Ref)?$/i.test(who)) return { kind: "manager", value: who };
  return { kind: who === "$.trigger.identity" ? "person" : "path", value: who };
}

export function workflowEmails(w: Row, workflow: number): EmailFact[] {
  const out: EmailFact[] = [];
  const identities = new Map<string, string>();
  walkSteps(obj(w.definition), (key, s) => {
    const id = str(obj(s.attributes)["id.$"]);
    if (str(s.actionId) === "sp:get-identity" && id) identities.set(stepKey(key), id);
  });
  walkSteps(obj(w.definition), (key, s, gated) => {
    if (str(s.actionId) !== "sp:send-email") return;
    const a = obj(s.attributes);
    const text = (field: string) => (str(a[`${field}.$`]) ? `{{${str(a[`${field}.$`])}}}` : str(a[field]));
    const to = str(a["recipientEmailList.$"]) ? [str(a["recipientEmailList.$"])] : (Array.isArray(a.recipientEmailList) ? a.recipientEmailList.map(str) : str(a.recipientEmailList).split(/[,;]/)).map((x) => x.trim()).filter(Boolean);
    const [subject, body] = [plainText(text("subject")), plainText(text("body"))];
    const context = Object.entries(obj(a.context)).flatMap(([k, v]) => (k.endsWith(".$") && str(v) ? [{ name: k.slice(0, -2), path: str(v) }] : []));
    const inline = [...new Set([...`${subject}\n${body}`.matchAll(/\{\{\s*(\$.*?)\s*\}\}/g)].map((m) => m[1]))].map((path) => ({ name: path, path }));
    out.push({
      id: `isc:workflow:${str(w.id).slice(0, 40)}:${key.slice(0, 40)}`,
      workflow,
      step: str(s.displayName) || key,
      gated,
      to: to.map((x) => recipientOf(x, identities)),
      from: safeText(text("from")),
      replyTo: safeText(text("replyTo")),
      message: { medium: "EMAIL", locale: "", subject, body, cards: false },
      variables: [...context, ...inline].map((v) => ({ ...v, means: follow(v.path, identities) })),
      unread: Object.keys(a).filter((k) => !EMAIL_FIELDS.has(k.replace(/\.\$$/, "")) && a[k] !== null && a[k] !== "" && !(typeof a[k] === "object" && !Object.keys(a[k] as object).length)),
    });
  });
  return out;
}

/* ─── Modèles d'ISC ─── */

const CC_KIND: Record<string, Recipient["kind"]> = { STATIC_EMAIL: "address", IDENTITY: "identity", GOVERNANCE_GROUP: "group", MANAGER_OF: "managerOf", ORG_ADMINS: "admins" };
const copies = (v: unknown): Recipient[] => list(v).map(obj).flatMap((r) => (CC_KIND[str(r.type)] ? [{ kind: CC_KIND[str(r.type)], value: str(r.email) || str(r.id) }] : []));
const rowKey = (r: Row) => [str(r.key), str(r.medium), str(r.locale)].join("|");
/** Ce qui fait un message : deux lignes égales là-dessus disent la même chose. */
const content = (r: Row) => {
  const [slack, teams] = [obj(r.slackTemplate), obj(r.teamsTemplate)];
  return JSON.stringify([r.subject, r.body, r.from, r.replyTo, slack.text, slack.blocks, slack.attachments, teams.title, teams.text, teams.messageJson, r.inboxTemplate].map((v) => (typeof v === "string" ? v.trim() : (v ?? ""))).map((v) => v || ""));
};
function messageOf(r: Row): MessageFact {
  const medium = str(r.medium);
  const own = medium === "SLACK" ? obj(r.slackTemplate) : medium === "TEAMS" ? obj(r.teamsTemplate) : {};
  return { medium, locale: str(r.locale), subject: plainText(str(own.title) || str(r.subject)), body: plainText(str(own.text) || str(r.body)), cards: Boolean(str(own.blocks) || str(own.attachments) || str(own.messageJson) || (medium === "INBOX" && r.inboxTemplate)) };
}

export function notificationFacts(workflows: Row[], reads: NotificationReads): NotificationFacts {
  const defaults = new Map((reads.defaults ?? []).map((r) => [rowKey(r), r]));
  const changed = (reads.templates ?? []).filter((r) => str(r.key) && !(defaults.has(rowKey(r)) && content(defaults.get(rowKey(r))!) === content(r)));
  const preferences = new Map((reads.preferences ?? []).map((p) => [str(p.key), p]));
  /** Première valeur renseignée, l'anglais d'abord : c'est la langue des libellés de SailPoint. */
  const all = [...(reads.defaults ?? []), ...(reads.templates ?? [])].sort((a, b) => Number(str(b.locale) === "en") - Number(str(a.locale) === "en"));
  const label = (key: string, field: string) => str(all.find((r) => str(r.key) === key && str(r[field]))?.[field]);
  const special = [...preferences].filter(([, p]) => (Array.isArray(p.mediums) && !p.mediums.length) || copies(p.ccList).length || copies(p.bccList).length).map(([key]) => key);
  const keys = [...new Set([...changed.map((r) => str(r.key)), ...special])].filter(Boolean);
  const named = (key: string) => label(key, "name") || key;
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const brand = (reads.brandings ?? []).find((b) => str(b.name).toLowerCase() === "default") ?? (reads.brandings?.length === 1 ? reads.brandings[0] : {});
  return {
    sender: str(brand.emailFromAddress),
    emails: workflows.flatMap(workflowEmails),
    templates: keys
      .map((key) => {
        const p = preferences.get(key);
        const rows = changed.filter((r) => str(r.key) === key);
        const from = rows.map((r) => str(r.from)).find((f) => f && !/__global\.emailFromAddress/.test(f)) ?? "";
        return { key, name: named(key), description: plainText(label(key, "description")), mediums: Array.isArray(p?.mediums) ? p.mediums.map(str).filter(Boolean) : null, cc: copies(p?.ccList), bcc: copies(p?.bccList), from: safeText(from), messages: rows.map(messageOf) };
      })
      .sort(byName),
    // Sans les deux listes, rien ne prouve qu'un modèle garde son texte.
    standard: reads.templates && reads.defaults ? [...new Set(reads.defaults.map((r) => str(r.key)))].filter((k) => k && !keys.includes(k)).map((key) => ({ key, name: named(key) })).sort(byName) : null,
  };
}
