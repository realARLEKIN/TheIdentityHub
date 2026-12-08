import { memo, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  BaseEdge,
  getBezierPath,
  type EdgeProps,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { cn } from "@/lib/utils";
import type { IscMechanism, IscModelNode, IscModelRow, IscDataStatus } from "@/lib/visualizers";
import { MECH_COLOR, lineage, mainMechanism, splitPort, type Filters } from "./lineage";
import { ATTR_W, HEADER_H, LANES, LOGIC_H, LOGIC_W, PAD, ROW_H, laneX, layout, type VisibleModel } from "./layout";
import { motionMs } from "@/lib/motion";

/** Canevas du lignage : nœuds personnalisés (une poignée par attribut), surlignage du lignage sélectionné. */

/* ─────────────── Nœuds ─────────────── */

const KIND_STYLE: Record<IscModelNode["kind"], { letter: string; cls: string }> = {
  source: { letter: "S", cls: "bg-teal-600" },
  transform: { letter: "T", cls: "bg-violet-600" },
  rule: { letter: "R", cls: "bg-amber-600" },
  identity: { letter: "I", cls: "bg-primary" },
  target: { letter: "A", cls: "bg-green-700" },
};

export function KindIcon({ kind, className }: { kind: IscModelNode["kind"]; className?: string }) {
  const k = KIND_STYLE[kind];
  return <span className={cn("grid size-5 shrink-0 place-items-center rounded font-mono text-[11px] font-semibold text-white", k.cls, className)}>{k.letter}</span>;
}

export function MechBadge({ m, className }: { m: IscMechanism; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn("inline-block rounded px-1 font-sans text-[11px] leading-4 font-semibold text-white", className)} style={{ background: MECH_COLOR[m] }} title={t(`visualizer.isc.mech.${m}`)}>
      <span aria-hidden>{m}</span>
      <span className="sr-only">{t(`visualizer.isc.mech.${m}`)}</span>
    </span>
  );
}

type AttrData = {
  node: IscModelNode;
  rows: IscModelRow[];
  lit: Set<string> | null;
  selected: string | null;
  layers: Set<IscMechanism>;
  inPorts: Set<string>;
  outPorts: Set<string>;
  hits?: Set<string>;
  /** « Afficher sur le flux » : valeur réelle d'une identité par port, et son statut. */
  values?: Map<string, { text: string; status?: IscDataStatus }>;
  onSelect: (p: string) => void;
};

/** Couleur d'un statut de valeur sur le canevas. */
const VALUE_DOT: Record<IscDataStatus, string> = { ok: "bg-emerald-500", bad: "bg-red-500", drift: "bg-amber-500", calc: "bg-violet-500", none: "bg-muted-foreground/40" };

