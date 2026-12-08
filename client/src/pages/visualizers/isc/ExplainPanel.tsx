import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { IscIdentityModel, IscModelEdge, IscModelNode } from "@/lib/visualizers";
import { destinations, lineage, portLabel, splitPort, edgeVisible as isVisible, type Filters } from "./lineage";
import { KindIcon, MechBadge } from "./FlowCanvas";
import { RuleSourceView } from "./RuleSourceView";
import { Fold, SubFold } from "./panels";
import { motionMs } from "@/lib/motion";

/**
 * Panneau d'explication : répond en clair à la question que pose la sélection — comment un
 * attribut est calculé (par profil d'identité), où il est provisionné, ce qui alimente un champ
 * cible, ce qui dépend d'un attribut source, et le détail d'un transform ou d'une règle.
 * Chaque élément cité est cliquable et déplace la sélection.
 */
export function ExplainPanel({
  model,
  filters,
  selected,
  intent,
  onSelect,
}: {
  model: IscIdentityModel;
  filters: Filters;
  selected: string | null;
  /** Question posée par la recherche : la section qui y répond est amenée en vue. */
  intent?: { dir: "up" | "down"; at: number } | null;
  onSelect: (p: string | null, focus?: boolean) => void;
}) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!intent) return;
    const el = rootRef.current?.querySelector<HTMLDetailsElement>(`[data-answer="${intent.dir}"]`);
    if (el) el.open = true;
    el?.scrollIntoView({ block: "start", behavior: motionMs(1) ? "smooth" : "auto" });
  }, [intent, selected]);
  const nodes = useMemo(() => new Map(model.nodes.map((n) => [n.id, n])), [model]);
  const edges = useMemo(() => model.edges.filter((e) => isVisible(e, filters)), [model, filters]);
  const go = (p: string) => onSelect(p, true);

  if (!selected) return <Overview model={model} nodes={nodes} onPick={go} />;

  const { nodeId, attr } = splitPort(selected);
  const node = nodes.get(nodeId);
  if (!node) return null;
  const row = attr !== undefined ? node.rows?.find((r) => r.name === attr) : undefined;

  return (
    <div ref={rootRef}>
      <div className="flex items-start gap-2 border-b px-3 py-2.5">
        <KindIcon kind={node.kind} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground">
            {t(`visualizer.isc.kind.${node.kind}`)}
            {node.kind !== "identity" && attr !== undefined && ` · ${node.title}`}
          </div>
          <h2 className="font-mono text-base font-semibold break-all">{attr ?? node.title}</h2>
          {row?.displayName && row.displayName !== row.name && <div className="text-xs text-muted-foreground">{row.displayName}</div>}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={() => onSelect(null)} aria-label={t("visualizer.isc.panel.clear")}>
          <X />
        </Button>
      </div>

      {node.kind === "identity" && attr !== undefined && <IdentityAnswer model={model} nodes={nodes} edges={edges} filters={filters} port={selected} onPick={go} />}
      {node.kind === "target" && row && <TargetAnswer nodes={nodes} edges={edges} port={selected} row={row} onPick={go} />}
      {node.kind === "source" && row && <SourceAnswer nodes={nodes} edges={edges} port={selected} row={row} onPick={go} />}
      {(node.kind === "transform" || node.kind === "rule") && <LogicAnswer node={node} nodes={nodes} edges={edges} onPick={go} />}
    </div>
  );
}

/** Section repliable du panneau (titre collant, ouverte par défaut). */
function Section({ title, children, answer, count, warn, defaultOpen = true }: { title: string; children: React.ReactNode; answer?: "up" | "down"; count?: number; warn?: boolean; defaultOpen?: boolean }) {
  return (
    <Fold title={title} answer={answer} count={count} warn={warn} defaultOpen={defaultOpen}>
      {children}
    </Fold>
  );
}

function Chip({ nodes, port, onPick }: { nodes: Map<string, IscModelNode>; port: string; onPick: (p: string) => void }) {
  const n = nodes.get(splitPort(port).nodeId);
  return (
    <button
      type="button"
      onClick={() => onPick(port)}
      className="inline-flex max-w-full items-center gap-1 rounded border bg-muted/40 px-1.5 py-0.5 text-left font-mono text-xs hover:border-primary"
    >
      {n && <KindIcon kind={n.kind} className="size-5 text-[11px]" />}
      <span className="truncate">{portLabel(nodes, port)}</span>
    </button>
  );
}

