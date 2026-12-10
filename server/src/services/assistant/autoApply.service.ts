import { prisma } from "../../lib/prisma";
import { apercuLot, appliquerLot, extraireLots, lireEtat, type EtatActions } from "./actions.service";
import { ajouterChampsDecouverts } from "./discovery.service";

/**
 * Mode automatique (réglage « Appliquer sans validation », désactivé par défaut) : les blocs
 * d'actions d'une réponse sont appliqués dès qu'elle est terminée, par le même chemin que le
 * bouton « Appliquer » (API de l'application, mêmes contrôles, même journal).
 *
 * Un bloc reste à la validation de l'utilisateur, en entier, quand :
 * - il contient une erreur de validation ;
 * - il crée un environnement dont les credentials doivent être saisis dans la carte ;
 * - il lance une découverte dont l'appel est soumis à confirmation (méthode ou requête marquée) ;
 * - il contient une suppression (toujours validée d'un clic) ;
 * - il modifie un objet dont dépend une fonctionnalité clé (modèle d'identité, comparateur, agenda).
 *
 * Une découverte appliquée ajoute aussi au contrat ses nouveaux champs de premier niveau
 * (les sous-champs `objet.cle` restent à cocher dans la carte, pour ne pas dupliquer un objet).
 */
export async function appliquerAutomatiquement(messageId: string, content: string, base: string): Promise<number> {
  const blocs = extraireLots(content);
  if (!blocs.some((b) => b.lot)) return 0;

  const etat: EtatActions = {};
  let appliques = 0;
  for (const [index, bloc] of blocs.entries()) {
    if (!bloc.lot) continue;
    const apercu = await apercuLot(bloc.lot);
    // Une suppression n'est jamais appliquée sans clic, quel que soit le mode.
    const raison = apercu.some((a) => a.op === "delete")
      ? "delete"
      : apercu.some((a) => a.errors.length)
      ? "errors"
      : apercu.some((a) => a.critical)
      ? "critical"
      : apercu.some((a) => a.credentials?.length)
        ? "credentials"
        : apercu.some((a) => a.discovery?.confirmation)
          ? "confirmation"
          : null;
    if (raison) {
      etat[String(index)] = { appliedAt: "", results: [], autoIgnore: raison };
      continue;
    }

    const results = await appliquerLot(bloc.lot, base);
    for (const r of results) {
      if (r.status !== "ok" || !r.discovery || !r.id) continue;
      const premierNiveau = r.discovery.newFields.filter((f) => !f.key.includes(".")).map((f) => f.key);
      if (!premierNiveau.length) continue;
      try {
        r.discovery.addedFields = await ajouterChampsDecouverts(base, r.id, r.discovery, premierNiveau);
      } catch (err) {
        console.error("Assistant (mode automatique) : ajout des champs découverts impossible :", err);
      }
    }
    etat[String(index)] = { appliedAt: new Date().toISOString(), results, auto: true };
    appliques++;
  }

  const frais = lireEtat((await prisma.assistantMessage.findUnique({ where: { id: messageId } }))?.actionsState);
  await prisma.assistantMessage.update({ where: { id: messageId }, data: { actionsState: JSON.stringify({ ...frais, ...etat }) } });
  return appliques;
}
