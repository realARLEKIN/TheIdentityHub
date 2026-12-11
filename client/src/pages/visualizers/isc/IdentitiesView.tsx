import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, ChevronRight, CircleCheck, CircleSlash, Columns3, Download, EqualNot, Filter, History, Loader2, Lock, Network, Play, RefreshCcw, RefreshCw, Search, SquareFunction } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePreviewIscIdentity, useIscIdentityAnalysis, useIscIdentitySearch, useScanIscProfile } from "@/hooks/useVisualizers";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import type {
  IscAnalysisRow,
  IscDataStatus,
  IscIdentityAnalysis,
  IscIdentityModel,
  IscMechanism,
  IscReason,
  IscTraceNode,
  IscAttributePreview,
  IscPreviewVerdict,
  IscScanCell,
  IscTargetCell,
} from "@/lib/visualizers";
import { cn } from "@/lib/utils";
import { MECH_COLOR } from "./lineage";
import { Fold, SidePanel, SubFold } from "./panels";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DriftExportDialog } from "./DriftExportDialog";
import { SyncDialog } from "./SyncDialog";
import { syncGroups } from "@/lib/iscSync";
import { logOnce, useIscCallLog } from "./iscConsole";
import { readScanMemory, readTargetFilter, writeScanMemory, writeTargetFilter, type TargetFilter } from "./scanMemory";

/**
 * Onglet « Identités » : les valeurs RÉELLES d'identités d'un profil, le long du lignage du
 * modèle — valeur d'origine sur le compte source, valeur de l'identité, valeurs des comptes
 * cibles — avec un statut par valeur. Mode « Scan du profil » : les mêmes comparaisons sur un
 * échantillon d'identités, agrégées en taux par attribut et par cible.
 *
 * Les valeurs viennent du tenant à chaque demande ; ni le serveur ni ce composant ne les gardent.
 */

export type FlowValues = { identityName: string; values: Map<string, { text: string; status?: IscDataStatus }> };

const STATUSES: IscDataStatus[] = ["ok", "bad", "drift", "calc", "none"];
// Icônes SVG (et non des caractères ✓ ≠ ↯ ƒ ∅, lus tels quels par un lecteur d'écran) ; le libellé suit toujours.
const STATUS_ICON: Record<IscDataStatus, React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = { ok: CircleCheck, bad: EqualNot, drift: History, calc: SquareFunction, none: CircleSlash };
function StatusIcon({ status }: { status: IscDataStatus }) {
  const Icon = STATUS_ICON[status];
  return <Icon aria-hidden className="inline size-3.5 shrink-0 align-[-2px]" />;
}
const STATUS_TEXT: Record<IscDataStatus, string> = {
  ok: "text-success",
  bad: "text-destructive",
  drift: "text-warning",
  calc: "text-violet-600 dark:text-violet-400",
  none: "text-muted-foreground",
};
const STATUS_BG: Record<IscDataStatus, string> = {
  ok: "bg-success",
  bad: "bg-destructive",
  drift: "bg-warning",
  calc: "bg-violet-500",
  none: "bg-muted-foreground/40",
};
const STATUS_EDGE: Partial<Record<IscDataStatus, string>> = { bad: "shadow-[inset_3px_0_0_var(--color-destructive)]", drift: "shadow-[inset_3px_0_0_var(--color-warning)]" };

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(formatValue).join(", ");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Les caractères qui changent entre deux valeurs (préfixe et suffixe communs gardés). */
function Diff({ from, to }: { from: unknown; to: unknown }) {
  const a = formatValue(from);
  const b = formatValue(to);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return (
    <span className="font-mono text-xs break-all">
      {a.slice(0, i)}
      <del className="bg-destructive/10 text-destructive">{a.slice(i, a.length - j)}</del>
      <ins className="bg-success/10 text-success no-underline">{b.slice(i, b.length - j)}</ins>
      {a.slice(a.length - j)}
    </span>
  );
}

function StatusBadge({ status }: { status: IscDataStatus }) {
  const { t } = useTranslation();
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", STATUS_TEXT[status])}>
      <StatusIcon status={status} /> {t(`visualizer.isc.data.status.${status}`)}
    </span>
  );
}

function Mech({ m }: { m: IscMechanism }) {
  const { t } = useTranslation();
  return (
    <span className="rounded border px-1 font-mono text-[11px] leading-3.5" style={{ color: MECH_COLOR[m], borderColor: MECH_COLOR[m] }} title={t(`visualizer.isc.mech.${m}`)}>
      <span aria-hidden>{m}</span>
      <span className="sr-only">{t(`visualizer.isc.mech.${m}`)}</span>
    </span>
  );
}

function Value({ v, noAccount }: { v: unknown; noAccount?: boolean }) {
  const { t } = useTranslation();
  const s = formatValue(v);
  if (noAccount) return <span className="text-xs text-muted-foreground italic">{t("visualizer.isc.data.noAccount")}</span>;
  if (!s) return <span className="text-xs text-muted-foreground italic">{t("visualizer.isc.data.empty")}</span>;
  return <span className="font-mono text-xs break-all">{s}</span>;
}

/** Chaîne de recalcul d'un transform : chaque étape, imbriquée, avec la valeur produite ou la raison de l'échec. */
function TraceTree({ nodes }: { nodes: IscTraceNode[] }) {
  const { t } = useTranslation();
  const reason = useReason();
  return (
    <ul className="space-y-1 border-l pl-2.5">
      {nodes.map((n, i) => (
        <li key={i} className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
            <span className="rounded bg-muted px-1.5 font-mono text-[11px]">{n.type === "value" ? t("visualizer.isc.data.trace.constant") : n.type}</span>
            {n.label && <span className="font-mono text-[11px] text-muted-foreground">{n.label}</span>}
            <span aria-hidden className="text-muted-foreground">→</span>
            {n.error ? <span className="text-warning">{reason(n.error)}</span> : <Value v={n.value} />}
          </div>
          {n.children && n.children.length > 0 && <TraceTree nodes={n.children} />}
        </li>
      ))}
    </ul>
  );
}

function useReason() {
  const { t } = useTranslation();
  return (r?: IscReason) => (r ? t(`visualizer.isc.data.reason.${r.code}`, { ...r.params, defaultValue: r.code }) : "");
}

