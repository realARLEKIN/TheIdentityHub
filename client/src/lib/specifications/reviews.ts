import type { TFunction } from "i18next";
import type { RuleSummary } from "@/lib/schedules";
import { describeRule } from "../scheduleText";
import { isReplaceableRow, isUnread, keyOf, mergeRows } from "./rows";
import { point, type SpecAccessRow, type SpecCampaign, type SpecCertifications, type SpecReporting, type TenantFacts } from "./types";

/** Certifications (qui revoit quels accès) et rapports (ce qui est envoyé, à qui, et ce qui est gardé). */
type Campaign = NonNullable<TenantFacts["reviews"]["campaigns"]>[number];
const SETTINGS = ["what", "who", "when", "start", "time", "left", "note", "mail"] as const;
type Setting = (typeof SETTINGS)[number] | "none" | "fix";

export const settingOf = (c: SpecCampaign, key: Setting) => c.rows.find((r) => keyOf(r) === key);
export const certificationsAreEmpty = (c: SpecCertifications) => !c.campaigns.length && !c.removals.length;
export const reportingIsEmpty = (r: SpecReporting) => !r.sent.length && !r.taken.length && !r.history.length;
export const openInCampaign = (c: SpecCampaign) => c.rows.filter((r) => r.status === "toConfirm").length;
/** Colonnes d'un rapport, une par ligne. */
export const reportColumns = (r: SpecAccessRow) => (r.cells[3] ?? "").split("\n").map((c) => c.trim()).filter(Boolean);

const row = (id: string, name: string, cells: string[], question = "", platform = ""): SpecAccessRow => ({ id, name, cells, custom: false, platform, ...(question ? point("toConfirm", question) : point("read")) });

/** Une campagne à remplir : chaque réglage est une question. */
export function newCampaign(id: string, name: string, t: TFunction, values: Partial<Record<Setting, string>> = {}): SpecCampaign {
  const s = (key: string) => t(`specifications.standard.certifications.${key}`);
  return { id, name, rows: SETTINGS.map((k) => row(`standard-${k}`, s(`settings.${k}`), [values[k] ?? ""], s(`ask.${k}`))) };
}

export function standardCertifications(t: TFunction): SpecCertifications {
  const s = (key: string) => t(`specifications.standard.certifications.${key}`);
  return {
    campaigns: (["manager", "privileged"] as const).map((k) => newCampaign(`standard-${k}`, s(`${k}.name`), t, { what: s(`${k}.what`), who: k === "manager" ? s("manager.who") : "" })),
    removals: (["direct", "other"] as const).map((k) => row(`standard-${k}`, s(`${k}.name`), [s(`${k}.value`)], s(`${k}.ask`))),
  };
}

/** Ce que SailPoint garde des événements : son fonctionnement, pas un réglage. La copie du client reste toujours une question. */
function history(t: TFunction, prefix: string, ask: boolean): SpecAccessRow[] {
  const s = (key: string) => t(`specifications.standard.reporting.${key}`);
  return [...(["platform", "older"] as const).map((k) => row(prefix + k, s(`${k}.name`), [s(`${k}.value`)], ask ? s("askHistory") : "", ask ? "" : s("behaviour"))).filter((r) => r.name), row("standard-copy", s("copy.name"), [""], s("copy.ask"))];
}
export function standardReporting(t: TFunction): SpecReporting {
  const s = (key: string) => t(`specifications.standard.reporting.${key}`);
  return {
    sent: (["leavers", "privileged", "failed"] as const).map((k) => row(`standard-${k}`, s(`${k}.name`), [s(`${k}.question`), "", "", "", ""], s("askReport"))),
    taken: (["audit", "campaigns"] as const).map((k) => row(`standard-${k}`, s(`${k}.name`), [s(`${k}.who`), s(`${k}.where`)], s(`${k}.ask`))),
    history: history(t, "standard-", true),
  };
}

/** « P2W » → « 14 days » ; une forme inattendue reste telle quelle. */
export function durationText(iso: string, t: TFunction): string {
  const m = /^P(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(iso);
  if (!m || iso === "P") return iso;
  const [months, days] = [Number(m[1] ?? 0), Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)];
  return [months && t("specifications.draft.certifications.months", { count: months }), days && t("specifications.draft.certifications.days", { count: days })].filter(Boolean).join(", ");
}

