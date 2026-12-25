import type { TFunction } from "i18next";
import { laneIndex, newStep } from "./flow";
import { names } from "./names";
import { mediumName, messageWords, variableWords } from "./notifications";
import { point, type FlowStep, type Lane, type SpecFlow, type SpecProcess, type TenantFacts } from "./types";

/** Processus métier : ce que les gens lancent eux-mêmes, qui l'approuve, et ce que la plateforme fait ensuite. */

type Facts = TenantFacts["processes"];
type Request = Facts["request"];
const HIDDEN = "@hidden";

export const newProcess = (id: string, name: string, extra: Partial<SpecProcess> = {}): SpecProcess => ({ id, name, description: "", startsFrom: "", startedBy: "", approvedBy: "", concerns: "", lifecycle: "", enabled: true, missing: false, flow: { steps: [], links: [] }, forms: [], platform: "", ...point("toConfirm"), ...extra });

/* ─── Processus habituels ─── */

type Row = [id: string, lane: Lane, row: number];
const STANDARD: Record<string, { steps: Row[]; links: string }> = {
  name: { steps: [["ask", "people", 0], ["approve", "people", 1], ["record", "source", 2], ["calc", "platform", 2], ["update", "application", 2], ["told", "people", 3]], links: "ask>approve approve>record record>calc calc>update update>told" },
  email: { steps: [["ask", "people", 0], ["check", "platform", 1], ["update", "application", 1], ["told", "people", 1]], links: "ask>check check>update update>told" },
  intern: { steps: [["hr", "source", 0], ["match", "platform", 0], ["type", "platform", 1], ["move", "application", 1], ["mover", "platform", 2], ["close", "people", 2]], links: "hr>match match>type type>move type>mover mover>close" },
  extern: { steps: [["ask", "people", 0], ["approve", "people", 1], ["keep", "platform", 2], ["remove", "application", 2], ["told", "people", 2]], links: "ask>approve approve>keep keep>remove remove>told" },
  extend: { steps: [["ask", "people", 0], ["limit", "platform", 1], ["date", "source", 2], ["account", "application", 2], ["told", "people", 2]], links: "ask>limit limit>date date>account account>told" },
  access: { steps: [["ask", "people", 0], ["conflicts", "platform", 1], ["approve", "people", 1], ["remind", "platform", 2], ["give", "application", 3], ["told", "people", 3]], links: "ask>conflicts conflicts>approve approve>remind approve>give give>told" },
};
const standardId = (key: string) => `standard-${key}`;
const linksOf = (list: string) => list.split(" ").map((l) => ({ from: l.split(">")[0], to: l.split(">")[1] }));

export function standardProcess(key: string, t: TFunction): SpecProcess {
  const s = (field: string) => t(`specifications.standard.processes.${key}.${field}`, { defaultValue: "" });
  const { steps, links } = STANDARD[key];
  const fields = t(`specifications.standard.processes.${key}.fields`, { returnObjects: true, defaultValue: [] }) as unknown as string[][];
  return newProcess(standardId(key), s("name"), {
    ...Object.fromEntries((["description", "startsFrom", "startedBy", "approvedBy", "concerns", "lifecycle", "question"] as const).map((f) => [f, s(f)])),
    flow: {
      steps: steps.map(([id, lane, row]) => newStep(id, lane, row, { ...Object.fromEntries((["name", "action", "when", "question"] as const).map((f) => [f, s(`steps.${id}.${f}`)])), applications: lane === "application" ? [t(key === "access" ? "specifications.processes.requested" : key === "extern" ? "specifications.lifecycle.everyApplication" : "specifications.standard.processes.directory")] : [] })),
      links: linksOf(links),
    },
    forms: fields.length ? [{ id: "form", name: s("form"), rows: fields }] : [],
  });
}
export const standardProcesses = (t: TFunction): SpecProcess[] => Object.keys(STANDARD).map((k) => standardProcess(k, t));
/** Le modèle habituel d'un processus laissé vide, sans toucher à son identifiant ni à ce qui le marque absent du tenant. */
export const standardFor = (p: SpecProcess, t: TFunction): SpecProcess | undefined => {
  const key = Object.keys(STANDARD).find((k) => standardId(k) === p.id);
  return key ? { ...standardProcess(key, t), missing: p.missing } : undefined;
};

