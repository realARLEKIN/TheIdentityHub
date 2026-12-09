import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Activity, AlertTriangle, Loader2, ArrowRight, BookOpen, Compass, GitCompareArrows, Settings2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTour } from "@/components/tour/TourProvider";
import { KITS_QUERY, kitState } from "@/components/PlatformKits";
import { EntityAvatar } from "@/components/EntityAvatar";
import { EnvironmentRow } from "@/components/EnvironmentRow";
import { useConsole } from "@/contexts/console-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useVisualizerAvailability } from "@/hooks/useVisualizers";
import { useGuide } from "@/hooks/useGuide";
import { SHORTCUT_GROUPS, useHomeShortcuts } from "@/hooks/useHomeShortcuts";
import { getHomeSummary, listPlatformKits, type HomeSummary } from "@/lib/api";
import { ALL_NAV, type NavEntry } from "@/lib/navigation";
import { getToolUsageCount } from "@/lib/toolbox/preferences";
import { TOOLBOX_TOOLS } from "@/lib/toolbox/tools";

type Chiffre = {
  /** Identifiant de la section du guide dont on reprend la phrase (infobulle). */
  guideId: string;
  entree: NavEntry;
  valeur: (s: HomeSummary) => number;
  detail?: (s: HomeSummary) => string;
};

const nav = (href: string) => ALL_NAV.find((e) => href === e.href)!;

/** Moment de la journée pour la salutation du bandeau. */
const momentDuJour = (h = new Date().getHours()) => (h < 12 ? "morning" : h < 18 ? "afternoon" : "evening");

/**
 * Accueil : ce qu'on vient faire, pas un second menu.
 *  1. Bandeau : salutation, client actif, deux actions (supervision, comparaison).
 *  2. Le client actif (ses environnements, leur santé) ; sinon les clients récents à choisir.
 *  3. « Reprendre » : raccourcis épinglés et outils les plus ouverts, en une seule liste.
 *  4. Un kit installé mais incomplet est signalé ; les kits eux-mêmes vivent dans Solutions › Packs.
 *  5. L'espace de travail en chiffres, en une bande compacte.
 */
