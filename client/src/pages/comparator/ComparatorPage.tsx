import { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, GitCompareArrows, Info, Loader2, Play } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useActiveClient } from "@/hooks/useActiveClient";
import { suggestPairs } from "@/lib/activeClient";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { ApiError } from "@/lib/api";
import { isProduction, listComparatorTypes, applyInventoryEvent, runInventory, streamInventory, type CompareOptions, type Inventory, type InventoryEvent } from "@/lib/comparator";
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

/**
 * Dernière comparaison, gardée EN MÉMOIRE le temps de la session de l'application : quitter le
 * comparateur pour un autre menu puis y revenir la retrouve telle quelle (paire, onglet, inventaire,
 * appariements, objet ouvert). Rien n'est écrit dans le navigateur : fermer ou recharger
 * l'application l'efface.
 */
type Session = {
  left: string;
  right: string;
  tab: string;
  inventory: { key: string; data: Inventory } | null;
  pairs: Record<string, Record<string, string>>;
  target: CompareTarget | null;
  /** Comparaison en cours : elle se poursuit si l'on quitte l'écran, et s'y retrouve au retour. */
  running: boolean;
};
const session: Session = { left: "", right: "", tab: "inventory", inventory: null, pairs: {}, target: null, running: false };
// Écrans montés qui affichent l'inventaire : prévenus à chaque type arrivé, même après un aller-retour.
const abonnes = new Set<() => void>();
const publier = () => abonnes.forEach((f) => f());

/** Inventaire dont un type vient d'être relu : ce type remplacé, l'heure = la lecture la plus ancienne. */
function mergeType(base: Inventory, fresh: Inventory): Inventory {
  const byId = new Map(fresh.types.map((x) => [x.typeId, x]));
  const types = base.types.map((x) => byId.get(x.typeId) ?? x);
  const times = types.map((x) => (x.readAt ? Date.parse(x.readAt) : Date.parse(base.comparedAt)));
  return { ...base, types, calls: base.calls + fresh.calls, comparedAt: new Date(Math.min(...times)).toISOString() };
}

