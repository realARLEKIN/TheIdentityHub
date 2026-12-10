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
export async function appliquerAutomatiquement(messageId: string, contenu: string, base: string): Promise<number> {
  const blocs = extraireLots(contenu);
  if (!blocs.some((b) => b.lot)) return 0;

  const etat: EtatActions = {};
  let appliques = 0;
  for (const [index, bloc] of blocs.entries()) {
    if (!bloc.lot) continue;
    const apercu = await apercuLot(bloc.lot);
    // Une suppression n'est jamais appliquée sans clic, quel que soit le mode.
    const raison = apercu.some((a) => a.op === "delete")
      ? "delete"
      : apercu.some((a) => a.erreurs.length)
      ? "errors"
      : apercu.some((a) => a.critique)
      ? "critical"
      : apercu.some((a) => a.credentials?.length)
        ? "credentials"
        : apercu.some((a) => a.decouverte?.confirmation)
          ? "confirmation"
          : null;
    if (raison) {
      etat[String(index)] = { appliqueLe: "", resultats: [], autoIgnore: raison };
      continue;
    }

    const resultats = await appliquerLot(bloc.lot, base);
    for (const r of resultats) {
      if (r.statut !== "ok" || !r.decouverte || !r.id) continue;
      const premierNiveau = r.decouverte.nouveaux.filter((f) => !f.cle.includes(".")).map((f) => f.cle);
      if (!premierNiveau.length) continue;
      try {
        r.decouverte.ajoutes = await ajouterChampsDecouverts(base, r.id, r.decouverte, premierNiveau);
      } catch (err) {
        console.error("Assistant (mode automatique) : ajout des champs découverts impossible :", err);
      }
    }
    etat[String(index)] = { appliqueLe: new Date().toISOString(), resultats, auto: true };
    appliques++;
  }

  const frais = lireEtat((await prisma.assistantMessage.findUnique({ where: { id: messageId } }))?.actionsEtat);
  await prisma.assistantMessage.update({ where: { id: messageId }, data: { actionsEtat: JSON.stringify({ ...frais, ...etat }) } });
  return appliques;
}
