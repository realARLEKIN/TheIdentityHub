import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Position,
  Handle,
  BaseEdge,
  EdgeLabelRenderer,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type ELKConstructor from "elkjs/lib/elk.bundled.js";
import { useCreateConnexion } from "@/hooks/useFlowMatrix";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import { couleurDuProtocole } from "@/lib/flowMatrix/zones";
import { EditSystemeDialog } from "./SystemesPanel";
import { EditConnexionDialog } from "./ConnexionsPanel";
import type { Connexion, Systeme, Zone } from "@/lib/types";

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

const SYSTEME_WIDTH = 190;
const SYSTEME_HEIGHT = 64;
/** Gabarit d'une zone encore sans contenu : juste de quoi lire son titre. */
const ZONE_VIDE_WIDTH = 170;
const ZONE_VIDE_HEIGHT = 52;
const NEUTRAL_COLOR = "#94a3b8";

/**
 * Un système porte un point de connexion sur chacun de ses 4 côtés, et chaque côté accepte
 * aussi bien une arrivée qu'un départ (deux Handles superposés au même endroit). Cela permet
 * de choisir le côté le plus court/le plus lisible selon la position RELATIVE des deux systèmes
 * plutôt que de toujours partir à droite et arriver à gauche : un lien entre deux systèmes d'une
 * même zone, empilés verticalement, part donc en bas et arrive en haut au lieu de boucler.
 */
const HANDLE_SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left] as const;

type ZoneNodeData = { label: string; couleur: string };
type SystemeNodeData = { nom: string; ip: string | null; domaine: string | null; description: string | null; couleur: string };

function ZoneNode({ data }: NodeProps) {
  const d = data as unknown as ZoneNodeData;
  return (
    <div className="h-full w-full rounded-xl border-2" style={{ backgroundColor: `${d.couleur}14`, borderColor: d.couleur }}>
      {/* Le libellé prend la couleur de TEXTE du thème, pas celle de la zone : une teinte
          choisie librement par l'utilisateur (bleu vif, jaune…) posée sur son propre fond
          teinté descendait jusqu'à 2,3:1, sous le seuil lisible. L'identité colorée de la
          zone reste portée par la bordure et le fond, qui n'ont eux rien à lire. */}
      <div
        className="rounded-t-[10px] px-3 py-1.5 text-xs font-semibold text-foreground"
        style={{ backgroundColor: `${d.couleur}33` }}
      >
        {d.label}
      </div>
    </div>
  );
}

function SystemeNode({ data }: NodeProps) {
  const d = data as unknown as SystemeNodeData;
  return (
    <div
      className="group/sys rounded-lg border-2 bg-card px-3 py-2 shadow-sm"
      style={{ borderColor: d.couleur, width: SYSTEME_WIDTH }}
      title={d.description ?? undefined}
    >
      {/*
       * Poignées INVISIBLES au repos, révélées au survol du système.
       *
       * Dessinées en permanence, elles parsemaient le schéma de petits points gris détachés :
       * les quatre points d'un système se lisaient comme des pastilles flottant à côté des
       * cadres — surtout à l'intérieur d'une zone, où ils semblaient appartenir à la zone et
       * non au système. Un diagramme se lit d'abord ; l'indice « on peut tirer un lien d'ici »
       * n'a besoin d'exister qu'au moment où la souris est sur un système.
       *
       * `opacity` et non `hidden` : une poignée retirée du rendu ne peut plus RECEVOIR de lien,
       * et le tracé échouerait à l'arrivée. La cible de saisie reste là, seule sa peinture change.
       */}
      {HANDLE_SIDES.map((side) => (
        <Fragment key={side}>
          <Handle
            id={`${side}-tgt`}
            type="target"
            position={side}
            className="!size-2 !border-2 !border-card !bg-muted-foreground/60 opacity-0 transition-[width,height,background-color,opacity] group-hover/sys:!size-3 group-hover/sys:!bg-primary group-hover/sys:opacity-100"
          />
          <Handle
            id={`${side}-src`}
            type="source"
            position={side}
            className="!size-2 !border-2 !border-card !bg-muted-foreground/60 opacity-0 transition-[width,height,background-color,opacity] group-hover/sys:!size-3 group-hover/sys:!bg-primary group-hover/sys:opacity-100"
          />
        </Fragment>
      ))}
      <p className="truncate text-sm font-medium">{d.nom}</p>
      {(d.ip || d.domaine) && (
        <p className="truncate text-xs text-muted-foreground">{[d.ip, d.domaine].filter(Boolean).join(" · ")}</p>
      )}
    </div>
  );
}

