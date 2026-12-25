import type ELKConstructor from "elkjs/lib/elk.bundled.js";
import type { Connection, System, Zone } from "@/lib/types";

// Mise en page d'une matrice de flux, partagée par le schéma interactif et par celui des documents.

/**
 * ELK est chargé À LA DEMANDE, au premier calcul de mise en page.
 *
 * `elk.bundled.js` pèse 1,4 Mo minifié — près de la moitié de tout le JavaScript de
 * l'application — pour un moteur de placement de graphe utilisé par ce seul écran. En import
 * statique, chaque page (Clients, Toolbox, Procédures…) le téléchargeait et l'analysait sans
 * jamais s'en servir. L'instance est mémorisée : le coût n'est payé qu'une fois par session.
 */
type Elk = InstanceType<typeof ELKConstructor>;
let elkPromise: Promise<Elk> | null = null;
function getElk(): Promise<Elk> {
  if (!elkPromise) {
    elkPromise = import("elkjs/lib/elk.bundled.js").then((m) => new m.default());
  }
  return elkPromise;
}

export const SYSTEME_WIDTH = 190;
export const SYSTEME_HEIGHT = 64;
/** Gabarit d'une zone encore sans contenu : juste de quoi lire son titre. */
const ZONE_VIDE_WIDTH = 170;
const ZONE_VIDE_HEIGHT = 52;
export const NEUTRAL_COLOR = "#94a3b8";

/*
 * Deux vues distinctes du graphe ELK, et c'est VOLONTAIRE : ce qu'on ENVOIE et ce qu'on RELIT
 * n'ont pas la même forme. En entrée, un nœud n'a ni position ni tracé ; en sortie, ELK garnit
 * les positions, les sections d'arête et la place des étiquettes. Les avoir confondus dans un
 * seul type « minimal » compilait tant que ce type restait pauvre, puis est devenu incompatible
 * avec les déclarations d'elkjs dès qu'on a décrit les champs de sortie (l'identifiant de
 * section y est obligatoire, les coordonnées d'étiquette facultatives — l'inverse de ce que
 * la lecture veut). Deux types, aucun compromis, et la conversion tient en une ligne.
 */

type ElkNoeudEntree = {
  id: string;
  width?: number;
  height?: number;
  layoutOptions?: Record<string, string>;
  children?: ElkNoeudEntree[];
};

export type ElkPoint = { x: number; y: number };
export type ElkNode = {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: ElkEdge[];
};
type ElkEdge = {
  id: string;
  sources?: string[];
  targets?: string[];
  sections?: { startPoint: ElkPoint; endPoint: ElkPoint; bendPoints?: ElkPoint[] }[];
  labels?: (ElkPoint & { width?: number; height?: number })[];
};

/** Largeur estimée d'une étiquette "PROTO/PORT" en pixels, pour réserver de la place dans ELK. */
function estimateLabelWidth(label: string): number {
  return Math.max(28, label.length * 6 + 10);
}

