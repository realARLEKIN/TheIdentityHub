import { z } from "zod";
import { API_METHODS } from "./apiCatalog.schema";

export const updateAppSettingsSchema = z.object({
  // Liste blanche des méthodes demandant confirmation. Dédoublonnée pour que la
  // config stockée reste canonique quelle que soit la saisie côté client.
  confirmMethods: z
    .array(z.enum(API_METHODS))
    .transform((methods) => Array.from(new Set(methods)))
    .optional(),
  primaryColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide (format hexadécimal #rrggbb attendu)")
    .optional(),
  // Niveau de contraste global de l'interface, piloté depuis le Branding.
  uiContrast: z.enum(["flat", "soft", "strong"]).optional(),
  logo: z.string().trim().nullable().optional(),
  // Plafond du nombre d'items récupérés (pagination d'une requête, lignes itérées d'une
  // séquence) : 0 = pas de limite. Résolu fraîchement à chaque exécution, jamais figé en base.
  maxIterationItems: z.number().int().min(0).optional(),
  // Nombre de lignes par page par défaut pour les tableaux paginés (modale de détail d'un
  // widget, etc.) — un réglage de départ, pas un plafond : l'utilisateur peut le changer
  // ponctuellement à l'affichage sans que ça touche à ce défaut global.
  defaultPageSize: z.number().int().min(1).max(1000).optional(),
  // Nombre de capabilities appelées EN PARALLÈLE par une exécution de tableaux de bord.
  // 1 = séquentiel (comportement d'origine). Plafonné à 16 : au-delà, on empile surtout des
  // connexions simultanées vers le tenant appelé, au risque d'une limitation de débit.
  supervisionConcurrency: z.number().int().min(1).max(16).optional(),
  // Lignes d'un fichier CSV traitées en parallèle par un flux. Même plafond, même raison :
  // au-delà, on empile surtout des connexions simultanées vers le tenant.
  csvFlowConcurrency: z.number().int().min(1).max(16).optional(),
});

export const UI_CONTRAST_LEVELS = ["flat", "soft", "strong"] as const;
export type UiContrast = (typeof UI_CONTRAST_LEVELS)[number];

export const DEFAULT_PRIMARY_COLOR = "#2563eb";
export const DEFAULT_UI_CONTRAST: UiContrast = "soft";
export const DEFAULT_CONFIRM_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
export const DEFAULT_MAX_ITERATION_ITEMS = 0;
export const DEFAULT_PAGE_SIZE = 50;
export const DEFAULT_SUPERVISION_CONCURRENCY = 4;
export const DEFAULT_CSV_FLOW_CONCURRENCY = 4;
