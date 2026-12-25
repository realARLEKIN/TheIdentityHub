import { follow, plainText, recipientOf, stepKey, workflowEmails, type Recipient } from "./notificationFacts";
import { safeText } from "./requestFacts";
import { stepsOf } from "./workflowFacts";

/**
 * Les processus métier d'un tenant : les workflows qu'une personne ou un autre système démarre, avec
 * leurs formulaires, et la demande d'accès telle que ses réglages la décrivent.
 *
 * D'une étape ne sortent que son nom, son action, qui elle touche et le formulaire présenté : le
 * reste de ses attributs peut porter des jetons.
 */
type Row = Record<string, unknown>;
/** `starter` : la personne qui a lancé le processus. */
export type Person = { kind: Recipient["kind"] | "starter"; value: string };
/** `label` : le champ de formulaire que désigne `path`, quand on le retrouve. `not` : la condition n'est pas remplie. */
export type StepCondition = { path: string; label: string; op: string; value: string; not: boolean };
export type ProcessStep = {
  id: string;
  kind: "form" | "approval" | "message" | "email" | "wait" | "account" | "access" | "http" | "other";
  name: string;
  /** Titre du formulaire ou du message, objet de l'email, opération, durée ou hôte appelé. */
  text: string;
  who: Person[];
  /** Répétée pour chaque élément d'une liste. */
  each: boolean;
  /** D'où l'on y vient (vide : le début), et à quelles conditions. */
  after: { step: string; when: StepCondition[] }[];
};
export type FormFact = { id: string; name: string; fields: { label: string; type: string; options: string[]; required: boolean }[]; /** Des champs n'apparaissent que dans certains cas. */ conditions: boolean };
export type ProcessFact = { id: string; /** Rang du workflow dans `TenantFacts.workflows`. */ workflow: number; description: string; start: "launcher" | "form" | "external"; startForm: string; launchers: { name: string; enabled: boolean }[]; steps: ProcessStep[]; forms: FormFact[] };

/** `name` : le groupe ou le workflow désigné ; vide si on ne le retrouve pas. */
export type Approver = { type: string; name: string };
export type AccessRequestFacts = {
  /** `null` : les réglages n'ont pas pu être lus. */
  config: { others: "anyone" | "manager" | "none"; blocksConflicts: boolean } | null;
  /** Accès que l'on peut demander, regroupés par approbation, la plus courante d'abord. */
  approvals: { approvers: Approver[]; access: string[] }[];
  /** Approbation des droits demandés à l'unité ; `null` : non lue, ou ils ne se demandent pas. */
  entitlements: Approver[] | null;
  requestable: number;
  comments: number;
  endDates: number;
  forms: string[];
  settings: {
    reminder: { after: string; max: string } | null;
    escalation: { after: string; to: Approver[] } | null;
    timeout: { after: string; approves: boolean } | null;
    fallback: Approver | null;
  } | null;
  /** Workflows lancés par une demande, avant ou après la décision. */
  workflows: { workflow: number; after: boolean }[];
};
export type ProcessFacts = { workflows: ProcessFact[]; request: AccessRequestFacts };
/** `null` : la lecture n'a pas abouti. */
export type ProcessReads = { launchers: Row[] | null; forms: Row[] | null; config: Row | null; settings: Row | null; accessProfiles: Row[] | null; groups: Row[] | null };

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? obj(r.raw) : r);
const isId = (v: string) => /^([\da-f]{32}|[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12})$/i.test(v);

/* ─── Formulaires ─── */

