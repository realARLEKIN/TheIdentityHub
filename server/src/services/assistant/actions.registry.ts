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
    label: "Méthode d'authentification",
    create: authMethods.post(createAuthMethodSchema),
    update: authMethods.patch(updateAuthMethodSchema),
    lire: async (id) => asRecord(await prisma.authMethod.findUnique({ where: { id } })),
    link: (id) => `/admin/auth-methods/${id}`,
  },
  solution: {
    label: "Solution",
    create: solutions.post(createSolutionSchema),
    update: solutions.patch(updateSolutionSchema),
    lire: async (id) => asRecord(await prisma.solution.findUnique({ where: { id } })),
    link: (id) => `/admin/solutions/${id}`,
  },
  environment: {
    label: "Environnement",
    create: environments.post(createEnvironnementSchema.omit({ credentials: true })),
    update: environments.patch(updateEnvironnementSchema.omit({ credentials: true })),
    lire: async (id) => asRecord(await prisma.environment.findUnique({ where: { id } })),
    link: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/environments/${id}` : null),
    note: "N'écris JAMAIS de credentials : l'utilisateur les saisit lui-même dans la carte d'action, à la création seulement.",
  },
  capability: {
    label: "Capability",
    create: capabilities.post(createCapabilitySchema),
    update: capabilities.put(updateCapabilitySchema),
    lire: async (id) => asRecord(await prisma.apiCapability.findUnique({ where: { id } })),
    link: () => "/admin/api-capabilities",
  },
  folder: {
    label: "Dossier du catalogue",
    create: folders.post(createFolderSchema),
    update: folders.put(updateFolderSchema),
    lire: async (id) => asRecord(await prisma.apiRequestFolder.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  request: {
    label: "Requête du catalogue",
    create: requests.post(createApiRequestSchema),
    update: requests.put(updateApiRequestSchema),
    lire: async (id) => asRecord(await prisma.apiRequest.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  sequence: {
    label: "Séquence",
    create: sequences.post(createApiSequenceSchema),
    update: sequences.put(updateApiSequenceSchema),
    lire: async (id) => asRecord(await prisma.apiSequence.findUnique({ where: { id } })),
    link: () => "/admin/api-catalog",
  },
  widget: {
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
      "Sévérité par valeur : `couleur` d'une entrée de `valueMappings[].entries[]` vaut good, neutral, warning, serious ou critical (Bon / Neutre / Attention / Sérieux / Critique). " +
      "Elle colore la part ou la tuile ; `severityField` (un champ ayant une correspondance) tinte en plus les lignes de la modale de détail. " +
      "Pour la changer, renvoie `valueMappings` en entier (chaque entrée avec sa `couleur`) : une liste envoyée remplace l'ancienne.",
  },
  dashboard: {
    label: "Dashboard",
    create: dashboards.post(createDashboardSchema),
    update: dashboards.put(updateDashboardSchema),
    lire: async (id) => asRecord(await prisma.dashboard.findUnique({ where: { id } })),
    link: () => "/admin/dashboards",
  },
  procedure: {
    label: "Procédure",
    create: procedures.post(createProcedureSchema),
    update: procedures.put(updateProcedureSchema),
    lire: async (id) => asRecord(await prisma.procedure.findUnique({ where: { id } })),
    link: () => "/procedures",
  },
  bulkScenario: {
    label: "Scénario d'opération en masse",
    create: scenarios.post(createBulkScenarioSchema),
    update: scenarios.patch(updateBulkScenarioSchema),
    lire: async (id) => asRecord(await prisma.bulkScenario.findUnique({ where: { id } })),
    link: () => "/bulk-operations",
  },
  flowMatrix: {
    label: "Matrice de flux",
    create: matrices.post(createFlowMatrixSchema),
    update: matrices.patch(updateFlowMatrixSchema),
    lire: async (id) => asRecord(await prisma.flowMatrix.findUnique({ where: { id } })),
    link: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/flow-matrices/${id}` : null),
  },
  zone: {
    label: "Zone (matrice de flux)",
    create: zones.post(createZoneSchema),
    update: zones.patch(updateZoneSchema),
    lire: async (id) => asRecord(await prisma.zone.findUnique({ where: { id } })),
  },
  system: {
    label: "Système (matrice de flux)",
    create: systems.post(createSystemeSchema),
    update: systems.patch(updateSystemeSchema),
    lire: async (id) => asRecord(await prisma.system.findUnique({ where: { id } })),
  },
  connection: {
    label: "Connexion (matrice de flux)",
    create: connections.post(createConnexionSchema),
    update: connections.patch(updateConnexionSchema),
    lire: async (id) => asRecord(await prisma.connection.findUnique({ where: { id } })),
  },
  flowMatrixTemplate: {
    label: "Modèle de matrice",
    create: modeles.post(createFlowMatrixTemplateSchema),
    update: modeles.patch(updateFlowMatrixTemplateSchema),
    lire: async (id) => asRecord(await prisma.flowMatrixTemplate.findUnique({ where: { id } })),
    link: (id) => `/admin/flow-matrix-templates/${id}`,
  },
  knowledge: {
    label: "Fiche de connaissance (assistant)",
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
