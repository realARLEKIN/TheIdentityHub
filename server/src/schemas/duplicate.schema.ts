import { z } from "zod";

/** Corps d'une demande de duplication : le libellé du suffixe, dans la langue de l'écran. */
export const duplicateSchema = z.object({
  suffixe: z.string().trim().min(1).max(30).default("copy"),
});