/* ─── Lecture d'un tenant ISC ─── */

type Step = Facts["workflows"][number]["steps"][number];
type Condition = Step["after"][number]["when"][number];

/** Comparaisons d'ISC, et leur contraire quand c'est l'autre branche. */
const OPERATORS: [RegExp, string, string][] = [
  [/^TimestampGreaterThanEquals$/, "notBefore", "before"],
  [/^TimestampLessThanEquals$/, "notAfter", "after"],
  [/^TimestampGreaterThan$/, "after", "notAfter"],
  [/^TimestampLessThan$/, "before", "notBefore"],
  [/DoesNotEquals?$/, "isNot", "is"],
  [/GreaterThanEquals$/, "atLeast", "below"],
  [/LessThanEquals$/, "atMost", "above"],
  [/GreaterThan$/, "above", "atMost"],
  [/LessThan$/, "below", "atLeast"],
  [/Equals$/, "is", "isNot"],
  [/Contains$/, "contains", "containsNot"],
  [/^IsPresent$/, "filled", "empty"],
];
const wordsOf = (path: string) => (path.startsWith("$") ? variableWords(path) : path);

export function conditionText(when: Condition[], t: TFunction): string {
  const c = (key: string, params: Record<string, string>) => t(`specifications.draft.processes.conditions.${key}`, params);
  return when
    .map((x) => {
      const values = { name: x.label || wordsOf(x.path), value: wordsOf(x.value).replace(/^(\d{4}-\d\d-\d\d)T00:00:00(\.0+)?Z$/, "$1").replaceAll(HIDDEN, t("specifications.contracts.hidden")) };
      const found = OPERATORS.find(([re]) => re.test(x.op));
      if (found) return c(found[x.not ? 2 : 1], values);
      const plain = c("other", { ...values, operator: x.op.replace(/^(String|Numeric|Timestamp|Boolean)/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() });
      return x.not ? c("not", { condition: plain }) : plain;
    })
    .join(", ");
}

/** Chaque étape après celles qui la précèdent ; une boucle du workflow se coupe à sa première étape. */
function inOrder(steps: Step[]): Step[] {
  const left = [...steps];
  const out: Step[] = [];
  while (left.length) {
    const ready = left.findIndex((s) => s.after.every((a) => !left.some((x) => x !== s && x.id === a.step)));
    out.push(...left.splice(Math.max(ready, 0), 1));
  }
  return out;
}

/** À droite de l'étape qui le précède quand la place est libre, sinon sur un nouveau rang : un flux se lit de haut en bas. */
function lay(flow: SpecFlow, step: FlowStep, from: string[]): string {
  const last = flow.steps.filter((s) => from.includes(s.id)).sort((a, b) => b.row - a.row)[0];
  const bottom = Math.max(-1, ...flow.steps.map((s) => s.row));
  const beside = last && laneIndex(step.lane) > laneIndex(last.lane) && !flow.steps.some((s) => s.row === last.row && laneIndex(s.lane) > laneIndex(last.lane));
  flow.steps.push({ ...step, row: beside ? last.row : bottom + 1 });
  flow.links.push(...from.map((id) => ({ from: id, to: step.id })));
  return step.id;
}

const START = "isc:start";
function fromWorkflow(p: Facts["workflows"][number], facts: TenantFacts, t: TFunction): SpecProcess {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.processes.${key}`, params);
  const workflow = facts.workflows[p.workflow];
  const read = point("read");
  const asked = (questions: (string | false)[]) => (questions.some(Boolean) ? point("toConfirm", questions.filter(Boolean).join("\n")) : read);
  const who = (x: Step["who"][number]) => (x.kind === "starter" ? w("starter") : x.kind === "path" ? variableWords(x.value) : x.kind === "address" ? wordsOf(x.value) : t(`specifications.notifications.recipients.${x.kind}`));
  const everyone = (s: Step) => { const text = [...new Set(s.who.map(who))].join(", "); return text.charAt(0).toUpperCase() + text.slice(1); };
  const unclear = (s: Step) => !s.who.length || s.who.some((x) => x.kind === "path");
  const hostOf = (s: Step) => (s.kind === "http" && s.text ? facts.sources.find((x) => x.endpoints.some((e) => e.host.toLowerCase() === s.text.toLowerCase()))?.name : undefined);
  const own = (s: Step) => s.who.length === 1 && s.who[0].kind === "starter";

  const drawn = (s: Step): FlowStep => {
    const branches = [...new Set(s.after.map((a) => conditionText(a.when, t)))];
    const lane: Lane = ["form", "approval", "message", "email"].includes(s.kind) ? "people" : hostOf(s) ? "application" : "platform";
    const raw = s.after.flatMap((a) => a.when.map((c) => `${c.not ? "!" : ""}${c.path} ${c.op} ${c.value}`.trim()));
    const step = (extra: Partial<FlowStep>) =>
      newStep(s.id, lane, 0, {
        ...read,
        name: s.name,
        // Une branche sans condition suffit pour y venir toujours.
        condition: branches.includes("") ? "" : branches.join(` ${t("specifications.draft.lifecycle.when.or")} `),
        when: s.each ? w("each") : "",
        platform: [t("specifications.notifications.step", { name: s.name }), ...new Set(raw)].join("\n").replaceAll(HIDDEN, t("specifications.contracts.hidden")).slice(0, 4_000),
        ...extra,
      });
    switch (s.kind) {
      case "form": {
        const form = s.text || t("specifications.processes.unnamedForm");
        const named = s.who.some((x) => x.kind === "identity");
        return step(own(s) ? { name: w("fillsIn", { form }) } : { name: s.who.length ? w("fillsInBy", { who: everyone(s), form }) : w("fillsIn", { form }), ...asked([(unclear(s) || named) && w("askWho"), w("askApproval")]) });
      }
      case "approval":
        return step(point("toConfirm", w("askApprover")));
      case "message":
        return step({ name: s.text ? w("sees", { title: s.text }) : s.name });
      case "email": {
        const subject = messageWords(s.text, t).replaceAll(HIDDEN, t("specifications.contracts.hidden"));
        return step({ name: s.who.length ? w("told", { who: everyone(s) }) : s.name, message: subject, when: s.each ? w("each") : subject && `${mediumName("EMAIL", t)}: ${subject}`, ...asked([unclear(s) && w("askWho")]) });
      }
      case "wait":
        return step({ name: s.text ? t(`specifications.draft.processes.wait.${s.text.slice(-1)}`, { count: Number(s.text.slice(0, -1)) }) : s.name });
      case "account":
        return step({ name: t(`specifications.draft.processes.account.${s.text}`, { defaultValue: s.name }) });
      case "access":
        return step({ name: t(`specifications.draft.processes.access.${s.text}`, { defaultValue: s.name }) });
      case "http":
        return step(hostOf(s) ? { applications: [hostOf(s)!], action: s.name } : { when: s.each ? w("each") : s.text && w("calls", { host: s.text }) });
      default:
        return step({});
    }
  };

  const flow: SpecFlow = { steps: [], links: [] };
  const launchers = p.launchers.map((l) => l.name).join(", ");
  // Un formulaire rempli par la personne qui lance le processus en est déjà le départ.
  const first = p.steps[0];
  const direct = p.start === "launcher" && first?.kind === "form" && own(first);
  if (!direct) lay(flow, newStep(START, p.start === "external" ? "platform" : "people", 0, p.start === "external" ? { name: w("start.external"), ...point("toConfirm", w("askSystem")) } : { ...read, name: p.start === "form" ? w("start.form", { form: p.startForm || t("specifications.processes.unnamedForm") }) : w("start.launcher") }), []);
  for (const s of inOrder(p.steps.slice(0, 199))) lay(flow, drawn(s), [...new Set(s.after.map((a) => a.step || (direct ? "" : START)))].filter((id) => flow.steps.some((x) => x.id === id)));
  // Un retour en arrière du workflow : la flèche part d'une étape posée après sa cible.
  for (const s of p.steps) for (const a of s.after) if (a.step && a.step !== s.id && [a.step, s.id].every((id) => flow.steps.some((x) => x.id === id)) && !flow.links.some((l) => l.from === a.step && l.to === s.id)) flow.links.push({ from: a.step, to: s.id });

  const enabled = workflow.enabled && (!p.launchers.length || p.launchers.some((l) => l.enabled));
  return newProcess(p.id, workflow.name, {
    description: p.description,
    startsFrom: p.start === "launcher" ? (launchers ? w("from.launcher", { names: launchers }) : w("from.interactive")) : p.start === "form" ? w("from.form", { form: p.startForm || t("specifications.processes.unnamedForm") }) : w("from.external"),
    enabled,
    flow,
    forms: p.forms.map((f) => ({ id: f.id, name: f.name, rows: f.fields.map((x) => [x.label, [t(`specifications.draft.processes.types.${x.type}`, { defaultValue: x.type.replace(/_/g, " ").toLowerCase() }), x.options.slice(0, 12).join(", ") + (x.options.length > 12 ? "…" : "")].filter(Boolean).join(": "), t(`specifications.contracts.${x.required ? "yes" : "no"}`)]) })),
    platform: [t("specifications.draft.lifecycle.workflowNote", { name: workflow.name, trigger: workflow.trigger }), ...workflow.steps.map((s, n) => `${n + 1}. ${s.name}${s.action ? ` (${s.action})` : ""}`), ...p.forms.filter((f) => f.conditions).map((f) => w("formConditions", { form: f.name }))].join("\n").slice(0, 20_000),
    ...asked([!enabled && w("askDisabled"), p.start === "launcher" && !launchers && w("askLauncher"), w(p.start === "launcher" ? "askLaunched" : "askStarted")]),
  });
}

/** La demande d'accès, telle que la règlent le tenant et les accès que l'on peut demander. */
function fromRequest(r: Request, facts: TenantFacts, t: TFunction): SpecProcess {
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.draft.processes.request.${key}`, params);
  const s = (key: string) => t(`specifications.standard.processes.access.${key}`);
  const read = point("read");
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const one = (a: Request["approvals"][number]["approvers"][number]) => (a.name && a.type === "WORKFLOW" ? t("specifications.notifications.byWorkflow", { name: a.name }) : a.name || t(`specifications.draft.processes.approvers.${a.type}`, { defaultValue: /MANAGER/.test(a.type) ? t("specifications.draft.processes.approvers.MANAGER") : /OWNER/.test(a.type) ? t("specifications.draft.processes.approvers.OWNER") : a.type.replace(/_/g, " ").toLowerCase() }));
  const chain = (list: Request["approvals"][number]["approvers"]) => cap(list.map(one).join(w("then")));
  const unread = facts.failed.some((k) => k === "isc.accessProfiles.list" || k === "isc.roles.list");
  const groups = [...r.approvals.map((a) => ({ approvers: a.approvers, access: a.access.slice(0, 6).join(", ") + (a.access.length > 6 ? "…" : ""), size: w("size", { count: a.access.length }) })), ...(r.entitlements ? [{ approvers: r.entitlements, access: w("entitlements"), size: w("entitlements") }] : [])];
  const flow: SpecFlow = { steps: [], links: [] };
  const add = (id: string, lane: Lane, extra: Partial<FlowStep>, from: string[]) => lay(flow, newStep(id, lane, 0, { ...read, ...extra }), from);

  let last = [add("ask", "people", { name: s("steps.ask.name") }, [])];
  if (r.config?.blocksConflicts) last = [add("conflicts", "platform", { name: s("steps.conflicts.name"), when: w("blocked") }, last)];
  const workflowStep = (x: Request["workflows"][number], from: string[]) => {
    const f = facts.workflows[x.workflow];
    return add(`workflow-${x.workflow}`, "platform", { name: f.enabled ? f.name : t("specifications.draft.lifecycle.disabled", { name: f.name }), platform: [t("specifications.draft.lifecycle.workflowNote", { name: f.name, trigger: f.trigger }), ...f.steps.map((y, n) => `${n + 1}. ${y.name} (${y.action})`)].join("\n").slice(0, 4_000) }, from);
  };
  for (const x of r.workflows.filter((y) => !y.after)) last = [workflowStep(x, last)];
  // Une étape par façon d'approuver ; au-delà de quatre, les plus rares se lisent dans une seule.
  const shown = groups.length > 4 ? groups.slice(0, 3) : groups;
  const rest = groups.slice(shown.length);
  const missing = (list: Request["approvals"][number]["approvers"]) => list.some((a) => !a.name && (a.type === "GOVERNANCE_GROUP" || a.type === "WORKFLOW"));
  const decisions = shown.map((g, i) =>
    add(`approve-${i}`, "people", { name: g.approvers.length ? w("decides", { who: g.approvers.map(one).join(w("then")) }) : w("noApproval"), when: w("for", { access: g.access }), ...(!g.approvers.length ? point("toConfirm", w("askNoApproval")) : missing(g.approvers) ? point("toConfirm", w("askGroup")) : {}) }, last)
  );
  if (rest.length) decisions.push(add("approve-rest", "people", { name: w("others", { count: rest.length }), platform: rest.map((g) => `${chain(g.approvers) || w("noApproval")}: ${g.access}`).join("\n").slice(0, 4_000) }, last));
  if (!decisions.length) decisions.push(add("approve", "people", { name: s("steps.approve.name"), ...point("toConfirm", w(unread ? "askUnread" : "askNothing")) }, last));
  if (r.settings) {
    const { reminder, escalation, timeout, fallback } = r.settings;
    const lines = [
      reminder && w("reminder", reminder),
      escalation && (escalation.to.length ? w("escalation", { after: escalation.after, to: chain(escalation.to) }) : w("escalationAlone", { after: escalation.after })),
      timeout && w(timeout.approves ? "timeoutApproves" : "timeoutExpires", { after: timeout.after }),
    ].filter(Boolean);
    add("remind", "platform", { name: s("steps.remind.name"), when: lines.join(". "), platform: fallback ? w("fallback", { who: one(fallback) }) : w("noFallback"), ...(!lines.length ? point("toConfirm", w("askNoReminder")) : !fallback ? point("toConfirm", w("askFallback")) : {}) }, decisions.slice(-1));
  }
  last = [add("give", "application", { applications: [t("specifications.processes.requested")], action: s("steps.give.action") }, decisions)];
  // Le demandeur n'est prévenu que si le tenant a ce modèle de message, et ne l'a pas coupé.
  const decision = (x: { name: string }) => /^access request decision$/i.test(x.name);
  const changed = facts.notifications.templates.find(decision);
  if (changed ? changed.mediums?.length !== 0 : facts.notifications.standard?.some(decision)) last = [add("told", "people", { name: s("steps.told.name"), message: "Access Request Decision" }, last)];
  for (const x of r.workflows.filter((y) => y.after)) last = [workflowStep(x, last)];

  const required = (n: number) => (!n ? t("specifications.contracts.no") : n === r.requestable ? t("specifications.contracts.yes") : w("some", { n, total: r.requestable }));
  const [access, comment, end] = t("specifications.standard.processes.access.fields", { returnObjects: true }) as unknown as string[][];
  return newProcess("isc:access-request", s("name"), {
    description: s("description"),
    startsFrom: s("startsFrom"),
    startedBy: r.config ? w(`startedBy.${r.config.others}`) : "",
    approvedBy: groups.map((g) => [chain(g.approvers) || w("noApproval"), groups.length > 1 && `(${g.size})`].filter(Boolean).join(" ")).join("\n").slice(0, 4_000),
    flow,
    forms: [{ id: "request", name: s("form"), rows: [[access[0], access[1], t("specifications.contracts.yes")], [comment[0], comment[1], required(r.comments)], [end[0], end[1], required(r.endDates)]] }],
    platform: [...groups.map((g) => `${chain(g.approvers) || w("noApproval")}: ${g.access}`), r.forms.length > 0 && w("extraForms", { names: r.forms.join(", ") })].filter(Boolean).join("\n").slice(0, 20_000),
    ...point("toConfirm", [!r.config && w("askSettings"), !groups.length && !unread && w("askNothing"), w("askConcerns")].filter(Boolean).join("\n")),
  });
}

