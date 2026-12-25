import type { RuleSummary } from "@/lib/schedules";
import type { TemplateContenu } from "@/lib/types";

/** Miroir de server/src/schemas/specification.schema.ts. */
export type PointStatus = "toConfirm" | "confirmed" | "read";
export type Point = { status: PointStatus; question: string; owner: string };
export type SpecCluster = Point & { id: string; name: string; count: number; addresses: string };
export type SpecAttribute = Point & { id: string; name: string; values: Record<string, string>; /** Attribut exact de la source, par type : pour la configuration, hors document. */ sources: Record<string, string>; rule: string; example: string; platform: string };
export type SpecState = Point & { id: string; name: string; from: string; access: string; platform: string };

/** Planification de fond. `platform` : expression exacte, pour la configuration, hors document. */
export type SpecSchedule = Point & { id: string; category: string; name: string; when: string; timeZone: string; enabled: boolean; platform: string };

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

export type SpecificationContent = {
  architecture: { clusters: SpecCluster[]; flows: Record<string, Point> };
  identityModel: { types: { id: string; name: string }[]; attributes: SpecAttribute[]; states: SpecState[] };
  schedules: SpecSchedule[];
  lifecycle: Lifecycle;
};
export type SpecLanguage = "en" | "fr";
export type SpecificationSummary = {
  id: string;
  clientId: string;
  client: { id: string; name: string; logo: string | null };
  matrixId: string | null;
  matrix: { id: string; classification: string } | null;
  platform: "isc";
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
  classification: string;
  tenantName: string;
  host: string;
  failed: string[];
  clusters: { name: string; appliances: { name: string; listedName: string; address: string }[] }[];
  sources: { name: string; type: string; cluster: string | null; file: boolean; endpoints: { host: string; port: string; protocol: string; iqService?: boolean }[]; creates: boolean; sync: string[] }[];
  profiles: { id: string; name: string; source: string }[];
  attributes: { key: string; name: string; rules: Record<string, { steps: { key: string; params: Record<string, string | number> }[]; nested: boolean; transform?: string; rule?: string; inputs: string[] }> }[];
  transforms: number;
  customRules: string[];
  states: Record<string, { name: string; technicalName: string; enabled: boolean; actions: { action: string; sources: string[]; all: boolean }[]; accessProfiles: number; removesAccess: boolean; when: StateCondition[][] | null; event: "joiner" | "leaver" | null; sure: boolean }[]>;
  unknownStates: Record<string, string[]>;
  schedules: { id: string; category: string; name: string; summary: RuleSummary | null; timeZone: string; enabled: boolean; ended: boolean; platform: string }[];
  autoRoles: string[];
  workflows: { name: string; enabled: boolean; trigger: string; events: EventKey[]; sure: boolean; attributes: string[]; states: string[]; steps: { name: string; action: string }[] }[];
};

export const point = (status: PointStatus, question = ""): Point => ({ status, question, owner: "" });