const whenText = (summary: RuleSummary, zone: string, t: TFunction, lang: string) => describeRule(summary, t, lang, Infinity).replace(/^./, (c) => c.toUpperCase()) + (zone ? ` (${zone})` : "");
/** Planification lue avec les autres ; `ask` : ce qui empêche de l'écrire, ou de s'y fier. */
function planned(facts: TenantFacts, id: string, name: string, t: TFunction, lang: string): { when: string; ask: string; platform: string } {
  const s = facts.schedules.find((x) => x.id === id);
  if (!s?.summary) return { when: "", ask: t("specifications.draft.scheduleUnread", { name }), platform: s?.platform ?? "" };
  return { when: whenText(s.summary, s.timeZone, t, lang), ask: s.ended ? t("specifications.draft.scheduleEnded", { name }) : "", platform: s.platform };
}

export function certificationsFromTenant(facts: TenantFacts, t: TFunction, lang: string): SpecCertifications {
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.certifications.${key}`, params);
  const s = (key: string) => t(`specifications.standard.certifications.${key}`);
  const list = facts.reviews.campaigns;
  // Une question qui vaut pour toutes les campagnes n'est posée que sur la première concernée.
  const asked = new Set<string>();
  const once = (key: string) => (asked.has(key) ? "" : (asked.add(key), d(key)));

  const campaign = (c: Campaign): SpecCampaign => {
    const set = (key: Setting, value: string, question: string, platform = "") => row(`isc:${key}`, s(`settings.${key}`), [value], question, platform);
    const [names, roles] = [c.sources.join(", "), c.roles.join(", ")];
    // Une recherche n'est dite en clair que si le client l'a décrite ; sa requête reste en note.
    const what: [string, string] =
      c.type === "MANAGER"
        ? [d("whatManager"), ""]
        : c.type === "SOURCE_OWNER"
          ? [names && d(c.orphans ? "whatOrphans" : "whatSources", { names }), names ? "" : d("askSources")]
          : c.type === "MACHINE_ACCOUNT"
            ? [names && d("whatMachines", { names }), names ? "" : d("askSources")]
            : c.type === "ROLE_COMPOSITION"
              ? [roles ? d("whatRoles", { names: roles }) : c.roleQuery ? c.description || d("whatRoleSearch") : d("whatAllRoles"), c.roleQuery && !c.description ? d("askSearch") : ""]
              : c.search
                ? [c.description || (c.search.selected ? d("whatSelected", { count: c.search.selected }) : d(c.search.people ? "whatPeople" : "whatAccess")), c.description || c.search.selected ? "" : d("askSearch")]
                : ["", d("askType")];
    const reviewer = c.reviewer && (c.reviewer.name ? (c.reviewer.group ? d("group", { name: c.reviewer.name }) : c.reviewer.name) : "");
    const who = reviewer ?? (c.type === "MANAGER" ? d("whoManager") : c.type === "SOURCE_OWNER" ? d("whoSource") : c.type === "MACHINE_ACCOUNT" ? d("whoAccount") : c.type === "ROLE_COMPOSITION" ? d("whoRole") : "");
    const plan = c.scheduled ? planned(facts, `isc:campaign:${c.id}`, c.name, t, lang) : { when: d("notScheduled"), ask: d("askSchedule"), platform: "scheduled: false" };
    const query = c.search?.query || c.roleQuery;
    return {
      id: `isc:${c.id}`,
      name: c.name,
      rows: [
        set("what", [what[0], c.search?.limited && d("limited"), c.filter && d("filter", { name: c.filter })].filter(Boolean).join("\n"), [what[1], c.search?.limited && d("askLimited"), c.filter && d("askFilter", { name: c.filter })].filter(Boolean).join(" "), [`type: ${c.type}`, query && `query: ${query}`, names && `sources: ${names}`, c.filter && `filter: ${c.filter}`].filter(Boolean).join("\n")),
        set("who", who, who ? "" : d("askWho")),
        ...(c.type === "MANAGER" ? [set("none", d("nobody"), "", d("behaviour"))] : []),
        ...(c.type === "ROLE_COMPOSITION" ? [set("fix", c.remediator, c.remediator ? "" : d("askFix"), "remediatorRef")] : []),
        set("when", plan.when, plan.ask, plan.platform),
        set("start", c.owner && d("owner", { name: c.owner }), !c.owner ? d("askOwner") : c.scheduled ? once("askAway") : "", `ownerRef: ${c.owner || "–"}`),
        set("time", c.deadline ? durationText(c.deadline, t) : d("days", { count: 14 }), c.deadline ? "" : d("askTime"), `deadlineDuration: ${c.deadline || "–"}`),
        set("left", c.autoRevoke === null ? "" : d(c.autoRevoke ? "leftChoice" : c.type === "ROLE_COMPOSITION" ? "leftRole" : "leftKept"), c.autoRevoke === null ? s("ask.left") : c.autoRevoke ? d("askChoice") : c.type === "ROLE_COMPOSITION" ? "" : once("askKept"), `autoRevokeAllowed: ${c.autoRevoke ?? "–"}`),
        set("note", [["ALL_DECISIONS", "REVOKE_ONLY_DECISIONS", "NO_DECISIONS"].includes(c.comments) ? d(`note.${c.comments}`) : "", c.endDateComments && d("noteEndDate")].filter(Boolean).join("\n"), c.comments ? "" : s("ask.note"), `mandatoryCommentRequirement: ${c.comments || "–"}`),
        set("mail", c.emails === null ? "" : d(c.emails ? "mailOn" : "mailOff"), c.emails === null ? s("ask.mail") : c.emails ? "" : d("askMail"), `emailNotificationEnabled: ${c.emails ?? "–"}`),
      ],
    };
  };
  const lacking = (id: string, name: string, question: string): SpecCampaign => ({ id, name, rows: [row(id.replace(/none|unread/, "what"), s("settings.what"), [""], question)] });

  // Une source qui ne donne aucun droit n'a rien à refuser.
  const reviewed = facts.contracts.filter((c) => !c.schema || c.schema.attributes.some((a) => a.entitlement) || c.access?.length);
  return {
    campaigns: !list ? [lacking("standard-unread", d("unreadName"), d("askUnread"))] : list.length ? list.map(campaign) : [lacking("isc:none", d("noneName"), d("askNone"))],
    removals: reviewed.map((c) => row(`isc:${c.id}`, c.name, [c.writes === null ? "" : d(c.writes ? "removedAtOnce" : "removedByTask")], c.writes === null ? d("askRemoval") : c.writes ? "" : d("askTask"), c.writes === null ? "" : `PROVISIONING: ${c.writes}`)),
  };
}

export function reportingFromTenant(facts: TenantFacts, t: TFunction, lang: string): SpecReporting {
  const d = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.reporting.${key}`, params);
  const s = (key: string) => t(`specifications.standard.reporting.${key}`);
  const { searches, subscriptions, policies, campaigns } = facts.reviews;
  const people = (r: { recipients: string[]; unnamed: number }) => [...r.recipients, r.unnamed && d("unnamed", { count: r.unnamed })].filter(Boolean).join(", ");
  const askPeople = (r: { recipients: string[]; unnamed: number }) => (r.unnamed ? d("askNames") : r.recipients.length ? "" : d("askRecipients"));
  const all = (...questions: (string | false)[]) => questions.filter(Boolean).join(" ");

  const sent = (subscriptions ?? []).map((x) => {
    const search = searches?.find((y) => y.id === x.search);
    const name = search?.name || x.name || d("unnamedReport");
    const plan = planned(facts, `isc:search:${x.id}`, name, t, lang);
    return row(
      `isc:search:${x.id}`,
      name,
      [search?.description || x.description, x.enabled ? plan.when : [d("off"), plan.when && d("offWas", { when: plan.when })].filter(Boolean).join("\n"), people(x), search?.columns.join("\n") ?? "", [d(x.showsResults ? "emailResults" : "emailLink"), d(x.sendsEmpty ? "sendsEmpty" : "skipsEmpty")].join(" ")],
      all(!x.enabled && d("askOff"), x.enabled && plan.ask, askPeople(x), !search?.columns.length && d("askColumns"), x.enabled && x.showsResults && d("askResults")),
      [search?.query && `query: ${search.query}`, search?.indices.length && `indices: ${search.indices.join(", ")}`, plan.platform, `enabled: ${x.enabled}, displayQueryDetails: ${x.showsResults}`, `recipients: ${people(x) || "–"}`].filter(Boolean).join("\n")
    );
  });
  const reported = (policies ?? []).filter((p) => p.scheduled);
  for (const p of reported) {
    sent.push(row(`isc:policy:${p.id}`, p.name, [p.description, p.summary ? whenText(p.summary, p.timeZone, t, lang) : "", people(p), "", d(p.sendsEmpty ? "sendsEmpty" : "skipsEmpty")], all(!p.enforced && d("askPolicyOff"), !p.summary && t("specifications.draft.scheduleUnread", { name: p.name }), askPeople(p)), [d("policy"), `state: ${p.enforced ? "ENFORCED" : "NOT_ENFORCED"}`, `recipients: ${people(p) || "–"}`].join("\n")));
  }
  if (!subscriptions || !policies) sent.push(row("standard-unread", d("unreadSent"), ["", "", "", "", ""], d("askUnreadSent")));
  else if (!sent.length) sent.push(row("isc:none", d("noneSent"), ["", "", "", "", ""], d("askNoneSent")));

  const silent = (policies ?? []).filter((p) => !p.scheduled).map((p) => p.name);
  return {
    sent,
    taken: [
      ...(searches ?? []).filter((x) => !subscriptions?.some((y) => y.search === x.id)).map((x) => row(`isc:search:${x.id}`, x.name, [d("creatorOnly"), d("savedSearch")], d("askShare"), [`query: ${x.query}`, x.indices.length && `indices: ${x.indices.join(", ")}`].filter(Boolean).join("\n"))),
      ...(searches ? [] : [row("standard-searches", d("unreadSearches"), ["", d("savedSearch")], d("askUnreadSearches"))]),
      ...(silent.length ? [row("isc:policies", d("policies", { names: silent.join(", ") }), ["", d("policy")], d("askPolicies"), silent.join(", "))] : []),
      row("isc:audit", s("audit.name"), [s("audit.who"), s("audit.where")], s("audit.ask"), s("behaviour")),
      ...(campaigns?.length ? [row("isc:campaigns", s("campaigns.name"), [s("campaigns.who"), s("campaigns.where")], "", s("behaviour"))] : []),
    ],
    history: history(t, "isc:", false),
  };
}

