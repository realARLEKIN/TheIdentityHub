import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { useEffect, useMemo } from "react";
import type { IscIdentityModel } from "@/lib/visualizers";
import { edgeVisible, lineage, splitPort } from "./lineage";
import { FlowCanvas } from "./FlowCanvas";
import { ExplainPanel } from "./ExplainPanel";
import { FocusBar } from "./FocusBar";
import { visibleModel, type VisibleModel } from "./layout";
import { buildIndex, search } from "./search";
import { SidePanel } from "./panels";
import type { Workspace } from "./useWorkspace";
import type { FlowValues } from "./IdentitiesView";
import { useTranslation } from "react-i18next";

/**
 * Vue « Flux » : barre commune (recherche, profil, couches), canevas de lignage et panneau
 * d'explication. Tous les profils et toutes les couches sont affichés par défaut. Pendant une
 * sélection, le bandeau de focus permet d'estomper le reste (défaut) ou de le masquer.
 */
export function FlowView({ model, ws, values, onClearValues }: { model: IscIdentityModel; ws: Workspace; values?: FlowValues | null; onClearValues?: () => void }) {
  const { t } = useTranslation();
  const visible = useMemo(() => visibleModel(model, ws.filters, (e) => edgeVisible(e, ws.filters)), [model, ws.filters]);
  const index = useMemo(() => buildIndex(model), [model]);
  // Correspondances de la recherche en cours : surlignées sur le canevas pendant la saisie.
  const hits = useMemo(() => (ws.highlight ? new Set(search(index, ws.query).hits.map((h) => h.port)) : undefined), [index, ws.query, ws.highlight]);

  // Lignage de la sélection, dans ce que les filtres laissent voir.
  const focus = useMemo(() => {
    if (!ws.selected) return null;
    const { up, down } = lineage(visible.edges, ws.selected);
    const onLin = (from: string, to: string) => (up.has(to) && up.has(from)) || (down.has(from) && down.has(to));
    const inLin = (p: string) => up.has(p) || down.has(p);
    let total = 0;
    let kept = 0;
    for (const n of visible.nodes) {
      for (const p of n.rows ? n.rows.map((r) => `${n.id}|${r.name}`) : [n.id]) {
        total++;
        if (inLin(p)) kept++;
      }
    }
    return { onLin, inLin, total, kept };
  }, [ws.selected, visible]);

  // Mode « masquer » : seuls le lignage, ses lignes et sa logique sont dessinés.
  const shown: VisibleModel = useMemo(() => {
    if (!focus || ws.focusMode !== "hide") return visible;
    const edges = visible.edges.filter((e) => focus.onLin(e.from, e.to));
    const nodes = visible.nodes.flatMap((n) => {
      if (!n.rows) return focus.inLin(n.id) ? [n] : [];
      const rows = n.rows.filter((r) => focus.inLin(`${n.id}|${r.name}`));
      return rows.length ? [{ ...n, rows }] : [];
    });
    return { nodes, edges };
  }, [visible, focus, ws.focusMode]);

  const { select, setFocusMode, focusMode, selected } = ws;
  // Raccourcis du focus : H bascule estomper / masquer, Échap efface la sélection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!selected || el?.closest("input, textarea, select, [contenteditable=true]") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        setFocusMode(focusMode === "hide" ? "dim" : "hide");
      } else if (e.key === "Escape" && !document.querySelector("[role=dialog]")) {
        select(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, focusMode, select, setFocusMode]);

  const nodes = useMemo(() => new Map(model.nodes.map((n) => [n.id, n])), [model]);
  const name = ws.selected ? (splitPort(ws.selected).attr ?? nodes.get(ws.selected)?.title ?? ws.selected) : "";
  const hidden = Boolean(focus) && ws.focusMode === "hide";

  return (
    // Remplit la hauteur disponible : seul le panneau latéral défile (la barre d'outils est sur la ligne d'onglets).
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
        <div className="relative min-h-[420px] min-w-0 flex-1 overflow-hidden rounded-lg border bg-muted/20">
          <FlowCanvas
            visible={shown}
            filters={ws.filters}
            selected={ws.selected}
            focus={ws.focus}
            hits={hits}
            // Recadrage seulement pour le mode « masquer » : à chaque sélection pendant celui-ci, et à
            // l'effacement (retour au modèle complet). En « estomper », la vue est seulement recentrée.
            fitKey={hidden ? `hide:${ws.selected}` : ws.focusMode === "hide" && !ws.selected ? "all" : null}
            values={values?.values}
            animate={ws.animate}
            onSelect={ws.select}
          />
          {values && (
            <div className="absolute top-2 left-2 z-10 flex items-center gap-2 rounded-md border bg-card/95 px-2.5 py-1 text-xs shadow-sm">
              <span>{t("visualizer.isc.data.flowValues", { name: values.identityName })}</span>
              <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" onClick={onClearValues} aria-label={t("visualizer.isc.data.hideValues")} title={t("visualizer.isc.data.hideValues")}>
                <X aria-hidden className="size-3.5" />
              </Button>
            </div>
          )}
          {focus && (
            <FocusBar
              name={name}
              mode={ws.focusMode}
              kept={focus.kept}
              total={focus.total}
              onMode={(m) => {
                ws.setFocusMode(m);
                // Retour à « estomper » : l'élément sélectionné est ramené au centre.
                if (m === "dim" && ws.selected) ws.select(ws.selected, true);
              }}
              onClear={() => ws.select(null)}
              animate={ws.animate}
              onAnimate={ws.setAnimate}
            />
          )}
        </div>
        <SidePanel id="flow" title={ws.selected ? name : t("visualizer.isc.layout.explanation")} railLabel={t("visualizer.isc.layout.explanation")}>
          <div aria-live="polite">
            <ExplainPanel model={model} filters={ws.filters} selected={ws.selected} intent={ws.intent} onSelect={ws.select} />
          </div>
        </SidePanel>
    </div>
  );
}
