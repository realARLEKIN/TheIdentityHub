import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { useActiveClient } from "@/hooks/useActiveClient";
import { Activity, Clock, LayoutDashboard, Loader2, Package, Play, TriangleAlert } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClients } from "@/hooks/useClients";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useDashboards, useRefreshSupervisionSource, useRunSupervision } from "@/hooks/useDashboards";
import {
  fusionnerRafraichissement,
  lireDerniereSupervision,
  memoriserSupervision,
  useDerniereSupervision,
} from "@/lib/supervision/derniereSupervision";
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
import type { DashboardWidgetResult, RunConfirmation } from "@/lib/types";

/**
 * Horloge qui avance par pas : la durée écoulée (« il y a 12 min ») doit progresser pendant
 * qu'on regarde la page, sinon elle mentirait dès qu'on la laisse ouverte.
 */
function useMaintenant(pasMs: number): number {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setMaintenant(Date.now()), pasMs);
    return () => window.clearInterval(id);
  }, [pasMs]);
  return maintenant;
}

/** Heure, et la date seulement si ce n'est plus aujourd'hui — l'application peut rester ouverte. */
function formaterHeure(ms: number, maintenant: number, langue: string): string {
  const d = new Date(ms);
  const memeJour = d.toDateString() === new Date(maintenant).toDateString();
  return new Intl.DateTimeFormat(langue, {
    ...(memeJour ? {} : { day: "2-digit", month: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/**
 * Durée écoulée, formulée par `Intl.RelativeTimeFormat` : « à l'instant », « il y a 12 min »,
 * « il y a 2 h » — et leurs équivalents anglais, pluriels compris, sans règle maison.
 */
function formaterIlYa(ms: number, maintenant: number, langue: string): string {
  const rtf = new Intl.RelativeTimeFormat(langue, { numeric: "auto", style: "short" });
  const minutes = Math.round((maintenant - ms) / 60_000);
  if (minutes < 60) return rtf.format(-Math.max(0, minutes), "minute");
  const heures = Math.round(minutes / 60);
  if (heures < 24) return rtf.format(-heures, "hour");
  return rtf.format(-Math.round(heures / 24), "day");
}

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
  const { t, i18n } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.supervision") }]);

  const { data: clients } = useClients();
  const { data: environnements } = useEnvironnements();
  const runSupervision = useRunSupervision();
  const refreshSource = useRefreshSupervisionSource();
  const { push, logSources } = useConsole();

  /*
   * Retour sur la page après un détour : la sélection repart de la DERNIÈRE SUPERVISION
   * mémorisée, et le résultat réapparaît avec elle — sans relancer aucun appel.
   */
  const derniere = useDerniereSupervision();
  // Le client vient de la barre du haut (client actif), partagé avec les autres écrans.
  const { clientId, setClientId } = useActiveClient();
  const [environnementId, setEnvironnementId] = useState(() => lireDerniereSupervision()?.environnementId ?? "");
  /** Confirmation en attente, et ce qu'elle débloquera : `null` = l'exécution complète. */
  const [attente, setAttente] = useState<{ confirmation: RunConfirmation; capabilityKey: string | null } | null>(
    null
  );
  const [detailWidget, setDetailWidget] = useState<DashboardWidgetResult | null>(null);
  /** Sources en cours de rafraîchissement — plusieurs tuiles peuvent se recharger à la fois. */
  const [enCours, setEnCours] = useState<ReadonlySet<string>>(() => new Set());
  const maintenant = useMaintenant(30_000);

  const clientEnvironnements = useMemo(
    () => (environnements ?? []).filter((e) => e.clientId === clientId && e.actif),
    [environnements, clientId]
  );

  // Changement de client actif : l'environnement d'un autre client est oublié (jamais exécuté
  // sur le mauvais tenant) ; un client à un seul environnement le voit choisi d'office.
  useEffect(() => {
    if (!environnements) return;
    if (environnementId && !clientEnvironnements.some((e) => e.id === environnementId)) setEnvironnementId("");
    else if (!environnementId && clientEnvironnements.length === 1) setEnvironnementId(clientEnvironnements[0].id);
  }, [environnements, clientEnvironnements, environnementId]);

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
  const dashboardsHref = selectedEnv ? `/admin/dashboards?solutionId=${encodeURIComponent(selectedEnv.solutionId)}` : "/admin/dashboards";
  // Sans tableau de bord pour la solution, une exécution ne produirait rien : on le dit AVANT de lancer.
  const { data: dashboardsSolution } = useDashboards(selectedEnv?.solutionId);
  const sansDashboard = dashboardsSolution?.length === 0;
  const aucunDashboard = (
    <EmptyState
      icon={LayoutDashboard}
      title={t("supervision.noDashboards", { solution: selectedEnv?.solution?.nom ?? "" })}
      description={t("supervision.noDashboardsHint")}
      className="h-full"
    >
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" render={<Link to="/admin/packs" />}>
          <Package /> {t("supervision.installPack", { solution: selectedEnv?.solution?.nom ?? "" })}
        </Button>
        <Button variant="outline" size="sm" render={<Link to={dashboardsHref} />}>
          {t("supervision.defineDashboard")}
        </Button>
      </div>
    </EmptyState>
  );

  /*
   * Le résultat affiché DÉCOULE de la mémoire et de la sélection ; il n'est pas recopié dans un
   * état local qu'il faudrait tenir à jour. Il s'affiche si la dernière supervision porte sur
   * l'environnement sélectionné — et que celui-ci existe toujours : un environnement supprimé ou
   * désactivé depuis ne doit pas laisser des chiffres orphelins sous un sélecteur vide.
   */
  const result = derniere && selectedEnv && derniere.environnementId === selectedEnv.id ? derniere.result : null;

  async function onRun(confirmed = false) {
    if (!environnementId || sansDashboard) return;
    const envLabel = selectedEnv
      ? `${selectedEnv.solution?.nom ?? ""} · ${selectedEnv.classification} (${selectedEnv.nomTenant})`
      : environnementId;
    const source = t("nav.supervision");

    if (!confirmed) {
      push({ level: "info", source, message: t("apiCatalog.console.start", { name: source, environment: envLabel }) });
    }
    try {
      const res = await runSupervision.mutateAsync({ environnementId, confirmed });
      setAttente(null);
      memoriserSupervision({ clientId, environnementId, result: res, executeeLe: Date.now() });
      logSources(res.sources, source);
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setAttente({ confirmation: err.confirmation, capabilityKey: null });
        return;
      }
      setAttente(null);
      const message = err instanceof ApiError ? err.message : t("supervision.runFailed");
      push({ level: "error", source, message });
      toast.error(message);
    }
  }

  /**
   * Rafraîchit UNE source : la capability du widget, et avec elle tous les widgets qui la
   * consomment. Le reste de l'écran ne bouge pas.
   *
   * Deux garde-fous contre l'écrasement de données plus récentes, parce que la réponse peut
   * arriver après que l'écran a changé :
   *  - l'environnement mémorisé a changé (une autre supervision a été lancée entre-temps) ;
   *  - une exécution COMPLÈTE a eu lieu depuis le départ de la requête : ses chiffres sont plus
   *    récents que ceux du rafraîchissement, qui a interrogé le tenant avant elle.
   * Dans les deux cas le résultat est simplement abandonné.
   */
  async function onRefresh(capabilityKey: string, confirmed = false) {
    const depart = lireDerniereSupervision();
    if (!depart) return;
    const source = t("nav.supervision");

    setEnCours((s) => new Set(s).add(capabilityKey));
    try {
      const partiel = await refreshSource.mutateAsync({
        environnementId: depart.environnementId,
        capabilityKey,
        confirmed,
      });
      setAttente(null);
      const actuelle = lireDerniereSupervision();
      if (
        !actuelle ||
        actuelle.environnementId !== depart.environnementId ||
        actuelle.executeeLe !== depart.executeeLe
      ) {
        return;
      }
      memoriserSupervision({
        ...actuelle,
        result: fusionnerRafraichissement(actuelle.result, partiel, capabilityKey),
      });
      logSources(partiel.sources, source);
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setAttente({ confirmation: err.confirmation, capabilityKey });
        return;
      }
      const message = err instanceof ApiError ? err.message : t("supervision.refreshFailed");
      push({ level: "error", source, message });
      toast.error(message);
    } finally {
      setEnCours((s) => {
        const suivant = new Set(s);
        suivant.delete(capabilityKey);
        return suivant;
      });
    }
  }

  const langue = i18n.resolvedLanguage ?? i18n.language;
  const heure = (ms: number) => formaterHeure(ms, maintenant, langue);

  const hasWidgets = (result?.dashboards ?? []).some((d) => d.widgets.length > 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t("supervision.title")}
        description={t("supervision.description")}
        actions={
          // Les tableaux de bord exécutés ici se définissent en Configuration : un lien direct, sur la solution choisie.
          <Button variant="outline" render={<Link to={dashboardsHref} />}>
            <LayoutDashboard /> {t("supervision.editDashboards")}
          </Button>
        }
      />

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
          <SearchableSelect aria-label={t("supervision.client")}
            className="w-full"
            value={clientId}
            onValueChange={(id) => {
              setClientId(id);
              setEnvironnementId("");
            }}
            placeholder={t("supervision.pickClient")}
            options={(clients ?? []).map((c) => ({ value: c.id, label: c.nom }))}
          />
        </div>
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label className="text-xs">{t("supervision.environment")}</Label>
          <SearchableSelect aria-label={t("supervision.environment")}
            className="w-full"
            value={environnementId}
            disabled={!clientId}
            onValueChange={(id) => setEnvironnementId(id)}
            placeholder={t("apiCatalog.runner.pickEnvironment")}
            options={clientEnvironnements.map((e) => ({
              value: e.id,
              label: `${e.solution?.nom ?? ""} · ${e.classification} (${e.nomTenant})`,
            }))}
          />
        </div>
        <Button type="button" disabled={!environnementId || sansDashboard || runSupervision.isPending} onClick={() => onRun(false)}>
          {runSupervision.isPending ? <Loader2 className="animate-spin" /> : <Play />}
          {runSupervision.isPending ? t("supervision.running") : t("supervision.run")}
        </Button>
      </div>

      <div className="@container min-h-0 flex-1 overflow-y-auto">
        {runSupervision.isPending ? (
          <RunningSkeleton />
        ) : sansDashboard || result?.dashboards.length === 0 ? (
          aucunDashboard
        ) : !result ? (
          <EmptyState
            icon={environnementId ? Play : Activity}
            title={environnementId ? t("supervision.readyHint") : t("supervision.pickHint")}
            className="h-full"
          />
        ) : (
          <div className="space-y-6">
            {/*
             * Heure de l'exécution, toujours visible : c'est elle qui dit si les chiffres affichés
             * viennent d'arriver ou datent d'avant un détour par un autre menu. L'heure absolue
             * répond à « quand », la durée écoulée à « est-ce encore frais » — les deux servent.
             */}
            {derniere && (
              <p
                className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums"
                title={new Date(derniere.executeeLe).toLocaleString(langue)}
              >
                <Clock aria-hidden className="size-3.5" />
                {t("supervision.ranAt", { time: heure(derniere.executeeLe) })}
                <span aria-hidden>·</span>
                {formaterIlYa(derniere.executeeLe, maintenant, langue)}
              </p>
            )}

            {/* Sources mutualisées : une pastille par capability RÉELLEMENT appelée. */}
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{t("supervision.sourcesHint")}</p>
              <div className="flex flex-wrap gap-2">
                {result.sources.map((source) => (
                  <Badge key={source.capabilityKey} variant={source.covered ? "secondary" : "outline"}>
                    {source.capabilityKey}
                    {source.itemCount !== undefined ? ` · ${source.itemCount}` : ""}
                    {source.itemErrors ? (
                        <>
                          {` · ${source.itemErrors} `}
                          <TriangleAlert aria-hidden className="inline size-3" />
                          <span className="sr-only">{t("a11y.itemErrors", { count: source.itemErrors })}</span>
                        </>
                      ) : null}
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
                <WidgetGroups
                  widgets={dashboard.widgets}
                  onOpenDetail={setDetailWidget}
                  onRefresh={(widget) => void onRefresh(widget.capabilityKey)}
                  isRefreshing={(widget) => enCours.has(widget.capabilityKey)}
                />
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Une seule boîte pour les deux chemins : `capabilityKey` dit ce que la confirmation
          débloque — tout relancer, ou rafraîchir une seule source. */}
      <RunConfirmDialog
        confirmation={attente?.confirmation ?? null}
        isRunning={runSupervision.isPending || refreshSource.isPending}
        onCancel={() => setAttente(null)}
        onConfirm={() => {
          const cle = attente?.capabilityKey;
          if (cle) void onRefresh(cle, true);
          else void onRun(true);
        }}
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
