import { fromIscSchedule, summarize, type IscSchedule, type RuleSummary } from "../visualizers/schedules/rule";

/** Certifications et rapports : ce que le tenant en dit, sans phrase rédigée. `null` : pas lu. */
type Row = Record<string, unknown>;
/** Une personne ou un groupe ; `name` vide quand SailPoint ne le donne pas. */
export type Reviewer = { name: string; group: boolean };
export type CampaignFact = {
  id: string;
  name: string;
  type: string;
  /** Rédigée par le client : dit en clair ce que cherche une campagne par recherche. */
  description: string;
  owner: string;
  scheduled: boolean;
  /** ISO 8601 (« P2W ») ; vide : non réglé. */
  deadline: string;
  filter: string;
  sources: string[];
  /** Comptes que rien ne relie à une personne. */
  orphans: boolean;
  search: { people: boolean; query: string; selected: number; limited: boolean } | null;
  /** Rôles revus ; vide sans requête : tous. */
  roles: string[];
  roleQuery: string;
  reviewer: Reviewer | null;
  remediator: string;
  emails: boolean | null;
  autoRevoke: boolean | null;
  comments: string;
  endDateComments: boolean;
};
export type SearchFact = { id: string; name: string; description: string; query: string; indices: string[]; columns: string[] };
/** `schedule` : la planification est lue avec les autres (`isc:search:<id>`). */
export type SubscriptionFact = { id: string; name: string; description: string; search: string; recipients: string[]; unnamed: number; enabled: boolean; sendsEmpty: boolean; showsResults: boolean };
export type PolicyFact = { id: string; name: string; description: string; enforced: boolean; scheduled: boolean; /** `null` : planification illisible. */ summary: RuleSummary | null; timeZone: string; recipients: string[]; unnamed: number; sendsEmpty: boolean };
export type ReviewFacts = { campaigns: CampaignFact[] | null; searches: SearchFact[] | null; subscriptions: SubscriptionFact[] | null; policies: PolicyFact[] | null };
/** `policies` : chaque politique planifiée porte sa planification dans `plan`. */
export type ReviewReads = Record<"campaigns" | "searches" | "subscriptions" | "policies", Row[] | null>;
export const NO_REVIEWS: ReviewReads = { campaigns: null, searches: null, subscriptions: null, policies: null };

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const flag = (v: unknown) => (typeof v === "boolean" ? v : null);
const rawOf = (r: Row): Row => (r.raw && typeof r.raw === "object" ? obj(r.raw) : r);

function people(v: unknown): { recipients: string[]; unnamed: number } {
  const all = list(v).map((r) => str(obj(r).name));
  return { recipients: all.filter(Boolean), unnamed: all.filter((n) => !n).length };
}

function campaignFact(row: Row, sourceNames: Map<string, string>, roleNames: Map<string, string>): CampaignFact {
  const t = rawOf(row);
  const c = obj(t.campaign);
  const search = obj(c.searchCampaignInfo);
  const composition = obj(c.roleCompositionCampaignInfo);
  const type = str(c.type);
  const info = type === "SEARCH" ? search : composition;
  const reviewer = obj(info.reviewer);
  const reviewerId = str(reviewer.id) || str(info.reviewerId);
  const named = (ids: unknown, names: Map<string, string>) => list(ids).map((i) => names.get(str(i)) || str(i)).filter(Boolean);
  return {
    id: str(t.id),
    name: str(t.name),
    type,
    description: str((type === "SEARCH" ? search : composition).description) || str(t.description) || str(c.description),
    owner: str(obj(t.ownerRef).name),
    scheduled: t.scheduled === true,
    deadline: str(t.deadlineDuration),
    filter: str(obj(c.filter).name),
    sources: named(obj(type === "MACHINE_ACCOUNT" ? c.machineAccountCampaignInfo : c.sourceOwnerCampaignInfo).sourceIds, sourceNames),
    orphans: c.correlatedStatus === "UNCORRELATED",
    search: type === "SEARCH" ? { people: search.type === "IDENTITY", query: str(search.query), selected: list(search.identityIds).length, limited: list(search.accessConstraints).length > 0 } : null,
    roles: named(composition.roleIds, roleNames),
    roleQuery: str(composition.query),
    reviewer: reviewerId || str(reviewer.name) ? { name: str(reviewer.name), group: reviewer.type === "GOVERNANCE_GROUP" } : null,
    remediator: str(obj(composition.remediatorRef).name),
    emails: flag(c.emailNotificationEnabled),
    autoRevoke: flag(c.autoRevokeAllowed),
    comments: str(c.mandatoryCommentRequirement),
    endDateComments: c.sunsetCommentsRequired === true,
  };
}

function summaryOf(schedule: unknown): RuleSummary | null {
  try {
    return summarize(fromIscSchedule(obj(schedule) as IscSchedule));
  } catch {
    return null;
  }
}

export function reviewFacts(reads: ReviewReads, sourceNames: Map<string, string>, roleNames: Map<string, string>): ReviewFacts {
  return {
    campaigns: reads.campaigns && reads.campaigns.map((r) => campaignFact(r, sourceNames, roleNames)),
    searches:
      reads.searches &&
      reads.searches.map((s) => ({
        id: str(s.id),
        name: str(s.name),
        description: str(s.description),
        query: str(s.query),
        indices: list(s.indices).map(str).filter(Boolean),
        // Un jeu de colonnes par type d'objet : ceux de même nom ne se répètent pas.
        columns: [...new Set(Object.values(obj(s.columns)).flatMap(list).map(obj).map((c) => str(c.header) || str(c.field)))].filter(Boolean),
      })),
    subscriptions:
      reads.subscriptions &&
      reads.subscriptions.map(rawOf).map((s) => ({ id: str(s.id), name: str(s.name), description: str(s.description), search: str(s.savedSearchId), ...people(s.recipients), enabled: s.enabled !== false, sendsEmpty: s.emailEmptyResults === true, showsResults: s.displayQueryDetails === true })),
    policies:
      reads.policies &&
      reads.policies.map((p) => {
        const plan = obj(p.plan);
        const schedule = obj(plan.schedule);
        return { id: str(p.id), name: str(p.name), description: str(p.description), enforced: p.state !== "NOT_ENFORCED", scheduled: p.scheduled === true, summary: summaryOf(schedule), timeZone: str(schedule.timeZoneId), ...people(plan.recipients), sendsEmpty: plan.emailEmptyResults === true };
      }),
  };
}
