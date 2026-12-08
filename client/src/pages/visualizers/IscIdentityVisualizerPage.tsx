import { useEffect, useMemo, useState } from "react";
import { useEnvironmentFollowsClient, useEnvironmentsOfActiveClient } from "@/hooks/useActiveClient";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { AlertTriangle, Boxes, CheckCircle2, CircleDashed, Download, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useInstallIscPack, useIscEnvironments, useIscLastLoad, useIscReadiness, useLoadIscModel } from "@/hooks/useVisualizers";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import type { IscCapabilityStatus, IscCheckCode, IscIdentityModel, IscLoadSummary, IscReadinessItem } from "@/lib/visualizers";
import type { I18nMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FlowView } from "./isc/FlowView";
import { MatrixView } from "./isc/MatrixView";
import { useWorkspace } from "./isc/useWorkspace";
import { RuleSourceView } from "./isc/RuleSourceView";
import { IdentitiesView, type FlowValues } from "./isc/IdentitiesView";
import { Toolbar } from "./isc/Toolbar";
import { FiltersButton, Fold, LegendButton, SubFold } from "./isc/panels";
import { applyModelFilters } from "./isc/modelFilters";
import { InfoHint } from "@/components/InfoHint";
import { useIscCallLog } from "./isc/iscConsole";

/**
 * Visualiseur du modèle d'identité SailPoint ISC.
 *
 * Lot 1 : choix de l'environnement, onglet « Appels API » (appels du catalogue nécessaires,
 * installation des manquants, résultat du dernier chargement). Les vues Flux et Matrice
 * arrivent avec les lots suivants.
 */
/**
 * Mémoire de la page le temps de la session : dernier environnement ouvert et onglet de chacun.
 * Revenir par le menu retrouve la vue quittée (modèle déjà chargé côté serveur, dernier balayage
 * d'Identités) ; un rechargement de l'application repart de zéro.
 */
const pageMemory: { env?: string; tabs: Record<string, string> } = { tabs: {} };

