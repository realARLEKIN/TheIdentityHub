import type { Prisma } from "@prisma/client";
import { notFound } from "../lib/httpError";
import { nomDeCopie } from "../lib/copyName";

/**
 * Copie d'une méthode d'authentification : sa DÉFINITION seule (champs attendus, mode
 * d'injection, sonde de santé). Aucun secret n'est concerné — les valeurs des credentials
 * vivent dans les environnements, jamais dans la méthode.
 *
 * Prend un client de transaction : la duplication d'une Solution s'en sert dans SA transaction,
 * quand l'utilisateur choisit d'emporter une copie de la méthode plutôt que de la partager.
 */
export async function dupliquerAuthMethod(db: Prisma.TransactionClient, sourceId: string, suffix: string) {
  const source = await db.authMethod.findUnique({ where: { id: sourceId } });
  if (!source) throw notFound("Méthode d'authentification");
  const name = await nomDeCopie(source.name, suffix, async (candidat) =>
    Boolean(await db.authMethod.findFirst({ where: { name: candidat } }))
  );
  return db.authMethod.create({ data: { name, definition: source.definition } });
}
