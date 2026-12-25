import type { TFunction } from "i18next";
import { names } from "./names";
import { point, type SpecificationContent, type SpecMessage, type SpecNotification, type TenantFacts } from "./types";

/** Notifications d'une spécification : qui est prévenu, quand, et par quel texte. */

type Notifications = SpecificationContent["notifications"];
type Facts = TenantFacts["notifications"];
const HIDDEN = "@hidden";

/* ─── Variables d'un message, en mots ─── */

/** Segments qui disent d'où vient la valeur, pas ce qu'elle est. */
const NOISE = /^(\$|trigger|attributes|body|formData|result|__global|\d+)$/;
/** « name » seul ne dit pas de qui : le segment d'avant le précise. */
const VAGUE = /^((first|last|full|display)?name|id|value|email|type)$/i;
const word = (s: string) => s.replace(/Ref$/, "").replace(/[_-]+/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").trim().toLowerCase();
/** « $.trigger.identity.displayName » → « identity display name ». */
export function variableWords(path: string): string {
  const parts = path.split(/[.[\]]+/).filter((s) => s && !NOISE.test(s));
  const last = parts.at(-1) ?? path;
  return word(parts.length > 1 && VAGUE.test(last) ? `${parts.at(-2)!.replace(/Ref$/, "")} ${last}` : last);
}

/** Fin d'une parenthèse ouverte en `at`, parenthèses imbriquées comprises. */
function closing(text: string, at: number): number {
  let i = at + 1;
  for (let depth = 1; depth && i < text.length; i++) depth += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
  return i;
}

const TOKEN = /\{\{\s*(\$.*?)\s*\}\}|\$!?\{([^}]+)\}|\$!?([a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*)|#\{?(if|elseif|foreach|else|end)\b\}?/g;
/**
 * Un texte prêt à relire : chaque variable (JSONPath d'un workflow, Velocity d'un modèle) devient
 * des mots entre crochets, et chaque condition se lit. `means` : ce que désigne un chemin.
 */
export function messageWords(text: string, t: TFunction, means: Record<string, string> = {}, wrap = (s: string) => `[${s}]`): string {
  const w = (key: string, params?: Record<string, string>) => t(`specifications.notifications.${key}`, params);
  let out = "";
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index < at) continue;
    out += text.slice(at, m.index);
    at = m.index + m[0].length;
    const [, path, braced, bare, directive] = m;
    if (directive) {
      const opened = text.slice(at).match(/^\s*\(/)?.[0].length;
      let inside = "";
      if (opened && !/else$|end/.test(directive)) {
        const end = closing(text, at + opened - 1);
        inside = text.slice(at + opened, end - 1);
        at = end;
      }
      const plain = messageWords(inside, t, means, (s) => s).trim();
      out += `[${directive === "foreach" ? w("each", { names: plain.replace(/^.*? in /, "") }) : directive === "end" ? w("end") : directive === "else" ? w("otherwise") : w(directive === "if" ? "if" : "otherwiseIf", { condition: plain })}]`;
      continue;
    }
    let name = path ?? braced ?? bare;
    // « $date.format('d', $start) » parle de la variable qu'on lui donne, sinon de l'appel.
    let args = path ? "" : (/\((.*)\)/s.exec(name)?.[1] ?? "");
    if (bare && text[at] === "(") {
      const end = closing(text, at);
      args = text.slice(at + 1, end - 1);
      at = end;
    }
    if (!path) name = [...args.matchAll(/\$!?\{?([a-zA-Z_][\w.]*)/g)].at(-1)?.[1] ?? name.replace(/\(.*$/s, "");
    out += wrap(variableWords(means[name] ?? name));
  }
  return (out + text.slice(at)).replaceAll(HIDDEN, t("specifications.contracts.hidden"));
}

/* ─── Libellés ─── */

export const mediumName = (medium: string, t: TFunction) => t(`specifications.notifications.mediums.${medium}`, { defaultValue: medium });
export function localeName(locale: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: "language" }).of(locale.replace("_", "-")) ?? locale;
  } catch {
    return locale;
  }
}
/** « Email, français » ; le canal seul quand la langue n'est pas dite. */
export const messageName = (m: SpecMessage, t: TFunction, lang: string) => [mediumName(m.medium, t), m.locale && localeName(m.locale, lang)].filter(Boolean).join(", ");
/** Un message par canal, dans la langue du document quand elle existe. */
export function messagesIn(n: SpecNotification, lang: string): SpecMessage[] {
  const written = n.messages.filter((m) => m.subject || m.body);
  return [...new Set(written.map((m) => m.medium))].map((medium) => {
    const mine = written.filter((m) => m.medium === medium);
    return mine.find((m) => m.locale === lang) ?? mine.find((m) => m.locale.split(/[-_]/)[0] === lang) ?? mine.find((m) => !m.locale) ?? mine[0];
  });
}