/** `departDe` : nœud d'où part une connexion, son système par défaut. Un document fait partir du cadre d'une zone un flux commun à tous ses systèmes. */
export async function computeLayout(zones: Zone[], systems: System[], connections: Connection[], departDe = (c: Connection) => `sys-${c.sourceId}`): Promise<ElkNode> {
  const zoneIds = new Set(zones.map((z) => z.id));

  /*
   * Les zones peuvent s'imbriquer : le graphe donné à ELK est donc RÉCURSIF — une zone contient
   * ses systèmes ET ses zones filles. ELK met en page une telle hiérarchie nativement, et
   * `elk.hierarchyHandling: INCLUDE_CHILDREN` (déjà posé) laisse les arêtes traverser les
   * frontières de zone, sans quoi un lien inter-zones serait rabattu sur leur bordure.
   *
   * Une zone encore VIDE est dessinée quand même, en cadre réduit. Elle était auparavant omise
   * (« un cadre vide n'apprend rien ») : on créait une zone, elle apparaissait dans la liste,
   * et le schéma restait identique — sans rien dire. Le compte des deux côtés ne correspondait
   * plus, et rien n'indiquait que la zone attendait son premier système. Un cadre vide est
   * précisément ce qu'il faut montrer : la zone existe, elle est à remplir.
   */
  const noeudDeZone = (zone: Zone): ElkNoeudEntree => {
    const enfantsZones = zones.filter((z) => z.parentId === zone.id).map(noeudDeZone);
    const enfantsSystemes = systems
      .filter((s) => s.zoneId === zone.id)
      .map((s) => ({ id: `sys-${s.id}`, width: SYSTEME_WIDTH, height: SYSTEME_HEIGHT }));
    if (enfantsZones.length === 0 && enfantsSystemes.length === 0) {
      // Taille imposée : sans enfant, ELK réduirait le cadre à quelques pixels et le titre
      // déborderait d'un rectangle minuscule.
      return { id: `zone-${zone.id}`, width: ZONE_VIDE_WIDTH, height: ZONE_VIDE_HEIGHT, children: [] };
    }
    return {
      id: `zone-${zone.id}`,
      layoutOptions: { "elk.padding": "[top=36,left=20,bottom=20,right=20]" },
      children: [...enfantsZones, ...enfantsSystemes],
    };
  };

  const elkChildren: ElkNoeudEntree[] = [];
  // Une zone dont la parente a disparu est traitée comme une racine : elle reste visible.
  for (const zone of zones) {
    if (zone.parentId && zoneIds.has(zone.parentId)) continue;
    elkChildren.push(noeudDeZone(zone));
  }

  for (const s of systems) {
    if (!s.zoneId || !zoneIds.has(s.zoneId)) {
      elkChildren.push({ id: `sys-${s.id}`, width: SYSTEME_WIDTH, height: SYSTEME_HEIGHT });
    }
  }

  const elkGraph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      /*
       * Routage ORTHOGONAL, et surtout : on LIT le tracé calculé (voir `collecterRoutes`).
       *
       * Jusqu'ici seules les positions des nœuds étaient reprises, et chaque arête était
       * redessinée en droite (ou en courbe) d'un système à l'autre — donc à travers tout ce qui
       * se trouvait entre les deux. Sur une architecture réaliste (cf. le schéma SailPoint :
       * 4 appliances, 2 clusters, 3 zones imbriquées), des traits traversaient les cadres et
       * une étiquette se retrouvait sous un système. ELK, lui, contourne : ses tracés suivent
       * les couloirs laissés libres entre les nœuds, avec des virages à 90°.
       */
      "elk.edgeRouting": "ORTHOGONAL",
      // Couloirs entre arêtes parallèles : sans cette réserve, deux liens empruntant le même
      // couloir se superposent au pixel près et on ne lit plus qu'un seul trait.
      "elk.spacing.edgeEdge": "18",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
      // Espacements généreux : un système porte désormais son étiquette de port/protocole en
      // évidence à côté de l'arête, il faut de la place pour qu'elle ne colle à rien.
      "elk.spacing.nodeNode": "64",
      "elk.layered.spacing.nodeNodeBetweenLayers": "100",
      "elk.spacing.edgeNode": "24",
      "elk.spacing.edgeLabel": "10",
      "elk.layered.spacing.edgeNodeBetweenLayers": "40",
      // ELK ignore la taille des étiquettes par défaut : sans ce réglage, il ne réserve aucun
      // espace pour elles et les considère comme un simple trait, d'où des arêtes trop serrées
      // pour leur propre texte dès qu'il y a plusieurs connexions dans une même zone.
      "elk.edgeLabels.inline": "false",
      "elk.layered.edgeLabels.sideSelection": "SMART_DOWN",
    },
    children: elkChildren,
    edges: connections.map((c) => ({
      id: `edge-${c.id}`,
      sources: [departDe(c)],
      targets: [`sys-${c.destinationId}`],
      labels: [{ text: `${c.protocol}/${c.port}`, width: estimateLabelWidth(`${c.protocol}/${c.port}`), height: 18 }],
    })),
  };

  const elk = await getElk();
  // Conversion unique à la frontière : en entrée le graphe est celui qu'elkjs attend, en sortie
  // on le relit avec la vue de lecture ci-dessus.
  const resultat = await elk.layout(elkGraph as Parameters<Elk["layout"]>[0]);
  return resultat as unknown as ElkNode;
}

export type AbsoluteBox = { x: number; y: number; width: number; height: number };

export type RouteArete = { points: ElkPoint[]; label?: ElkPoint };

/**
 * Récupère le TRACÉ calculé par ELK pour chaque connexion, ramené en coordonnées absolues.
 *
 * Le repère d'une arête est le PLUS PETIT ANCÊTRE COMMUN de ses deux extrémités — et non le
 * nœud où ELK a rangé l'arête. La nuance a l'air scolastique ; elle ne l'est pas. Avec
 * `hierarchyHandling: INCLUDE_CHILDREN`, ELK laisse toutes les arêtes déclarées à la racine
 * RANGÉES à la racine, mais exprime leurs points dans le repère de cet ancêtre commun. Prendre
 * le conteneur de rangement revient donc à ne décaler que les arêtes dont l'ancêtre est déjà la
 * racine — les autres se retrouvent décalées de la position de leur zone englobante, et le
 * trait part visuellement d'un système voisin. C'est passé inaperçu sur un premier jeu d'essai
 * où presque toutes les arêtes sortaient au niveau racine, et c'est un lien entre deux zones
 * sœurs qui l'a révélé.
 */
