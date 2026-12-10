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

type Ecriture = { methode: "POST" | "PUT" | "PATCH"; chemin: (id?: string) => string; schema: ZodTypeAny };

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
  lien?: (id: string, obj: Record<string, unknown>) => string | null;
  /** Précision pour le modèle, ajoutée au prompt. */
  note?: string;
};

const api = (base: string) => ({
  post: (schema: ZodTypeAny): Ecriture => ({ methode: "POST", chemin: () => base, schema }),
  put: (schema: ZodTypeAny): Ecriture => ({ methode: "PUT", chemin: (id) => `${base}/${id}`, schema }),
  patch: (schema: ZodTypeAny): Ecriture => ({ methode: "PATCH", chemin: (id) => `${base}/${id}`, schema }),
});

const clients = api("/api/clients");
const solutions = api("/api/solutions");
const authMethods = api("/api/auth-methods");
const environnements = api("/api/environnements");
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
const systemes = api("/api/systemes");
const connexions = api("/api/connexions");
const modeles = api("/api/flow-matrix-templates");
const knowledge = api("/api/assistant/knowledge");

const asRecord = (o: unknown) => (o ? (o as Record<string, unknown>) : null);

export const ACTION_TYPES = {
  client: {
    label: "Client",
    create: clients.post(createClientSchema),
    update: clients.patch(updateClientSchema),
    lire: async (id) => asRecord(await prisma.client.findUnique({ where: { id } })),
    lien: (id) => `/clients/${id}`,
  },
  authMethod: {
    label: "Méthode d'authentification",
    create: authMethods.post(createAuthMethodSchema),
    update: authMethods.patch(updateAuthMethodSchema),
    lire: async (id) => asRecord(await prisma.authMethod.findUnique({ where: { id } })),
    lien: (id) => `/admin/auth-methods/${id}`,
  },
  solution: {
    label: "Solution",
    create: solutions.post(createSolutionSchema),
    update: solutions.patch(updateSolutionSchema),
    lire: async (id) => asRecord(await prisma.solution.findUnique({ where: { id } })),
    lien: (id) => `/admin/solutions/${id}`,
  },
  environnement: {
    label: "Environnement",
    create: environnements.post(createEnvironnementSchema.omit({ credentials: true })),
    update: environnements.patch(updateEnvironnementSchema.omit({ credentials: true })),
    lire: async (id) => asRecord(await prisma.environnement.findUnique({ where: { id } })),
    lien: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/environnements/${id}` : null),
    note: "N'écris JAMAIS de credentials : l'utilisateur les saisit lui-même dans la carte d'action, à la création seulement.",
  },
  capability: {
    label: "Capability",
    create: capabilities.post(createCapabilitySchema),
    update: capabilities.put(updateCapabilitySchema),
    lire: async (id) => asRecord(await prisma.apiCapability.findUnique({ where: { id } })),
    lien: () => "/admin/api-capabilities",
  },
  folder: {
    label: "Dossier du catalogue",
    create: folders.post(createFolderSchema),
    update: folders.put(updateFolderSchema),
    lire: async (id) => asRecord(await prisma.apiRequestFolder.findUnique({ where: { id } })),
    lien: () => "/admin/api-catalog",
  },
  request: {
    label: "Requête du catalogue",
    create: requests.post(createApiRequestSchema),
    update: requests.put(updateApiRequestSchema),
    lire: async (id) => asRecord(await prisma.apiRequest.findUnique({ where: { id } })),
    lien: () => "/admin/api-catalog",
  },
  sequence: {
    label: "Séquence",
    create: sequences.post(createApiSequenceSchema),
    update: sequences.put(updateApiSequenceSchema),
    lire: async (id) => asRecord(await prisma.apiSequence.findUnique({ where: { id } })),
    lien: () => "/admin/api-catalog",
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
    lien: () => "/admin/dashboards",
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
    lien: () => "/admin/dashboards",
  },
  procedure: {
    label: "Procédure",
    create: procedures.post(createProcedureSchema),
    update: procedures.put(updateProcedureSchema),
    lire: async (id) => asRecord(await prisma.procedure.findUnique({ where: { id } })),
    lien: () => "/procedures",
  },
  bulkScenario: {
    label: "Scénario d'opération en masse",
    create: scenarios.post(createBulkScenarioSchema),
    update: scenarios.patch(updateBulkScenarioSchema),
    lire: async (id) => asRecord(await prisma.bulkScenario.findUnique({ where: { id } })),
    lien: () => "/bulk-operations",
  },
  flowMatrix: {
    label: "Matrice de flux",
    create: matrices.post(createFlowMatrixSchema),
    update: matrices.patch(updateFlowMatrixSchema),
    lire: async (id) => asRecord(await prisma.flowMatrix.findUnique({ where: { id } })),
    lien: (id, obj) => (typeof obj.clientId === "string" ? `/clients/${obj.clientId}/flow-matrices/${id}` : null),
  },
  zone: {
    label: "Zone (matrice de flux)",
    create: zones.post(createZoneSchema),
    update: zones.patch(updateZoneSchema),
    lire: async (id) => asRecord(await prisma.zone.findUnique({ where: { id } })),
  },
  systeme: {
    label: "Système (matrice de flux)",
    create: systemes.post(createSystemeSchema),
    update: systemes.patch(updateSystemeSchema),
    lire: async (id) => asRecord(await prisma.systeme.findUnique({ where: { id } })),
  },
  connexion: {
    label: "Connexion (matrice de flux)",
    create: connexions.post(createConnexionSchema),
    update: connexions.patch(updateConnexionSchema),
    lire: async (id) => asRecord(await prisma.connexion.findUnique({ where: { id } })),
  },
  flowMatrixTemplate: {
    label: "Modèle de matrice",
    create: modeles.post(createFlowMatrixTemplateSchema),
    update: modeles.patch(updateFlowMatrixTemplateSchema),
    lire: async (id) => asRecord(await prisma.flowMatrixTemplate.findUnique({ where: { id } })),
    lien: (id) => `/admin/flow-matrix-templates/${id}`,
  },
  knowledge: {
    label: "Fiche de connaissance (assistant)",
    create: knowledge.post(createKnowledgeSchema),
    update: knowledge.put(updateKnowledgeSchema),
    lire: async (id) => asRecord(await prisma.assistantKnowledge.findUnique({ where: { id } })),
    lien: () => "/admin/assistant",
  },
} satisfies Record<string, TypeAction>;

export type ActionTypeKey = keyof typeof ACTION_TYPES;
export const ACTION_TYPE_KEYS = Object.keys(ACTION_TYPES) as [ActionTypeKey, ...ActionTypeKey[]];

export function typeAction(cle: string): TypeAction | null {
  return (ACTION_TYPES as Record<string, TypeAction>)[cle] ?? null;
}