export function IscIdentityVisualizerPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.explore") }, { label: t("nav.iscIdentity") }]);

  const [params, setParams] = useSearchParams();
  const environnementId = params.get("env") ?? "";
  const { data: envs, isLoading } = useIscEnvironments();
  // Client actif (barre du haut) : seuls ses environnements sont proposés.
  const duClient = useEnvironmentsOfActiveClient(envs);
  useEnvironmentFollowsClient(environnementId, () => setParams({}, { replace: true }));
  const env = duClient?.find((e) => e.id === environnementId);
  const { data: last } = useIscLastLoad(environnementId || undefined);
  const load = useLoadIscModel();
  const { logCalls, logFailure } = useIscCallLog(environnementId);
  const apiError = useApiErrorMessage();
  // Filtres, sélection et recherche partagés par le flux et la matrice ; remis à zéro au changement d'environnement.
  const ws = useWorkspace(environnementId);
  const { select, setQuery } = ws;
  useEffect(() => {
    select(null);
    setQuery("");
  }, [environnementId, select, setQuery]);

  // Un seul environnement : choisi d'office. Sinon, retour par le menu : le dernier environnement ouvert.
  useEffect(() => {
    if (environnementId || !duClient) return;
    const back = pageMemory.env && duClient.some((e) => e.id === pageMemory.env) ? pageMemory.env : duClient.length === 1 ? duClient[0].id : null;
    if (back) setParams({ env: back }, { replace: true });
  }, [duClient, environnementId, setParams]);
  useEffect(() => {
    if (environnementId) pageMemory.env = environnementId;
  }, [environnementId]);

  // « Afficher sur le flux » : valeurs d'une identité posées sur le canevas (oubliées au changement d'environnement).
  const [flowValues, setFlowValues] = useState<FlowValues | null>(null);
  useEffect(() => setFlowValues(null), [environnementId]);

  const requiredMissing = env?.readiness ? env.readiness.requiredReady < env.readiness.required : false;
  const [tab, setTabState] = useState<string>("calls");
  const setTab = (v: string) => {
    setTabState(v);
    if (environnementId) pageMemory.tabs[environnementId] = v;
  };
  useEffect(() => {
    // Onglet retrouvé au retour sur la page (balayage d'Identités compris), sauf appels manquants.
    if (env) setTabState(requiredMissing || params.get("tab") === "calls" ? "calls" : (pageMemory.tabs[env.id] ?? "flow"));
  }, [env?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /*
   * Lien profond `?env=…&autoload=1` (raccourci d'un environnement, fiche ou carte client) :
   * chargement immédiat, comme le `autorun=1` de la supervision. Consommé une fois — retiré de
   * l'URL — pour qu'un rafraîchissement de page ne relance pas les appels au tenant.
   */
  const autoload = params.get("autoload") === "1";
  useEffect(() => {
    if (!autoload || !env || load.isPending) return;
    setParams({ env: env.id }, { replace: true });
    if (requiredMissing) return; // l'onglet des appels est déjà affiché
    setTab("flow");
    void onLoad();
  }, [autoload, env?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onLoad() {
    if (!environnementId) return;
    try {
      const r = await load.mutateAsync(environnementId);
      // Console (issue #3) : une entrée par appel du chargement, puis le résumé.
      logCalls(t("visualizer.isc.console.load"), r.statuses, t("visualizer.isc.console.loadDone", { count: r.statuses.reduce((n, s) => n + s.calls, 0), seconds: (r.durationMs / 1000).toFixed(1) }));
      const ko = r.statuses.filter((s) => s.status === "error" || s.status === "partial" || s.status === "missing").length;
      if (ko) toast.warning(t("visualizer.isc.load.doneWithIssues", { count: ko }));
      else toast.success(t("visualizer.isc.load.done"));
    } catch (err) {
      const m = apiError(err, "visualizer.isc.load.failed");
      logFailure(t("visualizer.isc.console.load"), m);
      toast.error(m);
    }
  }

  // Filtres partagés (bouton « Filtres ») : le Flux et la Matrice reçoivent le même modèle élagué.
  const shownModel = useMemo(() => (last?.model ? applyModelFilters(last.model, ws.modelFilters) : null), [last?.model, ws.modelFilters]);
  const modelTab = tab === "flow" || tab === "matrix";

  return (
    // Une page sur un écran : en-tête sur une ligne, onglets + filtres sur une ligne, puis la vue
    // remplit la hauteur restante. Seuls les panneaux à contenu long défilent (sous lg : la page défile).
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:overflow-hidden">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold tracking-tight whitespace-nowrap">{t("visualizer.isc.title")}</h1>
        <InfoHint text={t("visualizer.isc.description")} />
        <div className="flex min-w-64 max-w-xl flex-1 items-center gap-2">
          {isLoading ? (
            <Skeleton className="h-8 w-full" />
          ) : (
            <SearchableSelect aria-label={t("a11y.environment")}
              className="w-full"
              value={environnementId}
              onValueChange={(id) => setParams({ env: id })}
              placeholder={t("visualizer.isc.pickEnvironment")}
              options={(duClient ?? []).map((e) => ({
                value: e.id,
                label: `${e.clientNom} · ${e.classification} (${e.nomTenant}) — ${e.solutionNom}`,
              }))}
            />
          )}
        </div>
        <Button type="button" size="sm" onClick={onLoad} disabled={!environnementId || load.isPending || requiredMissing} title={requiredMissing ? t("visualizer.isc.load.needCalls") : undefined}>
          {load.isPending ? <Loader2 className="animate-spin" /> : last ? <RefreshCw /> : <Download />}
          {load.isPending ? t("visualizer.isc.load.running") : last ? t("visualizer.isc.load.reload") : t("visualizer.isc.load.run")}
        </Button>
        {last && <LoadStamp last={last} />}
      </div>

      {duClient && duClient.length === 0 && (
        <EmptyState icon={Boxes} title={t("visualizer.isc.noEnvironment")}>
          <Button variant="outline" size="sm" render={<Link to="/admin/solutions" />}>
            {t("nav.solutions")}
          </Button>
        </EmptyState>
      )}

      {env && (
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-h-0 flex-1 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="flow">{t("visualizer.isc.tabs.flow")}</TabsTrigger>
              <TabsTrigger value="matrix">{t("visualizer.isc.tabs.matrix")}</TabsTrigger>
              <TabsTrigger value="identities">{t("visualizer.isc.tabs.identities")}</TabsTrigger>
              <TabsTrigger value="calls">
                {t("visualizer.isc.tabs.calls")}
                {requiredMissing && <AlertTriangle className="size-3.5 text-warning" />}
              </TabsTrigger>
            </TabsList>
            {modelTab && shownModel && last?.model && (
              <>
                <div className="min-w-0 flex-1">
                  <Toolbar
                    model={shownModel}
                    ws={ws}
                    onPick={(p, intent) => {
                      if (tab === "matrix") setTab("flow");
                      ws.ask(p, intent);
                    }}
                  />
                </div>
                <FiltersButton model={last.model} value={ws.modelFilters} onChange={ws.setModelFilters} flow={tab === "flow"} />
                {tab === "flow" && <LegendButton />}
              </>
            )}
          </div>
          <TabsContent value="flow" className="min-h-0">
            {shownModel ? <FlowView model={shownModel} ws={ws} values={flowValues} onClearValues={() => setFlowValues(null)} /> : <Upcoming last={last ?? null} />}
          </TabsContent>
          <TabsContent value="matrix" className="min-h-0">
            {shownModel ? (
              <MatrixView
                model={shownModel}
                ws={ws}
                onOpen={(p, intent) => {
                  setTab("flow");
                  ws.ask(p, intent);
                }}
                summary={(showInMatrix) => <ModelSummary model={last!.model!} onShow={showInMatrix} />}
              />
            ) : (
              <Upcoming last={last ?? null} />
            )}
          </TabsContent>
          <TabsContent value="identities" className="min-h-0">
            {last?.model ? (
              <IdentitiesView
                environnementId={env.id}
                model={last.model}
                onShowOnFlow={(v) => {
                  setFlowValues(v);
                  setTab("flow");
                }}
              />
            ) : (
              <Upcoming last={last ?? null} />
            )}
          </TabsContent>
          <TabsContent value="calls" className="min-h-0 overflow-auto">
            <CallsTab solutionId={env.solutionId} last={last ?? null} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function LoadStamp({ last }: { last: IscLoadSummary }) {
  const { t } = useTranslation();
  const calls = last.statuses.reduce((n, s) => n + s.calls, 0);
  const objects = last.statuses.reduce((n, s) => n + s.count, 0);
  return (
    <p className="pb-2 text-xs text-muted-foreground">
      {t("visualizer.isc.load.stamp", {
        time: new Date(last.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        calls,
        objects,
        seconds: (last.durationMs / 1000).toFixed(1),
      })}
    </p>
  );
}

/** Avant le premier chargement (ou si le modèle n'a pas pu être construit). */
function Upcoming({ last }: { last: IscLoadSummary | null }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-6 text-sm">
      {last?.modelError ? (
        <p className="text-destructive">{t("visualizer.isc.model.error", { error: last.modelError })}</p>
      ) : (
        <p className="text-muted-foreground">{t("visualizer.isc.upcoming.notLoaded")}</p>
      )}
    </div>
  );
}

const CHECK_ORDER: IscCheckCode[] = [
  "UNKNOWN_SOURCE_ATTRIBUTE",
  "UNRESOLVED_TRANSFORM",
  "UNKNOWN_SOURCE",
  "UNKNOWN_IDENTITY_ATTRIBUTE",
  "RULE_DYNAMIC_INPUTS",
  "RULE_SOURCE_UNAVAILABLE",
  "ROUND_TRIP",
  "UNMAPPED_ATTRIBUTE",
  "NEVER_PROVISIONED",
];

/** Chiffres du modèle et contrôles, groupés par nature. */
/** Résumé du modèle (panneau latéral de la Matrice) : chiffres, contrôles groupés, règles. */
function ModelSummary({ model, onShow }: { model: IscIdentityModel; onShow: (ports: string[]) => void }) {
  const { t } = useTranslation();
  const stats = [
    ["sources", model.stats.sources],
    ["profiles", model.stats.profiles],
    ["identityAttributes", model.stats.identityAttributes],
    ["transforms", model.stats.transforms],
    ["rules", model.stats.rules],
    ["targets", model.stats.targets],
  ] as const;
  const groups = CHECK_ORDER.map((code) => ({ code, items: model.checks.filter((c) => c.code === code) })).filter((g) => g.items.length);
  return (
    <div>
      <Fold title={t("visualizer.isc.layout.model")} count={model.stats.edges + " " + t("visualizer.isc.layout.links")}>
        <div className="grid grid-cols-3 gap-1.5">
          {stats.map(([k, v]) => (
            <div key={k} className="rounded-md border px-2 py-1.5">
              <div className="text-base font-semibold tabular-nums">{v}</div>
              <div className="text-[11px] leading-tight text-muted-foreground">{t(`visualizer.isc.model.stats.${k}`)}</div>
            </div>
          ))}
        </div>
      </Fold>
      <Fold title={t("visualizer.isc.model.checksTitle")} count={model.checks.length} warn={model.checks.length > 0}>
        {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("visualizer.isc.model.noChecks")}</p>}
        {groups.map((g, i) => {
          const identityPorts = [...new Set(g.items.flatMap((c) => c.ports).filter((p) => p.startsWith("identity|")))];
          return (
            <SubFold key={g.code} title={t(`visualizer.isc.model.checks.${g.code}.title`, { count: g.items.length })} meta={g.items.length} defaultOpen={i < 2}>
              <p className="text-xs text-muted-foreground">{t(`visualizer.isc.model.checks.${g.code}.hint`)}</p>
              <ul className="space-y-0.5 text-xs">
                {g.items.map((c) => (
                  <li key={c.ports.join()} className="font-mono break-all">
                    {t(`visualizer.isc.model.checks.${g.code}.item`, c.detail)}
                  </li>
                ))}
              </ul>
              {identityPorts.length > 0 && (
                <Button variant="outline" size="sm" className="h-7" onClick={() => onShow(identityPorts)}>
                  {t("visualizer.isc.layout.showInMatrix")}
                </Button>
              )}
            </SubFold>
          );
        })}
      </Fold>
      <RulesSection model={model} />
    </div>
  );
}

/** Libellé lisible d'un port : « Workday · HIRE_DATE », « identity · email ». */
function portLabel(model: IscIdentityModel, p: string): string {
  const i = p.indexOf("|");
  const nodeId = i < 0 ? p : p.slice(0, i);
  const n = model.nodes.find((x) => x.id === nodeId);
  return i < 0 ? (n?.title ?? p) : `${n?.kind === "identity" ? "identity" : (n?.title ?? nodeId)} · ${p.slice(i + 1)}`;
}

/** Règles du modèle : d'où vient leur code, ce qu'elles lisent, ce qu'elles produisent. */
function RulesSection({ model }: { model: IscIdentityModel }) {
  const { t } = useTranslation();
  // Une règle peut avoir un nœud de chaque côté (identité et provisioning) : une carte par nom.
  const rules = [...new Map(model.nodes.filter((n) => n.kind === "rule").map((n) => [n.title, n])).values()];
  if (!rules.length) return null;
  return (
    <Fold title={t("visualizer.isc.layout.rules")} count={rules.length} defaultOpen={false}>
      {rules.map((n) => {
        const l = n.logic!;
        const outputs = model.edges.filter((e) => model.nodes.some((x) => x.kind === "rule" && x.title === n.title && x.id === e.from)).map((e) => e.to);
        return (
          <details key={n.title} className="rounded-md border p-2 text-sm">
            <summary className="cursor-pointer">
              <span className="font-medium">{n.title}</span>
              {l.ruleType && <Badge variant="secondary" className="ml-2 font-mono text-[11px]">{l.ruleType}</Badge>}
              <Badge variant="outline" className="ml-1.5">{t(`visualizer.isc.rules.origin.${l.ruleOrigin ?? "notLoaded"}`)}</Badge>
              <span className="ml-2 text-xs text-muted-foreground">
                {t("visualizer.isc.rules.summary", { inputs: l.ruleInputs?.length ?? 0, outputs: outputs.length })}
              </span>
            </summary>
            <div className="mt-3 space-y-3">
              <RuleFacts label={t("visualizer.isc.rules.produces")} items={outputs.map((p) => portLabel(model, p))} />
              {l.ruleInputs && <RuleFacts label={t("visualizer.isc.rules.reads")} items={l.ruleInputs.map((i) => (i.port ? portLabel(model, i.port) : i.call))} />}
              {l.ruleReturnedValues && l.ruleReturnedValues.length > 0 && <RuleFacts label={t("visualizer.isc.rules.returns")} items={l.ruleReturnedValues.map((v) => JSON.stringify(v))} />}
              {l.ruleDynamicCalls && l.ruleDynamicCalls.length > 0 && (
                <p className="text-xs text-warning">{t("visualizer.isc.rules.dynamic", { count: l.ruleDynamicCalls.length })}</p>
              )}
              {l.ruleSource ? (
                <RuleSourceView source={l.ruleSource} inputs={l.ruleInputs ?? []} dynamic={l.ruleDynamicCalls ?? []} />
              ) : (
                <p className="text-xs text-muted-foreground">{t(`visualizer.isc.rules.noSource.${l.ruleOrigin ?? "notLoaded"}`)}</p>
              )}
            </div>
          </details>
        );
      })}
    </Fold>
  );
}

function RuleFacts({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {items.map((x) => (
        <code key={x} className="rounded border bg-muted/40 px-1.5 py-0.5">
          {x}
        </code>
      ))}
    </div>
  );
}


function CallsTab({ solutionId, last }: { solutionId: string; last: IscLoadSummary | null }) {
  const { t, i18n } = useTranslation();
  const { data: readiness, isLoading } = useIscReadiness(solutionId);
  const install = useInstallIscPack();
  const apiError = useApiErrorMessage();
  const lang = i18n.language?.startsWith("fr") ? "fr" : "en";

  const missing = useMemo(() => readiness?.items.filter((i) => i.status === "missing") ?? [], [readiness]);
  const status = (cle: string) => last?.statuses.find((s) => s.cle === cle);

  async function onInstall() {
    try {
      const r = await install.mutateAsync(solutionId);
      const created = r.items.filter((i) => i.outcome === "created").length;
      const errors = r.items.filter((i) => i.outcome === "error");
      if (errors.length) toast.error(t("visualizer.isc.calls.installErrors", { count: errors.length, detail: errors.map((e) => `${e.cle}: ${e.message}`).join(" · ") }));
      else toast.success(t("visualizer.isc.calls.installed", { count: created }));
    } catch (err) {
      toast.error(apiError(err, "visualizer.isc.calls.installFailed"));
    }
  }

  if (isLoading || !readiness) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-4 rounded-lg border p-4">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium">{t("visualizer.isc.calls.title")}</p>
          <p className="max-w-prose text-sm text-muted-foreground">
            {missing.length
              ? t("visualizer.isc.calls.summaryMissing", { missing: missing.length, total: readiness.items.length, solution: readiness.solution.nom })
              : t("visualizer.isc.calls.summaryReady", { total: readiness.items.length, solution: readiness.solution.nom })}
          </p>
        </div>
        {missing.length > 0 && (
          <Button onClick={onInstall} disabled={install.isPending}>
            {install.isPending && <Loader2 className="animate-spin" />}
            {t("visualizer.isc.calls.install", { count: missing.length })}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">{t("visualizer.isc.calls.colCapability")}</th>
              <th className="px-3 py-2 font-medium">{t("visualizer.isc.calls.colCall")}</th>
              <th className="px-3 py-2 font-medium">{t("visualizer.isc.calls.colUsage")}</th>
              <th className="px-3 py-2 font-medium">{t("visualizer.isc.calls.colCatalog")}</th>
              <th className="px-3 py-2 font-medium">{t("visualizer.isc.calls.colLastLoad")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {readiness.items.map((item) => (
              <CallRow key={item.cle} item={item} solutionId={solutionId} usage={item.usage[lang]} run={status(item.cle)} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="max-w-prose text-xs text-muted-foreground">{t("visualizer.isc.calls.footnote")}</p>
    </div>
  );
}

function CallRow({ item, solutionId, usage, run }: { item: IscReadinessItem; solutionId: string; usage: string; run?: IscCapabilityStatus }) {
  const { t } = useTranslation();
  const method = item.implementedBy?.method ?? item.expected.method;
  const path = item.implementedBy?.path ?? item.expected.path;
  const version = path.match(/^\/(v\d+|beta)\b/)?.[1];
  return (
    <tr className="align-top">
      <td className="px-3 py-2">
        <div className="font-medium">{item.label}</div>
        <code className="text-xs text-muted-foreground">{item.cle}</code>
        <div className="mt-1 flex flex-wrap gap-1">
          {item.scope === "perSource" && <Badge variant="outline">{t("visualizer.isc.calls.perSource")}</Badge>}
          {item.scope === "onDemand" && <Badge variant="outline">{t("visualizer.isc.calls.onDemand")}</Badge>}
          {!item.required && <Badge variant="outline">{t("visualizer.isc.calls.optional")}</Badge>}
        </div>
      </td>
      <td className="px-3 py-2">
        {item.implementedBy?.kind === "sequence" ? (
          <span className="text-xs text-muted-foreground">{t("visualizer.isc.calls.sequence")}</span>
        ) : (
          <code className="text-xs break-all">
            <span className="font-semibold">{method}</span> {path}
          </code>
        )}
        {version && (
          <Badge variant="secondary" className="ml-1.5 font-mono text-[11px]">
            {version}
          </Badge>
        )}
      </td>
      <td className="px-3 py-2 text-muted-foreground">{usage}</td>
      <td className="px-3 py-2">
        {item.implementedBy ? (
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
              <CheckCircle2 className="size-3.5" /> {t("visualizer.isc.calls.ready")}
            </span>
            <Link
              className="block text-xs text-primary underline-offset-4 hover:underline"
              to={`/admin/api-catalog?solution=${solutionId}${item.implementedBy.kind === "request" ? `&request=${item.implementedBy.id}` : ""}`}
            >
              {item.implementedBy.nom}
            </Link>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
            <CircleDashed className="size-3.5" /> {t("visualizer.isc.calls.missing")}
          </span>
        )}
      </td>
      <td className="px-3 py-2">
        <RunStatus run={run} />
      </td>
    </tr>
  );
}

function RunStatus({ run }: { run?: IscCapabilityStatus }) {
  const { t } = useTranslation();
  const tr = useI18nMessage();
  const text = (m?: I18nMessage | string) => (typeof m === "string" ? m : tr(m));
  if (!run) return <span className="text-xs text-muted-foreground">—</span>;
  const tone = {
    ok: "text-success",
    partial: "text-warning",
    missing: "text-warning",
    confirmation: "text-warning",
    error: "text-destructive",
    notRun: "text-muted-foreground",
  }[run.status];
  const Icon = run.status === "ok" ? CheckCircle2 : run.status === "error" ? XCircle : run.status === "notRun" ? CircleDashed : AlertTriangle;
  return (
    <div className="space-y-1 text-xs">
      <span className={cn("inline-flex items-center gap-1 font-medium", tone)}>
        <Icon className="size-3.5" />
        {t(`visualizer.isc.run.${run.status}`, { count: run.count, calls: run.calls })}
      </span>
      {run.truncated && <p className="text-warning">{t("visualizer.isc.run.truncated")}</p>}
      {run.message && <p className="text-muted-foreground">{text(run.message)}</p>}
      {run.failures && run.failures.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">{t("visualizer.isc.run.failures", { count: run.failures.length })}</summary>
          <ul className="mt-1 space-y-0.5">
            {run.failures.map((f) => (
              <li key={f.sourceId}>
                <span className="font-medium">{f.sourceName}</span> — {text(f.message)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
