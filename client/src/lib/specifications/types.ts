import type { RuleSummary } from "@/lib/schedules";
import type { TemplateContenu } from "@/lib/types";

/** Miroir de server/src/schemas/specification.schema.ts. */
export type PointStatus = "toConfirm" | "confirmed" | "read";
export type SpecPlatform = "isc" | "saviynt";
export type Point = { status: PointStatus; question: string; owner: string };
export type SpecCluster = Point & { id: string; name: string; count: number; addresses: string };
export type SpecAttribute = Point & { id: string; name: string; values: Record<string, string>; /** Attribut exact de la source, par type : pour la configuration, hors document. */ sources: Record<string, string>; rule: string; example: string; platform: string };
export type SpecState = Point & { id: string; name: string; from: string; access: string; platform: string };

/** Planification de fond. `platform` : expression exacte, pour la configuration, hors document. */
export type SpecSchedule = Point & { id: string; category: string; name: string; when: string; timeZone: string; enabled: boolean; platform: string };

/** Texte d'une notification, pour un canal et une langue. `platform` : le texte exact, avec ses variables. */
export type SpecMessage = { id: string; medium: string; locale: string; subject: string; body: string; platform: string };
export type SpecNotification = Point & { id: string; name: string; when: string; to: string; cc: string; channels: string; from: string; sentBy: string; enabled: boolean; messages: SpecMessage[]; platform: string };

/** Contrat d'interface : toujours les mêmes parties, dans le même ordre. Un contrat Saviynt a en plus celles de SAVIYNT_PARTS. */
export const CONTRACT_PARTS = ["base", "settings", "schema", "correlation", "create", "sync", "operations", "access", "request", "form", "rules"] as const;
export const SAVIYNT_PARTS = ["operations", "request", "form"] as const;
export type ContractPartKey = (typeof CONTRACT_PARTS)[number];
type SaviyntPartKey = (typeof SAVIYNT_PARTS)[number];
/** `platform` : pour la configuration, hors document. `unread` : la lecture du tenant n'a pas abouti. */
export type ContractPart = Point & { rows: string[][]; note: string; platform: string; unread: boolean };
export type SpecRequest = { id: string; name: string; method: string; url: string; headers: string; body: string; response: string; root: string; paging: string; success: string };
export type SpecContract = { id: string; name: string; type: string; direction: "" | "read" | "readWrite"; parts: Record<Exclude<ContractPartKey, SaviyntPartKey>, ContractPart> & Partial<Record<SaviyntPartKey, ContractPart>>; requests: SpecRequest[] };

/** Couloirs d'un flux, de gauche à droite. */
export const LANES = ["source", "platform", "application", "people"] as const;
export type Lane = (typeof LANES)[number];
/** Dans le couloir « application », `applications` et `action` tiennent la place du nom. */
export type FlowStep = Point & { id: string; lane: Lane; row: number; name: string; action: string; applications: string[]; when: string; condition: string; message: string; platform: string };
export type SpecFlow = { steps: FlowStep[]; links: { from: string; to: string }[] };
export const EVENTS = ["joiner", "mover", "sync", "leaver"] as const;
export type EventKey = (typeof EVENTS)[number];
/** `typeFlows` : types d'identité qui ont leur propre flux ; les autres suivent `flow`. */
export type LifecycleEvent = { trigger: string; flow: SpecFlow; typeFlows: Record<string, SpecFlow> };
export type Lifecycle = Record<EventKey, LifecycleEvent>;

/** Processus lancé par une personne ou un autre système. `missing` : habituel, mais absent du tenant lu. Une ligne de formulaire : champ, type, obligatoire. */
export type SpecForm = { id: string; name: string; rows: string[][] };
export type SpecProcess = Point & { id: string; name: string; description: string; startsFrom: string; startedBy: string; approvedBy: string; concerns: string; lifecycle: string; enabled: boolean; missing: boolean; flow: SpecFlow; forms: SpecForm[]; platform: string };

/** Règle Saviynt. `event` vide : pas placée ; `platform` : pour la configuration, hors document. */
export type SpecRule = Point & { id: string; name: string; kind: "technical" | "userUpdate"; event: EventKey | ""; when: string; action: string; applications: string[]; enabled: boolean; platform: string };

