import { useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, Info, Loader2, Play } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { isProduction, listComparatorTypes, runInventory, type CompareOptions, type Inventory } from "@/lib/comparator";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { InventoryView } from "./InventoryView";
import { CompareView, type CompareTarget } from "./CompareView";
import { TypesView } from "./TypesView";
import { ValuesView } from "./ValuesView";

/**
 * Comparateur d'environnements : deux environnements d'une même Solution face à face (gauche /
 * droite). Inventaire de tous les types d'objets, comparaison de deux objets quelconques, et
 * alignement (création / mise à jour) là où l'API le permet. Tout se lit en direct.
 */

const OPTIONS_KEY = "identityhub.comparator.options";
function readOptions(): CompareOptions {
  try {
    return { ignoreFormatting: true, ignoreListOrder: false, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}") };
  } catch {
    return { ignoreFormatting: true, ignoreListOrder: false };
  }
}

export function ComparatorPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.comparator") }]);
  const apiError = useApiErrorMessage();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const leftId = params.get("left") ?? "";
  const rightId = params.get("right") ?? "";
  const setPair = (l: string, r: string) => setParams((p) => ({ ...Object.fromEntries(p), left: l, right: r }), { replace: true });

  const { data: envs } = useEnvironnements();
  const active = useMemo(() => (envs ?? []).filter((e) => e.actif), [envs]);
  const left = active.find((e) => e.id === leftId);
  const right = active.find((e) => e.id === rightId);
  const label = (e: (typeof active)[number]) => `${e.client?.nom ?? ""} · ${e.classification} (${e.nomTenant})`;
  // La droite se choisit dans la Solution de la gauche : on ne compare que des environnements de même Solution.
  const rightOptions = active.filter((e) => e.id !== leftId && (!left || e.solutionId === left.solutionId));

  const [options, setOptionsState] = useState<CompareOptions>(readOptions);
  const setOptions = (o: CompareOptions) => {
    setOptionsState(o);
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
    } catch {
      /* sans importance */
    }
  };

  const solutionId = left?.solutionId ?? "";
  const types = useQuery({ queryKey: ["comparator", "types", solutionId], queryFn: () => listComparatorTypes(solutionId), enabled: Boolean(solutionId) });
  const [tab, setTab] = useState("inventory");
  useEffect(() => {
    if (types.data && !types.data.length) setTab("types");
  }, [types.data]);

  const [inventory, setInventory] = useState<{ key: string; data: Inventory } | null>(null);
  const [pairs, setPairs] = useState<Record<string, Record<string, string>>>({});
  const [running, setRunning] = useState(false);
  const pairKey = `${leftId}|${rightId}`;
  const shown = inventory?.key === pairKey ? inventory.data : null;
  useEffect(() => setPairs({}), [pairKey]);

  async function compare(opts: { useCache?: boolean; pairs?: Record<string, Record<string, string>>; options?: CompareOptions } = {}) {
    if (!left || !right) return;
    setRunning(true);
    try {
      const data = await runInventory({ leftId, rightId, options: opts.options ?? options, pairs: opts.pairs ?? pairs, useCache: opts.useCache });
      setInventory({ key: pairKey, data });
      const failed = data.types.filter((x) => x.error).length;
      if (!opts.useCache) (failed ? toast.warning : toast.success)(t(failed ? "comparator.doneWithErrors" : "comparator.done", { count: data.types.length, failed }));
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.failed"));
    } finally {
      setRunning(false);
    }
  }

  const [target, setTarget] = useState<CompareTarget | null>(null);
  const openPair = (x: CompareTarget) => {
    setTarget(x);
    setTab("compare");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:overflow-hidden">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold tracking-tight whitespace-nowrap">{t("comparator.title")}</h1>
        {/* Bouton (et non une infobulle au survol) : l'explication reste lisible au clavier et au toucher. */}
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={t("comparator.about")} />}>
            <Info />
          </PopoverTrigger>
          <PopoverContent className="w-80 text-sm">{t("comparator.description")}</PopoverContent>
        </Popover>
        <div className="flex min-w-80 flex-1 flex-wrap items-center gap-1.5">
          <EnvBox side="left" production={left ? isProduction(left.classification) : false}>
            <SearchableSelect
              className="w-full border-0 shadow-none"
              aria-label={t("comparator.leftEnv")}
              value={leftId}
              onValueChange={(id) => {
                const l = active.find((e) => e.id === id);
                const keepRight = right && l && right.solutionId === l.solutionId && right.id !== id ? rightId : "";
                setPair(id, keepRight);
              }}
              placeholder={t("comparator.pickLeft")}
              options={active.map((e) => ({ value: e.id, label: `${label(e)} — ${e.solution?.nom ?? ""}` }))}
            />
          </EnvBox>
          <Button variant="outline" size="icon-sm" className="rounded-full" disabled={!left || !right} onClick={() => setPair(rightId, leftId)} title={t("comparator.swap")} aria-label={t("comparator.swap")}>
            <ArrowLeftRight />
          </Button>
          <EnvBox side="right" production={right ? isProduction(right.classification) : false}>
            <SearchableSelect
              className="w-full border-0 shadow-none"
              aria-label={t("comparator.rightEnv")}
              value={rightId}
              onValueChange={(id) => setPair(leftId, id)}
              placeholder={left ? t("comparator.pickRight") : t("comparator.pickLeftFirst")}
              options={rightOptions.map((e) => ({ value: e.id, label: label(e) }))}
            />
          </EnvBox>
        </div>
        <Button size="sm" onClick={() => compare()} disabled={!left || !right || running || !types.data?.length}>
          {running ? <Loader2 className="animate-spin" /> : <Play />} {t("comparator.run")}
        </Button>
        {shown && (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {t("comparator.stamp", {
              time: new Date(shown.comparedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              types: shown.types.length,
              calls: shown.calls,
              seconds: (shown.durationMs / 1000).toFixed(1),
            })}
          </span>
        )}
      </div>

      {!left ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("comparator.intro")}</p>
      ) : (
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-h-0 flex-1 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="inventory">{t("comparator.tabs.inventory")}</TabsTrigger>
              <TabsTrigger value="compare">{t("comparator.tabs.compare")}</TabsTrigger>
              <TabsTrigger value="types">{t("comparator.tabs.types")}</TabsTrigger>
              <TabsTrigger value="values">{t("comparator.tabs.values")}</TabsTrigger>
            </TabsList>
            <span className="flex-1" />
            {tab !== "types" && tab !== "values" && (
              <>
                <OptionToggle
                  checked={options.ignoreFormatting}
                  label={t("comparator.options.ignoreFormatting")}
                  hint={t("comparator.options.ignoreFormattingHint")}
                  onChange={(v) => {
                    const o = { ...options, ignoreFormatting: v };
                    setOptions(o);
                    if (shown) void compare({ useCache: true, options: o });
                  }}
                />
                <OptionToggle
                  checked={options.ignoreListOrder}
                  label={t("comparator.options.ignoreListOrder")}
                  hint={t("comparator.options.ignoreListOrderHint")}
                  onChange={(v) => {
                    const o = { ...options, ignoreListOrder: v };
                    setOptions(o);
                    if (shown) void compare({ useCache: true, options: o });
                  }}
                />
              </>
            )}
          </div>
          <TabsContent value="inventory" className="min-h-0">
            <InventoryView
              inventory={shown}
              running={running}
              canRun={Boolean(left && right && types.data?.length)}
              onRun={() => compare()}
              onOpen={openPair}
              onPair={(typeId, l, r) => {
                const next = { ...pairs, [typeId]: { ...(pairs[typeId] ?? {}), [l]: r } };
                setPairs(next);
                void compare({ useCache: true, pairs: next });
              }}
            />
          </TabsContent>
          <TabsContent value="compare" className="min-h-0">
            {left && right ? (
              <CompareView
                leftId={leftId}
                rightId={rightId}
                leftLabel={label(left)}
                rightLabel={label(right)}
                leftProduction={isProduction(left.classification)}
                rightProduction={isProduction(right.classification)}
                types={types.data ?? []}
                options={options}
                target={target}
                onTarget={setTarget}
                onWritten={() => {
                  void qc.invalidateQueries({ queryKey: ["comparator", "snapshots"] });
                  if (shown) void compare({ useCache: true });
                }}
              />
            ) : (
              <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("comparator.pickRight")}</p>
            )}
          </TabsContent>
          <TabsContent value="values" className="min-h-0">
            <ValuesView
              leftId={left && right ? leftId : ""}
              rightId={left && right ? rightId : ""}
              leftLabel={left ? label(left) : ""}
              rightLabel={right ? label(right) : ""}
              // Les valeurs changent la comparaison : l'inventaire affiché ne vaut plus.
              onSaved={() => setInventory(null)}
            />
          </TabsContent>
          <TabsContent value="types" className="min-h-0">
            <TypesView solutionId={solutionId} solutionName={left.solution?.nom ?? ""} types={types.data ?? []} loading={types.isLoading} error={types.error} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function EnvBox({ side, production, children }: { side: "left" | "right"; production: boolean; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex min-w-60 flex-1 items-center gap-1.5 rounded-md border border-l-4 bg-card pl-2", side === "left" ? "border-l-teal-600" : "border-l-indigo-600")}>
      <span aria-hidden className={cn("text-[11px] font-semibold tracking-wider uppercase", side === "left" ? "text-teal-700 dark:text-teal-400" : "text-indigo-700 dark:text-indigo-400")}>
        {t(`comparator.${side}`)}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {production && (
        <span className="mr-1.5 rounded border border-red-500 px-1 text-[11px] font-semibold text-red-700 dark:text-red-400" title={t("comparator.production")}>
          PROD<span className="sr-only"> — {t("comparator.production")}</span>
        </span>
      )}
    </div>
  );
}

function OptionToggle({ checked, label, hint, onChange }: { checked: boolean; label: string; hint: string; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    // L'indice reste en infobulle pour la souris, et est lu par les lecteurs d'écran (aria-describedby).
    <label className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-xs has-focus-visible:ring-2 has-focus-visible:ring-ring" title={hint}>
      <input type="checkbox" className="m-1 size-4 accent-primary outline-none" checked={checked} aria-describedby={id} onChange={(e) => onChange(e.target.checked)} />
      {label}
      <span id={id} className="sr-only">
        {hint}
      </span>
    </label>
  );
}