type ReadForm = FormFact & { labels: Map<string, string> };
/** Ce que l'on ne remplit pas. */
const NOT_A_FIELD = new Set(["SECTION", "COLUMN_SET", "HIDDEN", "IMAGE", "DESCRIPTION"]);
function formOf(raw: Row): ReadForm {
  const fields: FormFact["fields"] = [];
  const labels = new Map<string, string>();
  const visit = (elements: unknown, depth = 0) => {
    for (const e of depth > 10 ? [] : list(elements).flat().map(obj)) {
      const config = obj(e.config);
      const type = str(e.elementType).toUpperCase();
      const label = plainText(str(config.label)) || str(e.key);
      if (str(e.key)) labels.set(str(e.key), label);
      if (type && !NOT_A_FIELD.has(type)) {
        const source = obj(config.dataSource);
        const values = obj(source.config);
        const options = type === "TOGGLE" ? [config.trueLabel, config.falseLabel] : list(values.options).map((o) => obj(o).label);
        const search = str(source.dataSourceType) === "STATIC" ? "" : str(values.objectType);
        fields.push({ label, type: search ? `SEARCH_${search}` : type, options: options.map((o) => safeText(str(o))).filter(Boolean), required: config.required === true || list(e.validations).some((x) => str(obj(x).validationType) === "REQUIRED") });
      }
      visit(config.formElements, depth + 1);
      visit(config.columns, depth + 1);
    }
  };
  visit(raw.formElements);
  return { id: str(raw.id), name: str(raw.name), fields, conditions: list(raw.formConditions).length > 0, labels };
}

/* ─── Étapes d'un workflow ─── */

/** Cherche, compare ou calcule : la condition est portée par l'étape qui suit, le reste n'apprend rien au lecteur. */
const FOLDED = /^(success|failure|choice|mutation)$|^sp:(get-|access:get|compare-|loop|operator|define-|transform)/i;
const KINDS: [RegExp, ProcessStep["kind"]][] = [
  [/^sp:(interactive-form|forms?)$/, "form"],
  [/approval/i, "approval"],
  [/^sp:interactive-message$/, "message"],
  [/^sp:send-email$/, "email"],
  [/^sp:(sleep|wait)/, "wait"],
  [/^sp:manage-account/, "account"],
  [/^sp:access:manage$/, "access"],
  [/^sp:http$/, "http"],
];

