import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Lock, Network, Play, RefreshCw, Search } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useIscIdentityAnalysis, useIscIdentitySearch, useScanIscProfile } from "@/hooks/useVisualizers";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import type {
  IscAnalysisRow,
  IscDataStatus,
  IscIdentityAnalysis,
  IscIdentityModel,
  IscMechanism,
  IscProfileScan,
  IscReason,
  IscScanCell,
  IscTargetCell,
} from "@/lib/visualizers";
import { cn } from "@/lib/utils";
import { MECH_COLOR } from "./lineage";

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
const STATUS_ICON: Record<IscDataStatus, string> = { ok: "✓", bad: "≠", drift: "↯", calc: "ƒ", none: "∅" };
const STATUS_TEXT: Record<IscDataStatus, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  bad: "text-red-600 dark:text-red-400",
  drift: "text-amber-600 dark:text-amber-400",
  calc: "text-violet-600 dark:text-violet-400",
  none: "text-muted-foreground",
};
const STATUS_BG: Record<IscDataStatus, string> = {
  ok: "bg-emerald-500",
  bad: "bg-red-500",
  drift: "bg-amber-500",
  calc: "bg-violet-500",
  none: "bg-muted-foreground/40",
};
const STATUS_EDGE: Partial<Record<IscDataStatus, string>> = { bad: "shadow-[inset_3px_0_0_var(--color-red-500)]", drift: "shadow-[inset_3px_0_0_var(--color-amber-500)]" };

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
      <del className="bg-red-500/10 text-red-600 dark:text-red-400">{a.slice(i, a.length - j)}</del>
      <ins className="bg-emerald-500/10 text-emerald-700 no-underline dark:text-emerald-400">{b.slice(i, b.length - j)}</ins>
      {a.slice(a.length - j)}
    </span>
  );
}

function StatusBadge({ status }: { status: IscDataStatus }) {
  const { t } = useTranslation();
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", STATUS_TEXT[status])}>
      {STATUS_ICON[status]} {t(`visualizer.isc.data.status.${status}`)}
    </span>
  );
}

