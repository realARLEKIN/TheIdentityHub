import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Loader2, Play } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClients } from "@/hooks/useClients";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useRunSupervision } from "@/hooks/useDashboards";
import { useConsole } from "@/contexts/console-context";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { WidgetGroups } from "@/components/dashboard/WidgetGroups";
import { WidgetDetailDialog } from "@/components/dashboard/WidgetDetailDialog";
import { RunConfirmDialog } from "@/pages/admin/api-catalog/RunConfirmDialog";
import { ApiError } from "@/lib/api";
import type { DashboardWidgetResult, RunConfirmation, SupervisionResult } from "@/lib/types";

/**
 * Attente pendant l'exécution.
 *
 * Elle prend le DESSUS sur les résultats précédents : au deuxième lancement, laisser les
 * tuiles d'avant à l'écran ferait passer des chiffres périmés pour les nouveaux, le temps
 * que les appels reviennent.
 *
 * Le squelette reprend la forme réelle de la sortie (pastilles de sources, puis une grille
 * de tuiles) pour que le contenu se pose là où l'œil l'attend, sans saut de mise en page.
 * Le nombre de tuiles est arbitraire : le serveur répond en un seul bloc, on ne connaît ni
 * le nombre de widgets ni l'avancement — d'où une attente indéterminée, sans pourcentage
 * inventé.
 */
function RunningSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="space-y-1">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          {t("supervision.runningHint")}
        </p>
        <div className="flex flex-wrap gap-2">
          {["w-24", "w-32", "w-28"].map((largeur) => (
            <Skeleton key={largeur} className={`h-5 rounded-md ${largeur}`} />
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @4xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-20 w-full" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * Vue utilisateur final : on choisit un client et un environnement, on lance, et les
 * dashboards définis pour la solution de cet environnement s'affichent.
 *
 * Les appels sont mutualisés **à travers les dashboards** : une capability partagée par
 * plusieurs tableaux de bord n'est appelée qu'une fois pour tout le lot (c'est le serveur
 * qui déduplique ; la liste des sources ci-dessous le rend visible).
 */
export function SupervisionPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.supervision") }]);

  const { data: clients } = useClients();
  const { data: environnements } = useEnvironnements();
  const runSupervision = useRunSupervision();
  const { push, logSources } = useConsole();

  const [clientId, setClientId] = useState("");
  const [environnementId, setEnvironnementId] = useState("");
  const [result, setResult] = useState<SupervisionResult | null>(null);
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);
  const [detailWidget, setDetailWidget] = useState<DashboardWidgetResult | null>(null);

  const clientEnvironnements = useMemo(
    () => (environnements ?? []).filter((e) => e.clientId === clientId && e.actif),
    [environnements, clientId]
  );

  /*
   * Arrivée depuis un autre écran : `?clientId=&environnementId=&autorun=1`.
   *
   * Sert la continuité proposée après la création d'un environnement — on atterrit ici avec
   * les deux champs déjà remplis et l'exécution lancée, sans re-choisir ce qu'on vient de
   * saisir. L'attente des listes est nécessaire : renseigner un identifiant absent des
   * options laisserait un sélecteur vide, et lancer l'exécution sur cette base afficherait
   * un résultat qu'aucun libellé ne rattacherait à quoi que ce soit.
   *
   * `dejaAutolance` est le garde-fou : sans lui, l'effet se rejouerait à chaque rendu tant
   * que le paramètre reste dans l'URL, relançant l'exécution en boucle.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const dejaAutolance = useRef(false);
  useEffect(() => {
    if (dejaAutolance.current) return;
    const cible = { client: searchParams.get("clientId"), env: searchParams.get("environnementId") };
    if (!cible.client || !cible.env) return;
    if (!clients?.some((c) => c.id === cible.client)) return;
    if (!(environnements ?? []).some((e) => e.id === cible.env && e.clientId === cible.client && e.actif)) return;

    dejaAutolance.current = true;
    setClientId(cible.client);
    setEnvironnementId(cible.env);
    const autorun = searchParams.get("autorun") === "1";
    // L'URL est nettoyée aussitôt : rafraîchir la page ne doit pas relancer une exécution
    // que l'utilisateur n'a pas redemandée.
    setSearchParams({}, { replace: true });
    if (autorun) setAutorunDemande(cible.env);
  }, [searchParams, setSearchParams, clients, environnements]);

  /*
   * L'exécution part dans un SECOND temps, une fois `environnementId` réellement posé dans
   * l'état : `onRun` lit cet état, l'appeler dans l'effet ci-dessus le trouverait encore vide.
   */
  const [autorunDemande, setAutorunDemande] = useState<string | null>(null);
  useEffect(() => {
    if (!autorunDemande || environnementId !== autorunDemande) return;
    setAutorunDemande(null);
    void onRun(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autorunDemande, environnementId]);

  const selectedEnv = clientEnvironnements.find((e) => e.id === environnementId) ?? null;

  async function onRun(confirmed = false) {
    if (!environnementId) return;
    const envLabel = selectedEnv
      ? `${selectedEnv.solution?.nom ?? ""} · ${selectedEnv.classification} (${selectedEnv.nomTenant})`
      : environnementId;
    const source = t("nav.supervision");

    if (!confirmed) {
      push({ level: "info", source, message: t("apiCatalog.console.start", { name: source, environment: envLabel }) });
    }
    try {
      const res = await runSupervision.mutateAsync({ environnementId, confirmed });
      setConfirmation(null);
      setResult(res);
      logSources(res.sources, source);
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setConfirmation(null);
      const message = err instanceof ApiError ? err.message : t("supervision.runFailed");
      push({ level: "error", source, message });
      toast.error(message);
    }
  }

  const hasWidgets = (result?.dashboards ?? []).some((d) => d.widgets.length > 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title={t("supervision.title")} description={t("supervision.description")} />

      {/*
       * Une seule barre de filtres au-dessus de tout ce qu'elle cadre.
       *
       * Les colonnes sont en `flex flex-col gap-1` et NON en `space-y-1` : Base UI clôt
       * chaque Select par un `<input aria-hidden>` en `position: fixed` (le champ que lirait
       * un formulaire). Invisible et sans hauteur, il n'en est pas moins le DERNIER enfant —
       * `space-y-*` posait donc sa marge sur le déclencheur visible, qui traînait 4 px de
       * vide sous lui. `items-end` alignait fidèlement le bas des colonnes… 4 px sous le bas
       * des champs, d'où un bouton « Lancer » visiblement décalé. En flex, un enfant hors flux
       * n'est pas un élément flex : `gap` ne s'applique qu'entre le libellé et le champ.
       */}
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label className="text-xs">{t("supervision.client")}</Label>
          <SearchableSelect
            className="w-full"
            value={clientId}
            onValueChange={(id) => {
              setClientId(id);
              setEnvironnementId("");
              setResult(null);
            }}
            placeholder={t("supervision.pickClient")}
            options={(clients ?? []).map((c) => ({ value: c.id, label: c.nom }))}
          />
        </div>
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label className="text-xs">{t("supervision.environment")}</Label>
          <SearchableSelect
            className="w-full"
            value={environnementId}
            disabled={!clientId}
            onValueChange={(id) => {
              setEnvironnementId(id);
              setResult(null);
            }}
            placeholder={t("apiCatalog.runner.pickEnvironment")}
            options={clientEnvironnements.map((e) => ({
              value: e.id,
              label: `${e.solution?.nom ?? ""} · ${e.classification} (${e.nomTenant})`,
            }))}
          />
        </div>
        <Button type="button" disabled={!environnementId || runSupervision.isPending} onClick={() => onRun(false)}>
          {runSupervision.isPending ? <Loader2 className="animate-spin" /> : <Play />}
          {runSupervision.isPending ? t("supervision.running") : t("supervision.run")}
        </Button>
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto">
        {runSupervision.isPending ? (
          <RunningSkeleton />
        ) : !result ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed">
            <p className="text-sm text-muted-foreground">
              {environnementId ? t("supervision.readyHint") : t("supervision.pickHint")}
            </p>
          </div>
        ) : result.dashboards.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed">
            <p className="text-sm text-muted-foreground">
              {t("supervision.noDashboards", { solution: selectedEnv?.solution?.nom ?? "" })}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Sources mutualisées : une pastille par capability RÉELLEMENT appelée. */}
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{t("supervision.sourcesHint")}</p>
              <div className="flex flex-wrap gap-2">
                {result.sources.map((source) => (
                  <Badge key={source.capabilityKey} variant={source.covered ? "secondary" : "outline"}>
                    {source.capabilityKey}
                    {source.itemCount !== undefined ? ` · ${source.itemCount}` : ""}
                    {source.itemErrors ? ` · ${source.itemErrors} ⚠` : ""}
                  </Badge>
                ))}
              </div>
            </div>

            {!hasWidgets && (
              <p className="text-sm text-muted-foreground">{t("supervision.noWidgets")}</p>
            )}

            {result.dashboards.map((dashboard) => (
              <section key={dashboard.id} className="space-y-3">
                <h2 className="text-sm font-semibold">{dashboard.nom}</h2>
                <WidgetGroups widgets={dashboard.widgets} onOpenDetail={setDetailWidget} />
              </section>
            ))}
          </div>
        )}
      </div>

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={runSupervision.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => onRun(true)}
      />

      <WidgetDetailDialog
        open={detailWidget !== null}
        onOpenChange={(open) => !open && setDetailWidget(null)}
        titre={detailWidget?.titre ?? ""}
        detail={detailWidget?.detail ?? null}
      />
    </div>
  );
}