export function collecterRoutes(layout: ElkNode): Map<string, RouteArete> {
  // Position absolue et chaîne d'ancêtres de chaque nœud, en une seule descente.
  const absolu = new Map<string, ElkPoint>();
  const ancetres = new Map<string, string[]>();
  const situer = (noeud: ElkNode, x: number, y: number, chemin: string[]) => {
    for (const enfant of noeud.children ?? []) {
      const ex = x + (enfant.x ?? 0);
      const ey = y + (enfant.y ?? 0);
      absolu.set(enfant.id, { x: ex, y: ey });
      ancetres.set(enfant.id, chemin);
      situer(enfant, ex, ey, [...chemin, enfant.id]);
    }
  };
  situer(layout, 0, 0, []);

  /** Plus long préfixe commun des deux chaînes d'ancêtres ; `null` = la racine. */
  const ancetreCommun = (a: string, b: string): string | null => {
    const ca = ancetres.get(a) ?? [];
    const cb = ancetres.get(b) ?? [];
    let commun: string | null = null;
    for (let i = 0; i < Math.min(ca.length, cb.length) && ca[i] === cb[i]; i += 1) commun = ca[i];
    return commun;
  };

  const routes = new Map<string, RouteArete>();
  const parcourir = (noeud: ElkNode) => {
    for (const edge of noeud.edges ?? []) {
      const section = edge.sections?.[0];
      const source = edge.sources?.[0];
      const cible = edge.targets?.[0];
      if (!section || !source || !cible) continue;

      const repere = ancetreCommun(source, cible);
      const o = repere ? (absolu.get(repere) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
      const decale = (p: ElkPoint) => ({ x: p.x + o.x, y: p.y + o.y });

      const brut = edge.labels?.[0];
      routes.set(edge.id, {
        points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(decale),
        // ELK donne le coin haut-gauche de l'étiquette ; l'écran la centre sur un point.
        label: brut ? decale({ x: brut.x + (brut.width ?? 0) / 2, y: brut.y + (brut.height ?? 0) / 2 }) : undefined,
      });
    }
    for (const enfant of noeud.children ?? []) parcourir(enfant);
  };

  parcourir(layout);
  return routes;
}

/** Rayon des virages. Un angle vif se lit mal à l'écran et accroche l'œil plus que le trait. */
const RAYON_VIRAGE = 10;

/**
 * Polyligne à angles ARRONDIS à partir des points de passage.
 *
 * Chaque sommet intermédiaire est remplacé par une quadratique tangente aux deux segments : le
 * virage reste franchement à 90° (c'est ce qui rend un schéma réseau lisible) sans l'angle vif.
 * Le rayon est rogné à la moitié du plus court segment adjacent, sans quoi deux virages proches
 * se mangeraient l'un l'autre et le trait ferait une boucle.
 */
export function cheminArrondi(points: ElkPoint[]): string {
  if (points.length < 2) return "";
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prec = points[i - 1];
    const cur = points[i];
    const suiv = points[i + 1];
    const lPrec = Math.hypot(cur.x - prec.x, cur.y - prec.y);
    const lSuiv = Math.hypot(suiv.x - cur.x, suiv.y - cur.y);
    const r = Math.min(RAYON_VIRAGE, lPrec / 2, lSuiv / 2);
    if (r < 1 || lPrec === 0 || lSuiv === 0) {
      d += ` L${cur.x},${cur.y}`;
      continue;
    }
    const entree = { x: cur.x + ((prec.x - cur.x) / lPrec) * r, y: cur.y + ((prec.y - cur.y) / lPrec) * r };
    const sortie = { x: cur.x + ((suiv.x - cur.x) / lSuiv) * r, y: cur.y + ((suiv.y - cur.y) / lSuiv) * r };
    d += ` L${entree.x},${entree.y} Q${cur.x},${cur.y} ${sortie.x},${sortie.y}`;
  }
  const fin = points[points.length - 1];
  return `${d} L${fin.x},${fin.y}`;
}

/** Point situé à la moitié de la LONGUEUR du tracé (et non le sommet du milieu, qui peut être
 *  collé à une extrémité quand les segments sont très inégaux). */
export function milieuDuTrace(points: ElkPoint[]): ElkPoint {
  const longueurs = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = longueurs.reduce((a, b) => a + b, 0);
  let reste = total / 2;
  for (let i = 0; i < longueurs.length; i += 1) {
    if (reste <= longueurs[i]) {
      const t = longueurs[i] === 0 ? 0 : reste / longueurs[i];
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    reste -= longueurs[i];
  }
  return points[points.length - 1];
}