const AttrNode = memo(function AttrNode({ data }: NodeProps<Node<AttrData>>) {
  const { t } = useTranslation();
  const { node, rows, lit, selected, layers, inPorts, outPorts, hits, values, onSelect } = data;
  const anyLit = !lit || rows.some((r) => lit.has(`${node.id}|${r.name}`));
  return (
    <div className={cn("rounded-lg border bg-card text-card-foreground shadow-xs transition-opacity", !anyLit && "opacity-30")} style={{ width: ATTR_W }}>
      <div className="flex items-center gap-2 border-b px-2.5" style={{ height: HEADER_H }}>
        <KindIcon kind={node.kind} />
        <div className="min-w-0">
          <div className="truncate text-[13px] leading-tight font-semibold">{node.kind === "identity" ? t("visualizer.isc.identityNode.title") : node.title}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {node.kind === "identity"
              ? t("visualizer.isc.identityNode.subtitle", { count: rows.length })
              : [node.subtitle, node.authoritative ? t("visualizer.isc.flow.authoritative") : null].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>
      <ul style={{ padding: `${PAD}px 0` }}>
        {rows.map((r) => {
          const p = `${node.id}|${r.name}`;
          const on = lit?.has(p);
          return (
            <li
              key={r.name}
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(p);
              }}
              onKeyDown={(e) => e.key === "Enter" && onSelect(p)}
              className={cn(
                "nodrag relative mx-1 flex cursor-pointer items-center gap-1 rounded px-2 font-mono text-[11.5px] hover:bg-muted",
                lit && !on && "opacity-30",
                on && "bg-primary/10",
                selected === p && "ring-1 ring-primary",
                hits?.has(p) && "bg-yellow-200/70 dark:bg-yellow-500/25",
                (r.unknown || r.syncDisabled) && "text-muted-foreground"
              )}
              style={{ height: ROW_H }}
              title={r.displayName && r.displayName !== r.name ? r.displayName : undefined}
            >
              {inPorts.has(p) && <Handle type="target" position={Position.Left} id={`in:${r.name}`} className="!size-2 !border-muted-foreground !bg-card" style={{ left: -9 }} />}
              <span className="min-w-0 shrink-0 truncate" style={values ? { maxWidth: "48%" } : undefined}>{r.name}</span>
              {values?.has(p) && (
                <span className="flex min-w-0 items-center gap-1 text-muted-foreground" title={values.get(p)!.text}>
                  {values.get(p)!.status && <span className={cn("size-1.5 shrink-0 rounded-full", VALUE_DOT[values.get(p)!.status!])} />}
                  <span className="truncate text-foreground/80">{values.get(p)!.text || "∅"}</span>
                </span>
              )}
              <span className="ml-auto flex gap-0.5">
                {(r.mechanisms ?? []).filter((m) => layers.has(m)).map((m) => (
                  <MechBadge key={m} m={m} />
                ))}
                {r.roundTrip && <span className="rounded border border-amber-600 px-0.5 font-sans text-[11px] leading-3.5 text-amber-600">↻</span>}
                {r.unknown && <span className="font-sans text-[11px] text-amber-600">?</span>}
              </span>
              {outPorts.has(p) && <Handle type="source" position={Position.Right} id={`out:${r.name}`} className="!size-2 !border-muted-foreground !bg-card" style={{ right: -9 }} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
});

type LogicData = { node: IscModelNode; lit: Set<string> | null; selected: string | null; hit?: boolean; onSelect: (p: string) => void };

const LogicNode = memo(function LogicNode({ data }: NodeProps<Node<LogicData>>) {
  const { t } = useTranslation();
  const { node, lit, selected, hit, onSelect } = data;
  const l = node.logic!;
  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onSelect(node.id)}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 text-card-foreground shadow-xs transition-opacity",
        lit && !lit.has(node.id) && "opacity-25",
        selected === node.id && "ring-2 ring-primary",
        hit && "bg-yellow-100 dark:bg-yellow-500/20"
      )}
      style={{ width: LOGIC_W, height: LOGIC_H }}
      title={t(l.explain.key, l.explain.params)}
    >
      <Handle type="target" position={Position.Left} id="in" className="!size-2 !border-muted-foreground !bg-card" />
      <KindIcon kind={node.kind} />
      <div className="min-w-0">
        <div className="truncate text-[12.5px] leading-tight font-semibold">{node.title}</div>
        <div className="truncate font-mono text-[11px] text-muted-foreground">
          {node.kind === "rule" ? (l.ruleType ?? "rule") : l.type}
          {node.kind === "transform" && !l.named && ` · ${t("visualizer.isc.flow.inline")}`}
          {l.nested.length > 0 && ` · +${l.nested.length}`}
        </div>
      </div>
      <Handle type="source" position={Position.Right} id="out" className="!size-2 !border-muted-foreground !bg-card" />
    </div>
  );
});

function LaneNode({ data }: NodeProps<Node<{ label: string }>>) {
  return <div className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{data.label}</div>;
}

const nodeTypes = { attr: AttrNode, logic: LogicNode, lane: LaneNode };

/* ─────────────── Liens animés ─────────────── */

type FlowEdgeData = { animate?: boolean; color?: string; delay?: number };
/** Vitesse des points, en unités du canevas par seconde : la même sur tous les liens. */
const SPEED = 110;
/** Distance entre deux points d'un même lien : un lien court n'en porte qu'un. */
const SPACING = 260;

/** Longueur réelle d'une courbe SVG (mesurée par le navigateur, sinon approchée par la corde). */
function pathLength(d: string, fallback: number): number {
  try {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "path");
    el.setAttribute("d", d);
    return el.getTotalLength() || fallback;
  } catch {
    return fallback;
  }
}

/**
 * Lien du flux : la même courbe que le lien par défaut, plus, quand il appartient au lignage
 * sélectionné, des points qui le parcourent de la source vers la destination. Vitesse constante :
 * la durée du trajet suit la longueur du lien, et les points sont espacés d'une distance fixe.
 * Le départ est décalé selon la colonne du lien, pour une vague de gauche à droite.
 */