/** Arbre amont : chaque entrée d'un port, et récursivement leurs entrées (logique expliquée en une phrase). */
function UpTree({ nodes, edges, port, onPick, depth = 0 }: { nodes: Map<string, IscModelNode>; edges: IscModelEdge[]; port: string; onPick: (p: string) => void; depth?: number }) {
  const { t } = useTranslation();
  const inc = edges.filter((e) => e.to === port);
  if (!inc.length || depth > 6) return null;
  return (
    <ul className={cn("space-y-1", depth > 0 && "ml-2 border-l border-dashed pl-3")}>
      {inc.map((e) => {
        const n = nodes.get(splitPort(e.from).nodeId);
        const logic = n && (n.kind === "transform" || n.kind === "rule");
        const direct = n?.kind === "source" && nodes.get(splitPort(port).nodeId)?.kind === "identity";
        return (
          <li key={e.from} className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip nodes={nodes} port={e.from} onPick={onPick} />
              {direct && <span className="text-xs text-muted-foreground">{t("visualizer.isc.panel.oneToOne")}</span>}
              {e.inferred && <span className="text-xs text-muted-foreground">{t("visualizer.isc.panel.inferred")}</span>}
            </div>
            {logic && n.logic?.explain && <p className="text-xs text-muted-foreground">{t(n.logic.explain.key, n.logic.explain.params)}</p>}
            <UpTree nodes={nodes} edges={edges} port={e.from} onPick={onPick} depth={depth + 1} />
          </li>
        );
      })}
    </ul>
  );
}

