import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowRight, BookOpen, Compass, Settings2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTour } from "@/components/tour/TourProvider";
import { PlatformKitCards } from "@/components/PlatformKits";
import { EntityAvatar } from "@/components/EntityAvatar";
import { EnvironmentRow } from "@/components/EnvironmentRow";
import { useConsole } from "@/contexts/console-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useVisualizerAvailability } from "@/hooks/useVisualizers";
import { useGuide } from "@/hooks/useGuide";
import { SHORTCUT_GROUPS, useHomeShortcuts } from "@/hooks/useHomeShortcuts";
import { getHomeSummary, type HomeSummary } from "@/lib/api";
import { ALL_NAV, type NavEntry } from "@/lib/navigation";
import { getToolUsageCount } from "@/lib/toolbox/preferences";
import { TOOLBOX_TOOLS } from "@/lib/toolbox/tools";

type CarteObjet = {
  /** Identifiant de la section du guide dont on reprend la phrase de résumé. */
  guideId: string;
  entree: NavEntry;
  valeur: (s: HomeSummary) => number;
  detail?: (s: HomeSummary) => string;
};

const nav = (href: string) => ALL_NAV.find((e) => e.href === href)!;

/**
 * Accueil : ce que contient l'outil, où aller, et comment s'y retrouver.
 *
 * Les phrases des cartes viennent du guide (même source que la visite guidée), les nombres
 * d'un seul appel serveur de décomptes.
 */
export function HomePage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.home") }]);
  const guide = useGuide();
  const { start } = useTour();
  const { raccourcis, hrefs, basculer } = useHomeShortcuts();
  const [personnalisation, setPersonnalisation] = useState(false);
  const { data: resume, isLoading } = useQuery({ queryKey: ["home-summary"], queryFn: getHomeSummary });

  const resumeGuide = useMemo(() => new Map(guide.sections.map((s) => [s.id, s.summary])), [guide]);

  const cartes: CarteObjet[] = [
    {
      guideId: "clients",
      entree: nav("/clients"),
      valeur: (s) => s.clients,
      detail: (s) => t("home.details.environments", { count: s.environnements, active: s.environnementsActifs }),
    },
    {
      guideId: "solutions",
      entree: nav("/admin/solutions"),
      valeur: (s) => s.solutions,
      detail: (s) => t("home.details.authMethods", { count: s.authMethods }),
    },
    {
      guideId: "apiCatalog",
      entree: nav("/admin/api-catalog"),
      valeur: (s) => s.apiRequests,
      detail: (s) => t("home.details.sequences", { count: s.apiSequences }),
    },
    { guideId: "capabilities", entree: nav("/admin/api-capabilities"), valeur: (s) => s.capabilities },
    {
      guideId: "dashboards",
      entree: nav("/admin/dashboards"),
      valeur: (s) => s.dashboards,
      detail: (s) => t("home.details.widgets", { count: s.widgets }),
    },
    { guideId: "procedures", entree: nav("/procedures"), valeur: (s) => s.procedures },
    // Le décompte est celui des SCÉNARIOS (ce qui se conçoit et se conserve) ; un lot, lui,
    // ne laisse aucune trace.
    { guideId: "bulk", entree: nav("/bulk-operations"), valeur: (s) => s.bulkScenarios },
    {
      guideId: "matrixTemplates",
      entree: nav("/admin/flow-matrix-templates"),
      valeur: (s) => s.flowMatrixTemplates,
      detail: (s) => t("home.details.flowMatrices", { count: s.flowMatrices }),
    },
    {
      guideId: "toolbox",
      entree: nav("/toolbox"),
      valeur: () => TOOLBOX_TOOLS.length,
      detail: () => t("home.details.tools"),
    },
  ];

  // Compteur d'usage déjà tenu par la Toolbox : on en tire les trois outils les plus ouverts.
  const outilsFrequents = TOOLBOX_TOOLS.map((tool) => ({ tool, usage: getToolUsageCount(tool.href) }))
    .filter((o) => o.usage > 0)
    .sort((a, b) => b.usage - a.usage)
    .slice(0, 3);

  return (
    <div className="space-y-8">
      <PageHeader
        title={t("home.title")}
        description={t("home.description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" render={<Link to="/guide" />}>
              <BookOpen /> {t("home.openGuide")}
            </Button>
            <Button type="button" onClick={start}>
              <Compass /> {t("home.startTour")}
            </Button>
          </div>
        }
      />

      <ActiveClientSection />

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted-foreground">{t("home.glance")}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cartes.map(({ guideId, entree, valeur, detail }) => (
            // La phrase du guide n'est plus écrite sur la carte (l'accueil doit se parcourir
            // d'un coup d'œil), mais reste en infobulle : l'information n'est pas perdue,
            // seulement mise au second plan.
            <Link key={guideId} to={entree.href} className="group" title={resumeGuide.get(guideId)}>
              <Card className="h-full transition-shadow group-hover:shadow-md">
                <CardContent className="flex h-full flex-col gap-2 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <entree.icon className="size-4 text-muted-foreground" />
                      {t(entree.labelKey)}
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  {isLoading || !resume ? (
                    <Skeleton className="h-8 w-16" />
                  ) : (
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-semibold tabular-nums">{valeur(resume)}</span>
                      {detail && <span className="text-xs text-muted-foreground">{detail(resume)}</span>}
                    </div>
                  )}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="home-kits">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="home-kits" className="text-sm font-medium text-muted-foreground">{t("kits.title")}</h2>
            <p className="text-xs text-muted-foreground">{t("kits.hint")}</p>
          </div>
          <Button variant="ghost" size="sm" render={<Link to="/admin/packs" />}>
            {t("home.browsePacks")} <ArrowRight />
          </Button>
        </div>
        <PlatformKitCards />
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">{t("home.shortcuts")}</h2>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPersonnalisation(true)}>
            <Settings2 /> {t("home.customize")}
          </Button>
        </div>
        {raccourcis.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("home.noShortcut")}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {raccourcis.map((r) => (
              <Button key={r.href} type="button" variant="outline" render={<Link to={r.href} />}>
                <r.icon /> {t(r.labelKey)}
              </Button>
            ))}
          </div>
        )}
      </section>

      {outilsFrequents.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">{t("home.mostUsedTools")}</h2>
          <div className="flex flex-wrap gap-2">
            {outilsFrequents.map(({ tool, usage }) => (
              <Button key={tool.href} type="button" variant="outline" render={<Link to={tool.href} />}>
                <tool.icon /> {t(tool.titleKey)}
                <span className="text-xs text-muted-foreground tabular-nums">{t("home.usageCount", { count: usage })}</span>
              </Button>
            ))}
          </div>
        </section>
      )}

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
                  <label
                    key={e.href}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted/60"
                  >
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