const FlowEdge = memo(function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, data }: EdgeProps<Edge<FlowEdgeData>>) {
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const animate = Boolean(data?.animate);
  const length = useMemo(() => (animate ? pathLength(path, Math.hypot(targetX - sourceX, targetY - sourceY)) : 0), [animate, path, sourceX, sourceY, targetX, targetY]);
  const duration = Math.max(0.6, length / SPEED);
  const dots = Math.max(1, Math.floor(length / SPACING));
  return (
    <>
      <BaseEdge id={id} path={path} style={style} />
      {animate &&
        Array.from({ length: dots }, (_, k) => (
          <circle key={k} r={3} fill={data?.color} className="pointer-events-none">
            <animateMotion dur={`${duration.toFixed(2)}s`} repeatCount="indefinite" begin={`${((data?.delay ?? 0) + (k * duration) / dots).toFixed(2)}s`} path={path} />
          </circle>
        ))}
    </>
  );
});

const edgeTypes = { flow: FlowEdge };

/* ─────────────── Canevas ─────────────── */

/** En dessous, le texte des nœuds devient illisible. */
const READABLE_ZOOM = 0.8;
/** Hauteur du bandeau de focus posé en haut du canevas. */
const FOCUS_BAR_H = 48;

export type FlowCanvasProps = {
  visible: VisibleModel;
  filters: Filters;
  selected: string | null;
  focus: { port: string; at: number } | null;
  /** Correspondances de la recherche, surlignées. */
  hits?: Set<string>;
  /** Change quand le contenu affiché change de nature (mode « masquer ») : la vue est recadrée. */
  fitKey?: string | null;
  values?: Map<string, { text: string; status?: IscDataStatus }>;
  /** Anime le lignage sélectionné : des points circulent de la source vers la destination. */
  animate?: boolean;
  onSelect: (p: string | null) => void;
};

