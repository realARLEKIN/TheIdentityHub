import { useMemo } from "react";
import type { IscIdentityModel } from "@/lib/visualizers";
import { edgeVisible } from "./lineage";
import { FlowCanvas } from "./FlowCanvas";
import { ExplainPanel } from "./ExplainPanel";
import { visibleModel } from "./layout";
import { buildIndex, search } from "./search";
import { Toolbar } from "./Toolbar";
import type { Workspace } from "./useWorkspace";

/**
 * Vue « Flux » : barre commune (recherche, profil, couches), canevas de lignage et panneau
 * d'explication. Tous les profils et toutes les couches sont affichés par défaut.
 */
export function FlowView({ model, ws }: { model: IscIdentityModel; ws: Workspace }) {
  const visible = useMemo(() => visibleModel(model, ws.filters, (e) => edgeVisible(e, ws.filters)), [model, ws.filters]);
  const index = useMemo(() => buildIndex(model), [model]);
  // Correspondances de la recherche en cours : surlignées sur le canevas pendant la saisie.
  const hits = useMemo(() => (ws.highlight ? new Set(search(index, ws.query).hits.map((h) => h.port)) : undefined), [index, ws.query, ws.highlight]);

  return (
    <div className="flex flex-col gap-2">
      <Toolbar model={model} ws={ws} onPick={(p, intent) => ws.ask(p, intent)} />
      <div className="grid h-[72svh] min-h-[520px] grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-h-[420px] overflow-hidden rounded-lg border bg-muted/20">
          <FlowCanvas visible={visible} filters={ws.filters} selected={ws.selected} focus={ws.focus} hits={hits} onSelect={ws.select} />
        </div>
        <aside className="min-h-0 overflow-auto rounded-lg border bg-card p-3" aria-live="polite">
          <ExplainPanel model={model} filters={ws.filters} selected={ws.selected} intent={ws.intent} onSelect={ws.select} />
        </aside>
      </div>
    </div>
  );
}
