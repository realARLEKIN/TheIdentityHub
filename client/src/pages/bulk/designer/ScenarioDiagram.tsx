import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Badge } from "@/components/ui/badge";

/**
 * Vue d'ensemble d'un scénario : une chaîne linéaire, en LECTURE SEULE.
 *
 * Volontairement pas un éditeur de graphe : les étapes s'enchaînent dans un ordre unique, que la
 * liste ordonnée au-dessus exprime mieux qu'une toile libre (et où l'on ne peut pas décrire un
 * ordre invalide). Le diagramme sert à relire la chaîne d'un coup d'œil — quelles colonnes
 * entrent, quelles valeurs passent d'une étape à la suivante, et sur quelle solution.
 *
 * Aucun placement automatique n'est nécessaire (pas d'elkjs ici) : la chaîne est verticale.
 */

export type DiagramStep = {
  label: string;
  method?: string;
  /** Solution qui sert l'étape — ce qu'on vient vérifier dans un scénario qui en mêle plusieurs. */
  solution?: string;
  /** Colonnes du fichier consommées par l'étape. */
  columns: string[];
  /** Alias produits pour les étapes suivantes. */
  outputs: string[];
};

const LARGEUR = 260;
const ESPACEMENT = 146;

type EtapeNodeData = DiagramStep & { rang: number };

function EtapeNode({ data }: NodeProps) {
  const d = data as unknown as EtapeNodeData;
  return (
    <div className="rounded-lg border-2 bg-card px-3 py-2 shadow-sm" style={{ width: LARGEUR }}>
      <Handle id="in" type="target" position={Position.Top} className="!size-2 !border-2 !border-card !bg-muted-foreground/60" />
      <Handle id="out" type="source" position={Position.Bottom} className="!size-2 !border-2 !border-card !bg-muted-foreground/60" />
      <div className="flex items-center gap-2">
        <Badge variant="secondary">{d.rang}</Badge>
        {d.method && <span className="font-mono text-[11px] text-muted-foreground">{d.method}</span>}
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={d.label}>
          {d.label}
        </span>
      </div>
      {d.solution && (
        <p className="truncate text-[11px] text-muted-foreground" title={d.solution}>
          {d.solution}
        </p>
      )}
      {d.columns.length > 0 && (
        <p className="mt-1 truncate text-xs text-muted-foreground" title={d.columns.join(", ")}>
          ← {d.columns.join(", ")}
        </p>
      )}
      {d.outputs.length > 0 && (
        <p className="truncate text-xs text-primary" title={d.outputs.join(", ")}>
          → {d.outputs.join(", ")}
        </p>
      )}
    </div>
  );
}

const nodeTypes = { etapeNode: EtapeNode };

export function ScenarioDiagram({ steps }: { steps: DiagramStep[] }) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();

  const nodes = useMemo<Node[]>(
    () =>
      steps.map((step, index) => ({
        id: String(index),
        type: "etapeNode",
        position: { x: 0, y: index * ESPACEMENT },
        data: { ...step, rang: index + 1 },
        draggable: false,
        connectable: false,
      })),
    [steps]
  );

  const edges = useMemo<Edge[]>(
    () =>
      steps.slice(1).map((_, index) => ({
        id: `${index}-${index + 1}`,
        source: String(index),
        target: String(index + 1),
        // Les valeurs qui passent d'une étape à la suivante sont le vrai sujet du lien : elles y
        // sont donc écrites, plutôt que laissées à deviner.
        label: steps[index].outputs.join(", ") || undefined,
        markerEnd: { type: MarkerType.ArrowClosed },
      })),
    [steps]
  );

  if (steps.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border text-sm text-muted-foreground">
        {t("bulk.designer.diagramEmpty")}
      </div>
    );
  }

  return (
    <div className="h-72 w-full overflow-hidden rounded-lg border bg-muted/20">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        /* Les contrôles et le fond de React Flow portent leurs couleurs dans sa feuille de
           style : sans `colorMode`, ils restent clairs en thème sombre. */
        colorMode={resolvedTheme === "dark" ? "dark" : "light"}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