export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ visible, filters, selected, focus, hits, fitKey, values, animate, onSelect }: FlowCanvasProps) {
  const { t } = useTranslation();
  const rf = useReactFlow();
  // Taille du canevas, pour décider entre « tout cadrer » et « zoom lisible ».
  const paneWidth = useStore((st) => st.width);
  const paneHeight = useStore((st) => st.height);
  const placed = useMemo(() => layout(visible), [visible]);

  const lin = useMemo(() => {
    if (!selected) return null;
    const { up, down } = lineage(visible.edges, selected);
    return { up, down, all: new Set([...up, ...down]) };
  }, [selected, visible.edges]);

  // Un transform nommé a un nœud par usage : une correspondance éclaire toutes ses copies.
  const hitTitles = useMemo(() => {
    const s = new Set<string>();
    for (const p of hits ?? []) {
      const n = placed.get(p);
      if (n && !n.node.rows) s.add(n.node.title);
    }
    return s;
  }, [hits, placed]);

  const inPorts = useMemo(() => new Set(visible.edges.map((e) => e.to)), [visible.edges]);
  const outPorts = useMemo(() => new Set(visible.edges.map((e) => e.from)), [visible.edges]);

  const nodes: Node[] = useMemo(() => {
    const list: Node[] = LANES.map((lane) => ({
      id: `lane:${lane}`,
      type: "lane",
      position: { x: laneX(lane), y: -34 },
      data: { label: t(`visualizer.isc.lanes.${lane}`) },
      selectable: false,
      draggable: false,
    }));
    for (const p of placed.values()) {
      const n = p.node;
      list.push(
        n.rows
          ? {
              id: n.id,
              type: "attr",
              position: { x: p.x, y: p.y },
              data: { node: n, rows: n.rows, lit: lin?.all ?? null, selected, layers: filters.layers, inPorts, outPorts, hits, values, onSelect } satisfies AttrData,
              draggable: false,
            }
          : {
              id: n.id,
              type: "logic",
              position: { x: p.x, y: p.y },
              data: { node: n, lit: lin?.all ?? null, selected, hit: hitTitles.has(n.title), onSelect } satisfies LogicData,
              draggable: false,
            }
      );
    }
    return list;
  }, [placed, lin, selected, filters.layers, inPorts, outPorts, hits, hitTitles, values, onSelect, t]);

  const edges: Edge[] = useMemo(
    () =>
      visible.edges.map((e) => {
        const a = splitPort(e.from);
        const b = splitPort(e.to);
        const m = mainMechanism(e, filters);
        const on = lin ? (lin.up.has(e.to) && lin.up.has(e.from)) || (lin.down.has(e.from) && lin.down.has(e.to)) : false;
        const color = m ? MECH_COLOR[m] : "var(--muted-foreground)";
        // Colonne de départ du lien (0 = sources) : décale l'animation pour une vague de gauche à droite.
        const lane = visible.nodes.find((n) => n.id === a.nodeId)?.lane;
        const col = lane ? LANES.indexOf(lane) : 0;
        return {
          id: `${e.from}->${e.to}`,
          type: "flow",
          data: { animate: Boolean(animate && on), color, delay: Math.max(0, col) * 0.3 } satisfies FlowEdgeData,
          source: a.nodeId,
          target: b.nodeId,
          sourceHandle: a.attr === undefined ? "out" : `out:${a.attr}`,
          targetHandle: b.attr === undefined ? "in" : `in:${b.attr}`,
          selectable: false,
          style: {
            stroke: color,
            strokeWidth: on ? 2.4 : 1.3,
            strokeDasharray: e.inferred ? "2 4" : m === "S" ? "6 4" : undefined,
            opacity: lin && !on ? 0.07 : m ? 0.9 : 0.6,
          },
        } satisfies Edge;
      }),
    [visible.edges, visible.nodes, filters, lin, animate]
  );

  // Centre la vue sur un élément choisi depuis le panneau, la recherche ou un contrôle.
  useEffect(() => {
    if (!focus) return;
    const { nodeId, attr } = splitPort(focus.port);
    const p = placed.get(nodeId);
    if (!p) return;
    const i = attr === undefined ? -1 : (p.node.rows?.findIndex((r) => r.name === attr) ?? -1);
    const y = i < 0 ? p.y + p.h / 2 : p.y + HEADER_H + PAD + i * ROW_H;
    rf.setCenter(p.x + (p.node.rows ? ATTR_W : LOGIC_W) / 2, y, { zoom: Math.max(rf.getZoom(), 0.9), duration: motionMs(400) });
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lignage seul (mode « masquer ») : tout tient à l'écran, on recadre après le nouveau placement.
  // Cadrage sur les positions CALCULÉES par le placement, pas sur les tailles mesurées : avec le
  // rendu limité au visible, React Flow ne mesure pas les nœuds hors écran et cadrerait trop serré.
  useEffect(() => {
    if (!fitKey || placed.size === 0) return;
    let minX = Infinity;
    let minY = -34; // libellés des couloirs
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of placed.values()) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + (p.node.rows ? ATTR_W : LOGIC_W));
      maxY = Math.max(maxY, p.y + p.h);
    }
    const bw = maxX - minX;
    const bh = maxY - minY;
    const id = window.setTimeout(() => {
      // Tout cadrer seulement si le texte reste lisible ; sinon zoom lisible, et déplacement
      // horizontal au besoin (le lignage s'étend sur cinq couloirs).
      const fit = Math.min(paneWidth / (bw * 1.12), paneHeight / (bh * 1.12), 1.1);
      if (fit >= READABLE_ZOOM) {
        rf.fitBounds({ x: minX, y: minY, width: bw, height: bh }, { padding: 0.12, duration: motionMs(400) });
        return;
      }
      const zoom = READABLE_ZOOM;
      const top = FOCUS_BAR_H + 12;
      const y = bh * zoom > paneHeight - top ? top - minY * zoom : top + (paneHeight - top) / 2 - ((minY + maxY) / 2) * zoom;
      // Centré horizontalement sur l'élément sélectionné (ses entrées à gauche, ses sorties à
      // droite), sans dépasser les bords du lignage.
      const sel = selected ? placed.get(splitPort(selected).nodeId) : undefined;
      const cx = sel ? sel.x + (sel.node.rows ? ATTR_W : LOGIC_W) / 2 : (minX + maxX) / 2;
      const xMax = 24 - minX * zoom;
      const xMin = paneWidth - 24 - maxX * zoom;
      const x = Math.min(xMax, Math.max(xMin, paneWidth / 2 - cx * zoom));
      rf.setViewport({ x, y, zoom }, { duration: motionMs(400) });
    }, 30);
    return () => window.clearTimeout(id);
  }, [fitKey, placed]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onPaneClick={() => onSelect(null)}
      // Déclarer un gestionnaire de clic rend les nœuds interactifs : sans lui, React Flow leur
      // retire les événements de pointeur (ni sélection ni déplacement autorisés ici).
      onNodeClick={(_, n) => {
        if (n.type === "logic") onSelect(n.id);
      }}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      onlyRenderVisibleElements
      fitView
      fitViewOptions={{ padding: 0.08, maxZoom: 1 }}
      minZoom={0.1}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={18} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
