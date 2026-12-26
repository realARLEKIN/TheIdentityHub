import { z } from "zod";
import { templateContenuSchema } from "./flowMatrixTemplate.schema";

/**
 * Contenu d'une spécification. Rien de secret par construction : du texte rédigé, des noms et
 * des adresses. Les flux n'y sont pas recopiés, seulement leur état, par id de connexion.
 */
const text = z.string().trim().max(4_000).default("");
const id = z.string().trim().min(1).max(100);

/** État d'un élément : à confirmer avec le client, confirmé, ou lu tel quel sur le tenant. */
export const pointSchema = z.object({
  status: z.enum(["toConfirm", "confirmed", "read"]).default("toConfirm"),
  question: text,
  owner: text,
});

/** Les premières spécifications disaient « Copied from HR » à côté de « HR: FIRST » : l'attribut exact suffit. */
function shortCopies<T extends { values: Record<string, string>; sources: Record<string, string> }>(a: T): T {
  const short = ([type, value]: [string, string]) => {
    const source = /^(?:Copied from|Copié depuis) (.+)$/.exec(value)?.[1];
    const exact = a.sources[type] ?? "";
    return [type, source && exact.startsWith(`${source}: `) && !exact.includes("\n") ? exact : value];
  };
  return { ...a, values: Object.fromEntries(Object.entries(a.values).map(short)) };
}

/** Couloirs d'un flux de cycle de vie, de gauche à droite. */
const FLOW_LANES = ["source", "platform", "application", "people"] as const;

/** Un flux : des étapes posées sur une grille (couloir × rang) et les flèches qui les relient. */
const flowSchema = z.object({
  steps: z
    .array(
      pointSchema.extend({
        id,
        lane: z.enum(FLOW_LANES),
        row: z.number().int().min(0).max(1_000),
        name: text,
        /** Couloir « application » : ce qui se passe, et où (à la place du nom). */
        action: text,
        applications: z.array(z.string().trim().min(1).max(200)).max(500).default([]),
        when: text,
        condition: text,
        message: text,
        platform: text,
      })
    )
    .max(200)
    .default([]),
  links: z.array(z.object({ from: id, to: id })).max(1_000).default([]),
});
const emptyEvent = () => ({ trigger: "", flow: { steps: [], links: [] }, typeFlows: {} });
const lifecycleEventSchema = z
  .object({
    trigger: text,
    flow: flowSchema.default({ steps: [], links: [] }),
    /** Types d'identité qui ont leur propre flux ; les autres suivent `flow`. */
    typeFlows: z.record(z.string(), flowSchema).default({}),
  })
  .default(emptyEvent);

/** Contrat d'interface d'un système : huit parties, toujours les mêmes et dans le même ordre ; Saviynt en a trois de plus. */
export const CONTRACT_PARTS = ["base", "settings", "schema", "correlation", "create", "sync", "access", "rules"] as const;
export const SAVIYNT_PARTS = ["operations", "request", "form"] as const;
const cell = z.string().trim().max(20_000).default("");
const contractPartSchema = pointSchema.extend({
  /** Une ligne par élément ; les colonnes dépendent de la partie. */
  rows: z.array(z.array(cell).max(4)).max(20_000).default([]),
  note: cell,
  /** Pour la configuration, hors document. */
  platform: cell,
  /** La lecture du tenant n'a pas abouti pour cette partie. */
  unread: z.boolean().default(false),
});
const emptyPart = () => contractPartSchema.parse({});
const contractSchema = z.object({
  id,
  name: z.string().trim().min(1).max(200),
  type: text,
  direction: z.enum(["", "read", "readWrite"]).default(""),
  parts: z.object({
    ...(Object.fromEntries(CONTRACT_PARTS.map((p) => [p, contractPartSchema.default(emptyPart)])) as Record<(typeof CONTRACT_PARTS)[number], z.ZodDefault<typeof contractPartSchema>>),
    ...(Object.fromEntries(SAVIYNT_PARTS.map((p) => [p, contractPartSchema.optional()])) as Record<(typeof SAVIYNT_PARTS)[number], z.ZodOptional<typeof contractPartSchema>>),
  }),
  /** Requêtes HTTP d'un connecteur Web Services, dans l'ordre. */
  requests: z.array(z.object({ id, name: text, method: z.string().trim().max(20).default(""), url: cell, headers: cell, body: cell, response: cell, root: text, paging: text, success: text })).max(500).default([]),
});

