import type { Connection, System, TemplateContenu, Zone } from "@/lib/types";

/**
 * Projette le contenu d'un modèle vers les formes attendues par `FlowMatrixDiagram`.
 *
 * Le diagramme travaille sur les entités de la base (identifiants, `zoneId`, `sourceId`…),
 * alors qu'un modèle ne connaît que des NOMS. On fabrique donc des identifiants SYNTHÉTIQUES,
 * dérivés des noms — qui sont uniques au sein d'un modèle, la validation s'en assure.
 *
 * Ces identifiants ne désignent rien en base : le diagramme doit être monté en `readOnly`,
 * sans quoi un lien tracé à la souris tenterait de créer une connexion entre des systèmes
 * inexistants.
 */

const ID_MATRICE_FICTIVE = "apercu-modele";

const idZone = (name: string) => `zone:${name}`;
const idSysteme = (name: string) => `systeme:${name}`;

/* Chemin INVERSE : le schéma rend un identifiant synthétique quand on clique un système ou une
   connexion, et l'éditeur ne connaît que des noms (et le rang d'une connexion). Ces deux
   fonctions sont le seul endroit où la convention d'encodage est lue — elle n'est écrite qu'au
   même endroit, juste au-dessus. */

export function nomDuSystemeApercu(id: string): string | null {
  return id.startsWith("systeme:") ? id.slice("systeme:".length) : null;
}

export function indexDeConnexionApercu(id: string): number | null {
  if (!id.startsWith("connexion:")) return null;
  const index = Number.parseInt(id.slice("connexion:".length), 10);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/** Champs de date exigés par les types, sans signification ici. */
const DATES = { createdAt: "", updatedAt: "" };

export function contenuVersApercu(content: TemplateContenu): {
  zones: Zone[];
  systems: System[];
  connections: Connection[];
} {
  const zones: Zone[] = content.zones.map((z) => ({
    id: idZone(z.name),
    matrixId: ID_MATRICE_FICTIVE,
    name: z.name,
    color: z.color,
    // Le parent est nommé dans le contenu ; l'aperçu lui rend son identifiant fictif, pour que
    // le schéma montre la même imbrication que la matrice à laquelle le modèle s'appliquera.
    parentId: z.parent ? idZone(z.parent) : null,
    ...DATES,
  }));

  const zoneParNom = new Map(zones.map((z) => [z.name, z]));

  const systems: System[] = content.systems.map((s) => ({
    id: idSysteme(s.name),
    matrixId: ID_MATRICE_FICTIVE,
    zoneId: s.zone ? idZone(s.zone) : null,
    zone: s.zone ? zoneParNom.get(s.zone) ?? null : null,
    name: s.name,
    description: s.description,
    ip: s.ip,
    domain: s.domain,
    ...DATES,
  }));

  const systemeParNom = new Map(systems.map((s) => [s.name, s]));

  const connections: Connection[] = content.connections.map((c, index) => ({
    id: `connexion:${index}`,
    sourceId: idSysteme(c.source),
    destinationId: idSysteme(c.destination),
    source: systemeParNom.get(c.source),
    destination: systemeParNom.get(c.destination),
    protocol: c.protocol,
    port: c.port,
    ...DATES,
  }));

  return { zones, systems, connections };
}