/** Tableaux de la section « accès », et leurs colonnes après le nom. */
export const ACCESS_COLUMNS = { signIns: ["method", "outside"], exchange: ["value", "givenBy"], rules: ["value"], roles: ["allows", "people", "givenTo"] } as const;
export type AccessList = keyof typeof ACCESS_COLUMNS;
export const ACCESS_LISTS = Object.keys(ACCESS_COLUMNS) as AccessList[];
/** `custom` : rôle créé par le client. */
export type SpecAccessRow = Point & { id: string; name: string; cells: string[]; custom: boolean; platform: string };
/** `provider` : fournisseur d'identité de la connexion unique, vide sans elle. `unusedRoles` : rôles standard que personne n'a. */
export type SpecAccess = Record<AccessList, SpecAccessRow[]> & { provider: string; unusedRoles: string[] };

/** Une campagne de certification : une ligne par réglage, une seule colonne. */
export type SpecCampaign = { id: string; name: string; rows: SpecAccessRow[] };
/** `removals` : ce qui suit un refus, par application. */
export type SpecCertifications = { campaigns: SpecCampaign[]; removals: SpecAccessRow[] };
/** Tableaux de la section « rapports », et leurs colonnes après le nom. */
export const REPORT_COLUMNS = { sent: ["question", "when", "to", "columns", "email"], taken: ["who", "where"], history: ["howLong"] } as const;
export type ReportList = keyof typeof REPORT_COLUMNS;
export const REPORT_LISTS = Object.keys(REPORT_COLUMNS) as ReportList[];
export type SpecReporting = Record<ReportList, SpecAccessRow[]>;

export type BrandElement = "logo" | "navigation" | "button" | "link" | "product" | "message" | "sender" | "badge";
/** `light` porte la valeur des textes, `dark` ne sert qu'au logo (nom du fichier) et aux couleurs. */
export type SpecBrandElement = Point & { key: BrandElement; light: string; dark: string; platform: string };
/** `logos` : les images, en PNG base64. L'état de la marque porte sur qui la voit et son adresse. */
export type SpecBrand = Point & { id: string; name: string; who: string; address: string; platform: string; logos: { light: string; dark: string }; elements: SpecBrandElement[] };

export type SpecificationContent = {
  architecture: { clusters: SpecCluster[]; flows: Record<string, Point> };
  identityModel: { types: { id: string; name: string }[]; attributes: SpecAttribute[]; states: SpecState[] };
  contracts: SpecContract[];
  schedules: SpecSchedule[];
  /** `standard` : celles qui gardent le texte de la plateforme. */
  notifications: { sender: (Point & { address: string }) | null; items: SpecNotification[]; standard: { key: string; name: string }[] };
  lifecycle: Lifecycle;
  rules: SpecRule[];
  processes: SpecProcess[];
  access: SpecAccess;
  branding: SpecBrand[];
  certifications: SpecCertifications;
  reporting: SpecReporting;
};
export type SpecLanguage = "en" | "fr";
export type SpecificationSummary = {
  id: string;
  clientId: string;
  client: { id: string; name: string; logo: string | null };
  matrixId: string | null;
  matrix: { id: string; classification: string } | null;
  platform: SpecPlatform;
  language: SpecLanguage;
  createdAt: string;
  updatedAt: string;
};
export type Specification = SpecificationSummary & { content: SpecificationContent };

/** Proposition à la création : contenu, matrice de flux et état de chaque flux (même ordre que `matrix.connections`). */
export type SpecificationDraft = { content: SpecificationContent; matrix: TemplateContenu; flowPoints: Point[] };

/** Ce qui mène à un état : une date (base décalée de n unités) ou la valeur d'un attribut (vide : non renseigné). */
export type StateCondition = { kind: "date"; op: "before" | "from"; base: string; n: number; unit: string } | { kind: "value"; op: "is" | "isNot"; base: string; value: string };