function Mech({ m }: { m: IscMechanism }) {
  const { t } = useTranslation();
  return (
    <span className="rounded border px-1 font-mono text-[10px] leading-3.5" style={{ color: MECH_COLOR[m], borderColor: MECH_COLOR[m] }} title={t(`visualizer.isc.mech.${m}`)}>
      {m}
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

function useReason() {
  const { t } = useTranslation();
  return (r?: IscReason) => (r ? t(`visualizer.isc.data.reason.${r.code}`, { ...r.params, defaultValue: r.code }) : "");
}

export function IdentitiesView({
  environnementId,
  model,
  onShowOnFlow,
}: {
  environnementId: string;
  model: IscIdentityModel;
  onShowOnFlow: (v: FlowValues) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"one" | "scan">("one");
  const [profileId, setProfileId] = useState(model.profiles[0]?.id ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    if (!model.profiles.some((p) => p.id === profileId)) setProfileId(model.profiles[0]?.id ?? "");
  }, [model, profileId]);

  const profileOptions = model.profiles.map((p) => ({ value: p.id, label: p.name }));
  if (!model.profiles.length) return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("visualizer.isc.data.noProfile")}</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" /> {t("visualizer.isc.data.privacy")}
        </p>
        <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={t("visualizer.isc.data.mode")}>
          {(["one", "scan"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn("px-3 py-1 text-sm", mode === m ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted")}
            >
              {t(`visualizer.isc.data.modes.${m}`)}
            </button>
          ))}
        </div>
      </div>

      {mode === "one" ? (
        <OneIdentity
          environnementId={environnementId}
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
          environnementId={environnementId}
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
  );
}

function OneIdentity({
  environnementId,
  model,
  profileId,
  setProfileId,
  profileOptions,
  selectedId,
  setSelectedId,
  onShowOnFlow,
}: {
  environnementId: string;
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
  const search = useIscIdentitySearch(profileId ? { environnementId, profileId, q, offset: 0, limit } : null);
  const items = search.data?.items ?? [];
  const analysis = useIscIdentityAnalysis(environnementId, selectedId, profileId);
  const [row, setRow] = useState<string | null>(null);
  useEffect(() => setRow(null), [selectedId]);
  const current = analysis.data?.rows.find((r) => r.attr === row) ?? analysis.data?.rows.find((r) => r.identity.status === "bad" || r.targets.some((x) => x.status === "bad" || x.status === "drift")) ?? analysis.data?.rows[0];
  const authoritative = model.profiles.find((p) => p.id === profileId)?.authoritativeSourceId ?? null;

  return (
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[250px_minmax(0,1fr)] min-[1760px]:grid-cols-[260px_minmax(0,1fr)_340px]">
      <section className="rounded-lg border bg-card" aria-label={t("visualizer.isc.data.finder")}>
        <div className="space-y-2 border-b p-2.5">
          <SearchableSelect className="w-full" value={profileId} onValueChange={setProfileId} options={profileOptions} placeholder={t("visualizer.isc.data.profile")} />
          <div className="relative">
            <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input id="isc-data-q" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("visualizer.isc.data.searchPlaceholder")} className="h-8 pl-7 text-sm" />
          </div>
          <p className="text-xs text-muted-foreground">
            {search.isFetching ? t("visualizer.isc.data.searching") : t("visualizer.isc.data.resultCount", { count: items.length, more: search.data?.hasMore ? "+" : "" })}
          </p>
        </div>
        {search.error ? (
          <p className="p-3 text-xs text-destructive">{apiError(search.error, "visualizer.isc.data.errors.searchFailed")}</p>
        ) : (
          <ul className="max-h-[60svh] space-y-0.5 overflow-auto p-1.5">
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
                        className={cn("rounded-full px-1.5 text-[11px] font-semibold", it.issues ? "bg-red-500/15 text-red-600 dark:text-red-400" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400")}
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
            {!search.isLoading && !items.length && <li className="p-2 text-xs text-muted-foreground">{t("visualizer.isc.data.noResult")}</li>}
          </ul>
        )}
        {search.data?.hasMore && limit < 250 && (
          <div className="border-t p-2">
            <Button variant="outline" size="sm" onClick={() => setPages((p) => p + 1)} disabled={search.isFetching}>
              {t("visualizer.isc.data.loadMore")}
            </Button>
          </div>
        )}
      </section>

      <section className="min-w-0 rounded-lg border bg-card" aria-label={t("visualizer.isc.data.identity")}>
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
            a={analysis.data}
            authoritative={authoritative}
            refreshing={analysis.isFetching}
            onReload={() => analysis.refetch()}
            selectedRow={current?.attr ?? null}
            onRow={setRow}
            onShowOnFlow={() => onShowOnFlow(toFlowValues(analysis.data!))}
          />
        ) : null}
      </section>

      <aside className="min-w-0 rounded-lg border bg-card lg:col-span-2 min-[1760px]:col-span-1" aria-label={t("visualizer.isc.data.chain")}>
        {analysis.data && current ? <ValueChain row={current} name={analysis.data.identity.name} /> : <p className="p-4 text-sm text-muted-foreground">{t("visualizer.isc.data.chainHint")}</p>}
      </aside>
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
  a,
  authoritative,
  refreshing,
  onReload,
  selectedRow,
  onRow,
  onShowOnFlow,
}: {
  a: IscIdentityAnalysis;
  authoritative: string | null;
  refreshing: boolean;
  onReload: () => void;
  selectedRow: string | null;
  onRow: (attr: string) => void;
  onShowOnFlow: () => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<IscDataStatus | null>(null);
  const [tab, setTab] = useState<"lineage" | "raw">("lineage");
  const id = a.identity;

  // Colonnes cibles : une par source cible rencontrée, dans l'ordre d'apparition.
  const targetCols = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of a.rows) for (const x of r.targets) if (!m.has(x.sourceId)) m.set(x.sourceId, x.sourceName);
    return [...m.entries()];
  }, [a]);
  const rows = a.rows.filter((r) => !filter || r.identity.status === filter || r.targets.some((x) => x.status === filter));

  return (
    <div>
      <div className="space-y-2.5 border-b p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{id.name}</h2>
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {id.profileName && <span>{t("visualizer.isc.data.meta.profile", { value: id.profileName })}</span>}
              {id.lifecycleState && <span>{t("visualizer.isc.data.meta.lifecycle", { value: id.lifecycleState })}</span>}
              {id.employeeNumber && <span>{t("visualizer.isc.data.meta.employee", { value: id.employeeNumber })}</span>}
              {id.modified && <span>{t("visualizer.isc.data.meta.modified", { value: new Date(id.modified).toLocaleString() })}</span>}
              <span className="font-mono">{id.id}</span>
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={onShowOnFlow}>
              <Network /> {t("visualizer.isc.data.showOnFlow")}
            </Button>
            <Button variant="outline" size="sm" onClick={onReload} disabled={refreshing}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("visualizer.isc.data.reload")}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {a.accounts.map((acc) => (
            <span key={acc.id} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs">
              <span className={cn("size-2 rounded-sm", acc.sourceId === authoritative ? "bg-teal-600" : "bg-green-600")} />
              {acc.sourceName}
              {acc.sourceId === authoritative && <span className="text-muted-foreground">· {t("visualizer.isc.flow.authoritative")}</span>}
              {acc.disabled && <span className="text-muted-foreground">· {t("visualizer.isc.data.disabled")}</span>}
            </span>
          ))}
          {!a.accounts.length && <span className="text-xs text-muted-foreground">{t("visualizer.isc.data.noAccounts")}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("visualizer.isc.data.filter")}>
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={filter === s}
              onClick={() => setFilter(filter === s ? null : s)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", STATUS_TEXT[s], filter === s && "border-current bg-current/10")}
            >
              <span className={cn("size-2 rounded-full", STATUS_BG[s])} />
              <b className="tabular-nums">{a.counts[s]}</b>
              {t(`visualizer.isc.data.status.${s}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-4 border-b px-3" role="tablist">
        {(["lineage", "raw"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("border-b-2 py-2 text-sm", tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground")}
          >
            {t(`visualizer.isc.data.tabs.${k}`)}
          </button>
        ))}
      </div>

      {tab === "lineage" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[11px] tracking-wide text-muted-foreground uppercase">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.attribute")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.origin")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("visualizer.isc.data.col.identity")}</th>
                {targetCols.map(([sid, name]) => (
                  <th key={sid} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <LineageRow key={r.attr} r={r} cols={targetCols.map(([sid]) => sid)} selected={r.attr === selectedRow} onSelect={() => onRow(r.attr)} />
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={3 + targetCols.length} className="px-3 py-4 text-muted-foreground">
                    {t("visualizer.isc.data.noRowForFilter")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <RawAccounts a={a} />
      )}
    </div>
  );
}

function LineageRow({ r, cols, selected, onSelect }: { r: IscAnalysisRow; cols: string[]; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation();
  const originBad = r.identity.status === "bad";
  return (
    <tr onClick={onSelect} className={cn("cursor-pointer border-b align-top hover:bg-muted/40", selected && "bg-primary/5 hover:bg-primary/5")}>
      <td className="px-3 py-2">
        <div className="font-medium">{r.displayName ?? r.attr}</div>
        <div className="font-mono text-[11px] text-muted-foreground">{r.attr}</div>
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5">
        {a.accounts.map((acc) => {
          const used = new Set(acc.used);
          const entries = Object.entries(acc.attributes)
            .filter(([k]) => all || used.has(k))
            .sort(([x], [y]) => Number(used.has(y)) - Number(used.has(x)) || x.localeCompare(y));
          return (
            <div key={acc.id} className="overflow-hidden rounded-md border">
              <h3 className="flex justify-between gap-2 bg-muted/50 px-2.5 py-1.5 text-xs font-semibold">
                <span className="truncate">{acc.sourceName}</span>
                <span className="font-normal text-muted-foreground">{t("visualizer.isc.data.rawCount", { count: Object.keys(acc.attributes).length })}</span>
              </h3>
              <p className="truncate px-2.5 pt-1 font-mono text-[11px] text-muted-foreground">{acc.name}</p>
              <dl className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-2.5 gap-y-0.5 px-2.5 pt-1 pb-2">
                {entries.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className={cn("font-mono text-[11px] break-all", used.has(k) ? "text-foreground" : "text-muted-foreground")}>
                      {k}
                      {used.has(k) && <span className="text-primary"> ●</span>}
                    </dt>
                    <dd className={cn("font-mono text-[11.5px] break-all", !used.has(k) && "text-muted-foreground")}>{formatValue(v) || <span className="italic">{t("visualizer.isc.data.empty")}</span>}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">{t("visualizer.isc.data.rawLegend")}</p>
    </div>
  );
}

function ValueChain({ row, name }: { row: IscAnalysisRow; name: string }) {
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
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <h2 className="truncate text-sm font-semibold">
          {row.displayName ?? row.attr} · {name}
        </h2>
      </header>
      <div className="space-y-2.5 p-3">
        {row.origin && step("border-l-teal-600", `${row.origin.sourceName} · ${row.origin.attribute}`, <span>{t("visualizer.isc.data.sourceAccount")}</span>, <Value v={row.origin.value} />)}
        {row.transform &&
          step(
            "border-l-violet-600",
            row.transform.name ?? t("visualizer.isc.data.inline"),
            <span>{row.transform.type}</span>,
            row.identity.expected !== undefined ? <Value v={row.identity.expected} /> : <span className="text-xs text-muted-foreground italic">{t("visualizer.isc.data.notEvaluated")}</span>
          )}
        {step("border-l-blue-600", `${t("visualizer.isc.data.col.identity")} · ${row.attr}`, <StatusBadge status={row.identity.status} />, <Value v={row.identity.value} />)}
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
        {issues.length ? (
          issues.map((x, i) => (
            <div key={i} className="rounded-md bg-muted/60 px-2.5 py-2 text-[12.5px]">
              <b className={STATUS_TEXT[x.st]}>
                {STATUS_ICON[x.st]} {x.title}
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
          <div className="rounded-md bg-muted/60 px-2.5 py-2 text-[12.5px]">
            <b className={STATUS_TEXT.ok}>✓ {t("visualizer.isc.data.consistent")}</b>
            <p className="mt-0.5">{t("visualizer.isc.data.consistentHint")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const SAMPLES = [200, 500, 1000, 5000];

function ProfileScanView({
  environnementId,
  profileId,
  setProfileId,
  profileOptions,
  onOpen,
}: {
  environnementId: string;
  profileId: string;
  setProfileId: (id: string) => void;
  profileOptions: { value: string; label: string }[];
  onOpen: (identityId: string) => void;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const scan = useScanIscProfile();
  const [sample, setSample] = useState(200);
  const [result, setResult] = useState<{ profileId: string; scan: IscProfileScan } | null>(null);
  const [cell, setCell] = useState<IscScanCell | null>(null);
  const shown = result?.profileId === profileId ? result.scan : null;

  async function run() {
    setCell(null);
    try {
      setResult({ profileId, scan: await scan.mutateAsync({ environnementId, profileId, sample }) });
    } catch {
      /* affiché ci-dessous */
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section className="min-w-0 rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <SearchableSelect className="w-56" value={profileId} onValueChange={setProfileId} options={profileOptions} />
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
            <span className="text-xs text-muted-foreground">
              {t("visualizer.isc.data.scan.stamp", { identities: shown.scanned, accounts: shown.accounts, seconds: (shown.durationMs / 1000).toFixed(1) })}
            </span>
          )}
        </div>
        {scan.error && <p className="p-3 text-sm text-destructive">{apiError(scan.error, "visualizer.isc.data.errors.scanFailed")}</p>}
        {!shown ? (
          <p className="p-6 text-sm text-muted-foreground">{scan.isPending ? t("visualizer.isc.data.scan.running") : t("visualizer.isc.data.scan.hint")}</p>
        ) : (
          <div className="divide-y">
            {shown.rows.map((r) => (
              <div key={r.attr} className="grid gap-2 px-3 py-2.5 md:grid-cols-[180px_minmax(0,1fr)]">
                <div>
                  <div className="text-sm font-medium">{r.displayName ?? r.attr}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{r.attr}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.cells.map((c) => (
                    <ScanCellView key={c.column} c={c} active={cell?.column === c.column && cell.attr === c.attr} onClick={() => setCell(c)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
          <Lock className="size-3.5" /> {t("visualizer.isc.data.scan.privacy")}
        </p>
      </section>

      <aside className="rounded-lg border bg-card">
        <header className="border-b px-3 py-2.5 text-sm font-semibold">{cell ? `${cell.attr} · ${cell.column === "identity" ? t("visualizer.isc.data.identityVsOrigin") : cell.label}` : t("visualizer.isc.data.scan.cellTitle")}</header>
        {!cell ? (
          <p className="p-3 text-sm text-muted-foreground">{t("visualizer.isc.data.scan.cellHint")}</p>
        ) : cell.issues.length ? (
          <ul className="max-h-[60svh] overflow-auto p-1.5">
            {cell.issues.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => onOpen(x.id)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                  <span className="truncate">{x.name}</span>
                  <StatusBadge status={x.status} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-3 text-sm text-muted-foreground">{t("visualizer.isc.data.scan.noIssue")}</p>
        )}
      </aside>
    </div>
  );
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
