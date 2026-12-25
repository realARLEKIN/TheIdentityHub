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
  type Connection as FlowConnection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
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
import {
  cheminArrondi,
  collecterRoutes,
  computeLayout,
  milieuDuTrace,
  NEUTRAL_COLOR,
  SYSTEME_HEIGHT,
  SYSTEME_WIDTH,
  type AbsoluteBox,
  type ElkNode,
  type ElkPoint,
  type RouteArete,
} from "./layout";
import type { Connection, System, Zone } from "@/lib/types";

/**
 * Un système porte un point de connexion sur chacun de ses 4 côtés, et chaque côté accepte
 * aussi bien une arrivée qu'un départ (deux Handles superposés au même endroit). Cela permet
 * de choisir le côté le plus court/le plus lisible selon la position RELATIVE des deux systèmes
 * plutôt que de toujours partir à droite et arriver à gauche : un lien entre deux systèmes d'une
 * même zone, empilés verticalement, part donc en bas et arrive en haut au lieu de boucler.
 */
const HANDLE_SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left] as const;

type ZoneNodeData = { label: string; color: string };
type SystemeNodeData = { name: string; ip: string | null; domain: string | null; description: string | null; color: string };

function ZoneNode({ data }: NodeProps) {
  const d = data as unknown as ZoneNodeData;
  return (
    <div className="h-full w-full rounded-xl border-2" style={{ backgroundColor: `${d.color}14`, borderColor: d.color }}>
      {/* Le libellé prend la couleur de TEXTE du thème, pas celle de la zone : une teinte
          choisie librement par l'utilisateur (bleu vif, jaune…) posée sur son propre fond
          teinté descendait jusqu'à 2,3:1, sous le seuil lisible. L'identité colorée de la
          zone reste portée par la bordure et le fond, qui n'ont eux rien à lire. */}
      <div
        className="rounded-t-[10px] px-3 py-1.5 text-xs font-semibold text-foreground"
        style={{ backgroundColor: `${d.color}33` }}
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
      style={{ borderColor: d.color, width: SYSTEME_WIDTH }}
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
      <p className="truncate text-sm font-medium">{d.name}</p>
      {(d.ip || d.domain) && (
        <p className="truncate text-xs text-muted-foreground">{[d.ip, d.domain].filter(Boolean).join(" · ")}</p>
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
    color: string;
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
          stroke: d.color,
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
            borderColor: survole ? d.color : undefined,
            color: survole ? d.color : undefined,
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


function buildNodes(
  layout: ElkNode,
  zones: Zone[],
  systems: System[]
): { nodes: Node[]; boxes: Map<string, AbsoluteBox> } {
  const nodes: Node[] = [];
  const boxes = new Map<string, AbsoluteBox>();
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const systemeById = new Map(systems.map((s) => [s.id, s]));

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
    children: ElkNode[],
    parentNodeId: string | undefined,
    originX: number,
    originY: number,
    couleurHeritee: string,
    profondeur: number
  ) => {
    for (const child of children) {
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
          data: { label: zone.name, color: zone.color, profondeur },
          draggable: false,
          selectable: false,
          zIndex: -100 + profondeur,
        });
        descendre(child.children ?? [], child.id, absX, absY, zone.color, profondeur + 1);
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
          name: sys.name,
          ip: sys.ip,
          domain: sys.domain,
          description: sys.description,
          color: couleurHeritee,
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
  connections: Connection[],
  boxes: Map<string, AbsoluteBox>,
  routes: Map<string, RouteArete>,
  onEdit?: (connection: Connection) => void
): Edge[] {
  // Regroupement NON directionnel : A→B et B→A comptent pour la MÊME paire, sans quoi deux
  // connexions en sens inverse entre les deux mêmes systèmes se superposeraient (chacune se
  // croyant seule, avec l'indice 0) au lieu d'être écartées l'une de l'autre comme le reste.
  const groups = new Map<string, string[]>();
  for (const c of connections) {
    const key = [c.sourceId, c.destinationId].sort().join("|");
    const list = groups.get(key) ?? [];
    list.push(c.id);
    groups.set(key, list);
  }

  return connections.map((c) => {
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
    const color = couleurDuProtocole(c.protocol);

    return {
      id: `edge-${c.id}`,
      type: "connexionEdge",
      source: `sys-${c.sourceId}`,
      target: `sys-${c.destinationId}`,
      ...handles,
      data: {
        label: `${c.protocol}/${c.port}`,
        offsetDx,
        offsetDy,
        color,
        route,
        onEdit: onEdit ? () => onEdit(c) : undefined,
      },
      style: { stroke: color },
      markerEnd: { type: MarkerType.ArrowClosed, color: color, width: 18, height: 18 },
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
  systemeById: Map<string, System>;
}) {
  const { t } = useTranslation();
  const [protocol, setProtocole] = useState("");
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
    if (!pending || !protocol.trim() || !port.trim()) return;
    try {
      await createConnexion.mutateAsync({
        sourceId: pending.sourceId,
        destinationId: pending.destinationId,
        protocol: protocol.trim(),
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
              source: source?.name ?? "?",
              destination: destination?.name ?? "?",
            })}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="new-conn-protocole">{t("flowMatrix.connexions.protocolLabel")}</Label>
              <Input
                id="new-conn-protocole"
                value={protocol}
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
            <Button type="submit" disabled={!protocol.trim() || !port.trim() || createConnexion.isPending}>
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
  systems,
  connections,
  readOnly = false,
  interactions,
}: {
  matrixId: string;
  zones: Zone[];
  systems: System[];
  connections: Connection[];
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

  const systemeById = new Map(systems.map((s) => [s.id, s]));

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
    (params: FlowConnection) => {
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
    (c: Connection) => {
      const ext = interactionsRef.current;
      if (ext) ext.onModifierConnexion(c.id);
      else setConnexionEditee(c.id);
    },
    []
  );

  // Un système ne se connecte pas à lui-même : React Flow refuse alors le tracé pendant le
  // geste (retour visuel immédiat) plutôt que de le laisser aboutir sur une erreur serveur.
  const isValidConnection = useCallback(
    (c: FlowConnection | Edge) => {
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
    computeLayout(zones, systems, connections).then((layout) => {
      if (cancelled) return;
      const { nodes: builtNodes, boxes } = buildNodes(layout, zones, systems);
      setNodes(builtNodes);
      setEdges(buildEdges(connections, boxes, collecterRoutes(layout), readOnly ? undefined : onEditConnexion));
      setIsLayouting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [zones, systems, connections, readOnly, onEditConnexion]);

  // Des zones sans aucun système méritent déjà d'être dessinées : c'est le début normal d'une
  // matrice (on pose le découpage réseau, puis on le remplit). Le message d'invite ne reste
  // que pour une matrice réellement vide.
  if (systems.length === 0 && zones.length === 0) {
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
            nodeColor={(n) => (n.type === "zoneNode" ? "transparent" : ((n.data as { color?: string })?.color ?? NEUTRAL_COLOR))}
            nodeStrokeColor={(n) => ((n.data as { color?: string })?.color ?? NEUTRAL_COLOR)}
          />
        </ReactFlow>
      )}

      {/* Indice d'usage : rien dans un diagramme ne dit qu'on peut y tracer un lien. */}
      {!isLayouting && !readOnly && systems.length >= 2 && (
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
          system={systemeById.get(systemeEdite)!}
          open
          onOpenChange={(v) => !v && setSystemeEdite(null)}
        />
      )}
      {!interactions && connexionEditee && connections.find((c) => c.id === connexionEditee) && (
        <EditConnexionDialog
          matrixId={matrixId}
          connection={connections.find((c) => c.id === connexionEditee)!}
          open
          onOpenChange={(v) => !v && setConnexionEditee(null)}
        />
      )}
    </div>
  );
}