/**
 * Étiquette port/protocole en HTML via `EdgeLabelRenderer`, pas le `label` intégré de React Flow.
 *
 * C'est le premier des deux correctifs : le `label` par défaut est dessiné DANS le panneau SVG
 * des arêtes, qui se peint AVANT (donc en dessous) le panneau des nœuds. Une arête courte entre
 * deux systèmes d'une même zone tombe alors statistiquement souvent sous un système voisin ou
 * l'en-tête de la zone, qui la recouvrent — le port/protocole devient invisible sans qu'aucune
 * erreur ne le signale. `EdgeLabelRenderer` monte son contenu dans un conteneur HTML séparé, peint
 * APRÈS les nœuds : l'étiquette est donc TOUJOURS au-dessus, quel que soit ce qu'il y a derrière.
 *
 * Le second correctif porte sur le TRACÉ : au lieu de la courbure native de React Flow (qui ne
 * bombe le trait QUE perpendiculairement à l'axe des poignées, donc reste parfaitement DROITE —
 * et donc superposée à ses parallèles — dès que deux systèmes voisins finissent alignés sur la
 * même ligne après la mise en page, ce qui est le cas courant en layout de gauche à droite), la
 * courbe est ici une quadratique dont le point de contrôle est décalé perpendiculairement au
 * SEGMENT réel source→cible, quelle que soit son orientation. Avec un décalage nul elle reste une
 * droite ; sinon elle bombe visiblement, dans la direction qui lui a été assignée.
 */