/** Une notification. `messages` : son texte par canal et par langue ; `platform` : variables et réglages exacts, hors document. */
const notificationSchema = pointSchema.extend({
  id,
  name: z.string().trim().min(1).max(300),
  when: text,
  to: text,
  cc: text,
  channels: text,
  from: text,
  sentBy: text,
  enabled: z.boolean().default(true),
  messages: z.array(z.object({ id, medium: text, locale: z.string().trim().max(35).default(""), subject: cell, body: cell, platform: cell })).max(200).default([]),
  platform: cell,
});

/** Processus lancé par une personne ou un autre système. `missing` : modèle habituel que le tenant lu ne contient pas. */
const processSchema = pointSchema.extend({
  id,
  name: z.string().trim().min(1).max(300),
  description: text,
  startsFrom: text,
  startedBy: text,
  approvedBy: text,
  concerns: text,
  lifecycle: text,
  enabled: z.boolean().default(true),
  missing: z.boolean().default(false),
  flow: flowSchema.default({ steps: [], links: [] }),
  /** Une ligne par champ : son nom, son type, s'il est obligatoire. */
  forms: z.array(z.object({ id, name: text, rows: z.array(z.array(cell).max(3)).max(1_000).default([]) })).max(100).default([]),
  platform: cell,
});

/** Les lignes d'un tableau ; leurs colonnes dépendent du tableau (ACCESS_COLUMNS, CAMPAIGN_ROWS et REPORT_COLUMNS côté client). */
const tableRows = z.array(pointSchema.extend({ id, name: z.string().trim().min(1).max(300), cells: z.array(cell).max(5).default([]), custom: z.boolean().default(false), platform: cell })).max(1_000).default([]);

/** Un logo PNG de moins de 150 Ko (limite de SailPoint), en base64, gardé pour l'écran et le document. */
const logo = z.string().max(205_000).regex(/^(data:image\/png;base64,[A-Za-z0-9+/]+=*)?$/).default("");
/** Une marque : ses éléments ont une valeur claire et une sombre ; les textes n'utilisent que la première. */
const brandSchema = pointSchema.extend({
  id,
  name: z.string().trim().min(1).max(200),
  who: text,
  address: text,
  platform: cell,
  logos: z.object({ light: logo, dark: logo }).default({ light: "", dark: "" }),
  elements: z.array(pointSchema.extend({ key: z.enum(["logo", "navigation", "button", "link", "product", "message", "sender", "badge"]), light: cell, dark: text, platform: cell })).max(8).default([]),
});