/* ─── Brouillons ─── */

export const newNotification = (id: string, name: string, extra: Partial<SpecNotification> = {}): SpecNotification => ({ id, name, when: "", to: "", cc: "", channels: "", from: "", sentBy: "", enabled: true, messages: [], platform: "", ...point("toConfirm"), ...extra });
export const emptyNotifications = (): Notifications => ({ sender: null, items: [], standard: [] });

/** Modèle d'une nouvelle intégration : les messages que l'on règle toujours, leur texte restant à écrire. */
export function standardNotifications(t: TFunction): Notifications {
  const s = (key: string) => t(`specifications.standard.notifications.${key}`);
  const items = ["welcome", "approval", "decision", "review", "leaver"].map((id) =>
    newNotification(`standard-${id}`, s(`${id}.name`), { when: s(`${id}.when`), to: s(`${id}.to`), channels: mediumName("EMAIL", t), ...point("toConfirm", s("question")) })
  );
  return { sender: { address: "", ...point("toConfirm", s("sender")) }, items, standard: [] };
}

export function notificationsFromTenant(facts: TenantFacts, t: TFunction): Notifications {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.notifications.${key}`, params);
  const life = (key: string, params: Record<string, string>) => t(`specifications.draft.lifecycle.${key}`, params);
  const isc = t("specifications.platforms.isc");
  const stateNames = new Map(Object.values(facts.states).flat().map((s) => [s.technicalName, s.name]));
  const who = (r: Facts["emails"][number]["to"][number]) => (r.kind === "address" ? messageWords(r.value, t) : r.kind === "path" ? variableWords(r.value) : w(`recipients.${r.kind}`));
  const people = (list: Parameters<typeof who>[0][]) => [...new Set(list.map(who))].join(", ");
  /** Les questions que laisse le tenant ; sans question, l'élément est lu. */
  const asked = (questions: (string | false)[]) => (questions.some(Boolean) ? point("toConfirm", questions.filter(Boolean).join("\n")) : point("read"));
  const hides = (messages: { subject: string; body: string }[]) => messages.some((m) => `${m.subject}\n${m.body}`.includes(HIDDEN));
  const exact = (m: { subject: string; body: string }, notes: string[]) => [m.subject, m.body, ...notes].filter(Boolean).join("\n\n").replaceAll(HIDDEN, t("specifications.contracts.hidden"));

  const emails = facts.notifications.emails.map((e): SpecNotification => {
    const f = facts.workflows[e.workflow];
    const means = Object.fromEntries(e.variables.filter((v) => v.name === v.path).map((v) => [v.path, v.means]));
    const m = e.message;
    const several = facts.notifications.emails.filter((x) => x.workflow === e.workflow).length > 1;
    const when = f.states.length
      ? life("whenState", { state: f.states.map((s) => stateNames.get(s) ?? s).join(", ") })
      : f.attributes.length
        ? life("whenAttribute", { names: f.attributes.join(", ") })
        : t(`specifications.notifications.triggers.${f.trigger.replace(/\W/g, "_")}`, { defaultValue: life("workflowWhen", { trigger: f.trigger }) });
    return newNotification(e.id, several ? `${f.name}: ${e.step}` : f.name, {
      when,
      to: people(e.to),
      channels: mediumName("EMAIL", t),
      from: messageWords(e.from, t),
      sentBy: w("byWorkflow", { name: f.name }),
      enabled: f.enabled,
      messages: [{ id: "email", medium: m.medium, locale: m.locale, subject: messageWords(m.subject, t, means), body: messageWords(m.body, t, means), platform: exact(m, [e.variables.filter((v) => v.name !== v.path).map((v) => `${v.name} = ${v.path}`).join("\n")]) }],
      platform: [life("workflowNote", { name: f.name, trigger: f.trigger }), w("step", { name: e.step }), ...e.to.flatMap((r) => (r.kind === "address" ? [] : [w("recipientPath", { path: r.value })])), e.replyTo && w("replyTo", { address: e.replyTo }), e.unread.length > 0 && t("specifications.contracts.fieldsUnread", { names: e.unread.join(", ") })].filter(Boolean).join("\n"),
      ...asked([!f.enabled && w("askDisabled"), e.gated && w("askGated"), (!e.to.length || e.to.some((r) => r.kind === "path")) && w("askRecipient"), !m.subject && !m.body && w("askText"), hides([m]) && w("askHidden")]),
    });
  });

  const templates = facts.notifications.templates.map((x): SpecNotification => {
    // SailPoint décrit ses modèles d'une phrase : « Sent to certifiers when a campaign has been started. »
    const split = /^Sent to (?:the |each |an? )?(.+?) ((?:when|if|after|once|whenever)\b.+)$/is.exec(x.description);
    const off = x.mediums !== null && !x.mediums.length;
    const copies = [...x.cc, ...x.bcc];
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    return newNotification(`isc:template:${x.key}`.slice(0, 100), x.name, {
      when: split ? cap(split[2]) : x.description,
      to: split ? cap(split[1]) : "",
      cc: people(copies),
      channels: off ? w("none") : (x.mediums ?? []).map((m) => mediumName(m, t)).join(", "),
      from: messageWords(x.from, t),
      sentBy: isc,
      enabled: !off,
      messages: x.messages.map((m, i) => ({ id: `${m.medium}-${m.locale || i}`, medium: m.medium, locale: m.locale, subject: messageWords(m.subject, t), body: messageWords(m.body, t), platform: exact(m, m.cards ? [w("cards")] : []) })),
      platform: [w("template", { key: x.key }), ...copies.flatMap((r) => (r.kind === "identity" || r.kind === "group" ? [w("copyId", { id: r.value })] : []))].join("\n"),
      ...asked([
        off && w("askOff"),
        x.mediums === null && w("askChannel"),
        !/^(sent to|notif(y|ies))\b/i.test(x.description) && w("askRecipient"),
        copies.some((r) => r.kind === "identity" || r.kind === "group") && w("askCopy"),
        x.messages.some((m) => !m.subject && !m.body) && w("askText"),
        hides(x.messages) && w("askHidden"),
      ]),
    });
  });
  const { sender } = facts.notifications;
  return { sender: { address: sender, ...(sender ? point("read") : point("toConfirm", t("specifications.standard.notifications.sender"))) }, items: [...emails, ...templates], standard: facts.notifications.standard ?? [] };
}

/* ─── Changements ─── */

const mineId = (key: string) => `mine:${key}`.slice(0, 100);
/** Décrit une notification laissée jusque-là au texte de la plateforme. */
export const describeStandard = (n: Notifications, key: string, t: TFunction): Notifications => {
  const found = n.standard.find((s) => s.key === key);
  return found ? { ...n, standard: n.standard.filter((s) => s !== found), items: [...n.items, newNotification(mineId(key), found.name, { sentBy: t("specifications.platforms.isc"), ...point("toConfirm", t("specifications.notifications.askDescribe")) })] } : n;
};
/** Une notification de la plateforme que l'on ne décrit plus garde son texte standard ; les autres disparaissent. */
export const removeNotification = (n: Notifications, id: string): Notifications => {
  const item = n.items.find((x) => x.id === id);
  const key = /^(?:mine|isc:template):(.+)$/.exec(id)?.[1];
  return { ...n, items: n.items.filter((x) => x.id !== id), standard: item && key ? [...n.standard, { key, name: item.name }].sort((a, b) => a.name.localeCompare(b.name)) : n.standard };
};

/** Lue sur un tenant ou posée par le modèle : une relecture la remplace. */
export const isReplaceableNotification = (n: SpecNotification) => /^(isc:|standard-)/.test(n.id);

/** `partial` : une lecture a échoué, donc une absence ne prouve rien et ce qui avait été lu reste. */
export function mergeNotifications(current: Notifications, read: Notifications, partial: boolean): Notifications {
  const said = (n: SpecNotification) => JSON.stringify([n.name, n.when, n.to, n.cc, n.channels, n.from, n.sentBy, n.enabled, n.messages.map((m) => [m.medium, m.locale, m.subject, m.body])]);
  const items = [
    ...read.items.map((r) => current.items.find((c) => c.id === r.id && said(c) === said(r)) ?? r),
    ...current.items.filter((c) => !read.items.some((r) => r.id === c.id) && (!isReplaceableNotification(c) || (partial && c.id.startsWith("isc:")))),
  ];
  const kept = current.sender && (!read.sender?.address || read.sender.address === current.sender.address);
  return {
    sender: kept ? current.sender : read.sender,
    items,
    standard: (partial && !read.standard.length ? current.standard : read.standard).filter((s) => !items.some((x) => x.id === mineId(s.key))),
  };
}

export function notificationsFinding(facts: TenantFacts, t: TFunction): [string, string] {
  const { emails, templates, standard } = facts.notifications;
  const found = names([...new Set([...emails.map((e) => facts.workflows[e.workflow].name), ...templates.map((x) => x.name)])]);
  return ["notifications", standard?.length ? `${found} (${t("specifications.notifications.others", { count: standard.length })})` : found];
}
