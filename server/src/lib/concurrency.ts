/**
 * Exécution parallèle BORNÉE.
 *
 * Partagé par les deux endroits qui enchaînent des appels vers une API tierce : l'itération
 * d'une séquence (une requête par ligne) et l'exécution d'un lot de tableaux de bord (une
 * requête par capability). Le plafond est le point important : sans lui, un tenant recevrait
 * d'un coup autant de connexions qu'il y a d'éléments, ce qui déclenche limitation de débit
 * ou refus côté plateforme.
 */
export async function mapBounded<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>
): Promise<void> {
  const plafond = Math.max(1, Math.min(limit, items.length));
  let curseur = 0;
  const ouvriers = Array.from({ length: plafond }, async () => {
    while (curseur < items.length) {
      const index = curseur++;
      await task(items[index], index);
    }
  });
  await Promise.all(ouvriers);
}
