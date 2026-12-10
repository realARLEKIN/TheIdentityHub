import type { ZodTypeAny } from "zod";
import { prisma } from "../../lib/prisma";
import { createClientSchema, updateClientSchema } from "../../schemas/client.schema";
import { createSolutionSchema, updateSolutionSchema } from "../../schemas/solution.schema";
import { createAuthMethodSchema, updateAuthMethodSchema } from "../../schemas/authMethod.schema";
import { createEnvironnementSchema, updateEnvironnementSchema } from "../../schemas/environnement.schema";
import {
  createApiRequestSchema,
  createApiSequenceSchema,
  createCapabilitySchema,
  createFolderSchema,
  updateApiRequestSchema,
  updateApiSequenceSchema,
  updateCapabilitySchema,
  updateFolderSchema,
} from "../../schemas/apiCatalog.schema";
import {
  createDashboardSchema,
  createDashboardWidgetSchema,
  updateDashboardSchema,
  updateDashboardWidgetSchema,
} from "../../schemas/dashboard.schema";
import { widgetRowToApi } from "../dashboard/dashboard.service";
import { createProcedureSchema, updateProcedureSchema } from "../../schemas/procedure.schema";
import { createBulkScenarioSchema, updateBulkScenarioSchema } from "../../schemas/bulkScenario.schema";
import { createFlowMatrixSchema, updateFlowMatrixSchema } from "../../schemas/flowMatrix.schema";
import { createZoneSchema, updateZoneSchema } from "../../schemas/zone.schema";
import { createSystemeSchema, updateSystemeSchema } from "../../schemas/systeme.schema";
import { createConnexionSchema, updateConnexionSchema } from "../../schemas/connexion.schema";
import { createFlowMatrixTemplateSchema, updateFlowMatrixTemplateSchema } from "../../schemas/flowMatrixTemplate.schema";
import { createKnowledgeSchema, updateKnowledgeSchema } from "../../schemas/assistant.schema";

/**
 * Objets que l'assistant peut proposer de créer ou de modifier.
 *
 * Chaque entrée reprend EXACTEMENT la route et le schéma de validation qu'utilise l'interface :
 * appliquer une action, c'est appeler l'API de l'application comme le ferait un formulaire —
 * mêmes contrôles, mêmes règles d'unicité, même journal d'activité. Rien n'écrit en base par un
 * chemin de traverse.
 *
 * Suppression : seulement si le réglage « Suppressions » est activé, avec le plan de dépendances
 * calculé par deletion.service et toujours validée d'un clic. Pas d'exécution (opération en masse).
 */

type Ecriture = { method: "POST" | "PUT" | "PATCH"; chemin: (id?: string) => string; schema: ZodTypeAny };

export type TypeAction = {
  /** Libellé lisible, pour la carte d'action et le prompt. */
  label: string;
  create: Ecriture;
  update: Ecriture;
  /** Lecture de l'état actuel (aperçu d'une modification, contrôle d'existence). */
  lire: (id: string) => Promise<Record<string, unknown> | null>;
  /**
   * État complet sous la forme qu'attend la mise à jour. Présent : une mise à jour PUT ne porte que
   * les champs qui changent, le reste est repris de l'objet (sinon un champ omis repartirait à sa
   * valeur par défaut — les correspondances d'un widget, par exemple, seraient vidées).
   */
  complet?: (id: string) => Promise<Record<string, unknown> | null>;
  /** Écran de l'objet, quand il en a un — lien proposé après application. */
  link?: (id: string, obj: Record<string, unknown>) => string | null;
  /** Route `POST <base>/:id/duplicate` disponible : l'assistant peut proposer une copie. */
  duplicable?: boolean;
  /** Précision pour le modèle, ajoutée au prompt. */
  note?: string;
};

const api = (base: string) => ({
  post: (schema: ZodTypeAny): Ecriture => ({ method: "POST", chemin: () => base, schema }),
  put: (schema: ZodTypeAny): Ecriture => ({ method: "PUT", chemin: (id) => `${base}/${id}`, schema }),
  patch: (schema: ZodTypeAny): Ecriture => ({ method: "PATCH", chemin: (id) => `${base}/${id}`, schema }),
});

const clients = api("/api/clients");
const solutions = api("/api/solutions");
const authMethods = api("/api/auth-methods");
const environments = api("/api/environments");
const capabilities = api("/api/api-catalog/capabilities");
const folders = api("/api/api-catalog/folders");
const requests = api("/api/api-catalog/requests");
const sequences = api("/api/api-catalog/sequences");
const dashboards = api("/api/dashboards");
const widgets = api("/api/dashboard-widgets");
const procedures = api("/api/procedures");
const scenarios = api("/api/bulk-operations/scenarios");
const matrices = api("/api/flow-matrices");
const zones = api("/api/zones");
const systems = api("/api/systems");
const connections = api("/api/connections");
const modeles = api("/api/flow-matrix-templates");
const knowledge = api("/api/assistant/knowledge");

const asRecord = (o: unknown) => (o ? (o as Record<string, unknown>) : null);