export const specificationContentSchema = z.object({
  architecture: z
    .object({
      clusters: z.array(pointSchema.extend({ id, name: text, count: z.number().int().min(0).max(1_000).default(2), addresses: text })).max(100).default([]),
      flows: z.record(z.string(), pointSchema).default({}),
    })
    .default({ clusters: [], flows: {} }),
  identityModel: z
    .object({
      types: z.array(z.object({ id, name: z.string().trim().min(1).max(200) })).max(50).default([]),
      attributes: z
        .array(pointSchema.extend({ id, name: z.string().trim().min(1).max(200), values: z.record(z.string(), text).default({}), sources: z.record(z.string(), text).default({}), rule: text, example: text, platform: text }).transform(shortCopies))
        .max(1_000)
        .default([]),
      states: z.array(pointSchema.extend({ id, name: z.string().trim().min(1).max(200), from: text, access: text, platform: text })).max(200).default([]),
    })
    .default({ types: [], attributes: [], states: [] }),
  access: z
    .object({
      /** Fournisseur d'identité de la connexion unique ; vide : les gens ont un mot de passe. */
      provider: text,
      signIns: tableRows,
      exchange: tableRows,
      rules: tableRows,
      roles: tableRows,
      /** Rôles standard que personne n'a : une phrase du document les couvre. */
      unusedRoles: z.array(z.string().trim().min(1).max(300)).max(500).default([]),
    })
    .default({ provider: "", signIns: [], exchange: [], rules: [], roles: [], unusedRoles: [] }),
  branding: z.array(brandSchema).max(50).default([]),
  /** Campagnes de certification : une ligne par réglage ; `removals` : ce qui suit un refus, par application. */
  certifications: z
    .object({ campaigns: z.array(z.object({ id, name: z.string().trim().min(1).max(300), rows: tableRows })).max(500).default([]), removals: tableRows })
    .default({ campaigns: [], removals: [] }),
  reporting: z.object({ sent: tableRows, taken: tableRows, history: tableRows }).default({ sent: [], taken: [], history: [] }),
  // Une spécification d'avant cette section s'ouvre avec des événements vides.
  contracts: z.array(contractSchema).max(1_000).default([]),
  /** Planifications de fond ; `platform` : l'expression exacte, pour la configuration, hors document. */
  schedules: z.array(pointSchema.extend({ id, category: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(500), when: text, timeZone: text, enabled: z.boolean().default(true), platform: text })).max(2_000).default([]),
  /** Saviynt : les règles qui font les événements de cycle de vie. `event` vide : pas encore placée. */
  rules: z.array(pointSchema.extend({ id, name: z.string().trim().min(1).max(300), kind: z.enum(["technical", "userUpdate"]), event: z.enum(["", "joiner", "mover", "sync", "leaver"]).default(""), when: text, action: text, applications: z.array(z.string().trim().min(1).max(200)).max(500).default([]), enabled: z.boolean().default(true), platform: cell })).max(1_000).default([]),
  processes: z.array(processSchema).max(500).default([]),
  notifications: z
    .object({
      sender: pointSchema.extend({ address: text }).nullable().default(null),
      items: z.array(notificationSchema).max(2_000).default([]),
      /** Celles qui gardent le texte de la plateforme : une phrase du document les couvre toutes. */
      standard: z.array(z.object({ key: z.string().trim().min(1).max(200), name: text })).max(2_000).default([]),
    })
    .default({ sender: null, items: [], standard: [] }),
  lifecycle: z.object({ joiner: lifecycleEventSchema, mover: lifecycleEventSchema, sync: lifecycleEventSchema, leaver: lifecycleEventSchema }).default(() => ({ joiner: emptyEvent(), mover: emptyEvent(), sync: emptyEvent(), leaver: emptyEvent() })),
});
export type SpecificationContent = z.infer<typeof specificationContentSchema>;

export const createSpecificationSchema = z.object({
  clientId: id,
  platform: z.enum(["isc", "saviynt"]).default("isc"),
  language: z.enum(["en", "fr"]).default("en"),
  classification: z.string().trim().min(1, "Classification is required"),
  content: specificationContentSchema,
  /** Matrice proposée : écrite seulement si celle du client est vide ou absente. */
  matrix: templateContenuSchema,
  /** États des flux proposés, dans l'ordre de `matrix.connections`. */
  flowPoints: z.array(pointSchema).default([]),
});

/** Appliances à ajouter à un cluster, qui devient une zone de la matrice s'il n'en est pas encore une. */
export const addAppliancesSchema = z.object({
  appliances: z.array(z.object({ name: z.string().trim().min(1).max(200), ip: text })).min(1).max(100),
});

export const updateSpecificationSchema = z.object({
  content: specificationContentSchema.optional(),
  matrixId: id.nullable().optional(),
});
