import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildCsv } from "@/lib/toolbox/csv";
import type { IscIdentityModel, IscMechanism, IscModelEdge, IscModelNode } from "@/lib/visualizers";
import { destinations, edgeVisible, lineage, splitPort } from "./lineage";
import { KindIcon, MechBadge } from "./FlowCanvas";
import { normalize } from "./search";
import { SidePanel } from "./panels";
import { cn } from "@/lib/utils";
import type { Workspace } from "./useWorkspace";

/**
 * Vue « Matrice » : une ligne par attribut d'identité, avec d'où il vient (par profil d'identité)
 * et où il va (par source cible, avec le mécanisme). Filtrée par la recherche ; chaque cellule
 * ouvre l'élément dans le flux. Exportable en CSV pour les documents de conception.
 */

type Origin = { label: string; port: string; kind: IscModelNode["kind"]; inputs: string[] };
type Dest = { attr: string; port: string; via: string | null; viaPort: string | null; mechanisms: IscMechanism[] };
type MatrixRow = { attr: string; port: string; origins: Record<string, Origin[]>; dests: Record<string, Dest[]>; text: string };

function computeRows(model: IscIdentityModel, edges: IscModelEdge[], profileIds: string[]): MatrixRow[] {
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const identity = nodes.get("identity");
  const label = (p: string) => {
    const { nodeId, attr } = splitPort(p);
    const n = nodes.get(nodeId);
    return attr === undefined ? (n?.title ?? p) : n?.kind === "identity" ? attr : `${n?.title ?? nodeId}.${attr}`;
  };
  // Liens de chaque profil, filtrés une fois (et non pour chaque ligne).
  const byProfile = new Map(profileIds.map((pid) => [pid, edges.filter((e) => !e.profileIds?.length || e.profileIds.includes(pid))]));
  return (identity?.rows ?? []).map((r) => {
    const port = `identity|${r.name}`;
    const origins: Record<string, Origin[]> = {};
    for (const pid of profileIds) {
      const pe = byProfile.get(pid)!;
      origins[pid] = pe
        .filter((e) => e.to === port)
        .map((e) => {
          const n = nodes.get(splitPort(e.from).nodeId)!;
          // Entrées feuilles d'une logique : attributs (source ou identité) atteints en remontant.
          const inputs =
            n && (n.kind === "transform" || n.kind === "rule")
              ? [...lineage(pe, e.from).up].filter((p) => p !== port && p.includes("|")).map(label).sort()
              : [];
          return { label: label(e.from), port: e.from, kind: n?.kind ?? "source", inputs };
        });
    }
    const dests: Record<string, Dest[]> = {};
    for (const d of destinations(edges, nodes, port)) {
      const { nodeId, attr } = splitPort(d.to);
      (dests[nodeId] ??= []).push({ attr: attr ?? d.to, port: d.to, via: d.via ? label(d.via) : null, viaPort: d.via, mechanisms: d.mechanisms });
    }
    const text = normalize(
      [r.name, r.displayName ?? "", ...Object.values(origins).flat().flatMap((o) => [o.label, ...o.inputs]), ...Object.values(dests).flat().flatMap((d) => [d.attr, d.via ?? ""])].join(" ")
    );
    return { attr: r.name, port, origins, dests, text };
  });
}