export function mergeCertifications(current: SpecCertifications, read: SpecCertifications): SpecCertifications {
  const removals = mergeRows(current.removals, read.removals, { answers: true, partial: !read.removals.length });
  if (read.campaigns.some(isUnread) && current.campaigns.length) return { ...current, removals };
  const fresh = read.campaigns.map((c) => {
    const mine = current.campaigns.find((x) => x.id === c.id);
    return mine ? { ...c, rows: mergeRows(mine.rows, c.rows, { answers: true }) } : c;
  });
  return { campaigns: [...fresh, ...current.campaigns.filter((c) => !isReplaceableRow(c))], removals };
}

export function mergeReporting(current: SpecReporting, read: SpecReporting): SpecReporting {
  const partial = [...read.sent, ...read.taken].some(isUnread);
  return {
    // La question à laquelle répond un rapport, et ses colonnes, viennent du client quand SailPoint ne les a pas.
    sent: mergeRows(current.sent, read.sent, { kept: [0, 3], answers: true, partial }),
    taken: mergeRows(current.taken, read.taken, { kept: [0], answers: true, partial }),
    history: mergeRows(current.history, read.history),
  };
}

/** Ce qui a été trouvé, pour la revue d'une lecture. */
export function reviewFindings(facts: TenantFacts, t: TFunction): [string, string][] {
  const { campaigns, searches, subscriptions, policies } = facts.reviews;
  const sent = [...(subscriptions ?? []), ...(policies ?? []).filter((p) => p.scheduled)].length;
  return [
    ["certifications", campaigns?.length ? `${campaigns.length}: ${campaigns.map((c) => c.name).join(", ")}` : "0"],
    ["reporting", [t("specifications.draft.reporting.foundSent", { count: sent }), t("specifications.draft.reporting.foundSearches", { count: searches?.length ?? 0 })].join(", ")],
  ];
}
