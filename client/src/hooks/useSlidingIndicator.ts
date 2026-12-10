import { useLayoutEffect, useRef, type RefObject } from "react";
import { EASE_STANDARD, MOTION, motionMs } from "@/lib/motion";

type Position = { left: number; top: number; width: number; height: number };

/**
 * Dernière position connue par groupe : la barre d'onglets d'une section est remontée à chaque
 * page. Elle n'est reprise que si l'ancienne barre vient de disparaître (changement d'onglet),
 * jamais au retour dans la section bien plus tard, qui ne doit rien faire glisser.
 */
const memoire = new Map<string, { position: Position; quitteeA: number }>();
const DELAI_REPRISE_MS = 500;

/** Position de départ à reprendre d'un souvenir : seulement s'il date d'un démontage récent. */
export function positionDeReprise(
  souvenir: { position: Position; quitteeA: number } | undefined,
  maintenant: number
): Position | null {
  return souvenir && maintenant - souvenir.quitteeA < DELAI_REPRISE_MS ? souvenir.position : null;
}

/**
 * Indicateur glissant (onglet actif, segment choisi) : un élément absolu, posé dans un conteneur
 * `relative`, qui recouvre l'élément actif et glisse depuis la position précédente plutôt que
 * de disparaître ici pour réapparaître là. La position se mesure dans le DOM après le rendu
 * (`useLayoutEffect`, avant l'affichage : pas de saut visible) et suit les changements de taille
 * (zoom, police) sans animation. `cle` conserve la position d'un montage à l'autre.
 */
export function useSlidingIndicator(
  conteneur: RefObject<HTMLElement | null>,
  indicateur: RefObject<HTMLElement | null>,
  selecteurActif: string,
  dependance: unknown,
  key?: string
) {
  const precedente = useRef<Position | null>(null);
  const premierPassage = useRef(true);

  // Au démontage : date de départ, pour qu'un remontage immédiat reprenne la position.
  useLayoutEffect(
    () => () => {
      const derniere = key ? memoire.get(key) : undefined;
      if (derniere) derniere.quitteeA = performance.now();
    },
    [key]
  );

  useLayoutEffect(() => {
    const zone = conteneur.current;
    const barre = indicateur.current;
    if (!zone || !barre) return;

    const mesurer = (): Position | null => {
      const active = zone.querySelector<HTMLElement>(selecteurActif);
      if (!active) return null;
      return { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
    };
    const poser = (p: Position | null) => {
      barre.style.opacity = p ? "1" : "0";
      if (!p) return;
      barre.style.left = `${p.left}px`;
      barre.style.top = `${p.top}px`;
      barre.style.width = `${p.width}px`;
      barre.style.height = `${p.height}px`;
    };

    if (premierPassage.current) {
      premierPassage.current = false;
      precedente.current = positionDeReprise(key ? memoire.get(key) : undefined, performance.now());
    }
    const cible = mesurer();
    poser(cible);
    const depart = precedente.current;
    if (cible && depart && (depart.left !== cible.left || depart.width !== cible.width || depart.top !== cible.top)) {
      barre.animate(
        [
          { left: `${depart.left}px`, top: `${depart.top}px`, width: `${depart.width}px`, height: `${depart.height}px` },
          { left: `${cible.left}px`, top: `${cible.top}px`, width: `${cible.width}px`, height: `${cible.height}px` },
        ],
        { duration: motionMs(MOTION.base), easing: EASE_STANDARD }
      );
    }
    precedente.current = cible;
    if (key && cible) memoire.set(key, { position: cible, quitteeA: -Infinity });

    const observateur = new ResizeObserver(() => {
      const p = mesurer();
      poser(p);
      precedente.current = p;
      if (key && p) memoire.set(key, { position: p, quitteeA: -Infinity });
    });
    observateur.observe(zone);
    return () => observateur.disconnect();
  }, [conteneur, indicateur, selecteurActif, dependance, key]);
}