export function MatrixView({
  model,
  ws,
  onOpen,
  summary,
}: {
  model: IscIdentityModel;
  ws: Workspace;
  onOpen: (port: string, intent: "up" | "down" | null) => void;
  /** Résumé du modèle (panneau latéral) ; reçoit de quoi filtrer la matrice sur des attributs. */
  summary: (showInMatrix: (ports: string[]) => void) => React.ReactNode;
}) {
  const { t } = useTranslation();
  // « Afficher dans la matrice » depuis un contrôle du résumé : seulement ces attributs.
  const [only, setOnly] = useState<string[] | null>(null);
  const [dense, setDense] = useState(() => {
    try {
      return localStorage.getItem("identityhub.visualizer.matrixDense") !== "0";
    } catch {
      return true;
    }
  });
  const setDensity = (v: boolean) => {
    setDense(v);
    try {
      localStorage.setItem("identityhub.visualizer.matrixDense", v ? "1" : "0");
    } catch {
      /* sans importance */
    }
  };
  const edges = useMemo(() => model.edges.filter((e) => edgeVisible(e, ws.filters)), [model, ws.filters]);
  const profiles = ws.profileId === "all" ? model.profiles : model.profiles.filter((p) => p.id === ws.profileId);
  const targets = useMemo(() => model.nodes.filter((n) => n.kind === "target"), [model]);
  const rows = useMemo(() => computeRows(model, edges, profiles.map((p) => p.id)), [model, edges, profiles]);

  // La recherche filtre les lignes : nom, origines, destinations (« tout ce qui touche à mail »).
  const term = normalize(ws.query.trim()).replace(/[?!]/g, "");
  const searched = term ? rows.filter((r) => r.text.includes(term) || term.split(/\s+/).some((w) => w.length > 2 && normalize(r.attr) === w)) : rows;
  const shown = only ? searched.filter((r) => only.includes(r.port)) : searched;

  function exportCsv() {
    const cols = [
      t("visualizer.isc.matrix.colAttribute"),
      ...profiles.map((p) => t("visualizer.isc.matrix.colComputed", { profile: p.name })),
      ...targets.map((n) => t("visualizer.isc.matrix.colTarget", { target: n.title })),
    ];
    const data = shown.map((r) => {
      const o: Record<string, string> = { [cols[0]]: r.attr };
      profiles.forEach((p, i) => {
        o[cols[1 + i]] = (r.origins[p.id] ?? []).map((x) => (x.inputs.length ? `${x.label} (${x.inputs.join(", ")})` : x.label)).join("; ");
      });
      targets.forEach((n, i) => {
        o[cols[1 + profiles.length + i]] = (r.dests[n.id] ?? [])
          .map((d) => `${d.attr} [${d.mechanisms.map((m) => t(`visualizer.isc.mech.${m}`)).join(", ")}]${d.via ? ` via ${d.via}` : ""}`)
          .join("; ");
      });
      return o;
    });
    const csv = buildCsv(cols, data, { delimiter: ";", bom: true, quoteAll: true });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "isc-identity-matrix.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
        <table className={cn("w-full min-w-[900px] border-separate border-spacing-0 text-xs", dense && "[&_tbody_td]:py-1 [&_tbody_th]:py-1")}>
          <thead>
            <tr className="text-left">
              <th className="sticky top-0 left-0 z-20 border-b bg-card px-3 py-2">
                <span className="sr-only">{t("a11y.identityAttribute")}</span>
              </th>
              <th colSpan={profiles.length} className="sticky top-0 z-10 border-b bg-card px-3 py-1.5 text-[11px] font-semibold">
                {t("visualizer.isc.matrix.computedFrom")}
              </th>
              <th colSpan={targets.length} className="sticky top-0 z-10 border-b border-l bg-card px-3 py-1.5 text-[11px] font-semibold">
                {t("visualizer.isc.matrix.provisionedTo")}
              </th>
            </tr>
            <tr className="text-left text-[11px] tracking-wide text-muted-foreground uppercase">
              <th className="sticky top-7 left-0 z-20 border-b bg-card px-3 py-2 font-medium">{t("visualizer.isc.matrix.colAttribute")}</th>
              {profiles.map((p) => (
                <th key={p.id} className="sticky top-7 z-10 border-b bg-card px-3 py-2 font-medium">
                  {p.name}
                </th>
              ))}
              {targets.map((n, i) => (
                <th key={n.id} className={`sticky top-7 z-10 border-b bg-card px-3 py-2 font-medium ${i === 0 ? "border-l" : ""}`}>
                  {n.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.attr} className="align-top hover:bg-muted/30">
                <th className="sticky left-0 z-10 border-b bg-card px-3 py-2 text-left font-mono font-semibold">
                  <button type="button" className="hover:text-primary hover:underline" onClick={() => onOpen(r.port, null)}>
                    {r.attr}
                  </button>
                </th>
                {profiles.map((p) => (
                  <td key={p.id} className="border-b px-3 py-2">
                    {(r.origins[p.id] ?? []).length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <div className="space-y-1">
                        {r.origins[p.id].map((o) => (
                          <div key={o.port}>
                            <button type="button" onClick={() => onOpen(r.port, "up")} className="inline-flex items-center gap-1 text-left hover:text-primary">
                              <KindIcon kind={o.kind} className="size-5 text-[11px]" />
                              <span className="font-mono">{o.label}</span>
                              {o.kind === "source" && <span className="text-muted-foreground">1:1</span>}
                            </button>
                            {o.inputs.length > 0 && <div className="pl-5 font-mono text-[11px] text-muted-foreground">{o.inputs.join(", ")}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
                {targets.map((n, i) => (
                  <td key={n.id} className={`border-b px-3 py-2 ${i === 0 ? "border-l" : ""}`}>
                    {(r.dests[n.id] ?? []).length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <div className="space-y-1">
                        {r.dests[n.id].map((d) => (
                          <button key={d.port + d.viaPort} type="button" onClick={() => onOpen(d.port, "up")} className="flex flex-wrap items-center gap-1 text-left hover:text-primary">
                            <span className="font-mono">{d.attr}</span>
                            {d.mechanisms.map((m) => (
                              <MechBadge key={m} m={m} />
                            ))}
                            {d.via && <span className="text-[11px] text-muted-foreground">{t("visualizer.isc.matrix.via", { name: d.via })}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {t("visualizer.isc.matrix.count", { shown: shown.length, total: rows.length })}
          {only && (
            <>
              {" · "}
              {t("visualizer.isc.layout.checkFiltered")}{" "}
              <button type="button" className="text-primary hover:underline" onClick={() => setOnly(null)}>
                {t("visualizer.isc.layout.clear")}
              </button>
            </>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={t("visualizer.isc.layout.density")}>
            {([true, false] as const).map((v) => (
              <button key={String(v)} type="button" aria-pressed={dense === v} onClick={() => setDensity(v)} className={cn("px-2 py-0.5", dense === v ? "bg-primary/10 font-medium text-primary" : "bg-card hover:bg-muted")}>
                {t(v ? "visualizer.isc.layout.compact" : "visualizer.isc.layout.comfortable")}
              </button>
            ))}
          </span>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!shown.length}>
            <Download /> {t("visualizer.isc.matrix.export")}
          </Button>
        </span>
      </div>
      </div>
      <SidePanel id="matrix" title={t("visualizer.isc.model.summaryTitle")} railLabel={t("visualizer.isc.model.summaryTitle")} width={340}>
        {summary(setOnly)}
      </SidePanel>
    </div>
  );
}