function processSteps(w: Row, index: number, forms: Map<string, ReadForm>): { steps: ProcessStep[]; used: string[] } {
  const steps: ProcessStep[] = [];
  const used = new Set<string>();
  const identities = new Map<string, string>();
  const formOfStep = new Map<string, string>([["trigger", str(obj(obj(w.trigger).attributes).formDefinitionId)]]);
  const emails = new Map(workflowEmails(w, index).map((e) => [e.id, e]));
  const scan = (definition: Row) => {
    for (const [key, value] of Object.entries(obj(definition.steps))) {
      const a = obj(obj(value).attributes);
      if (str(obj(value).actionId) === "sp:get-identity" && str(a["id.$"])) identities.set(stepKey(key), str(a["id.$"]));
      if (str(a.formDefinitionId)) formOfStep.set(stepKey(key), str(a.formDefinitionId));
      if (a.steps) scan(a);
    }
  };
  scan(obj(w.definition));

  // Dans une boucle, les étapes précédentes se lisent à travers « context ».
  const direct = (path: string) => path.replace(/^\$\.loop\.context\./, "$.");
  const starter = (p: Recipient): Person => (/^\$\.trigger\.(launchedBy|submittedBy|requestedBy)$/.test(p.value) ? { kind: "starter", value: p.value } : p.kind === "address" && isId(p.value) ? { kind: "identity", value: p.value } : p);
  const who = (value: string): Person[] => {
    if (!value) return [];
    return isId(value) ? [{ kind: "identity", value }] : [starter(recipientOf(direct(value), identities))];
  };
  const conditionOf = (c: Row, not: boolean): StepCondition => {
    const path = follow(direct(str(c["variableA.$"]) || str(c.variableA)), identities);
    const m = /^\$\.([\w-]+)\.formData\.([\w-]+)/.exec(path);
    const label = m ? (forms.get(formOfStep.get(stepKey(m[1])) ?? "")?.labels.get(m[2]) ?? "") : "";
    const value = str(c["variableB.$"]) || (typeof c.variableB === "boolean" ? String(c.variableB) : str(c.variableB));
    return { path, label, op: str(c.comparator), value: safeText(value), not };
  };

  type Edge = ProcessStep["after"][number];
  let budget = 5_000;
  const walk = (definition: Row, prefix: string, entry: Edge, each: boolean) => {
    const all = obj(definition.steps);
    const visit = (key: string, edge: Edge, folded: string[]) => {
      if (!key || !(key in all) || folded.includes(key) || budget-- <= 0) return;
      const s = obj(all[key]);
      const a = obj(s.attributes);
      const action = str(s.actionId) || str(s.type);
      const choices = list(s.choiceList).map(obj);
      const go = (from: Edge, path: string[]) => {
        for (const c of choices) visit(str(c.nextStep), { step: from.step, when: [...from.when, conditionOf(c, false)] }, path);
        visit(str(s.defaultStep), { step: from.step, when: [...from.when, ...choices.map((c) => conditionOf(c, true))] }, path);
        visit(str(s.nextStep), from, path);
      };
      if (choices.length || FOLDED.test(action)) {
        const before = steps.length;
        if (a.steps) walk(a, `${prefix}${key}/`, edge, true);
        // Ce qui suit une boucle suit sa dernière étape montrée.
        return go(a.steps && steps.length > before ? { step: steps.at(-1)!.id, when: [] } : edge, [...folded, key]);
      }
      const id = `${prefix}${key}`.slice(0, 80);
      const known = steps.find((x) => x.id === id);
      if (known) return void (known.after.some((e) => JSON.stringify(e) === JSON.stringify(edge)) || known.after.push(edge));
      const kind = KINDS.find(([re]) => re.test(action))?.[1] ?? "other";
      const mail = kind === "email" ? emails.get(`isc:workflow:${str(w.id).slice(0, 40)}:${key.slice(0, 40)}`) : undefined;
      const form = kind === "form" ? str(a.formDefinitionId) : "";
      if (form) used.add(form);
      const text: Partial<Record<ProcessStep["kind"], string>> = {
        form: forms.get(form)?.name ?? plainText(str(a.title)),
        message: plainText(str(a.title)),
        email: mail?.message.subject,
        wait: /^\d+[smhdw]$/.exec(str(a.duration))?.[0],
        account: str(a.operation),
        access: str(a.requestType),
        http: /^https?:\/\/([a-z\d.-]+)/i.exec(str(a.url))?.[1],
      };
      steps.push({
        id,
        kind,
        name: str(s.displayName) || key,
        text: safeText(text[kind] ?? ""),
        who: kind === "form" || kind === "message" ? who(str(a["ownerId.$"]) || str(a.ownerId) || str(a["recipient.$"]) || str(a.recipient)) : (mail?.to ?? []).map((r) => starter({ ...r, value: direct(r.value) })),
        each,
        after: [edge],
      });
      go({ step: id, when: [] }, []);
    };
    visit(str(definition.start), entry, []);
  };
  walk(obj(w.definition), "", { step: "", when: [] }, false);
  return { steps, used: [...used] };
}

/* ─── Demande d'accès ─── */