/**
 * Client actif (barre du haut) : ses environnements, leur dernière santé connue et leurs
 * raccourcis, en tête de l'accueil. Rien quand « Tous les clients » est choisi.
 */
function ActiveClientSection() {
  const { t } = useTranslation();
  const { client } = useActiveClient();
  const { data: environnements } = useEnvironnements(client ? { clientId: client.id } : undefined);
  const { data: availability } = useVisualizerAvailability();
  const { results } = useConsole();
  if (!client) return null;

  const envs = [...(environnements ?? [])]
    .filter((e) => e.clientId === client.id)
    .sort((a, b) => Number(b.actif) - Number(a.actif) || (a.solution?.nom ?? "").localeCompare(b.solution?.nom ?? ""));
  const sante = new Map(Object.values(results).filter((r) => r.environnementId).map((r) => [r.environnementId!, r.result.status]));
  const dispo = new Map((availability ?? []).map((a) => [a.solutionId, a]));

  return (
    <section className="space-y-3" aria-labelledby="home-active-client">
      <div className="flex items-center justify-between gap-2">
        <h2 id="home-active-client" className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <EntityAvatar logo={client.logo} name={client.nom} size="sm" />
          {t("home.activeClient", { name: client.nom })}
        </h2>
        <Button variant="ghost" size="sm" render={<Link to={`/clients/${client.id}`} />}>
          {t("home.openClient")} <ArrowRight />
        </Button>
      </div>
      {envs.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("clients.card.noEnvironment")}</p>
      ) : (
        <Card className="py-0">
          <ul className="grid grid-cols-1 gap-x-4 p-1.5 md:grid-cols-2 xl:grid-cols-3">
            {envs.map((env) => (
              <EnvironmentRow key={env.id} env={env} health={sante.get(env.id)} availability={dispo.get(env.solutionId)} />
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