function ConnexionEdge({ id, sourceX, sourceY, targetX, targetY, style, markerEnd, data }: EdgeProps) {
  const d = data as unknown as {
    label: string;
    offsetDx: number;
    offsetDy: number;
    couleur: string;
    route?: RouteArete;
    onEdit?: () => void;
  };
  const [survole, setSurvole] = useState(false);

  /*
   * Deux tracés possibles, dans cet ordre de préférence :
   *  - le chemin ORTHOGONAL calculé par ELK, qui contourne les nœuds (cas normal) ;
   *  - à défaut (arête qu'ELK n'a pas routée), la quadratique d'origine, décalée
   *    perpendiculairement pour que des connexions parallèles ne se superposent pas.
   * Le repli n'est pas décoratif : une arête sans tracé disparaîtrait purement et simplement.
   */
  let edgePath: string;
  let labelX: number;
  let labelY: number;
  if (d.route && d.route.points.length >= 2) {
    edgePath = cheminArrondi(d.route.points);
    const ancre = d.route.label ?? milieuDuTrace(d.route.points);
    labelX = ancre.x;
    labelY = ancre.y;
  } else {
    const controlX = (sourceX + targetX) / 2 + d.offsetDx;
    const controlY = (sourceY + targetY) / 2 + d.offsetDy;
    edgePath = `M${sourceX},${sourceY} Q${controlX},${controlY} ${targetX},${targetY}`;
    // Point réel de la courbe à t=0.5 (et non le point de contrôle lui-même, qui l'exagérerait).
    labelX = 0.25 * sourceX + 0.5 * controlX + 0.25 * targetX;
    labelY = 0.25 * sourceY + 0.5 * controlY + 0.25 * targetY;
  }

  return (
    <>
      {/*
       * Un tracé TRANSPARENT et large posé sous le trait visible : une courbe de 2 px est
       * presque impossible à survoler ou à cliquer à la souris. Ce doublon porte les
       * interactions, le trait visible ne porte que la couleur.
       */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        style={{ cursor: d.onEdit ? "pointer" : "default" }}
        onMouseEnter={() => setSurvole(true)}
        onMouseLeave={() => setSurvole(false)}
        onClick={d.onEdit}
      />
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke: d.couleur,
          // Au survol : trait plus épais et pleinement opaque — le lien se détache de ses
          // voisins, ce qui est précisément ce qu'on cherche dans un faisceau serré.
          strokeWidth: survole ? 3.5 : 2,
          opacity: survole ? 1 : 0.75,
          // Flèches animées qui remontent de la source vers la destination : le SENS d'un flux
          // est l'information la plus disputée d'une matrice, et une pointe fixe à l'arrivée ne
          // le donne qu'une fois. Animé seulement au survol : quinze traits qui défilent en
          // permanence rendraient le schéma illisible.
          strokeDasharray: survole ? "10 6" : undefined,
          animation: survole ? "ih-flux 0.6s linear infinite" : undefined,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan rounded-md border bg-card px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap shadow-sm transition-colors"
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            // L'étiquette suit le survol du trait, et devient elle-même cliquable : c'est la
            // cible la plus évidente pour « modifier cette connexion ».
            pointerEvents: d.onEdit ? "all" : "none",
            cursor: d.onEdit ? "pointer" : "default",
            borderColor: survole ? d.couleur : undefined,
            color: survole ? d.couleur : undefined,
          }}
          onMouseEnter={() => setSurvole(true)}
          onMouseLeave={() => setSurvole(false)}
          onClick={d.onEdit}
        >
          {d.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { zoneNode: ZoneNode, systemeNode: SystemeNode };
const edgeTypes = { connexionEdge: ConnexionEdge };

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

type ElkPoint = { x: number; y: number };
type ElkNode = {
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

async function computeLayout(zones: Zone[], systemes: Systeme[], connexions: Connexion[]): Promise<ElkNode> {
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
    const enfantsSystemes = systemes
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

  for (const s of systemes) {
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
    edges: connexions.map((c) => ({
      id: `edge-${c.id}`,
      sources: [`sys-${c.sourceId}`],
      targets: [`sys-${c.destinationId}`],
      labels: [{ text: `${c.protocole}/${c.port}`, width: estimateLabelWidth(`${c.protocole}/${c.port}`), height: 18 }],
    })),
  };

  const elk = await getElk();
  // Conversion unique à la frontière : en entrée le graphe est celui qu'elkjs attend, en sortie
  // on le relit avec la vue de lecture ci-dessus.
  const resultat = await elk.layout(elkGraph as Parameters<Elk["layout"]>[0]);
  return resultat as unknown as ElkNode;
}

type AbsoluteBox = { x: number; y: number; width: number; height: number };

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
function collecterRoutes(layout: ElkNode): Map<string, RouteArete> {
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
function cheminArrondi(points: ElkPoint[]): string {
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
function milieuDuTrace(points: ElkPoint[]): ElkPoint {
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

function buildNodes(
  layout: ElkNode,
  zones: Zone[],
  systemes: Systeme[]
): { nodes: Node[]; boxes: Map<string, AbsoluteBox> } {
  const nodes: Node[] = [];
  const boxes = new Map<string, AbsoluteBox>();
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const systemeById = new Map(systemes.map((s) => [s.id, s]));

  /*
   * Descente RÉCURSIVE, en miroir de la mise en page : une zone peut contenir des zones.
   *
   * Deux référentiels cohabitent et ne doivent pas être confondus :
   *  - React Flow attend la position d'un nœud RELATIVE à son parent (`parentId`) ;
   *  - le choix du côté d'attache d'une arête compare deux systèmes entre eux, donc exige des
   *    coordonnées ABSOLUES — d'où `originX/originY`, cumulés à chaque niveau.
   *
   * `zIndex` décroît avec la profondeur pour que les cadres imbriqués se peignent AU-DESSUS de
   * leur zone contenante : sans cela une zone fille disparaîtrait derrière le fond de sa mère.
   */
  const descendre = (
    enfants: ElkNode[],
    parentNodeId: string | undefined,
    originX: number,
    originY: number,
    couleurHeritee: string,
    profondeur: number
  ) => {
    for (const child of enfants) {
      const relX = child.x ?? 0;
      const relY = child.y ?? 0;
      const absX = originX + relX;
      const absY = originY + relY;

      if (child.id.startsWith("zone-")) {
        const zone = zoneById.get(child.id.replace("zone-", ""));
        if (!zone) continue;
        nodes.push({
          id: child.id,
          type: "zoneNode",
          ...(parentNodeId ? { parentId: parentNodeId, extent: "parent" as const } : {}),
          position: { x: relX, y: relY },
          style: { width: child.width, height: child.height },
          data: { label: zone.nom, couleur: zone.couleur, profondeur },
          draggable: false,
          selectable: false,
          zIndex: -100 + profondeur,
        });
        descendre(child.children ?? [], child.id, absX, absY, zone.couleur, profondeur + 1);
        continue;
      }

      if (!child.id.startsWith("sys-")) continue;
      const sys = systemeById.get(child.id.replace("sys-", ""));
      if (!sys) continue;
      nodes.push({
        id: child.id,
        type: "systemeNode",
        ...(parentNodeId ? { parentId: parentNodeId, extent: "parent" as const } : {}),
        position: { x: relX, y: relY },
        // Dimensions explicites : la minimap ne dessine que les nœuds dont elle connaît la
        // taille. Sans elles, elle n'affichait que son cadre et le rectangle de visée —
        // un grand rectangle vide, sans aucun aperçu du graphe.
        width: SYSTEME_WIDTH,
        height: SYSTEME_HEIGHT,
        data: {
          nom: sys.nom,
          ip: sys.ip,
          domaine: sys.domaine,
          description: sys.description,
          couleur: couleurHeritee,
        },
        draggable: false,
      });
      boxes.set(sys.id, {
        x: absX,
        y: absY,
        width: child.width ?? SYSTEME_WIDTH,
        height: child.height ?? SYSTEME_HEIGHT,
      });
    }
  };

  descendre(layout.children ?? [], undefined, 0, 0, NEUTRAL_COLOR, 0);

  return { nodes, boxes };
}

/** Choisit, pour une paire de systèmes, le côté de sortie/entrée le plus direct selon leur
 *  position relative réelle — horizontal la plupart du temps (mise en page de gauche à droite),
 *  mais vertical (haut/bas) pour deux systèmes empilés dans une même zone, ce qui évite les
 *  arêtes qui repartent en arrière ou bouclent sur elles-mêmes entre voisins proches. */
function pickHandles(a: AbsoluteBox, b: AbsoluteBox): { sourceHandle: string; targetHandle: string } {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: `${Position.Right}-src`, targetHandle: `${Position.Left}-tgt` }
      : { sourceHandle: `${Position.Left}-src`, targetHandle: `${Position.Right}-tgt` };
  }
  return dy >= 0
    ? { sourceHandle: `${Position.Bottom}-src`, targetHandle: `${Position.Top}-tgt` }
    : { sourceHandle: `${Position.Top}-src`, targetHandle: `${Position.Bottom}-tgt` };
}

/** Décalage (en px) entre deux connexions voisines d'une même paire de systèmes — assez pour
 *  qu'un décalage même minimal (2 connexions) sépare visiblement deux étiquettes accolées. */
const PARALLEL_OFFSET_STEP = 46;

/** Côté d'un système par lequel le tracé ELK arrive/repart, pour que la poignée affichée
 *  coïncide avec le trait au lieu de pointer ailleurs. */
function coteDepuisPoint(boite: AbsoluteBox, p: ElkPoint): Position {
  const dLeft = Math.abs(p.x - boite.x);
  const dRight = Math.abs(p.x - (boite.x + boite.width));
  const dTop = Math.abs(p.y - boite.y);
  const dBottom = Math.abs(p.y - (boite.y + boite.height));
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min === dLeft) return Position.Left;
  if (min === dRight) return Position.Right;
  return min === dTop ? Position.Top : Position.Bottom;
}

/**
 * Un tracé n'est retenu que s'il TOUCHE vraiment ses deux systèmes.
 *
 * Garde-fou délibéré : une erreur de repère sur les coordonnées d'ELK ne lève aucune exception,
 * elle dessine simplement un trait qui part d'ailleurs — exactement le genre de défaut qu'on ne
 * voit pas en relisant du code et qu'un diagramme un peu fourni rend indétectable à l'œil. Si
 * le tracé ne colle pas à ses extrémités, on préfère la courbe directe, moins belle mais juste.
 */
const TOLERANCE_ACCROCHE = 6;
function routeAccrochee(route: RouteArete, source: AbsoluteBox, cible: AbsoluteBox): boolean {
  const surLeBord = (p: ElkPoint, b: AbsoluteBox) =>
    p.x >= b.x - TOLERANCE_ACCROCHE &&
    p.x <= b.x + b.width + TOLERANCE_ACCROCHE &&
    p.y >= b.y - TOLERANCE_ACCROCHE &&
    p.y <= b.y + b.height + TOLERANCE_ACCROCHE;
  return surLeBord(route.points[0], source) && surLeBord(route.points[route.points.length - 1], cible);
}

function buildEdges(
  connexions: Connexion[],
  boxes: Map<string, AbsoluteBox>,
  routes: Map<string, RouteArete>,
  onEdit?: (connexion: Connexion) => void
): Edge[] {
  // Regroupement NON directionnel : A→B et B→A comptent pour la MÊME paire, sans quoi deux
  // connexions en sens inverse entre les deux mêmes systèmes se superposeraient (chacune se
  // croyant seule, avec l'indice 0) au lieu d'être écartées l'une de l'autre comme le reste.
  const groups = new Map<string, string[]>();
  for (const c of connexions) {
    const key = [c.sourceId, c.destinationId].sort().join("|");
    const list = groups.get(key) ?? [];
    list.push(c.id);
    groups.set(key, list);
  }

  return connexions.map((c) => {
    const key = [c.sourceId, c.destinationId].sort().join("|");
    const group = groups.get(key)!;
    const index = group.indexOf(c.id);

    const a = boxes.get(c.sourceId);
    const b = boxes.get(c.destinationId);
    const routeBrute = routes.get(`edge-${c.id}`);
    const route =
      routeBrute && routeBrute.points.length >= 2 && a && b && routeAccrochee(routeBrute, a, b)
        ? routeBrute
        : undefined;

    // Les côtés d'attache suivent le tracé RÉEL quand ELK en a produit un ; la déduction
    // géométrique ne sert plus que de repli.
    let handles =
      a && b ? pickHandles(a, b) : { sourceHandle: `${Position.Right}-src`, targetHandle: `${Position.Left}-tgt` };
    if (route && route.points.length >= 2 && a && b) {
      handles = {
        sourceHandle: `${coteDepuisPoint(a, route.points[0])}-src`,
        targetHandle: `${coteDepuisPoint(b, route.points[route.points.length - 1])}-tgt`,
      };
    }

    // Le vecteur perpendiculaire est calculé sur la paire TRIÉE (indépendante du sens de CETTE
    // connexion), pas sur source/cible de la connexion elle-même : pour un aller-retour A→B et
    // B→A, source et cible sont inversés, donc l'axe l'est aussi — un décalage basé sur l'axe
    // propre de chaque connexion s'annulerait exactement (les deux se recalculant vers le même
    // point), ce qui était précisément le bug observé sur les paires bidirectionnelles.
    let offsetDx = 0;
    let offsetDy = 0;
    if (!route && group.length > 1 && a && b) {
      const [idA, idB] = [c.sourceId, c.destinationId].sort();
      const boxA = boxes.get(idA)!;
      const boxB = boxes.get(idB)!;
      const dx = boxB.x + boxB.width / 2 - (boxA.x + boxA.width / 2);
      const dy = boxB.y + boxB.height / 2 - (boxA.y + boxA.height / 2);
      const len = Math.hypot(dx, dy) || 1;
      const perpX = -dy / len;
      const perpY = dx / len;
      // Réparties SYMÉTRIQUEMENT autour de 0 : avec 3 connexions, elles bombent respectivement
      // d'un côté, restent quasi droites, et bombent de l'autre — plutôt que de s'écarter toutes
      // dans le même sens, ce qui laisserait les dernières étiquettes se chevaucher.
      const spread = (index - (group.length - 1) / 2) * PARALLEL_OFFSET_STEP;
      offsetDx = perpX * spread;
      offsetDy = perpY * spread;
    }

    // La couleur vient du PROTOCOLE, pas d'un choix : toutes les connexions HTTPS partagent la
    // même teinte, sur toutes les matrices, sans que personne ait à la régler ni à la retenir.
    const couleur = couleurDuProtocole(c.protocole);

    return {
      id: `edge-${c.id}`,
      type: "connexionEdge",
      source: `sys-${c.sourceId}`,
      target: `sys-${c.destinationId}`,
      ...handles,
      data: {
        label: `${c.protocole}/${c.port}`,
        offsetDx,
        offsetDy,
        couleur,
        route,
        onEdit: onEdit ? () => onEdit(c) : undefined,
      },
      style: { stroke: couleur },
      markerEnd: { type: MarkerType.ArrowClosed, color: couleur, width: 18, height: 18 },
    };
  });
}

/** Extrait l'identifiant métier d'un id de nœud React Flow (`sys-<id>` -> `<id>`). */
function systemeIdFromNode(nodeId: string | null | undefined): string | null {
  return nodeId?.startsWith("sys-") ? nodeId.slice(4) : null;
}

/**
 * Saisie du protocole et du port après avoir tiré un lien dans le diagramme.
 *
 * Le geste de tracé ne porte que la source et la destination ; or une connexion n'a pas de sens
 * sans son couple protocole/port (c'est ce que le client devra ouvrir sur son pare-feu). On ne
 * crée donc RIEN au relâchement : la boîte s'ouvre, et la connexion n'existe qu'une fois ces
 * deux champs renseignés — plutôt que de créer une ligne incomplète à compléter ensuite.
 */
function ConnectDialog({
  matrixId,
  pending,
  onClose,
  systemeById,
}: {
  matrixId: string;
  pending: { sourceId: string; destinationId: string } | null;
  onClose: () => void;
  systemeById: Map<string, Systeme>;
}) {
  const { t } = useTranslation();
  const [protocole, setProtocole] = useState("");
  const [port, setPort] = useState("");
  const createConnexion = useCreateConnexion(matrixId);

  useEffect(() => {
    if (pending) {
      setProtocole("");
      setPort("");
    }
  }, [pending]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pending || !protocole.trim() || !port.trim()) return;
    try {
      await createConnexion.mutateAsync({
        sourceId: pending.sourceId,
        destinationId: pending.destinationId,
        protocole: protocole.trim(),
        port: port.trim(),
      });
      toast.success(t("flowMatrix.connexions.createSuccess"));
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.connexions.saveFailed"));
    }
  }

  const source = pending ? systemeById.get(pending.sourceId) : undefined;
  const destination = pending ? systemeById.get(pending.destinationId) : undefined;

  return (
    <Dialog open={!!pending} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.connexions.newTitle")}</DialogTitle>
          <DialogDescription>
            {t("flowMatrix.connexions.newDescription", {
              source: source?.nom ?? "?",
              destination: destination?.nom ?? "?",
            })}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="new-conn-protocole">{t("flowMatrix.connexions.protocolLabel")}</Label>
              <Input
                id="new-conn-protocole"
                value={protocole}
                onChange={(e) => setProtocole(e.target.value)}
                placeholder="HTTPS"
                autoFocus
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-conn-port">{t("flowMatrix.connexions.portLabel")}</Label>
              <Input
                id="new-conn-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="443"
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!protocole.trim() || !port.trim() || createConnexion.isPending}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Ce que le schéma déclenche quand on agit dessus.
 *
 * Fourni par l'appelant, il détourne les trois gestes vers SES propres boîtes de dialogue.
 * C'est ce qui donne à l'éditeur de modèles exactement les mêmes gestes qu'une matrice —
 * tracer un lien, cliquer un système, cliquer une connexion — alors que son contenu ne vit pas
 * en base : les identifiants qu'il reçoit ici sont ceux qu'il a lui-même fabriqués, et il les
 * retraduit en noms. Sans ce détour, un lien tracé dans un modèle serait parti créer une ligne
 * rattachée à des systèmes inexistants, d'où l'ancien verrou « lecture seule ».
 *
 * Non fourni, le schéma pilote ses propres boîtes contre l'API de la matrice.
 */
export type DiagramInteractions = {
  onConnecter: (sourceId: string, destinationId: string) => void;
  onModifierSysteme: (systemeId: string) => void;
  onModifierConnexion: (connexionId: string) => void;
};

export function FlowMatrixDiagram({
  matrixId,
  zones,
  systemes,
  connexions,
  readOnly = false,
  interactions,
}: {
  matrixId: string;
  zones: Zone[];
  systemes: Systeme[];
  connexions: Connexion[];
  /** Aperçu figé : aucun geste, aucune boîte. */
  readOnly?: boolean;
  interactions?: DiagramInteractions;
}) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [isLayouting, setIsLayouting] = useState(true);
  const [pending, setPending] = useState<{ sourceId: string; destinationId: string } | null>(null);
  // Édition ouverte DEPUIS le schéma : on retient l'identifiant, et l'objet est relu dans la
  // liste à jour — sans quoi la boîte rouvrirait sur des valeurs périmées après enregistrement.
  const [systemeEdite, setSystemeEdite] = useState<string | null>(null);
  const [connexionEditee, setConnexionEditee] = useState<string | null>(null);

  const systemeById = new Map(systemes.map((s) => [s.id, s]));

  /*
   * Les callbacks de l'appelant passent par une RÉFÉRENCE, jamais par les dépendances de l'effet
   * de mise en page. Un parent qui les déclare en ligne en fabrique un objet neuf à chaque
   * rendu ; mis en dépendance, l'effet recalculerait la mise en page à chaque rendu, laquelle
   * provoque un rendu — boucle sans fin. La référence donne toujours la version courante sans
   * participer à l'identité de l'effet.
   */
  const interactionsRef = useRef(interactions);
  interactionsRef.current = interactions;

  const onConnect = useCallback(
    (params: Connection) => {
      if (readOnly) return;
      const sourceId = systemeIdFromNode(params.source);
      const destinationId = systemeIdFromNode(params.target);
      if (!sourceId || !destinationId || sourceId === destinationId) return;
      const ext = interactionsRef.current;
      if (ext) ext.onConnecter(sourceId, destinationId);
      else setPending({ sourceId, destinationId });
    },
    [readOnly]
  );

  /* Clic sur un système : ouverture de sa fiche. C'est le geste attendu sur un schéma — lire
     une adresse ou corriger une zone sans repasser par la liste latérale. */
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (readOnly) return;
      const id = systemeIdFromNode(node.id);
      if (!id) return;
      const ext = interactionsRef.current;
      if (ext) ext.onModifierSysteme(id);
      else setSystemeEdite(id);
    },
    [readOnly]
  );

  const onEditConnexion = useCallback(
    (c: Connexion) => {
      const ext = interactionsRef.current;
      if (ext) ext.onModifierConnexion(c.id);
      else setConnexionEditee(c.id);
    },
    []
  );

  // Un système ne se connecte pas à lui-même : React Flow refuse alors le tracé pendant le
  // geste (retour visuel immédiat) plutôt que de le laisser aboutir sur une erreur serveur.
  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      if (readOnly) return false;
      const s = systemeIdFromNode("source" in c ? c.source : null);
      const d = systemeIdFromNode("target" in c ? c.target : null);
      return !!s && !!d && s !== d;
    },
    [readOnly]
  );

  useEffect(() => {
    let cancelled = false;
    setIsLayouting(true);
    computeLayout(zones, systemes, connexions).then((layout) => {
      if (cancelled) return;
      const { nodes: builtNodes, boxes } = buildNodes(layout, zones, systemes);
      setNodes(builtNodes);
      setEdges(buildEdges(connexions, boxes, collecterRoutes(layout), readOnly ? undefined : onEditConnexion));
      setIsLayouting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [zones, systemes, connexions, readOnly, onEditConnexion]);

  // Des zones sans aucun système méritent déjà d'être dessinées : c'est le début normal d'une
  // matrice (on pose le découpage réseau, puis on le remplit). Le message d'invite ne reste
  // que pour une matrice réellement vide.
  if (systemes.length === 0 && zones.length === 0) {
    return (
      <div className="flex h-[420px] min-h-0 items-center justify-center rounded-lg border text-sm text-muted-foreground xl:h-auto xl:flex-1">
        {t("flowMatrix.diagram.empty")}
      </div>
    );
  }

  return (
    <div className="relative h-[420px] min-h-0 w-full overflow-hidden rounded-lg border bg-muted/20 xl:h-auto xl:flex-1">
      {!isLayouting && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          isValidConnection={isValidConnection}
          fitView
          /* Remonté à chaque mise en page (recadrage) : un fondu adoucit le remplacement du
             dessin. Pas de glissement des nœuds : les liens routés par ELK changent de nombre
             de segments d'un calcul à l'autre et ne s'interpolent pas, ils sauteraient. */
          className="duration-(--motion-base) ease-standard animate-in fade-in-0"
          proOptions={{ hideAttribution: true }}
          /* Les contrôles, la minimap et le fond de React Flow ont leurs propres couleurs, en
             dur dans sa feuille de style : sans `colorMode`, ils restent clairs en thème sombre
             (boutons blancs, icônes +/- invisibles). On le branche sur le thème résolu, donc
             « système » compris. */
          colorMode={resolvedTheme === "dark" ? "dark" : "light"}
        >
          <Background />
          <Controls showInteractive={false} />
          {/* Aperçu teinté par zone : la minimap reprend le seul repère visuel du diagramme.
              Les cadres de zone sont laissés transparents, sinon ils masquent leurs propres
              systèmes à cette échelle. */}
          <MiniMap
            pannable
            zoomable
            className="!h-24 !w-40 !rounded-md !border"
            maskColor={resolvedTheme === "dark" ? "rgb(0 0 0 / 0.6)" : "rgb(255 255 255 / 0.6)"}
            nodeStrokeWidth={3}
            nodeColor={(n) => (n.type === "zoneNode" ? "transparent" : ((n.data as { couleur?: string })?.couleur ?? NEUTRAL_COLOR))}
            nodeStrokeColor={(n) => ((n.data as { couleur?: string })?.couleur ?? NEUTRAL_COLOR)}
          />
        </ReactFlow>
      )}

      {/* Indice d'usage : rien dans un diagramme ne dit qu'on peut y tracer un lien. */}
      {!isLayouting && !readOnly && systemes.length >= 2 && (
        <p className="pointer-events-none absolute top-2 left-2 z-10 rounded-md border bg-card/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm">
          {t("flowMatrix.diagram.connectHint")} {t("flowMatrix.diagram.editHint")}
        </p>
      )}

      {/* Boîtes internes : seulement quand l'appelant n'a pas pris la main. Dans le cas
          contraire (éditeur de modèles), ce sont les siennes qui s'ouvrent, sur son contenu. */}
      {!interactions && (
        <ConnectDialog
          matrixId={matrixId}
          pending={pending}
          onClose={() => setPending(null)}
          systemeById={systemeById}
        />
      )}

      {/* Mêmes boîtes que les panneaux latéraux, pilotées de l'extérieur : un système se corrige
          de la même façon, qu'on parte de la liste ou du schéma. */}
      {!interactions && systemeEdite && systemeById.get(systemeEdite) && (
        <EditSystemeDialog
          matrixId={matrixId}
          systeme={systemeById.get(systemeEdite)!}
          open
          onOpenChange={(v) => !v && setSystemeEdite(null)}
        />
      )}
      {!interactions && connexionEditee && connexions.find((c) => c.id === connexionEditee) && (
        <EditConnexionDialog
          matrixId={matrixId}
          connexion={connexions.find((c) => c.id === connexionEditee)!}
          open
          onOpenChange={(v) => !v && setConnexionEditee(null)}
        />
      )}
    </div>
  );
}
