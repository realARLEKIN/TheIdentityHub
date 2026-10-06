import { useSyncExternalStore } from "react";
import type { SupervisionResult } from "@/lib/types";

/**
 * La dernière supervision exécutée, gardée EN MÉMOIRE le temps de la session.
 *
 * Un détour par un autre menu démontait la page et perdait le résultat : revenir obligeait à
 * relancer tous les appels, ce qui coûte cher dès que la supervision s'alourdit. Le résultat
 * vit donc ici, hors du composant, et survit à la navigation.
 *
 * Mémoire du module, délibérément, et jamais `localStorage` ni `sessionStorage` :
 *  - **effacé en quittant l'application**, comme demandé : la mémoire disparaît avec le
 *    processus (Electron quitte à la fermeture de la fenêtre), sans rien à nettoyer ;
 *  - **rien sur disque** : un résultat de supervision contient des données de tenant (comptes,
 *    identités, anomalies). Le stockage du navigateur les aurait écrites en clair dans le profil
 *    Electron, là où les credentials, eux, sont chiffrés.
 *
 * Une seule supervision est retenue — la dernière lancée. Changer de sélection sans relancer ne
 * l'efface pas : y revenir la réaffiche, horodatée, pour qu'on sache de quand datent les chiffres.
 */

export type DerniereSupervision = {
  clientId: string;
  environnementId: string;
  result: SupervisionResult;
  /** Horodatage de l'exécution COMPLÈTE (ms). */
  executeeLe: number;
  /**
   * Rafraîchissements ciblés postérieurs, par capability. Une tuile actualisée est plus récente
   * que le reste de l'écran : l'afficher sous l'heure globale laisserait croire l'inverse.
   */
  rafraichies: Record<string, number>;
};

let etat: DerniereSupervision | null = null;
const abonnes = new Set<() => void>();

function emettre() {
  for (const abonne of abonnes) abonne();
}

function sAbonner(abonne: () => void) {
  abonnes.add(abonne);
  return () => abonnes.delete(abonne);
}

export function lireDerniereSupervision(): DerniereSupervision | null {
  return etat;
}

export function memoriserSupervision(valeur: DerniereSupervision) {
  etat = valeur;
  emettre();
}

/**
 * Remplace, dans le résultat mémorisé, les widgets et la source qu'un rafraîchissement ciblé
 * vient de recalculer — et seulement eux.
 *
 * Fonction pure. Les widgets sont appariés par IDENTIFIANT : un même widget peut figurer dans
 * plusieurs dashboards, et la réponse du serveur porte le même résultat pour chacune de ses
 * occurrences (même widget, même source, même calcul). Un widget absent du partiel garde sa
 * valeur, une source absente du partiel aussi.
 */
export function fusionnerRafraichissement(
  result: SupervisionResult,
  partiel: SupervisionResult,
  capabilityKey: string
): SupervisionResult {
  const recalcules = new Map(partiel.dashboards.flatMap((d) => d.widgets).map((w) => [w.id, w]));
  const nouvelleSource = partiel.sources.find((s) => s.capabilityKey === capabilityKey);
  return {
    sources: result.sources.map((s) => (s.capabilityKey === capabilityKey && nouvelleSource ? nouvelleSource : s)),
    dashboards: result.dashboards.map((d) => ({
      ...d,
      widgets: d.widgets.map((w) => recalcules.get(w.id) ?? w),
    })),
  };
}

export function useDerniereSupervision(): DerniereSupervision | null {
  return useSyncExternalStore(sAbonner, lireDerniereSupervision, lireDerniereSupervision);
}