const significant = (name: string) => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/**
 * Ce que le tenant contient, puis les processus habituels qu'il n'a pas : leur nom et une question,
 * jamais un déroulé supposé.
 */
export function processesFromTenant(facts: TenantFacts, t: TFunction): SpecProcess[] {
  const { workflows, request } = facts.processes;
  const read = workflows.map((p) => fromWorkflow(p, facts, t));
  const known = request.config || request.settings || request.requestable;
  const complete = !facts.failed.includes("isc.workflows.list");
  const absent = Object.keys(STANDARD).flatMap((key) => {
    if (key === "access") return [];
    const { id, name, description } = standardProcess(key, t);
    if (read.some((p) => significant(name).every((x) => significant(p.name).includes(x)))) return [];
    return [newProcess(id, name, { description, missing: complete, question: t(`specifications.draft.processes.${complete ? "askMissing" : "askUnread"}`) })];
  });
  return [...read, known ? fromRequest(request, facts, t) : newProcess(standardId("access"), t("specifications.standard.processes.access.name"), { question: t("specifications.draft.processes.askUnread") }), ...absent];
}

/** Lu sur un tenant, ou modèle que la lecture remplace : une relecture l'écrase. */
export const isReplaceableProcess = (p: SpecProcess) => p.id.startsWith("isc:") || p.id === standardId("access");
/** Ce que le tenant ne dit jamais : la réponse déjà donnée reste. */
const ANSWERS = ["startedBy", "approvedBy", "concerns", "lifecycle", "description"] as const;