export function IdentitiesView({
  environmentId,
  model,
  onShowOnFlow,
}: {
  environmentId: string;
  model: IscIdentityModel;
  onShowOnFlow: (v: FlowValues) => void;
}) {
  const { t } = useTranslation();
  const [mode, setModeState] = useState<"one" | "scan">(() => readScanMemory(environmentId).mode ?? "one");
  const setMode = (m: "one" | "scan") => {
    setModeState(m);
    writeScanMemory(environmentId, { mode: m });
  };
  const remembered = readScanMemory(environmentId);
  const [profileId, setProfileId] = useState(() => (remembered.profileId && model.profiles.some((p) => p.id === remembered.profileId) ? remembered.profileId : (model.profiles[0]?.id ?? "")));
  const [selectedId, setSelectedId] = useState<string | null>(remembered.selectedId ?? null);
  useEffect(() => writeScanMemory(environmentId, { profileId, selectedId }), [environmentId, profileId, selectedId]);
  useEffect(() => {
    if (!model.profiles.some((p) => p.id === profileId)) setProfileId(model.profiles[0]?.id ?? "");
  }, [model, profileId]);

  const profileOptions = model.profiles.map((p) => ({ value: p.id, label: p.name }));
  if (!model.profiles.length) return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("visualizer.isc.data.noProfile")}</p>;

  return (
    // Remplit la hauteur : seules la liste, la grille et la chaîne de valeurs défilent.
    <div className="flex h-full min-h-[480px] flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground" title={t("visualizer.isc.data.privacy")}>
          <Lock className="size-3.5 shrink-0" /> <span className="truncate">{t("visualizer.isc.data.privacy")}</span>
        </p>
        <ToggleGroup size="sm" value={mode} onValueChange={setMode} aria-label={t("visualizer.isc.data.mode")}>
          {(["one", "scan"] as const).map((m) => (
            <ToggleGroupItem key={m} value={m}>
              {t(`visualizer.isc.data.modes.${m}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="min-h-0 flex-1">
      {mode === "one" ? (
        <OneIdentity
          environmentId={environmentId}
          model={model}
          profileId={profileId}
          setProfileId={setProfileId}
          profileOptions={profileOptions}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          onShowOnFlow={onShowOnFlow}
        />
      ) : (
        <ProfileScanView
          environmentId={environmentId}
          profileId={profileId}
          setProfileId={setProfileId}
          profileOptions={profileOptions}
          onOpen={(id) => {
            setSelectedId(id);
            setMode("one");
          }}
        />
      )}
      </div>
    </div>
  );
}

function OneIdentity({
  environmentId,
  model,
  profileId,
  setProfileId,
  profileOptions,
  selectedId,
  setSelectedId,
  onShowOnFlow,
}: {
  environmentId: string;
  model: IscIdentityModel;
  profileId: string;
  setProfileId: (id: string) => void;
  profileOptions: { value: string; label: string }[];
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  onShowOnFlow: (v: FlowValues) => void;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState(1);
  useEffect(() => {
    const h = setTimeout(() => {
      setQ(text.trim());
      setPages(1);
    }, 350);
    return () => clearTimeout(h);
  }, [text]);
  useEffect(() => setPages(1), [profileId]);

  const limit = Math.min(25 * pages, 250);
  const search = useIscIdentitySearch(profileId ? { environmentId, profileId, q, offset: 0, limit } : null);
  const all = search.data?.items ?? [];
  // « À revoir » par défaut : seulement les identités en écart (quand le compteur est connu).
  const [review, setReview] = useState(true);
  const [lifecycle, setLifecycle] = useState("");
  const counted = all.some((it) => it.issues !== null);
  const lifecycles = [...new Set(all.map((it) => it.lifecycleState).filter(Boolean))] as string[];
  const items = all.filter((it) => (!review || !counted || (it.issues ?? 0) > 0) && (!lifecycle || it.lifecycleState === lifecycle));
  const analysis = useIscIdentityAnalysis(environmentId, selectedId, profileId);
  // Console (issue #3) : appels de la recherche et de l'analyse, une fois par réponse.
  const { logCalls, logFailure } = useIscCallLog(environmentId);
  const apiErr = useApiErrorMessage();
  useEffect(() => {
    if (search.data) logOnce(`search:${environmentId}:${profileId}:${q}`, search.dataUpdatedAt, () => logCalls(t("visualizer.isc.console.search", { q: q || "*" }), search.data!.trace));
  }, [search.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (search.error) logOnce(`search-err:${environmentId}:${q}`, search.errorUpdatedAt, () => logFailure(t("visualizer.isc.console.search", { q: q || "*" }), apiErr(search.error, "visualizer.isc.data.errors.searchFailed")));
  }, [search.errorUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (analysis.data) logOnce(`analysis:${environmentId}:${selectedId}`, analysis.dataUpdatedAt, () => logCalls(t("visualizer.isc.console.analysis", { name: analysis.data!.identity.name }), analysis.data!.trace));
  }, [analysis.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (analysis.error) logOnce(`analysis-err:${environmentId}:${selectedId}`, analysis.errorUpdatedAt, () => logFailure(t("visualizer.isc.console.analysisOf"), apiErr(analysis.error, "visualizer.isc.data.errors.analysisFailed")));
  }, [analysis.errorUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const [row, setRow] = useState<string | null>(null);
  useEffect(() => setRow(null), [selectedId]);
  // « Vérifier avec ISC » : résultat gardé pour l'identité affichée, effacé au changement d'identité.
  const preview = usePreviewIscIdentity();
  const { reset: resetPreview } = preview;
  useEffect(() => resetPreview(), [selectedId, resetPreview]);
  const verify = () => {
    const name = analysis.data?.identity.name ?? "";
    preview.mutate(
      { environmentId, identityId: selectedId!, profileId: profileId || undefined },
      {
        onSuccess: (d) => logCalls(t("visualizer.isc.console.preview", { name }), d.trace),
        onError: (err) => logFailure(t("visualizer.isc.console.preview", { name }), apiErr(err, "visualizer.isc.data.preview.failed")),
      }
    );
  };
  const previews = preview.data && preview.variables?.identityId === selectedId ? preview.data.attributes : null;
  const current = analysis.data?.rows.find((r) => r.attr === row) ?? analysis.data?.rows.find((r) => r.identity.status === "bad" || r.targets.some((x) => x.status === "bad" || x.status === "drift")) ?? analysis.data?.rows[0];
  const authoritative = model.profiles.find((p) => p.id === profileId)?.authoritativeSourceId ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 shrink-0 flex-col rounded-lg border bg-card max-lg:max-h-[50svh] lg:w-[250px]" aria-label={t("visualizer.isc.data.finder")}>
        <div className="space-y-1.5 border-b p-2">
          <SearchableSelect aria-label={t("visualizer.isc.data.profile")} className="w-full" value={profileId} onValueChange={setProfileId} options={profileOptions} placeholder={t("visualizer.isc.data.profile")} />
          <div className="relative">
            <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input id="isc-data-q" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("visualizer.isc.data.searchPlaceholder")} className="h-8 pl-7 text-sm" />
          </div>
          <div className="flex items-center gap-1.5">
            <ToggleGroup size="sm" value={String(review)} onValueChange={(v) => setReview(v === "true")} aria-label={t("visualizer.isc.data.show")}>
              {([false, true] as const).map((v) => (
                <ToggleGroupItem
                  key={String(v)}
                  value={String(v)}
                  disabled={v && !counted && !search.isLoading}
                  title={v && !counted ? t("visualizer.isc.data.reviewNeedsModel") : undefined}
                >
                  {t(v ? "visualizer.isc.data.toReview" : "visualizer.isc.data.all")}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <select
              id="isc-data-lifecycle"
              aria-label={t("visualizer.isc.data.lifecycle")}
              value={lifecycle}
              onChange={(e) => setLifecycle(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded-md border bg-background px-1 text-xs"
            >
              <option value="">{t("visualizer.isc.data.anyLifecycle")}</option>
              {lifecycles.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>
        {search.error ? (
          <p className="p-3 text-xs text-destructive">{apiError(search.error, "visualizer.isc.data.errors.searchFailed")}</p>
        ) : (
          <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto p-1.5">
            {search.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-11 w-full" />)}
            {items.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  aria-current={it.id === selectedId}
                  onClick={() => setSelectedId(it.id)}
                  className={cn("grid w-full gap-px rounded-md px-2 py-1.5 text-left hover:bg-muted", it.id === selectedId && "bg-primary/10 hover:bg-primary/10")}
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-medium">
                    <span className="truncate">{it.name}</span>
                    {it.issues !== null && (
                      <span
                        className={cn("rounded-full px-1.5 text-[11px] font-semibold", it.issues ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success")}
                        title={t("visualizer.isc.data.issuesTitle")}
                      >
                        {it.issues || "✓"}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{[it.email, it.employeeNumber, it.lifecycleState].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
            {!search.isLoading && !items.length && (
              <li className="p-2 text-xs text-muted-foreground">{all.length ? t("visualizer.isc.data.noneToReview") : t("visualizer.isc.data.noResult")}</li>
            )}
          </ul>
        )}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t px-2 py-1.5 text-xs text-muted-foreground">
          <span className="truncate">
            {search.isFetching
              ? t("visualizer.isc.data.searching")
              : review && counted
                ? t("visualizer.isc.data.reviewCount", { count: items.length, loaded: all.length })
                : t("visualizer.isc.data.resultCount", { count: items.length, more: search.data?.hasMore ? "+" : "" })}
          </span>
          {search.data?.hasMore && limit < 250 && (
            <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => setPages((p) => p + 1)} disabled={search.isFetching}>
              {t("visualizer.isc.data.loadMore")}
            </Button>
          )}
        </div>
      </section>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card max-lg:min-h-[60svh]" aria-label={t("visualizer.isc.data.identity")}>
        {!selectedId ? (
          <p className="p-6 text-sm text-muted-foreground">{t("visualizer.isc.data.pickIdentity")}</p>
        ) : analysis.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : analysis.error ? (
          <p className="p-4 text-sm text-destructive">{apiError(analysis.error, "visualizer.isc.data.errors.analysisFailed")}</p>
        ) : analysis.data ? (
          <IdentityPanel
            environmentId={environmentId}
            profileId={profileId}
            a={analysis.data}
            authoritative={authoritative}
            refreshing={analysis.isFetching}
            onReload={() => analysis.refetch()}
            selectedRow={current?.attr ?? null}
            onRow={setRow}
            onShowOnFlow={() => onShowOnFlow(toFlowValues(analysis.data!))}
            verify={{ run: verify, pending: preview.isPending, error: preview.error ? apiErr(preview.error, "visualizer.isc.data.preview.failed") : null, results: previews }}
          />
        ) : null}
      </section>

      <SidePanel
        id="identity-chain"
        width={320}
        expandable={false}
        title={analysis.data && current ? `${current.displayName ?? current.attr} · ${analysis.data.identity.name}` : t("visualizer.isc.data.chain")}
        railLabel={t("visualizer.isc.data.chain")}
      >
        {analysis.data && current ? <ValueChain row={current} preview={previews?.find((p) => p.attr === current.attr)} /> : <p className="p-4 text-sm text-muted-foreground">{t("visualizer.isc.data.chainHint")}</p>}
      </SidePanel>
    </div>
  );
}

function toFlowValues(a: IscIdentityAnalysis): FlowValues {
  const values: FlowValues["values"] = new Map();
  for (const r of a.rows) {
    if (r.origin?.port) values.set(r.origin.port, { text: formatValue(r.origin.value) });
    values.set(r.identity.port, { text: formatValue(r.identity.value), status: r.identity.status });
    for (const tc of r.targets) values.set(tc.port, { text: formatValue(tc.value), status: tc.status });
  }
  return { identityName: a.identity.name, values };
}

function IdentityPanel({
  environmentId,
  profileId,
  a,
  authoritative,
  refreshing,
  onReload,
  selectedRow,
  onRow,
  onShowOnFlow,
  verify,
}: {
  environmentId: string;
  profileId: string;
  a: IscIdentityAnalysis;
  authoritative: string | null;
  refreshing: boolean;
  onReload: () => void;
  selectedRow: string | null;
  onRow: (attr: string) => void;
  onShowOnFlow: () => void;
  verify: { run: () => void; pending: boolean; error: string | null; results: IscAttributePreview[] | null };
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<IscDataStatus | null>(null);
  const [tab, setTab] = useState<"lineage" | "raw">("lineage");
  const [exporting, setExporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [attrQ, setAttrQ] = useState("");
  const [hiddenCols, setHiddenCols] = useState<string[]>([]);
  const [grouped, setGrouped] = useState(true);
  // Groupes repliés : « tout concorde » par défaut, pour ne montrer d'abord que ce qui est à revoir.
  const [closed, setClosed] = useState<Set<RowGroup>>(() => new Set<RowGroup>(["ok"]));
  const id = a.identity;

  // Colonnes cibles : une par source cible rencontrée, dans l'ordre d'apparition.
  const targetCols = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of a.rows) for (const x of r.targets) if (!m.has(x.sourceId)) m.set(x.sourceId, x.sourceName);
    return [...m.entries()];
  }, [a]);
  const cols = targetCols.filter(([sid]) => !hiddenCols.includes(sid));
  const q = attrQ.trim().toLowerCase();
  const rows = a.rows.filter(
    (r) => (!filter || r.identity.status === filter || r.targets.some((x) => x.status === filter)) && (!q || r.attr.toLowerCase().includes(q) || (r.displayName ?? "").toLowerCase().includes(q))
  );
  const groups = grouped
    ? ROW_GROUPS.map((g) => ({ g, rows: rows.filter((r) => rowGroup(r) === g) })).filter((x) => x.rows.length)
    : [{ g: null, rows }];
  const lineRow = (r: IscAnalysisRow) => <LineageRow key={r.attr} r={r} cols={cols.map(([sid]) => sid)} selected={r.attr === selectedRow} onSelect={() => onRow(r.attr)} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-1.5 border-b px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h2 className="text-sm font-semibold">{id.name}</h2>
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {id.profileName && <span>{t("visualizer.isc.data.meta.profile", { value: id.profileName })}</span>}
              {id.lifecycleState && <span>{t("visualizer.isc.data.meta.lifecycle", { value: id.lifecycleState })}</span>}
              {id.employeeNumber && <span>{t("visualizer.isc.data.meta.employee", { value: id.employeeNumber })}</span>}
              {id.modified && <span>{t("visualizer.isc.data.meta.modified", { value: new Date(id.modified).toLocaleString() })}</span>}
              <span className="font-mono" title={id.id}>
                {t("visualizer.isc.data.accountsCount", { count: a.accounts.length })}
              </span>
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" className="h-7" onClick={onShowOnFlow}>
              <Network /> {t("visualizer.isc.data.showOnFlow")}
            </Button>
            <Button variant="outline" size="sm" className="h-7" onClick={() => setExporting(true)}>
              <Download /> {t("visualizer.isc.data.export.button")}
            </Button>
            {exporting && (
              <DriftExportDialog
                open
                onOpenChange={setExporting}
                environmentId={environmentId}
                target={{ kind: "identity", identityId: id.id, identityName: id.name, profileId: profileId || undefined, profileName: id.profileName ?? "" }}
                sources={null}
                sourceNames={null}
                includeIdentity
              />
            )}
            <Button variant="outline" size="sm" className="h-7" onClick={verify.run} disabled={verify.pending} title={t("visualizer.isc.data.preview.hint")}>
              {verify.pending ? <Loader2 className="animate-spin" /> : <BadgeCheck />} {t("visualizer.isc.data.preview.button")}
            </Button>
            <Button variant="outline" size="sm" className="h-7" onClick={() => setSyncing(true)} title={t("visualizer.isc.sync.oneHint")}>
              <RefreshCcw /> {t("visualizer.isc.sync.button")}
            </Button>
            {syncing && <SyncDialog open onOpenChange={setSyncing} environmentId={environmentId} identities={[{ id: id.id, name: id.name }]} />}
            <Button variant="outline" size="icon-sm" onClick={onReload} disabled={refreshing} title={t("visualizer.isc.data.reload")} aria-label={t("visualizer.isc.data.reload")}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {a.accounts.map((acc) => (
            <span key={acc.id} className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-px text-[11px]">
              <span className={cn("size-2 rounded-sm", acc.sourceId === authoritative ? "bg-teal-600" : "bg-green-600")} />
              {acc.sourceName}
              {acc.sourceId === authoritative && <span className="text-muted-foreground">· {t("visualizer.isc.flow.authoritative")}</span>}
              {acc.disabled && <span className="text-muted-foreground">· {t("visualizer.isc.data.disabled")}</span>}
            </span>
          ))}
          {!a.accounts.length && <span className="text-xs text-muted-foreground">{t("visualizer.isc.data.noAccounts")}</span>}
        </div>
        {verify.error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs text-destructive">{verify.error}</p>}
        {verify.results && <PreviewSummary results={verify.results} />}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-1.5">
        <div className="relative">
          <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input id="isc-data-attr" value={attrQ} onChange={(e) => setAttrQ(e.target.value)} placeholder={t("visualizer.isc.data.filterAttributes")} className="h-7 w-40 pl-7 text-xs" />
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("visualizer.isc.data.filter")}>
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={filter === s}
              onClick={() => setFilter(filter === s ? null : s)}
              className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px]", STATUS_TEXT[s], filter === s && "border-current bg-current/10")}
            >
              <span className={cn("size-2 rounded-full", STATUS_BG[s])} />
              <b className="tabular-nums">{a.counts[s]}</b>
              {t(`visualizer.isc.data.status.${s}`)}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <Popover>
          <PopoverTrigger render={<Button variant="outline" size="sm" className="h-7" />}>
            <Columns3 /> {t("visualizer.isc.data.columns")}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 space-y-2 text-sm">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{t("visualizer.isc.data.targetColumns")}</p>
            {targetCols.map(([sid, name]) => (
              <label key={sid} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={!hiddenCols.includes(sid)}
                  onChange={(e) => setHiddenCols((h) => (e.target.checked ? h.filter((x) => x !== sid) : [...h, sid]))}
                />
                <span className="truncate">{name}</span>
              </label>
            ))}
            <p className="border-t pt-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{t("visualizer.isc.data.rowsTitle")}</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="accent-primary" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
              {t("visualizer.isc.data.groupByStatus")}
            </label>
          </PopoverContent>
        </Popover>
        <span className="inline-flex overflow-hidden rounded-md border" role="tablist">
          {(["lineage", "raw"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn("px-2 py-0.5 text-xs whitespace-nowrap", tab === k ? "bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-muted")}
            >
              {t(`visualizer.isc.data.tabs.${k}`)}
            </button>
          ))}
        </span>
      </div>

      {tab === "lineage" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-muted text-[11px] tracking-wide text-muted-foreground uppercase">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.attribute")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.origin")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.identity")}</th>
                {cols.map(([sid, name]) => (
                  <th key={sid} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(({ g, rows: gr }) =>
                g === null ? (
                  gr.map(lineRow)
                ) : (
                  <GroupRows
                    key={g}
                    label={t(`visualizer.isc.data.groups.${g}`)}
                    count={gr.length}
                    span={3 + cols.length}
                    open={!closed.has(g)}
                    onToggle={() =>
                      setClosed((c) => {
                        const n = new Set(c);
                        if (n.has(g)) n.delete(g);
                        else n.add(g);
                        return n;
                      })
                    }
                  >
                    {gr.map(lineRow)}
                  </GroupRows>
                )
              )}
              {!rows.length && (
                <tr>
                  <td colSpan={3 + cols.length} className="px-3 py-4 text-muted-foreground">
                    {t("visualizer.isc.data.noRowForFilter")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <RawAccounts a={a} />
        </div>
      )}
    </div>
  );
}

type RowGroup = "issues" | "calc" | "none" | "ok";
const ROW_GROUPS: RowGroup[] = ["issues", "calc", "none", "ok"];
/** Groupe d'une ligne : son statut le plus grave, de l'identité ou d'une cible. */
function rowGroup(r: IscAnalysisRow): RowGroup {
  const st = [r.identity.status, ...r.targets.map((x) => x.status)];
  if (st.some((s) => s === "bad" || s === "drift")) return "issues";
  if (st.includes("calc")) return "calc";
  if (st.includes("none")) return "none";
  return "ok";
}

function GroupRows({ label, count, span, open, onToggle, children }: { label: string; count: number; span: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <>
      <tr className="cursor-pointer bg-muted/50 hover:bg-muted" onClick={onToggle}>
        <td colSpan={span} className="px-3 py-1 text-xs font-semibold">
          {/* Bouton : la ligne seule n'était pas atteignable au clavier, et aria-expanded n'a de sens que sur lui. */}
          <button
            type="button"
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="inline-flex min-h-6 items-center gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight aria-hidden className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-90")} />
            {label} <span className="font-normal text-muted-foreground">· {count}</span>
          </button>
        </td>
      </tr>
      {open && children}
    </>
  );
}

function LineageRow({ r, cols, selected, onSelect }: { r: IscAnalysisRow; cols: string[]; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation();
  const originBad = r.identity.status === "bad";
  return (
    <tr onClick={onSelect} className={cn("cursor-pointer border-b align-top hover:bg-muted/40", selected && "bg-primary/5 hover:bg-primary/5")}>
      <td className="px-3 py-2">
        {/* Bouton : ouvrir la chaîne de valeurs au clavier (la ligne cliquable seule était réservée à la souris). */}
        <button
          type="button"
          aria-pressed={selected}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          className="rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="block font-medium">{r.displayName ?? r.attr}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">{r.attr}</span>
        </button>
      </td>
      <td className={cn("px-3 py-2", originBad && STATUS_EDGE.bad)}>
        {r.origin ? (
          <div className="grid min-w-36 gap-px">
            <span className="font-mono text-[11px] text-muted-foreground">
              {r.origin.sourceName}.{r.origin.attribute}
            </span>
            <Value v={r.origin.value} />
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
        {r.transform && (
          <div className="font-mono text-[11px] text-violet-600 dark:text-violet-400">
            → {r.transform.name ?? t(`visualizer.isc.data.inline`)} ({r.transform.type})
          </div>
        )}
      </td>
      <td className="px-3 py-2">
        <div className="grid min-w-36 gap-px">
          <Value v={r.identity.value} />
          <StatusBadge status={r.identity.status} />
        </div>
      </td>
      {cols.map((sid) => {
        const cells = r.targets.filter((x) => x.sourceId === sid);
        if (!cells.length)
          return (
            <td key={sid} className="px-3 py-2 text-muted-foreground">
              —
            </td>
          );
        const worst = (["bad", "drift"] as const).find((s) => cells.some((c) => c.status === s));
        return (
          <td key={sid} className={cn("space-y-1.5 px-3 py-2", worst && STATUS_EDGE[worst])}>
            {cells.map((c) => (
              <TargetValue key={c.port} c={c} />
            ))}
          </td>
        );
      })}
    </tr>
  );
}

function TargetValue({ c }: { c: IscTargetCell }) {
  return (
    <div className="grid min-w-36 gap-px">
      <span className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
        {c.attribute}
        {c.mechanisms.map((m) => (
          <Mech key={m} m={m} />
        ))}
      </span>
      <Value v={c.value} noAccount={c.reason?.code === "noAccount"} />
      <StatusBadge status={c.status} />
    </div>
  );
}

function RawAccounts({ a }: { a: IscIdentityAnalysis }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  return (
    <div className="space-y-2 p-3">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" className="accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} />
        {t("visualizer.isc.data.rawAll")}
      </label>
      <div className="space-y-2">
        {a.accounts.map((acc, i) => {
          const used = new Set(acc.used);
          const entries = Object.entries(acc.attributes)
            .filter(([k]) => all || used.has(k))
            .sort(([x], [y]) => Number(used.has(y)) - Number(used.has(x)) || x.localeCompare(y));
          return (
            <SubFold
              key={acc.id}
              defaultOpen={i === 0}
              title={
                <span>
                  {acc.sourceName} <span className="font-mono font-normal text-muted-foreground">· {acc.name}</span>
                </span>
              }
              meta={t("visualizer.isc.data.rawCountUsed", { count: Object.keys(acc.attributes).length, used: acc.used.length })}
            >
              <dl className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-2.5 gap-y-0.5 sm:grid-cols-[minmax(0,0.5fr)_minmax(0,1fr)_minmax(0,0.5fr)_minmax(0,1fr)]">
                {entries.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className={cn("font-mono text-[11px] break-all", used.has(k) ? "text-foreground" : "text-muted-foreground")}>
                      {k}
                      {used.has(k) && <span className="text-primary"> ●</span>}
                    </dt>
                    <dd className={cn("font-mono text-xs break-all", !used.has(k) && "text-muted-foreground")}>{formatValue(v) || <span className="italic">{t("visualizer.isc.data.empty")}</span>}</dd>
                  </div>
                ))}
              </dl>
            </SubFold>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">{t("visualizer.isc.data.rawLegend")}</p>
    </div>
  );
}

const VERDICT_TEXT: Record<IscPreviewVerdict, string> = {
  agree: "text-success",
  disagree: "text-destructive",
  iscOnly: "text-foreground",
  iscError: "text-destructive",
  notPreviewable: "text-muted-foreground",
  missing: "text-muted-foreground",
};

/** Bilan de la vérification par ISC : accords, désaccords, valeurs qu'ISC seul sait calculer. */
function PreviewSummary({ results }: { results: IscAttributePreview[] }) {
  const { t } = useTranslation();
  const count = (v: IscPreviewVerdict) => results.filter((r) => r.verdict === v).length;
  const stale = results.filter((r) => r.identityMatches === false).length;
  return (
    <p className="flex flex-wrap gap-x-3 text-xs">
      <b>{t("visualizer.isc.data.preview.title")}</b>
      <span className="text-success">{t("visualizer.isc.data.preview.count.agree", { count: count("agree") })}</span>
      {count("disagree") > 0 && <span className="text-destructive">{t("visualizer.isc.data.preview.count.disagree", { count: count("disagree") })}</span>}
      {count("iscOnly") > 0 && <span>{t("visualizer.isc.data.preview.count.iscOnly", { count: count("iscOnly") })}</span>}
      {count("iscError") > 0 && <span className="text-destructive">{t("visualizer.isc.data.preview.count.iscError", { count: count("iscError") })}</span>}
      {stale > 0 && <span className="text-warning">{t("visualizer.isc.data.preview.count.stale", { count: stale })}</span>}
    </p>
  );
}

function ValueChain({ row, preview }: { row: IscAnalysisRow; preview?: IscAttributePreview }) {
  const { t } = useTranslation();
  const reason = useReason();
  const step = (kind: string, label: React.ReactNode, right: React.ReactNode, value: React.ReactNode) => (
    <div className={cn("relative grid gap-0.5 rounded-md border border-l-[3px] px-2.5 py-2", kind)}>
      <span className="flex justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="min-w-0 truncate">{label}</span>
        {right}
      </span>
      {value}
    </div>
  );
  const issues = [
    ...(row.identity.reason ? [{ st: row.identity.status, title: t("visualizer.isc.data.identityVsOrigin"), why: reason(row.identity.reason), from: row.identity.expected, to: row.identity.value, diff: row.identity.status === "bad" }] : []),
    ...row.targets
      .filter((x) => x.reason)
      .map((x) => ({ st: x.status, title: `${x.sourceName}.${x.attribute}`, why: reason(x.reason), from: x.value, to: x.expected, diff: x.status === "bad" || x.status === "drift" })),
  ];
  return (
    <div>
      <div className="space-y-2.5 p-3 pb-1">
        {row.origin && step("border-l-teal-600", `${row.origin.sourceName} · ${row.origin.attribute}`, <span>{t("visualizer.isc.data.sourceAccount")}</span>, <Value v={row.origin.value} />)}
        {row.transform &&
          step(
            "border-l-violet-600",
            row.transform.name ?? t("visualizer.isc.data.inline"),
            <span>{row.transform.type}</span>,
            row.identity.expected !== undefined ? <Value v={row.identity.expected} /> : <span className="text-xs text-muted-foreground italic">{t("visualizer.isc.data.notEvaluated")}</span>
          )}
        {step("border-l-blue-600", `${t("visualizer.isc.data.col.identity")} · ${row.attr}`, <StatusBadge status={row.identity.status} />, <Value v={row.identity.value} />)}
        {preview &&
          step(
            "border-l-primary",
            t("visualizer.isc.data.preview.title"),
            <span className={cn("font-medium", VERDICT_TEXT[preview.verdict])}>{t(`visualizer.isc.data.preview.verdict.${preview.verdict}`)}</span>,
            <div className="space-y-1">
              {preview.iscValue !== undefined && <Value v={preview.iscValue} />}
              <p className="text-xs text-muted-foreground">
                {t(`visualizer.isc.data.preview.why.${preview.verdict}`, { errors: (preview.errors ?? []).join(" · ") })}
                {preview.identityMatches !== undefined && <> {t(preview.identityMatches ? "visualizer.isc.data.preview.identityMatches" : "visualizer.isc.data.preview.identityDiffers")}</>}
              </p>
            </div>
          )}
      </div>
      {(row.identity.trace?.length || row.targets.some((x) => x.trace?.length)) && (
        <Fold title={t("visualizer.isc.data.trace.title")} defaultOpen={row.identity.status === "calc" || row.identity.status === "bad"}>
          <p className="text-xs text-muted-foreground">{t("visualizer.isc.data.trace.hint")}</p>
          {row.identity.trace && row.identity.trace.length > 0 && <TraceTree nodes={row.identity.trace} />}
          {row.targets
            .filter((x) => x.trace?.length)
            .map((x) => (
              <SubFold key={x.port} title={`${x.sourceName} · ${x.attribute}`} defaultOpen={x.status !== "ok"}>
                <TraceTree nodes={x.trace!} />
              </SubFold>
            ))}
        </Fold>
      )}
      {row.targets.length > 0 && (
      <Fold title={t("visualizer.isc.data.targets")} count={row.targets.length}>
        {row.targets.map((x) => (
          <div key={x.port}>
            {step(
              "border-l-green-600",
              <span className="inline-flex items-center gap-1">
                {x.sourceName} · {x.attribute} {x.mechanisms.map((m) => <Mech key={m} m={m} />)}
              </span>,
              <StatusBadge status={x.status} />,
              <Value v={x.value} noAccount={x.reason?.code === "noAccount"} />
            )}
          </div>
        ))}
      </Fold>
      )}
      <Fold title={t("visualizer.isc.data.why")} count={issues.length || undefined} warn={issues.length > 0}>
        {issues.length ? (
          issues.map((x, i) => (
            <div key={i} className="rounded-md bg-muted/60 px-2.5 py-2 text-xs">
              <b className={STATUS_TEXT[x.st]}>
                <StatusIcon status={x.st} /> {x.title}
              </b>
              <p className="mt-0.5">{x.why}</p>
              {x.diff && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("visualizer.isc.data.diffLabel")} <Diff from={x.from} to={x.to} />
                </p>
              )}
            </div>
          ))
        ) : (
          <div className="rounded-md bg-muted/60 px-2.5 py-2 text-xs">
            <b className={STATUS_TEXT.ok}>✓ {t("visualizer.isc.data.consistent")}</b>
            <p className="mt-0.5">{t("visualizer.isc.data.consistentHint")}</p>
          </div>
        )}
      </Fold>
    </div>
  );
}

const SAMPLES = [200, 500, 1000, 5000];

function ProfileScanView({
  environmentId,
  profileId,
  setProfileId,
  profileOptions,
  onOpen,
}: {
  environmentId: string;
  profileId: string;
  setProfileId: (id: string) => void;
  profileOptions: { value: string; label: string }[];
  onOpen: (identityId: string) => void;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const scan = useScanIscProfile();
  // Dernier balayage gardé en mémoire (par environnement) : un détour par un autre menu ne l'efface plus.
  const mem = readScanMemory(environmentId);
  const [sample, setSample] = useState(mem.sample ?? 200);
  const [result, setResult] = useState(mem.result ?? null);
  const [cellKey, setCellKey] = useState(mem.cell ?? null);
  const [onlyIssues, setOnlyIssues] = useState(mem.onlyIssues ?? false);
  useEffect(() => writeScanMemory(environmentId, { sample, result, cell: cellKey, onlyIssues }), [environmentId, sample, result, cellKey, onlyIssues]);
  const shown = result?.profileId === profileId ? result.scan : null;

  // Filtre « sources cibles » (issue #2) : colonnes affichées, et contenu de l'export.
  const [targetFilter, setTargetFilterState] = useState(() => readTargetFilter(environmentId));
  const setTargetFilter = (f: TargetFilter) => {
    setTargetFilterState(f);
    writeTargetFilter(environmentId, f);
  };
  const sourcesInScan = useMemo(() => {
    const m = new Map<string, { id: string; name: string; issues: number }>();
    for (const r of shown?.rows ?? [])
      for (const c of r.cells)
        if (c.sourceId) {
          if (!m.has(c.sourceId)) m.set(c.sourceId, { id: c.sourceId, name: c.sourceName ?? c.sourceId, issues: 0 });
          m.get(c.sourceId)!.issues += c.counts.bad + c.counts.drift;
        }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [shown]);
  const identityIssues = (shown?.rows ?? []).reduce((n, r) => n + r.cells.filter((c) => !c.sourceId).reduce((k, c) => k + c.counts.bad + c.counts.drift, 0), 0);
  const visibleCell = (c: IscScanCell) => (c.sourceId ? !targetFilter.hiddenSources.includes(c.sourceId) : !targetFilter.hideIdentity);
  const shownSources = sourcesInScan.filter((x) => !targetFilter.hiddenSources.includes(x.id));
  const filtered = targetFilter.hideIdentity || shownSources.length < sourcesInScan.length;
  const rowsWithCells = (shown?.rows ?? []).map((r) => ({ ...r, cells: r.cells.filter(visibleCell) })).filter((r) => r.cells.length);
  const scanRows = onlyIssues ? rowsWithCells.filter((r) => r.cells.some((c) => c.counts.bad + c.counts.drift > 0)) : rowsWithCells;
  const hiddenRows = (shown?.rows.length ?? 0) - scanRows.length;
  const cell = cellKey ? (shown?.rows.flatMap((r) => r.cells).find((c) => c.attr === cellKey.attr && c.column === cellKey.column) ?? null) : null;

  const [exporting, setExporting] = useState<null | "scan" | "cell">(null);
  // Synchronisation : attributs pré-cochés (tous ceux en écart, ou celui de la cellule ouverte).
  const [syncAttrs, setSyncAttrs] = useState<string[] | null>(null);
  const toSync = useMemo(() => syncGroups(shown?.rows ?? [], visibleCell), [shown, targetFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const profileName = profileOptions.find((o) => o.value === profileId)?.label ?? profileId;

  const { logCalls, logFailure } = useIscCallLog(environmentId);
  async function run() {
    setCellKey(null);
    const what = t("visualizer.isc.console.scan", { profile: profileName, count: sample });
    try {
      const r = await scan.mutateAsync({ environmentId, profileId, sample });
      setResult({ profileId, scan: r, at: Date.now() });
      logCalls(what, r.trace, t("visualizer.isc.console.scanDone", { profile: profileName, identities: r.scanned, accounts: r.accounts, seconds: (r.durationMs / 1000).toFixed(1) }));
    } catch (err) {
      logFailure(what, apiError(err, "visualizer.isc.data.errors.scanFailed"));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-2">
          <SearchableSelect aria-label={t("a11y.identityProfile")} className="w-56" value={profileId} onValueChange={setProfileId} options={profileOptions} />
          <select
            id="isc-scan-sample"
            aria-label={t("visualizer.isc.data.scan.sample")}
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={sample}
            onChange={(e) => setSample(Number(e.target.value))}
          >
            {SAMPLES.map((n) => (
              <option key={n} value={n}>
                {t("visualizer.isc.data.scan.first", { count: n })}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={run} disabled={scan.isPending || !profileId}>
            {scan.isPending ? <Loader2 className="animate-spin" /> : <Play />} {t("visualizer.isc.data.scan.run")}
          </Button>
          {shown && (
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" className="accent-primary" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />
              {t("visualizer.isc.data.scan.onlyIssues")}
            </label>
          )}
          {shown && (
            <Popover>
              <PopoverTrigger
                render={
                  <Button variant="outline" size="sm" className={cn("h-8 rounded-full", filtered && "border-primary bg-primary/10 text-primary")} />
                }
              >
                <Filter aria-hidden />
                {t("visualizer.isc.data.scan.targets", { shown: shownSources.length + (targetFilter.hideIdentity ? 0 : 1), total: sourcesInScan.length + 1 })}
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 p-2">
                <div className="flex items-center justify-between px-1.5 pb-1.5 text-xs text-muted-foreground">
                  <span>{t("visualizer.isc.data.scan.targetsTitle")}</span>
                  <span className="flex items-center gap-1.5">
                    <Button type="button" variant="link" size="inline" disabled={!filtered} onClick={() => setTargetFilter({ hiddenSources: [], hideIdentity: false })}>
                      {t("visualizer.isc.data.scan.targetsAll")}
                    </Button>
                    <span aria-hidden>·</span>
                    <Button
                      type="button"
                      variant="link"
                      size="inline"
                      disabled={targetFilter.hideIdentity && shownSources.length === 0}
                      onClick={() => setTargetFilter({ hiddenSources: sourcesInScan.map((x) => x.id), hideIdentity: true })}
                    >
                      {t("visualizer.isc.filters.none")}
                    </Button>
                  </span>
                </div>
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted">
                  <input type="checkbox" className="size-4 accent-primary" checked={!targetFilter.hideIdentity} onChange={(e) => setTargetFilter({ ...targetFilter, hideIdentity: !e.target.checked })} />
                  <span className="flex-1">{t("visualizer.isc.data.identityVsOrigin")}</span>
                  <IssueCount n={identityIssues} />
                </label>
                <div className="my-1 h-px bg-border" />
                {sourcesInScan.map((x) => (
                  <label key={x.id} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={!targetFilter.hiddenSources.includes(x.id)}
                      onChange={(e) => setTargetFilter({ ...targetFilter, hiddenSources: e.target.checked ? targetFilter.hiddenSources.filter((h) => h !== x.id) : [...targetFilter.hiddenSources, x.id] })}
                    />
                    <span className="min-w-0 flex-1 truncate">{x.name}</span>
                    <IssueCount n={x.issues} />
                  </label>
                ))}
                <p className="px-1.5 pt-1.5 text-xs text-muted-foreground">{t("visualizer.isc.data.scan.targetsHint")}</p>
              </PopoverContent>
            </Popover>
          )}
          <span className="flex-1" />
          {shown && result && (
            <span className="text-xs text-muted-foreground">
              {t("visualizer.isc.data.scan.stamp", { identities: shown.scanned, accounts: shown.accounts, seconds: (shown.durationMs / 1000).toFixed(1) })} ·{" "}
              {t("visualizer.isc.data.scan.at", { time: new Date(result.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
            </span>
          )}
          {shown && (
            <Button variant="outline" size="sm" onClick={() => setSyncAttrs(toSync.map((g) => g.attr))} disabled={!toSync.length} title={t("visualizer.isc.sync.scanHint")}>
              <RefreshCcw /> {t("visualizer.isc.sync.button")}
            </Button>
          )}
          {shown && (
            <Button variant="outline" size="sm" onClick={() => setExporting("scan")}>
              <Download /> {t("visualizer.isc.data.export.button")}
            </Button>
          )}
        </div>
        {scan.error && <p role="alert" className="p-3 text-sm text-destructive">{apiError(scan.error, "visualizer.isc.data.errors.scanFailed")}</p>}
        {!shown ? (
          <p className="p-6 text-sm text-muted-foreground">{scan.isPending ? t("visualizer.isc.data.scan.running") : t("visualizer.isc.data.scan.hint")}</p>
        ) : (
          <div className="min-h-0 flex-1 divide-y overflow-auto" aria-busy={scan.isPending || undefined}>
            {scanRows.map((r) => (
              <div key={r.attr} className="grid gap-2 px-3 py-2.5 md:grid-cols-[180px_minmax(0,1fr)]">
                <div>
                  <div className="text-sm font-medium">{r.displayName ?? r.attr}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{r.attr}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.cells.map((c) => (
                    <ScanCellView key={c.column} c={c} active={cell?.column === c.column && cell.attr === c.attr} onClick={() => setCellKey({ attr: c.attr, column: c.column })} />
                  ))}
                </div>
              </div>
            ))}
            {hiddenRows > 0 && <p className="px-3 py-2 text-xs text-muted-foreground">{t("visualizer.isc.data.scan.hiddenRows", { count: hiddenRows })}</p>}
          </div>
        )}
        <p className="flex shrink-0 items-center gap-1.5 border-t px-3 py-1.5 text-xs text-muted-foreground">
          <Lock aria-hidden className="size-3.5" /> {t("visualizer.isc.data.scan.privacy")}
        </p>
      </section>

      <SidePanel
        id="scan-cell"
        width={300}
        expandable={false}
        title={cell ? `${cell.attr} · ${cell.column === "identity" ? t("visualizer.isc.data.identityVsOrigin") : cell.label}` : t("visualizer.isc.data.scan.cellTitle")}
        railLabel={t("visualizer.isc.data.scan.cellTitle")}
      >
        {!cell ? (
          <p className="p-3 text-sm text-muted-foreground">{t("visualizer.isc.data.scan.cellHint")}</p>
        ) : (
          <>
            {cell.issues.length ? (
              <ul className="p-1.5">
                {cell.issues.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                      <span className="truncate">{x.name}</span>
                      <StatusBadge status={x.status} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">{t("visualizer.isc.data.scan.noIssue")}</p>
            )}
            <div className="border-t p-2">
              {cell.sourceId && cell.issues.length > 0 && (
                <Button variant="outline" size="sm" className="mb-1.5 w-full" onClick={() => setSyncAttrs([cell.attr])}>
                  <RefreshCcw /> {t("visualizer.isc.sync.cellButton")}
                </Button>
              )}
              <Button variant="outline" size="sm" className="w-full" onClick={() => setExporting("cell")}>
                <Download /> {t("visualizer.isc.data.export.cellButton")}
              </Button>
            </div>
          </>
        )}
      </SidePanel>

      {syncAttrs && <SyncDialog open onOpenChange={(o) => !o && setSyncAttrs(null)} environmentId={environmentId} groups={toSync} initialAttrs={syncAttrs} />}
      {exporting && (
        <DriftExportDialog
          open
          onOpenChange={(o) => !o && setExporting(null)}
          environmentId={environmentId}
          target={{
            kind: "scan",
            profileId,
            profileName,
            sample,
            cell: exporting === "cell" && cell ? { attr: cell.attr, column: cell.column, label: cell.column === "identity" ? t("visualizer.isc.data.identityVsOrigin") : cell.label } : null,
          }}
          sources={targetFilter.hiddenSources.length ? shownSources.map((x) => x.id) : null}
          sourceNames={targetFilter.hiddenSources.length ? shownSources.map((x) => x.name) : null}
          includeIdentity={!targetFilter.hideIdentity}
        />
      )}
    </div>
  );
}

function IssueCount({ n }: { n: number }) {
  const { t } = useTranslation();
  return <span className={cn("shrink-0 text-xs", n ? "text-warning" : "text-muted-foreground")}>{n ? t("visualizer.isc.data.scan.issuesShort", { count: n }) : t("visualizer.isc.data.scan.noIssueShort")}</span>;
}

function ScanCellView({ c, active, onClick }: { c: IscScanCell; active: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  const total = STATUSES.reduce((n, s) => n + c.counts[s], 0) || 1;
  const issues = c.counts.bad + c.counts.drift;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn("grid w-52 gap-1 rounded-md border px-2.5 py-1.5 text-left hover:bg-muted/60", active && "border-primary bg-primary/5")}
      title={STATUSES.map((s) => `${t(`visualizer.isc.data.status.${s}`)}: ${c.counts[s]}`).join("\n")}
    >
      <span className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
        <span className="truncate">{c.column === "identity" ? t("visualizer.isc.data.identityVsOrigin") : c.label}</span>
        {c.mechanisms.map((m) => (
          <Mech key={m} m={m} />
        ))}
      </span>
      <span className="flex h-1.5 overflow-hidden rounded-full bg-muted">
        {STATUSES.map((s) => (
          <span key={s} className={STATUS_BG[s]} style={{ width: `${(c.counts[s] / total) * 100}%` }} />
        ))}
      </span>
      <span className={cn("text-xs tabular-nums", issues ? (c.counts.bad ? STATUS_TEXT.bad : STATUS_TEXT.drift) : c.counts.ok ? STATUS_TEXT.ok : "text-muted-foreground")}>
        {issues ? t("visualizer.isc.data.scan.issues", { count: issues, total }) : c.counts.ok ? t("visualizer.isc.data.scan.allMatch") : t("visualizer.isc.data.scan.notCompared")}
      </span>
    </button>
  );
}
