import { Fragment, useCallback, useEffect, useState } from "react";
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
      {/* Les poignées sont discrètes au repos (le diagramme se lit d'abord) et grossissent au
          survol du système : c'est le seul indice visuel qu'on peut tirer un lien depuis là.
          La cible de saisie reste volontairement plus large que le point dessiné. */}
      {HANDLE_SIDES.map((side) => (
        <Fragment key={side}>
          <Handle
            id={`${side}-tgt`}
            type="target"
            position={side}
            className="!size-2 !border-2 !border-card !bg-muted-foreground/60 transition-all group-hover/sys:!size-3 group-hover/sys:!bg-primary"
          />
          <Handle
            id={`${side}-src`}
            type="source"
            position={side}
            className="!size-2 !border-2 !border-card !bg-muted-foreground/60 transition-all group-hover/sys:!size-3 group-hover/sys:!bg-primary"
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
  const d = data as unknown as { label: string; offsetDx: number; offsetDy: number };
  const controlX = (sourceX + targetX) / 2 + d.offsetDx;
  const controlY = (sourceY + targetY) / 2 + d.offsetDy;
  const edgePath = `M${sourceX},${sourceY} Q${controlX},${controlY} ${targetX},${targetY}`;
  // Point réel de la courbe à t=0.5 (et non le point de contrôle lui-même, qui l'exagérerait).
  const labelX = 0.25 * sourceX + 0.5 * controlX + 0.25 * targetX;
  const labelY = 0.25 * sourceY + 0.5 * controlY + 0.25 * targetY;

  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan rounded-md border bg-card px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-muted-foreground shadow-sm"
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: "none",
          }}
        >
          {d.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { zoneNode: ZoneNode, systemeNode: SystemeNode };
const edgeTypes = { connexionEdge: ConnexionEdge };

type ElkNode = {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
};

/** Largeur estimée d'une étiquette "PROTO/PORT" en pixels, pour réserver de la place dans ELK. */
function estimateLabelWidth(label: string): number {
  return Math.max(28, label.length * 6 + 10);
}

async function computeLayout(zones: Zone[], systemes: Systeme[], connexions: Connexion[]): Promise<ElkNode> {
  const elkChildren: ElkNode[] = [];
  const zoneIds = new Set(zones.map((z) => z.id));

  for (const zone of zones) {
    const zoneSystemes = systemes.filter((s) => s.zoneId === zone.id);
    if (zoneSystemes.length === 0) continue;
    elkChildren.push({
      id: `zone-${zone.id}`,
      // @ts-expect-error layoutOptions n'est pas dans notre type minimal
      layoutOptions: { "elk.padding": "[top=36,left=20,bottom=20,right=20]" },
      children: zoneSystemes.map((s) => ({ id: `sys-${s.id}`, width: SYSTEME_WIDTH, height: SYSTEME_HEIGHT })),
    });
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
  return elk.layout(elkGraph);
}

type AbsoluteBox = { x: number; y: number; width: number; height: number };

function buildNodes(
  layout: ElkNode,
  zones: Zone[],
  systemes: Systeme[]
): { nodes: Node[]; boxes: Map<string, AbsoluteBox> } {
  const nodes: Node[] = [];
  const boxes = new Map<string, AbsoluteBox>();
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const systemeById = new Map(systemes.map((s) => [s.id, s]));

  for (const child of layout.children ?? []) {
    if (child.id.startsWith("zone-")) {
      const zone = zoneById.get(child.id.replace("zone-", ""));
      if (!zone) continue;
      const zoneX = child.x ?? 0;
      const zoneY = child.y ?? 0;
      nodes.push({
        id: child.id,
        type: "zoneNode",
        position: { x: zoneX, y: zoneY },
        style: { width: child.width, height: child.height },
        data: { label: zone.nom, couleur: zone.couleur },
        draggable: false,
        selectable: false,
        zIndex: -1,
      });
      for (const grandchild of child.children ?? []) {
        const sys = systemeById.get(grandchild.id.replace("sys-", ""));
        if (!sys) continue;
        const relX = grandchild.x ?? 0;
        const relY = grandchild.y ?? 0;
        nodes.push({
          id: grandchild.id,
          type: "systemeNode",
          parentId: child.id,
          extent: "parent",
          position: { x: relX, y: relY },
          // Dimensions explicites : la minimap ne dessine que les nœuds dont elle connaît la
          // taille. Sans elles, elle n'affichait que son cadre et le rectangle de visée —
          // un grand rectangle vide, sans aucun aperçu du graphe.
          width: SYSTEME_WIDTH,
          height: SYSTEME_HEIGHT,
          data: { nom: sys.nom, ip: sys.ip, domaine: sys.domaine, description: sys.description, couleur: zone.couleur },
          draggable: false,
        });
        // Coordonnées ABSOLUES (zone + décalage) : ELK ne donne les enfants qu'en relatif à
        // leur parent, mais choisir le côté d'attache d'une arête exige de comparer deux
        // systèmes dans un référentiel commun, même s'ils sont dans des zones différentes.
        boxes.set(sys.id, { x: zoneX + relX, y: zoneY + relY, width: grandchild.width ?? SYSTEME_WIDTH, height: grandchild.height ?? SYSTEME_HEIGHT });
      }
    } else if (child.id.startsWith("sys-")) {
      const sys = systemeById.get(child.id.replace("sys-", ""));
      if (!sys) continue;
      const x = child.x ?? 0;
      const y = child.y ?? 0;
      nodes.push({
        id: child.id,
        type: "systemeNode",
        position: { x, y },
        width: SYSTEME_WIDTH,
        height: SYSTEME_HEIGHT,
        data: { nom: sys.nom, ip: sys.ip, domaine: sys.domaine, description: sys.description, couleur: NEUTRAL_COLOR },
        draggable: false,
      });
      boxes.set(sys.id, { x, y, width: child.width ?? SYSTEME_WIDTH, height: child.height ?? SYSTEME_HEIGHT });
    }
  }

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

function buildEdges(connexions: Connexion[], boxes: Map<string, AbsoluteBox>): Edge[] {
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
    const handles = a && b ? pickHandles(a, b) : { sourceHandle: `${Position.Right}-src`, targetHandle: `${Position.Left}-tgt` };

    // Le vecteur perpendiculaire est calculé sur la paire TRIÉE (indépendante du sens de CETTE
    // connexion), pas sur source/cible de la connexion elle-même : pour un aller-retour A→B et
    // B→A, source et cible sont inversés, donc l'axe l'est aussi — un décalage basé sur l'axe
    // propre de chaque connexion s'annulerait exactement (les deux se recalculant vers le même
    // point), ce qui était précisément le bug observé sur les paires bidirectionnelles.
    let offsetDx = 0;
    let offsetDy = 0;
    if (group.length > 1 && a && b) {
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

    return {
      id: `edge-${c.id}`,
      type: "connexionEdge",
      source: `sys-${c.sourceId}`,
      target: `sys-${c.destinationId}`,
      ...handles,
      data: { label: `${c.protocole}/${c.port}`, offsetDx, offsetDy },
      style: { stroke: "#64748b" },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#64748b", width: 18, height: 18 },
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

export function FlowMatrixDiagram({
  matrixId,
  zones,
  systemes,
  connexions,
  readOnly = false,
}: {
  matrixId: string;
  zones: Zone[];
  systemes: Systeme[];
  connexions: Connexion[];
  /**
   * Aperçu seul : ni tracé de lien, ni boîte de dialogue de création.
   *
   * Sert à l'éditeur de MODÈLES, dont le contenu ne vit pas en base : ses zones et systèmes
   * n'ont que des identifiants synthétiques, une connexion tracée ici partirait donc créer
   * une ligne rattachée à des systèmes inexistants.
   */
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [isLayouting, setIsLayouting] = useState(true);
  const [pending, setPending] = useState<{ sourceId: string; destinationId: string } | null>(null);

  const systemeById = new Map(systemes.map((s) => [s.id, s]));

  const onConnect = useCallback(
    (params: Connection) => {
      if (readOnly) return;
      const sourceId = systemeIdFromNode(params.source);
      const destinationId = systemeIdFromNode(params.target);
      if (!sourceId || !destinationId || sourceId === destinationId) return;
      setPending({ sourceId, destinationId });
    },
    [readOnly]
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
      setEdges(buildEdges(connexions, boxes));
      setIsLayouting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [zones, systemes, connexions]);

  if (systemes.length === 0) {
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
          isValidConnection={isValidConnection}
          fitView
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
          {t("flowMatrix.diagram.connectHint")}
        </p>
      )}

      <ConnectDialog
        matrixId={matrixId}
        pending={pending}
        onClose={() => setPending(null)}
        systemeById={systemeById}
      />
    </div>
  );
}
