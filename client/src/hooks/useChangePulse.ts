import { useState } from "react";

/**
 * Nombre de changements de `valeur` depuis le montage : 0 tant qu'elle n'a pas bougé. Sert de
 * `key` pour rejouer une animation de confirmation à CHAQUE changement — jamais au premier
 * affichage, où la valeur n'apprend rien de neuf (retour sur une page, résultat en cache).
 */
export function useChangePulse(valeur: unknown): number {
  const [etat, setEtat] = useState({ valeur, changements: 0 });
  // Ajustement pendant le rendu (motif React documenté) : pas d'effet, pas de rendu intermédiaire.
  if (!Object.is(etat.valeur, valeur)) {
    const suivant = { valeur, changements: etat.changements + 1 };
    setEtat(suivant);
    return suivant.changements;
  }
  return etat.changements;
}
