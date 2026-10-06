import { HttpError, badRequest } from "../../lib/httpError";
import { msg } from "../../lib/i18nMessage";
import { prisma } from "../../lib/prisma";
import { attachCapabilitiesSchema } from "../../schemas/apiCatalog.schema";
import { assertCapabilityCoverage } from "./validation";

/**
 * Rattachement en lot de requêtes du catalogue à des capabilities — l'étape qui suit un import
 * Postman (lot E). Chaque requête reçoit une capability EXISTANTE ou une capability CRÉÉE dans
 * le même geste, et le mapping d'extraction qui couvre son contrat.
 *
 * Mêmes règles qu'à l'unité : clé de capability unique, couverture des champs obligatoires du
 * contrat vérifiée à l'enregistrement (`assertCapabilityCoverage`). Tout ou rien, en transaction :
 * un rattachement à moitié fait laisserait des capabilities orphelines que personne n'a voulues.
 */
export async function attachCapabilities(body: unknown): Promise<{ created: number; attached: number }> {
  const data = attachCapabilitiesSchema.parse(body);

  const cles = data.items.flatMap((item) => (item.create ? [item.create.cle] : []));
  const doublon = cles.find((cle, index) => cles.indexOf(cle) !== index);
  if (doublon) {
    throw new HttpError(409, `Clé de capability en double : ${doublon}`, msg("apiCatalog.errors.capabilityKeyTaken", { key: doublon }));
  }

  return prisma.$transaction(async (tx) => {
    let created = 0;
    for (const item of data.items) {
      const request = await tx.apiRequest.findUnique({ where: { id: item.requestId } });
      if (!request || request.solutionId !== data.solutionId) {
        throw badRequest("Requête inconnue pour cette solution", msg("apiCatalog.errors.requestNotFound"));
      }

      let capabilityId: string;
      if (item.create) {
        if (await tx.apiCapability.findUnique({ where: { cle: item.create.cle } })) {
          throw new HttpError(409, `La clé de capability « ${item.create.cle} » existe déjà`, msg("apiCatalog.errors.capabilityKeyTaken", { key: item.create.cle }));
        }
        const contract = JSON.stringify(item.create.contract);
        assertCapabilityCoverage(contract, item.extraction, item.create.cle);
        capabilityId = (
          await tx.apiCapability.create({
            data: { cle: item.create.cle, label: item.create.label, description: item.create.description, kind: item.create.kind, contract },
          })
        ).id;
        created++;
      } else {
        const capability = await tx.apiCapability.findUnique({ where: { id: item.capabilityId! } });
        if (!capability) throw badRequest("Capability inconnue", msg("apiCatalog.errors.capabilityUnknown"));
        assertCapabilityCoverage(capability.contract, item.extraction, capability.cle);
        capabilityId = capability.id;
      }

      await tx.apiRequest.update({
        where: { id: request.id },
        data: { capabilityId, extraction: JSON.stringify(item.extraction) },
      });
    }
    return { created, attached: data.items.length };
  });
}