export function HomePage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.home") }]);
  const [personnalisation, setPersonnalisation] = useState(false);
  // Une seule instance : le dialogue et « Reprendre » partagent le même état.
  const { raccourcis, hrefs, basculer } = useHomeShortcuts();

  return (
    <div className="space-y-6">
      <Hero />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ClientPanel />
        </div>
        <JumpBackIn raccourcis={raccourcis} onCustomize={() => setPersonnalisation(true)} />
      </div>
      <KitNudges />
      <WorkspaceStats />

      <Dialog open={personnalisation} onOpenChange={setPersonnalisation}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("home.customizeTitle")}</DialogTitle>
            <DialogDescription>{t("home.customizeHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {SHORTCUT_GROUPS.map((groupe) => (
              <div key={groupe.key} className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">{t(`home.groups.${groupe.key}`)}</p>
                {groupe.entries.map((e) => (
                  <label key={e.href} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted/60">
                    <Checkbox checked={hrefs.includes(e.href)} onCheckedChange={() => basculer(e.href)} />
                    <e.icon className="size-4 text-muted-foreground" />
                    {t(e.labelKey)}
                  </label>
                ))}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Hero() {
  const { t } = useTranslation();
  const { start } = useTour();
  const { client } = useActiveClient();
  return (
    <section className="relative overflow-hidden rounded-2xl border bg-hero px-6 py-7 sm:px-8">
      {/* Trame décorative, estompée vers la droite : texture « technique » sans gêner la lecture. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-dot-grid [mask-image:linear-gradient(to_left,black,transparent_70%)]" />
      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-sm font-medium text-primary">{t(`home.greeting.${momentDuJour()}`)}</p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {client ? t("home.heroClient", { name: client.nom }) : t("home.heroTitle")}
          </h1>
          <p className="text-muted-foreground">{t("home.heroHint")}</p>
          <div className="flex flex-wrap gap-2 pt-3">
            <Button size="lg" render={<Link to="/supervision" />}>
              <Activity /> {t("home.actions.supervise")}
            </Button>
            <Button size="lg" variant="outline" className="bg-card/70 backdrop-blur" render={<Link to="/comparator" />}>
              <GitCompareArrows /> {t("home.actions.compare")}
            </Button>
          </div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" render={<Link to="/guide" />}>
            <BookOpen /> {t("home.openGuide")}
          </Button>
          <Button variant="ghost" size="sm" onClick={start}>
            <Compass /> {t("home.startTour")}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Le client actif et ses environnements ; sans client actif, les clients à choisir. */
function ClientPanel() {
  const { t } = useTranslation();
  const { client, clients, recents, setClientId } = useActiveClient();
  const { data: environnements } = useEnvironnements(client ? { clientId: client.id } : undefined);
  const { data: availability } = useVisualizerAvailability();
  const { results, runEnvCheck, runningEnvIds, runGlobalCheck, isGlobalRunning } = useConsole();

  if (!client) {
    // Les récents d'abord, puis les autres : six au plus, le sélecteur du haut donne la liste entière.
    const ordre = [...recents, ...(clients ?? []).map((c) => c.id).filter((id) => !recents.includes(id))];
    const proposes = ordre.map((id) => clients?.find((c) => c.id === id)).filter((c) => c !== undefined).slice(0, 6);
    return (
      <Card className="h-full gap-3 p-5">
        <div>
          <h2 className="font-medium">{t("home.pickClient")}</h2>
          <p className="text-sm text-muted-foreground">{t("home.pickClientHint")}</p>
        </div>
        {clients === undefined ? (
          <Skeleton className="h-20 w-full" />
        ) : proposes.length === 0 ? (
          <Button variant="outline" className="self-start" render={<Link to="/clients" />}>
            {t("clients.newClient")}
          </Button>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {proposes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setClientId(c.id)}
                className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-left text-sm font-medium transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <EntityAvatar logo={c.logo} name={c.nom} size="sm" />
                <span className="truncate">{c.nom}</span>
              </button>
            ))}
          </div>
        )}
      </Card>
    );
  }

  const envs = [...(environnements ?? [])]
    .filter((e) => e.clientId === client.id)
    .sort((a, b) => Number(b.actif) - Number(a.actif) || (a.solution?.nom ?? "").localeCompare(b.solution?.nom ?? ""));
  const sante = new Map(Object.values(results).filter((r) => r.environnementId).map((r) => [r.environnementId!, r.result.status]));
  const dispo = new Map((availability ?? []).map((a) => [a.solutionId, a]));
  return (
    <Card className="h-full gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="flex items-center gap-2.5 font-medium">
          <EntityAvatar logo={client.logo} name={client.nom} size="sm" />
          {t("home.environmentsOf", { name: client.nom })}
        </h2>
        <div className="flex items-center gap-1">
          {envs.some((e) => e.actif) && (
            <Button variant="outline" size="sm" onClick={() => runGlobalCheck(client.id)} disabled={isGlobalRunning}>
              {isGlobalRunning ? <Loader2 className="animate-spin" /> : <Activity />}
              {t("healthCheck.checkAll")}
            </Button>
          )}
          <Button variant="ghost" size="sm" render={<Link to={`/clients/${client.id}`} />}>
            {t("home.openClient")} <ArrowRight />
          </Button>
        </div>
      </div>
      {envs.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">{t("clients.card.noEnvironment")}</p>
      ) : (
        <ul className="ih-stagger grid grid-cols-1 gap-x-4 p-2 md:grid-cols-2">
          {envs.map((env) => (
            <EnvironmentRow
              key={env.id}
              env={env}
              health={sante.get(env.id)}
              availability={dispo.get(env.solutionId)}
              onCheck={() => runEnvCheck(env.id)}
              checking={isGlobalRunning || runningEnvIds.includes(env.id)}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Raccourcis épinglés puis outils les plus ouverts (sans doublon) : une seule liste. */
function JumpBackIn({ raccourcis, onCustomize }: { raccourcis: NavEntry[]; onCustomize: () => void }) {
  const { t } = useTranslation();
  const outils = TOOLBOX_TOOLS.map((tool) => ({ href: tool.href, labelKey: tool.titleKey, icon: tool.icon, usage: getToolUsageCount(tool.href) }))
    .filter((o) => o.usage > 0 && !raccourcis.some((r) => r.href === o.href))
    .sort((a, b) => b.usage - a.usage)
    .slice(0, 3);
  const entrees = [...raccourcis.map((r) => ({ ...r, usage: 0 })), ...outils];
  return (
    <Card className="h-full gap-0 py-0">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="font-medium">{t("home.jumpBackIn")}</h2>
        <Button variant="ghost" size="sm" onClick={onCustomize}>
          <Settings2 /> {t("home.customize")}
        </Button>
      </div>
      {entrees.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">{t("home.noShortcut")}</p>
      ) : (
        <ul className="p-2">
          {entrees.map((e) => (
            <li key={e.href}>
              <Link to={e.href} className="group flex items-center gap-3 rounded-md px-2.5 py-2 text-sm hover:bg-muted/60">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <e.icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate">{t(e.labelKey)}</span>
                {e.usage > 0 && <span className="text-xs text-muted-foreground tabular-nums">{t("home.usageCount", { count: e.usage })}</span>}
                <ArrowRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Un kit installé mais incomplet : une ligne, pas une carte de kit (elles sont dans Solutions › Packs). */
function KitNudges() {
  const { t } = useTranslation();
  const { data: kits } = useQuery({ queryKey: KITS_QUERY, queryFn: listPlatformKits });
  const incomplets = (kits ?? []).filter((k) => kitState(k) === "partial");
  if (!incomplets.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm">
      <AlertTriangle aria-hidden className="size-4 text-warning" />
      <span className="flex-1">{t("home.kitsIncomplete", { names: incomplets.map((k) => k.label).join(", ") })}</span>
      <Button variant="link" size="inline" render={<Link to="/admin/packs" />}>
        {t("home.finishSetup")} <ArrowRight />
      </Button>
    </div>
  );
}

/** L'espace de travail en chiffres : une bande compacte, chaque chiffre ouvre son menu. */
function WorkspaceStats() {
  const { t } = useTranslation();
  const guide = useGuide();
  const { data: resume, isLoading } = useQuery({ queryKey: ["home-summary"], queryFn: getHomeSummary });
  const resumeGuide = useMemo(() => new Map(guide.sections.map((s) => [s.id, s.summary])), [guide]);
  const chiffres: Chiffre[] = [
    { guideId: "clients", entree: nav("/clients"), valeur: (s) => s.clients, detail: (s) => t("home.details.environments", { count: s.environnements, active: s.environnementsActifs }) },
    { guideId: "solutions", entree: nav("/admin/solutions"), valeur: (s) => s.solutions, detail: (s) => t("home.details.authMethods", { count: s.authMethods }) },
    { guideId: "apiCatalog", entree: nav("/admin/api-catalog"), valeur: (s) => s.apiRequests, detail: (s) => t("home.details.sequences", { count: s.apiSequences }) },
    { guideId: "capabilities", entree: nav("/admin/api-capabilities"), valeur: (s) => s.capabilities },
    { guideId: "dashboards", entree: nav("/admin/dashboards"), valeur: (s) => s.dashboards, detail: (s) => t("home.details.widgets", { count: s.widgets }) },
    { guideId: "procedures", entree: nav("/procedures"), valeur: (s) => s.procedures },
    // Les SCÉNARIOS (ce qui se conçoit et se conserve) ; un lot ne laisse aucune trace.
    { guideId: "bulk", entree: nav("/bulk-operations"), valeur: (s) => s.bulkScenarios },
    { guideId: "matrixTemplates", entree: nav("/admin/flow-matrix-templates"), valeur: (s) => s.flowMatrixTemplates, detail: (s) => t("home.details.flowMatrices", { count: s.flowMatrices }) },
  ];
  return (
    <section aria-labelledby="home-workspace" className="space-y-2">
      <h2 id="home-workspace" className="text-sm font-medium text-muted-foreground">{t("home.workspace")}</h2>
      <Card className="ih-stagger grid grid-cols-2 gap-0 divide-x divide-y overflow-hidden py-0 md:grid-cols-4 md:divide-y-0 [&>*:nth-child(n+5)]:md:border-t">
        {chiffres.map(({ guideId, entree, valeur, detail }) => (
          <Link key={guideId} to={entree.href} title={resumeGuide.get(guideId)} className="group flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-muted/50">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <entree.icon className="size-3.5" />
              {t(entree.labelKey)}
            </span>
            {isLoading || !resume ? (
              <Skeleton className="h-7 w-12" />
            ) : (
              <span className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums group-hover:text-primary">{valeur(resume)}</span>
                {detail && <span className="truncate text-xs text-muted-foreground">{detail(resume)}</span>}
              </span>
            )}
          </Link>
        ))}
      </Card>
    </section>
  );
}