function requestFacts(reads: ProcessReads, roles: Row[], workflows: Row[], forms: Map<string, ReadForm>): AccessRequestFacts {
  const nameOf = new Map([...(reads.groups ?? []).map(rawOf), ...workflows].map((x) => [str(x.id), str(x.name)]));
  const approver = (type: unknown, id: unknown): Approver => ({ type: str(type), name: nameOf.get(str(id)) ?? "" });
  const open = [...(reads.accessProfiles ?? []), ...roles].map(rawOf).filter((x) => x.requestable === true && x.enabled !== false);
  const settingsOf = (x: Row) => obj(x.accessRequestConfig);
  const groups = new Map<string, AccessRequestFacts["approvals"][number]>();
  for (const x of open) {
    const approvers = list(settingsOf(x).approvalSchemes).map(obj).map((s) => approver(s.approverType, s.approverId));
    const key = JSON.stringify(approvers);
    const row = groups.get(key) ?? { approvers, access: [] };
    row.access.push(str(x.name));
    groups.set(key, row);
  }
  const config = reads.config;
  const others = obj(config?.requestOnBehalfOfConfig);
  const own = obj(config?.entitlementRequestConfig);
  const sod = obj(config?.sodConfig);
  const s = reads.settings;
  const [reminder, escalation, timeout, fallback] = [s?.reminderConfig, s?.escalationConfig, s?.timeoutConfig, s?.fallbackApprover].map(obj);
  return {
    config: config && { others: others.allowRequestOnBehalfOfAnyoneByAnyone === true ? "anyone" : others.allowRequestOnBehalfOfEmployeeByManager === true ? "manager" : "none", blocksConflicts: Object.values(sod).some((v) => v === true) },
    approvals: [...groups.values()].sort((a, b) => b.access.length - a.access.length),
    entitlements: own.allowEntitlementRequest === true ? str(own.grantRequestApprovalSchemes).split(",").map((x) => x.trim()).filter(Boolean).map((x) => (x.startsWith("workgroup:") ? approver("GOVERNANCE_GROUP", x.slice(10)) : approver(({ sourceOwner: "SOURCE_OWNER", entitlementOwner: "ENTITLEMENT_OWNER", manager: "MANAGER" } as Record<string, string>)[x] ?? x, ""))) : null,
    requestable: open.length,
    comments: open.filter((x) => settingsOf(x).commentsRequired === true).length,
    endDates: open.filter((x) => settingsOf(x).requireEndDate === true).length,
    forms: [...new Set(open.map((x) => str(settingsOf(x).formDefinitionId)).filter(Boolean))].map((id) => forms.get(id)?.name ?? id),
    settings: s && {
      reminder: reminder.enabled === true ? { after: str(reminder.daysUntilFirstReminder), max: str(reminder.maxReminders) } : null,
      escalation: escalation.enabled === true ? { after: str(escalation.daysUntilFirstEscalation), to: list(escalation.escalationChain).map(obj).sort((a, b) => Number(a.tier) - Number(b.tier)).map((x) => approver(x.identityType, x.identityId)) } : null,
      timeout: timeout.enabled === true ? { after: str(timeout.daysUntilTimeout), approves: str(timeout.timeoutResult) === "APPROVED" } : null,
      fallback: str(fallback.type) ? approver(fallback.type, fallback.identityID) : null,
    },
    workflows: workflows.flatMap((w, workflow) => {
      const id = str(obj(obj(w.trigger).attributes).id);
      return id.startsWith("idn:access-request") ? [{ workflow, after: id === "idn:access-request-post-approval" }] : [];
    }),
  };
}

/** Le workflow qu'un launcher démarre ; `config` est du JSON en texte. */
function launched(l: Row): string {
  const reference = obj(l.reference);
  if (str(reference.type) === "WORKFLOW" && str(reference.id)) return str(reference.id);
  try {
    return str(obj(JSON.parse(str(l.config) || "{}")).workflowId);
  } catch {
    return "";
  }
}

export function processFacts(workflows: Row[], roles: Row[], reads: ProcessReads): ProcessFacts {
  const forms = new Map((reads.forms ?? []).map(rawOf).map((x) => [str(x.id), formOf(x)]));
  const launchers = (reads.launchers ?? []).map(rawOf);
  return {
    workflows: workflows.flatMap((w, workflow): ProcessFact[] => {
      const trigger = obj(w.trigger);
      const id = str(obj(trigger.attributes).id);
      const mine = launchers.filter((l) => str(w.id) && launched(l) === str(w.id));
      const start = mine.length || id === "idn:interactive-process-launched" ? "launcher" : id === "sp:form-submitted" ? "form" : str(trigger.type) === "EXTERNAL" ? "external" : null;
      if (!start || !stepsOf(obj(w.definition)).length) return [];
      const { steps, used } = processSteps(w, workflow, forms);
      const startForm = start === "form" ? str(obj(trigger.attributes).formDefinitionId) : "";
      return [
        {
          id: `isc:process:${str(w.id)}`.slice(0, 100),
          workflow,
          description: plainText(str(w.description)) || plainText(str(mine.find((l) => str(l.description))?.description)),
          start,
          startForm: forms.get(startForm)?.name ?? "",
          launchers: mine.map((l) => ({ name: str(l.name), enabled: l.disabled !== true })),
          steps,
          forms: [...new Set([startForm, ...used])].flatMap((f) => forms.get(f) ?? []).map(({ labels: _l, ...form }) => form),
        },
      ];
    }),
    request: requestFacts(reads, roles, workflows, forms),
  };
}