/** Miroir de TenantFacts (server/src/services/specifications/tenantFacts.ts). */
export type TenantFacts = {
  platform: SpecPlatform;
  rules: { id: string; name: string; kind: "technical" | "userUpdate"; description: string; enabled: boolean; trigger: string; conditions: { open: boolean; attribute: string; op: string; value: string; close: boolean; next: string }[]; actions: { text: string; application: string }[]; birthright: boolean; removesAccess: boolean; event: "joiner" | "mover" | "leaver" | null; sure: boolean }[];
  classification: string;
  tenantName: string;
  host: string;
  failed: string[];
  clusters: { name: string; appliances: { name: string; listedName: string; address: string }[] }[];
  sources: { name: string; type: string; cluster: string | null; file: boolean; endpoints: { host: string; port: string; protocol: string; iqService?: boolean }[]; creates: boolean; sync: string[] }[];
  contracts: {
    id: string;
    name: string;
    type: string;
    description: string;
    owner: string;
    cluster: string | null;
    file: boolean;
    writes: boolean | null;
    profiles: string[];
    deleteThreshold: number | null;
    settings: { key: string; value: string }[];
    otherSettings: string[];
    secrets: number;
    requests: { name: string; operation: string; method: string; url: string; headers: { name: string; value: string }[]; body: string; response: { attribute: string; path: string }[]; root: string; paging: { size: string; offset: string } | null; success: string[]; before: string; after: string; parent: string; curl: boolean; typed: boolean; unread: string[] }[];
    schema: { attributes: { name: string; type: string; multi: boolean; entitlement: boolean; group: string; field?: string }[]; accountId: string; accountName: string } | null;
    correlation: { identity: string; account: string; operation: string; ignoreCase: boolean; match: string; filter: string }[] | null;
    create: { name: string; steps: { key: string; params: Record<string, string | number> }[]; nested: boolean; required: boolean | null; pattern: string; hidden: boolean; value?: string }[] | null;
    creates: boolean;
    sync: { identity: string; account: string }[] | null;
    syncOff: number;
    access: { name: string; enabled: boolean; entitlements: string[]; apps: string[] }[] | null;
    rules: { key: string; name: string }[];
    manager: { account: string; identity: string } | null;
    nativeChange: { enabled: boolean; operations: string[] } | null;
    systems?: string[];
    endpoints?: string[];
    automated?: boolean | null;
    thresholds?: { name: string; value: string }[] | null;
    createsByRequest?: boolean;
    syncsByRequest?: boolean;
    operations?: { key: string; value: string }[] | null;
    request?: { endpoint: string; requestable: boolean | null; query: string | null; accountName: string | null }[] | null;
    form?: { endpoint: string; name: string; type: string; requestType: string; required: boolean | null; readOnly: boolean; hidden: ("create" | "update")[]; values: string; preset: string; format: string; column: string; parent: string }[] | null;
    asks?: { part: ContractPartKey; key: string; names: string[] }[];
  }[];
  profiles: { id: string; name: string; source: string }[];
  attributes: { key: string; name: string; rules: Record<string, { steps: { key: string; params: Record<string, string | number> }[]; nested: boolean; transform?: string; rule?: string; inputs: string[] }> }[];
  transforms: number;
  customRules: string[];
  states: Record<string, { name: string; technicalName: string; enabled: boolean; actions: { action: string; sources: string[]; all: boolean }[]; accessProfiles: number; removesAccess: boolean; when: StateCondition[][] | null; event: "joiner" | "leaver" | null; sure: boolean }[]>;
  unknownStates: Record<string, string[]>;
  schedules: { id: string; category: string; name: string; summary: RuleSummary | null; timeZone: string; enabled: boolean; ended: boolean; platform: string; provisioning?: boolean }[];
  autoRoles: string[];
  workflows: { name: string; enabled: boolean; trigger: string; events: EventKey[]; sure: boolean; attributes: string[]; states: string[]; steps: { name: string; action: string }[] }[];
  notifications: {
    sender: string;
    emails: { id: string; workflow: number; step: string; gated: boolean; to: TenantRecipient[]; from: string; replyTo: string; message: TenantMessage; variables: { name: string; path: string; means: string }[]; unread: string[] }[];
    templates: { key: string; name: string; description: string; mediums: string[] | null; cc: TenantRecipient[]; bcc: TenantRecipient[]; from: string; messages: TenantMessage[] }[];
    standard: { key: string; name: string }[] | null;
  };
  /** `null` : pas lu. */
  reviews: {
    campaigns:
      | {
          id: string;
          name: string;
          type: string;
          description: string;
          owner: string;
          scheduled: boolean;
          deadline: string;
          filter: string;
          sources: string[];
          orphans: boolean;
          search: { people: boolean; query: string; selected: number; limited: boolean } | null;
          roles: string[];
          roleQuery: string;
          reviewer: { name: string; group: boolean } | null;
          remediator: string;
          emails: boolean | null;
          autoRevoke: boolean | null;
          comments: string;
          endDateComments: boolean;
        }[]
      | null;
    searches: { id: string; name: string; description: string; query: string; indices: string[]; columns: string[] }[] | null;
    subscriptions: { id: string; name: string; description: string; search: string; recipients: string[]; unnamed: number; enabled: boolean; sendsEmpty: boolean; showsResults: boolean }[] | null;
    policies: { id: string; name: string; description: string; enforced: boolean; scheduled: boolean; summary: RuleSummary | null; timeZone: string; recipients: string[]; unnamed: number; sendsEmpty: boolean }[] | null;
  };
  /** `null` : pas lu. */
  branding: { name: string; productName: string; message: string; sender: string; light: Record<"navigation" | "button" | "link", string>; dark: Record<"navigation" | "button" | "link", string>; logo: { file: string; image: string } | null; darkLogo: { file: string; image: string } | null }[] | null;
  access: {
    sso: { enabled: boolean; valid: boolean; bypass: boolean; platform: { entityId: string; replyUrl: string } | null; provider: { entityId: string; loginUrl: string; expires: string; attribute: string; nameId: string; createsUnknown: boolean | null } | null } | null;
    session: { idle: number | null; max: number | null } | null;
    lockout: { attempts: number | null; duration: number | null; window: number | null } | null;
    network: { ranges: string[]; countries: string[]; allowed: boolean } | null;
    profiles: { id: string; name: string; type: string; application: string; strong: boolean; blocksOutside: boolean; blocksCountries: boolean }[] | null;
    roles: { key: string; name: string; description: string; rights: string[]; custom: boolean; draft: boolean; people: number | null }[] | null;
  };
  processes: {
    workflows: {
      id: string;
      workflow: number;
      description: string;
      start: "launcher" | "form" | "external";
      startForm: string;
      launchers: { name: string; enabled: boolean }[];
      steps: { id: string; kind: "form" | "approval" | "message" | "email" | "wait" | "account" | "access" | "http" | "other"; name: string; text: string; who: TenantPerson[]; each: boolean; after: { step: string; when: { path: string; label: string; op: string; value: string; not: boolean }[] }[] }[];
      forms: { id: string; name: string; fields: { label: string; type: string; options: string[]; required: boolean }[]; conditions: boolean }[];
    }[];
    request: {
      config: { others: "anyone" | "manager" | "none"; blocksConflicts: boolean } | null;
      approvals: { approvers: TenantApprover[]; access: string[] }[];
      entitlements: TenantApprover[] | null;
      requestable: number;
      comments: number;
      endDates: number;
      forms: string[];
      settings: { reminder: { after: string; max: string } | null; escalation: { after: string; to: TenantApprover[] } | null; timeout: { after: string; approves: boolean } | null; fallback: TenantApprover | null } | null;
      workflows: { workflow: number; after: boolean }[];
    };
  };
};
type TenantPerson = { kind: TenantRecipient["kind"] | "starter"; value: string };
type TenantApprover = { type: string; name: string };
type TenantRecipient = { kind: "address" | "person" | "manager" | "path" | "identity" | "group" | "managerOf" | "admins"; value: string };
type TenantMessage = { medium: string; locale: string; subject: string; body: string; cards: boolean };

export const point = (status: PointStatus, question = ""): Point => ({ status, question, owner: "" });