export const ACTION_TYPES = {
  client: {
    label: "Client",
    create: clients.post(createClientSchema),
    update: clients.patch(updateClientSchema),
    lire: async (id) => asRecord(await prisma.client.findUnique({ where: { id } })),
    link: (id) => `/clients/${id}`,
  },
  authMethod: {
    duplicable: true,
    label: "Authentication method",
    create: authMethods.post(createAuthMethodSchema),
    update: authMethods.patch(updateAuthMethodSchema),
    lire: async (id) => asRecord(await prisma.authMethod.findUnique({ where: { id } })),
    link: (id) => `/admin/auth-methods/${id}`,
  },
  solution: {
    duplicable: true,
    label: "Solution",
    create: solutions.post(createSolutionSchema),
    update: solutions.patch(updateSolutionSchema),
    lire: async (id) => asRecord(await prisma.solution.findUnique({ where: { id } })),
    link: (id) => `/admin/solutions/${id}`,
  },
  environment: {
    label: "Environment",
    create: environments.post(createEnvironnementSchema.omit({ credentials: true })),
    update: environments.patch(updateEnvironnementSchema.omit({ credentials: true })),
    lire: async (id) => asRecord(await prisma.environment.findUnique({ where: { id } })),
    link: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/environments/${id}` : null),
    note: "NEVER write credentials: the user enters them in the action card, on creation only.",
  },
  capability: {
    duplicable: true,
    label: "Capability",
    create: capabilities.post(createCapabilitySchema),
    update: capabilities.put(updateCapabilitySchema),
    lire: async (id) => asRecord(await prisma.apiCapability.findUnique({ where: { id } })),
    link: () => "/admin/api-capabilities",
  },
  folder: {
    label: "Catalog folder",
    create: folders.post(createFolderSchema),
    update: folders.put(updateFolderSchema),
    lire: async (id) => asRecord(await prisma.apiRequestFolder.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  request: {
    duplicable: true,
    label: "Catalog request",
    create: requests.post(createApiRequestSchema),
    update: requests.put(updateApiRequestSchema),
    lire: async (id) => asRecord(await prisma.apiRequest.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  sequence: {
    duplicable: true,
    label: "Sequence",
    create: sequences.post(createApiSequenceSchema),
    update: sequences.put(updateApiSequenceSchema),
    lire: async (id) => asRecord(await prisma.apiSequence.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  widget: {
    duplicable: true,
    label: "Widget",
    create: widgets.post(createDashboardWidgetSchema),
    update: widgets.put(updateDashboardWidgetSchema),
    lire: async (id) => asRecord(await prisma.dashboardWidget.findUnique({ where: { id } })),
    complet: async (id) => {
      const row = await prisma.dashboardWidget.findUnique({ where: { id } });
      return row ? widgetRowToApi(row) : null;
    },
    link: () => "/admin/dashboards",
    note:
      "Severity per value: `color` of an entry in `valueMappings[].entries[]` is good, neutral, warning, serious or critical. " +
      "It colours the slice or the tile; `severityField` (a field with a mapping) also tints the rows of the detail dialog. " +
      "To change it, send `valueMappings` in full (each entry with its `color`): a list you send replaces the old one.",
  },
  dashboard: {
    duplicable: true,
    label: "Dashboard",
    create: dashboards.post(createDashboardSchema),
    update: dashboards.put(updateDashboardSchema),
    lire: async (id) => asRecord(await prisma.dashboard.findUnique({ where: { id } })),
    link: () => "/admin/dashboards",
  },
  procedure: {
    duplicable: true,
    label: "Procedure",
    create: procedures.post(createProcedureSchema),
    update: procedures.put(updateProcedureSchema),
    lire: async (id) => asRecord(await prisma.procedure.findUnique({ where: { id } })),
    link: () => "/procedures",
  },
  bulkScenario: {
    duplicable: true,
    label: "Bulk operation scenario",
    create: scenarios.post(createBulkScenarioSchema),
    update: scenarios.patch(updateBulkScenarioSchema),
    lire: async (id) => asRecord(await prisma.bulkScenario.findUnique({ where: { id } })),
    link: () => "/bulk-operations",
  },
  flowMatrix: {
    label: "Flow matrix",
    create: matrices.post(createFlowMatrixSchema),
    update: matrices.patch(updateFlowMatrixSchema),
    lire: async (id) => asRecord(await prisma.flowMatrix.findUnique({ where: { id } })),
    link: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/flow-matrices/${id}` : null),
  },
  zone: {
    label: "Zone (flow matrix)",
    create: zones.post(createZoneSchema),
    update: zones.patch(updateZoneSchema),
    lire: async (id) => asRecord(await prisma.zone.findUnique({ where: { id } })),
  },
  system: {
    label: "System (flow matrix)",
    create: systems.post(createSystemeSchema),
    update: systems.patch(updateSystemeSchema),
    lire: async (id) => asRecord(await prisma.system.findUnique({ where: { id } })),
  },
  connection: {
    label: "Connection (flow matrix)",
    create: connections.post(createConnexionSchema),
    update: connections.patch(updateConnexionSchema),
    lire: async (id) => asRecord(await prisma.connection.findUnique({ where: { id } })),
  },
  flowMatrixTemplate: {
    duplicable: true,
    label: "Matrix template",
    create: modeles.post(createFlowMatrixTemplateSchema),
    update: modeles.patch(updateFlowMatrixTemplateSchema),
    lire: async (id) => asRecord(await prisma.flowMatrixTemplate.findUnique({ where: { id } })),
    link: (id) => `/admin/flow-matrix-templates/${id}`,
  },
  knowledge: {
    label: "Knowledge entry (assistant)",
    create: knowledge.post(createKnowledgeSchema),
    update: knowledge.put(updateKnowledgeSchema),
    lire: async (id) => asRecord(await prisma.assistantKnowledge.findUnique({ where: { id } })),
    link: () => "/admin/assistant",
  },
} satisfies Record<string, TypeAction>;

export type ActionTypeKey = keyof typeof ACTION_TYPES;
export const ACTION_TYPE_KEYS = Object.keys(ACTION_TYPES) as [ActionTypeKey, ...ActionTypeKey[]];

export function typeAction(key: string): TypeAction | null {
  return (ACTION_TYPES as Record<string, TypeAction>)[key] ?? null;
}
