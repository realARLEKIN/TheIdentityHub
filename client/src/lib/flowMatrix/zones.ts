import type { Zone } from "@/lib/types";

/**
 * Hiérarchie des zones — une zone peut en contenir d'autres (un datacenter et ses VLAN).
 *
 * Toutes les descentes d'arbre passent par ici, et toutes sont BORNÉES par le nombre de zones :
 * le serveur refuse déjà les boucles, mais une base déjà abîmée (ou un contenu importé d'une
 * version antérieure au garde-fou) ne doit pas figer l'écran dans une récursion sans fin.
 */

export type ZoneNoeud = { zone: Zone; children: ZoneNoeud[]; profondeur: number };

/** Arbre des zones, racines en premier, chaque niveau trié par nom. */
export function arbreDesZones(zones: Zone[]): ZoneNoeud[] {
  const parParent = new Map<string | null, Zone[]>();
  for (const zone of zones) {
    const key = zone.parentId ?? null;
    parParent.set(key, [...(parParent.get(key) ?? []), zone]);
  }
  for (const liste of parParent.values()) liste.sort((a, b) => a.name.localeCompare(b.name));

  const vues = new Set<string>();
  const construire = (parentId: string | null, profondeur: number): ZoneNoeud[] =>
    (parParent.get(parentId) ?? [])
      // Une zone déjà vue signale une boucle : on l'ignore plutôt que de la suivre à l'infini.
      .filter((zone) => !vues.has(zone.id) && vues.add(zone.id) !== undefined)
      .map((zone) => ({ zone, children: construire(zone.id, profondeur + 1), profondeur }));

  const racines = construire(null, 0);
  // Une zone orpheline (parente supprimée entre-temps, ou boucle écartée) reste visible :
  // la faire disparaître de l'écran serait pire que de l'afficher à la racine.
  const orphelines = zones.filter((z) => !vues.has(z.id));
  return [...racines, ...orphelines.map((zone) => ({ zone, children: [], profondeur: 0 }))];
}

/** Parcours à plat de l'arbre, dans l'ordre d'affichage, chaque zone portant sa profondeur. */
export function zonesAPlat(zones: Zone[]): ZoneNoeud[] {
  const sortie: ZoneNoeud[] = [];
  const descendre = (noeuds: ZoneNoeud[]) => {
    for (const noeud of noeuds) {
      sortie.push(noeud);
      descendre(noeud.children);
    }
  };
  descendre(arbreDesZones(zones));
  return sortie;
}

/**
 * Zones qu'une zone donnée ne peut pas prendre pour parente : elle-même et toute sa descendance.
 * C'est ce qui empêche l'écran de PROPOSER un rattachement que le serveur refuserait.
 */
export function descendanceEtSoi(zoneId: string, zones: Zone[]): Set<string> {
  const exclues = new Set<string>([zoneId]);
  let ajout = true;
  // Point fixe borné : à chaque passe on descend d'un niveau, il y en a au plus `zones.length`.
  for (let pas = 0; ajout && pas <= zones.length; pas += 1) {
    ajout = false;
    for (const zone of zones) {
      if (zone.parentId && exclues.has(zone.parentId) && !exclues.has(zone.id)) {
        exclues.add(zone.id);
        ajout = true;
      }
    }
  }
  return exclues;
}

/**
 * Couleur d'une connexion, dérivée de son PROTOCOLE : toutes les connexions d'un même protocole
 * partagent la même teinte, sans que personne ait à la choisir.
 *
 * La palette est celle de l'application (couleurs mesurées pour rester lisibles dans les deux
 * thèmes, cf. Branding) ; l'affectation passe par une empreinte du nom du protocole, donc elle
 * est STABLE d'un rendu à l'autre et d'un poste à l'autre — un même diagramme se relit avec les
 * mêmes couleurs, sans rien stocker.
 */
export const PALETTE_PROTOCOLES = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#be123c",
  "#4d7c0f",
] as const;

export function couleurDuProtocole(protocol: string): string {
  const key = protocol.trim().toUpperCase();
  let empreinte = 0;
  for (let i = 0; i < key.length; i += 1) empreinte = (empreinte * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE_PROTOCOLES[empreinte % PALETTE_PROTOCOLES.length];
}