/** `partial` : une lecture a échoué, donc une absence ne prouve rien et ce qui avait été lu reste. */
export function mergeProcesses(current: SpecProcess[], read: SpecProcess[], partial: boolean): SpecProcess[] {
  if (!current.length) return read;
  const said = (p: SpecProcess) => JSON.stringify([p.name, p.startsFrom, p.enabled, ...ANSWERS.map((f) => p[f]), p.forms.map((f) => [f.name, f.rows]), p.flow.links, p.flow.steps.map((s) => [s.id, s.lane, s.row, s.name, s.action, s.applications, s.when, s.condition, s.message])]);
  const found = read.filter((r) => r.id.startsWith("isc:"));
  const items = found.map((r) => {
    const mine = current.find((c) => c.id === r.id);
    if (!mine) return r;
    const merged = { ...r, ...Object.fromEntries(ANSWERS.map((f) => [f, r[f] || mine[f]])) };
    return said(merged) === said(mine) ? mine : merged;
  });
  const access = found.some((r) => r.id === "isc:access-request");
  const kept = current.filter((c) => !found.some((r) => r.id === c.id) && (c.id.startsWith("isc:") ? partial : !(access && c.id === standardId("access"))));
  return [...items, ...kept.map((c) => ({ ...c, missing: read.find((r) => r.id === c.id)?.missing ?? c.missing }))];
}

/** Questions ouvertes d'un processus : la sienne, puis celles de ses étapes. */
export const openInProcess = (p: SpecProcess) => Number(p.status === "toConfirm") + p.flow.steps.filter((s) => s.status === "toConfirm").length;

export function processesFinding(facts: TenantFacts, t: TFunction): [string, string] {
  const found = facts.processes.workflows.map((p) => { const f = facts.workflows[p.workflow]; return f.enabled ? f.name : t("specifications.draft.lifecycle.disabled", { name: f.name }); });
  const { requestable } = facts.processes.request;
  return ["processes", [names(found), requestable && t("specifications.processes.requestable", { count: requestable })].filter(Boolean).join(". ")];
}