function DestTable({ nodes, rows, onPick }: { nodes: Map<string, IscModelNode>; rows: ReturnType<typeof destinations>; onPick: (p: string) => void }) {
  const { t } = useTranslation();
  // Liste empilée plutôt que tableau : le panneau est étroit et les noms d'attributs sont longs.
  return (
    <ul className="divide-y">
      {rows.map((d) => (
        <li key={`${d.to}${d.via}`} className="space-y-1 py-1.5">
          <Chip nodes={nodes} port={d.to} onPick={onPick} />
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="inline-flex gap-0.5">
              {d.mechanisms.map((m) => (
                <MechBadge key={m} m={m} />
              ))}
            </span>
            {d.via ? (
              <>
                {t("visualizer.isc.panel.colVia")} <Chip nodes={nodes} port={d.via} onPick={onPick} />
              </>
            ) : (
              t("visualizer.isc.panel.direct")
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function IdentityAnswer({
  model,
  nodes,
  edges,
  filters,
  port,
  onPick,
}: {
  model: IscIdentityModel;
  nodes: Map<string, IscModelNode>;
  edges: IscModelEdge[];
  filters: Filters;
  port: string;
  onPick: (p: string) => void;
}) {
  const { t } = useTranslation();
  const profiles = filters.profileId === "all" ? model.profiles : model.profiles.filter((p) => p.id === filters.profileId);
  const dests = destinations(edges, nodes, port);
  return (
    <>
      <Section title={t("visualizer.isc.panel.howComputed")} answer="up" count={profiles.length}>
        {profiles.map((p, i) => {
          // Liens de correspondance de CE profil, plus tout ce qui n'appartient à aucun profil.
          const pe = edges.filter((e) => !e.profileIds?.length || e.profileIds.includes(p.id));
          const inc = pe.filter((e) => e.to === port);
          const kind = inc.length === 1 ? nodes.get(splitPort(inc[0].from).nodeId)?.kind : undefined;
          const meta = !inc.length ? t("visualizer.isc.panel.notMappedShort") : kind === "source" ? "1:1" : kind ? t(`visualizer.isc.kind.${kind}`) : undefined;
          return (
            <SubFold key={p.id} title={p.name} meta={meta} defaultOpen={i === 0 || profiles.length === 1}>
              {inc.length ? <UpTree nodes={nodes} edges={pe} port={port} onPick={onPick} /> : <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.notMapped")}</p>}
            </SubFold>
          );
        })}
      </Section>
      <Section title={t("visualizer.isc.panel.whereProvisioned")} answer="down" count={dests.length}>
        {dests.length ? <DestTable nodes={nodes} rows={dests} onPick={onPick} /> : <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.notProvisioned")}</p>}
      </Section>
    </>
  );
}

function TargetAnswer({ nodes, edges, port, row, onPick }: { nodes: Map<string, IscModelNode>; edges: IscModelEdge[]; port: string; row: NonNullable<IscModelNode["rows"]>[number]; onPick: (p: string) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Section title={t("visualizer.isc.panel.mechanisms")}>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(row.mechanisms ?? []).map((m) => (
            <span key={m} className="inline-flex items-center gap-1">
              <MechBadge m={m} /> {t(`visualizer.isc.mech.${m}`)}
            </span>
          ))}
          {row.syncDisabled && <span className="text-muted-foreground">{t("visualizer.isc.panel.syncDisabled")}</span>}
        </div>
        {row.usageTypes && row.usageTypes.some((u) => !["CREATE", "UPDATE", "ENABLE", "DISABLE", "DELETE", "CHANGE_PASSWORD", "UNLOCK"].includes(u)) && (
          <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.usageTypes", { list: row.usageTypes.join(", ") })}</p>
        )}
      </Section>
      <Section title={t("visualizer.isc.panel.fedBy")}>
        {edges.some((e) => e.to === port) ? <UpTree nodes={nodes} edges={edges} port={port} onPick={onPick} /> : <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.nothingVisible")}</p>}
        {row.staticValue !== undefined && <p className="text-xs">{t("visualizer.isc.panel.static", { value: row.staticValue })}</p>}
      </Section>
      {row.roundTrip && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
          {t("visualizer.isc.panel.roundTripTarget")} <Chip nodes={nodes} port={row.roundTrip} onPick={onPick} />
        </p>
      )}
    </>
  );
}

function SourceAnswer({ nodes, edges, port, row, onPick }: { nodes: Map<string, IscModelNode>; edges: IscModelEdge[]; port: string; row: NonNullable<IscModelNode["rows"]>[number]; onPick: (p: string) => void }) {
  const { t } = useTranslation();
  const down = [...lineage(edges, port).down];
  const ids = down.filter((p) => nodes.get(splitPort(p).nodeId)?.kind === "identity" && splitPort(p).attr);
  const tgts = down.filter((p) => nodes.get(splitPort(p).nodeId)?.kind === "target");
  return (
    <>
      <Section title={t("visualizer.isc.panel.feedsIdentity")}>
        <div className="flex flex-wrap gap-1">{ids.length ? ids.map((p) => <Chip key={p} nodes={nodes} port={p} onPick={onPick} />) : <span className="text-xs text-muted-foreground">—</span>}</div>
      </Section>
      <Section title={t("visualizer.isc.panel.reachesTargets")}>
        <div className="flex flex-wrap gap-1">{tgts.length ? tgts.map((p) => <Chip key={p} nodes={nodes} port={p} onPick={onPick} />) : <span className="text-xs text-muted-foreground">—</span>}</div>
      </Section>
      {row.unknown && <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs">{t("visualizer.isc.panel.notInSchema")}</p>}
      {row.roundTrip && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
          {t("visualizer.isc.panel.roundTripSource")} <Chip nodes={nodes} port={row.roundTrip} onPick={onPick} />
        </p>
      )}
    </>
  );
}

function LogicAnswer({ node, nodes, edges, onPick }: { node: IscModelNode; nodes: Map<string, IscModelNode>; edges: IscModelEdge[]; onPick: (p: string) => void }) {
  const { t } = useTranslation();
  const l = node.logic!;
  const inputs = edges.filter((e) => e.to === node.id);
  const outputs = edges.filter((e) => e.from === node.id);
  return (
    <>
      <Section title={t("visualizer.isc.panel.what")}>
        <p className="font-mono text-xs text-muted-foreground">
          {node.kind === "rule" ? (l.ruleType ?? "rule") : l.type}
          {node.kind === "transform" && !l.named && ` · ${t("visualizer.isc.panel.inline")}`}
        </p>
        <p className="text-sm">{t(l.explain.key, l.explain.params)}</p>
        {l.nested.length > 0 && <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.nested", { list: l.nested.join(", ") })}</p>}
      </Section>
      <Section title={t("visualizer.isc.panel.inputs")}>
        <div className="flex flex-wrap gap-1">
          {inputs.length ? inputs.map((e) => <Chip key={e.from} nodes={nodes} port={e.from} onPick={onPick} />) : <span className="text-xs text-muted-foreground">{t("visualizer.isc.panel.noInputs")}</span>}
        </div>
      </Section>
      <Section title={t("visualizer.isc.panel.outputs")}>
        <div className="flex flex-wrap gap-1">
          {outputs.map((e) => (
            <span key={e.to} className="inline-flex items-center gap-1">
              <Chip nodes={nodes} port={e.to} onPick={onPick} />
              {(e.mechanisms ?? []).map((m) => (
                <MechBadge key={m} m={m} />
              ))}
            </span>
          ))}
        </div>
      </Section>
      {node.kind === "rule" ? (
        <Section title={t("visualizer.isc.panel.ruleSource")}>
          {l.ruleReturnedValues && l.ruleReturnedValues.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("visualizer.isc.panel.returns", { list: l.ruleReturnedValues.map((v) => JSON.stringify(v)).join(", ") })}</p>
          )}
          {l.ruleSource ? (
            <RuleSourceView source={l.ruleSource} inputs={l.ruleInputs ?? []} dynamic={l.ruleDynamicCalls ?? []} />
          ) : (
            <p className="text-xs text-muted-foreground">{t(`visualizer.isc.rules.noSource.${l.ruleOrigin ?? "notLoaded"}`)}</p>
          )}
        </Section>
      ) : (
        <Section title={t("visualizer.isc.panel.definition")}>
          <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-[11px] leading-relaxed">{JSON.stringify(l.definition, null, 2)}</pre>
        </Section>
      )}
    </>
  );
}

/** Sans sélection : chiffres, questions fréquentes calculées sur CE tenant, contrôles cliquables. */
function Overview({ model, nodes, onPick }: { model: IscIdentityModel; nodes: Map<string, IscModelNode>; onPick: (p: string) => void }) {
  const { t } = useTranslation();
  const questions = useMemo(() => {
    const ids = (nodes.get("identity")?.rows ?? []).map((r) => `identity|${r.name}`);
    const fanOut = (p: string) => destinations(model.edges, nodes, p).length;
    const mostProvisioned = [...ids].sort((a, b) => fanOut(b) - fanOut(a))[0];
    const viaRule = ids.find((p) => model.edges.some((e) => e.to === p && nodes.get(e.from)?.kind === "rule"));
    const viaTransform = ids.find((p) => p !== viaRule && model.edges.some((e) => e.to === p && nodes.get(e.from)?.kind === "transform"));
    const qs: { key: string; port: string; name: string }[] = [];
    if (mostProvisioned && fanOut(mostProvisioned)) qs.push({ key: "where", port: mostProvisioned, name: splitPort(mostProvisioned).attr! });
    if (viaRule) qs.push({ key: "how", port: viaRule, name: splitPort(viaRule).attr! });
    if (viaTransform) qs.push({ key: "how", port: viaTransform, name: splitPort(viaTransform).attr! });
    return qs;
  }, [model, nodes]);
  const s = model.stats;
  return (
    <div>
      <div className="space-y-3 border-b px-3 py-3">
      <p className="text-sm text-muted-foreground">{t("visualizer.isc.panel.intro")}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {(
          [
            ["identityAttributes", s.identityAttributes],
            ["transforms", s.transforms + s.rules],
            ["targets", s.targets],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-md border p-2">
            <div className="text-lg font-semibold tabular-nums">{v}</div>
            <div className="text-[11px] leading-tight text-muted-foreground">{t(`visualizer.isc.panel.stat.${k}`)}</div>
          </div>
        ))}
      </div>
      </div>
      {questions.length > 0 && (
        <Section title={t("visualizer.isc.panel.questions")}>
          <div className="flex flex-col gap-1.5">
            {questions.map((q) => (
              <button key={q.key + q.port} type="button" onClick={() => onPick(q.port)} className="rounded-md border px-2.5 py-1.5 text-left text-sm hover:border-primary">
                {t(`visualizer.isc.panel.q.${q.key}`, { name: q.name })}
              </button>
            ))}
          </div>
        </Section>
      )}
      {model.checks.length > 0 && (
        <Section title={t("visualizer.isc.panel.checksTitle")} count={model.checks.length} warn defaultOpen={false}>
          <ul className="space-y-1">
            {model.checks.slice(0, 40).map((c) => (
              <li key={c.code + c.ports.join()} className="text-xs">
                <button type="button" className="text-left hover:underline" onClick={() => onPick(c.ports[0])}>
                  <span className="text-muted-foreground">{t(`visualizer.isc.model.checks.${c.code}.title`, { count: 1 })} — </span>
                  <span className="font-mono">{t(`visualizer.isc.model.checks.${c.code}.item`, c.detail)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