export function ComparatorPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.comparator") }]);
  const apiError = useApiErrorMessage();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  // Retour depuis un autre menu (URL sans paire) : la paire de la dernière comparaison revient.
  const leftId = params.get("left") ?? (params.has("right") ? "" : session.left);
  const rightId = params.get("right") ?? (params.has("left") ? "" : session.right);
  useEffect(() => {
    session.left = leftId;
    session.right = rightId;
    if (leftId && !params.get("left")) setParams((p) => ({ ...Object.fromEntries(p), left: leftId, right: rightId }), { replace: true });
  }, [leftId, rightId]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPair = (l: string, r: string) => setParams((p) => ({ ...Object.fromEntries(p), left: l, right: r }), { replace: true });

  const { data: envs } = useEnvironnements();
  const active = useMemo(() => (envs ?? []).filter((e) => e.active), [envs]);
  const left = active.find((e) => e.id === leftId);
  const right = active.find((e) => e.id === rightId);
  const label = (e: (typeof active)[number]) => `${e.client?.name ?? ""} · ${e.classification} (${e.tenantName})`;

  /*
   * Client actif : les listes s'en tiennent à ses environnements. « Autre client… » ouvre tous
   * les clients (comparaison entre clients, rare). Une paire déjà hors du client (lien, retour
   * de session) les ouvre d'office.
   */
  const { clientId, client } = useActiveClient();
  const [autresClients, setAutresClients] = useState(false);
  const duClient = useMemo(() => active.filter((e) => e.clientId === clientId), [active, clientId]);
  const horsClient = [left, right].some((e) => e && e.clientId !== clientId);
  const tousLesClients = !clientId || autresClients || horsClient;
  const proposables = tousLesClients ? active : duClient;
  // Changement de client actif : la paire d'un autre client est oubliée.
  const clientPrecedent = useRef(clientId);
  useEffect(() => {
    if (clientPrecedent.current === clientId) return;
    clientPrecedent.current = clientId;
    setAutresClients(false);
    if (clientId && [left, right].some((e) => e && e.clientId !== clientId)) setPair("", "");
  }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Production toujours à droite (cible), le reste par ordre alphabétique : « DEV ↔ PROD ».
  const paires = useMemo(() => {
    if (!clientId) return [];
    const rang = (e: (typeof duClient)[number]) => Number(isProduction(e.classification));
    return suggestPairs([...duClient].sort((a, b) => rang(a) - rang(b) || a.classification.localeCompare(b.classification)));
  }, [clientId, duClient]);
  const AUTRE = "__other__";
  const autreOption = clientId && !tousLesClients ? [{ value: AUTRE, label: t("comparator.otherClient") }] : [];

  // La droite se choisit dans la Solution de la gauche : on ne compare que des environnements de même Solution.
  const rightOptions = proposables.filter((e) => e.id !== leftId && (!left || e.solutionId === left.solutionId));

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
  const [tab, setTabState] = useState(session.tab);
  const setTab = (v: string) => {
    session.tab = v;
    setTabState(v);
  };
  useEffect(() => {
    if (types.data && !types.data.length) setTab("types");
  }, [types.data]);

  const [, rafraichir] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    abonnes.add(rafraichir);
    return () => {
      abonnes.delete(rafraichir);
    };
  }, []);
  const inventory = session.inventory;
  const setInventory = (v: Session["inventory"]) => {
    session.inventory = v;
    publier();
  };
  const [pairs, setPairsState] = useState(session.pairs);
  const setPairs = (v: Session["pairs"]) => {
    session.pairs = v;
    setPairsState(v);
  };
  const running = session.running;
  const setRunning = (v: boolean) => {
    session.running = v;
    publier();
  };
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const pairKey = `${leftId}|${rightId}`;
  const shown = inventory?.key === pairKey ? inventory.data : null;
  // Autre paire : les appariements faits à la main ne valent plus (on garde ceux de la paire montrée).
  useEffect(() => {
    if (session.inventory?.key !== pairKey) setPairs({});
  }, [pairKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function compare(opts: { useCache?: boolean; pairs?: Record<string, Record<string, string>>; options?: CompareOptions } = {}) {
    if (!left || !right || session.running) return;
    const key = pairKey;
    setRunning(true);
    try {
      // Chaque type remplace son annonce dès qu'il est prêt : on travaille sur les premiers sans attendre les autres.
      const fin: { echec?: Extract<InventoryEvent, { type: "error" }>; fini?: boolean } = {};
      await streamInventory({ leftId, rightId, options: opts.options ?? options, pairs: opts.pairs ?? pairs, useCache: opts.useCache }, (evt) => {
        if (evt.type === "error") fin.echec = evt;
        if (evt.type === "done") fin.fini = true;
        const data = applyInventoryEvent(session.inventory?.key === key ? session.inventory.data : null, evt);
        if (data) setInventory({ key, data });
      });
      if (fin.echec) throw new ApiError(500, fin.echec.error, { i18n: fin.echec.i18n });
      // Flux coupé sans fin annoncée (réseau, serveur arrêté) : les types encore en attente ne viendront pas.
      if (!fin.fini) throw new Error("stream ended early");
      const data = session.inventory?.key === key ? session.inventory.data : null;
      if (!data) return;
      const failed = data.types.filter((x) => x.error).length;
      if (!opts.useCache) (failed ? toast.warning : toast.success)(t(failed ? "comparator.doneWithErrors" : "comparator.done", { count: data.types.length, failed }));
    } catch (err) {
      // Les types restés en attente ne viendront plus : on le dit sur chacun plutôt que de laisser tourner.
      const cur = session.inventory?.key === key ? session.inventory.data : null;
      if (cur?.types.some((x) => x.pending))
        setInventory({ key, data: { ...cur, types: cur.types.map((x) => (x.pending ? { ...x, pending: false, error: { message: "", i18n: { key: "comparator.errors.interrupted" } } } : x)) } });
      toast.error(apiError(err, "comparator.errors.failed"));
    } finally {
      setRunning(false);
    }
  }

  /** Relit un seul type d'objet, sans relancer toute la comparaison. */
  async function refreshType(typeId: string) {
    if (!left || !right || !shown) return;
    setRefreshing(typeId);
    try {
      const fresh = await runInventory({ leftId, rightId, options, pairs, typeIds: [typeId] });
      const current = session.inventory?.key === pairKey ? session.inventory.data : shown;
      setInventory({ key: pairKey, data: mergeType(current, fresh) });
      const x = fresh.types[0];
      (x?.error ? toast.warning : toast.success)(t(x?.error ? "comparator.refreshedWithError" : "comparator.refreshed", { type: x?.label ?? "" }));
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.failed"));
    } finally {
      setRefreshing(null);
    }
  }

  const [target, setTargetState] = useState(session.target);
  const setTarget = (v: CompareTarget | null) => {
    session.target = v;
    setTargetState(v);
  };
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
                if (id === AUTRE) return setAutresClients(true);
                const l = active.find((e) => e.id === id);
                const keepRight = right && l && right.solutionId === l.solutionId && right.id !== id ? rightId : "";
                setPair(id, keepRight);
              }}
              placeholder={t("comparator.pickLeft")}
              options={[...proposables.map((e) => ({ value: e.id, label: `${label(e)} — ${e.solution?.name ?? ""}` })), ...autreOption]}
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
              onValueChange={(id) => (id === AUTRE ? setAutresClients(true) : setPair(leftId, id))}
              placeholder={left ? t("comparator.pickRight") : t("comparator.pickLeftFirst")}
              options={[...rightOptions.map((e) => ({ value: e.id, label: label(e) })), ...autreOption]}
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
        <PairSuggestions
          clientName={client?.name ?? null}
          paires={paires.map(([a, b]) => ({ a, b, label: `${a.solution?.name ?? ""} · ${a.classification} ↔ ${b.classification}` }))}
          onPick={(a, b) => setPair(a, b)}
          onOtherClient={() => setAutresClients(true)}
        />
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
              onRefreshType={refreshType}
              refreshing={refreshing}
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
            <TypesView solutionId={solutionId} solutionName={left.solution?.name ?? ""} types={types.data ?? []} loading={types.isLoading} error={types.error} />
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
        <span className="mr-1.5 rounded border border-destructive px-1 text-[11px] font-semibold text-destructive" title={t("comparator.production")}>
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

/**
 * Point de départ sans paire choisie. Avec un client actif : une seule paire possible (même
 * Solution) est proposée telle quelle ; plusieurs sont listées, sans en choisir aucune ;
 * jamais de lancement automatique. « Autre client… » pour comparer entre clients.
 */
function PairSuggestions({
  clientName,
  paires,
  onPick,
  onOtherClient,
}: {
  clientName: string | null;
  paires: { a: { id: string }; b: { id: string }; label: string }[];
  onPick: (leftId: string, rightId: string) => void;
  onOtherClient: () => void;
}) {
  const { t } = useTranslation();
  const title = !clientName
    ? t("comparator.intro")
    : paires.length === 1
      ? t("comparator.suggestOne", { client: clientName })
      : paires.length > 1
        ? t("comparator.suggestMany", { client: clientName })
        : t("comparator.suggestNone", { client: clientName });
  return (
    <EmptyState icon={GitCompareArrows} title={title} description={clientName ? t("comparator.intro") : undefined}>
      {paires.length > 0 && (
        <ul className="flex max-w-2xl flex-wrap justify-center gap-2" aria-label={t("comparator.suggestedPairs")}>
          {paires.map((p) => (
            <li key={`${p.a.id}|${p.b.id}`}>
              <Button variant={paires.length === 1 ? "default" : "outline"} size="sm" onClick={() => onPick(p.a.id, p.b.id)}>
                {p.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {clientName && (
        <Button variant="link" size="inline" className="text-sm" onClick={onOtherClient}>
          {t("comparator.otherClient")}
        </Button>
      )}
    </EmptyState>
  );
}
