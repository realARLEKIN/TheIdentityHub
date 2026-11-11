import { Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AppBreadcrumbs } from "./AppBreadcrumbs";
import { GlobalSearch } from "./GlobalSearch";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { ZoomControl } from "./ZoomControl";
import { ConsoleFooter } from "./ConsoleFooter";
import { AssistantLauncher } from "@/components/assistant/AssistantPanel";
import { BreadcrumbProvider } from "@/contexts/breadcrumb-context";
import { ConsoleProvider } from "@/contexts/console-context";
import { AppLogo } from "@/components/AppLogo";
import { bienvenueFaite } from "@/lib/firstRun";
import { TourProvider } from "@/components/tour/TourProvider";
import { ADMIN_NAV, API_NAV, GUIDE_NAV, MAIN_NAV, VISUALIZERS_NAV } from "@/lib/navigation";

function isActivePath(current: string, target: string) {
  if (target === "/") return current === "/";
  return current === target || current.startsWith(`${target}/`);
}

export function AppShell() {
  const location = useLocation();
  const { t } = useTranslation();
  // Lu une fois au montage : l'écran de bienvenue écrit le drapeau avant de naviguer ici.
  const [bienvenue] = useState(bienvenueFaite);

  /*
   * Remet le défilement en haut à chaque navigation. Le conteneur de défilement est le <main>,
   * pas la fenêtre : ni le navigateur ni `ScrollRestoration` de React Router (qui ne gère que
   * `window`) ne le réinitialisent. Sans cela, quitter une page défilée ouvre la suivante à
   * mi-hauteur — et l'animation d'entrée rendrait le décalage d'autant plus visible.
   */
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Entrées décrites une seule fois (lib/navigation.ts), partagées avec l'accueil et la visite.
  const mainNav = MAIN_NAV.map((e) => ({ ...e, label: t(e.labelKey) }));
  const apiNav = API_NAV.map((e) => ({ ...e, label: t(e.labelKey) }));
  const visualizersNav = VISUALIZERS_NAV.map((e) => ({ ...e, label: t(e.labelKey) }));
  const adminNav = ADMIN_NAV.map((e) => ({ ...e, label: t(e.labelKey) }));

  // Premier lancement : langue et thème d'abord (après les hooks, qui ne doivent pas être
  // appelés conditionnellement).
  if (!bienvenue) return <Navigate to="/welcome" replace />;

  return (
    <BreadcrumbProvider>
      <ConsoleProvider>
      <TourProvider>
      {/* Hauteur figée (et non `min-h-svh` par défaut) : c'est ce qui fait du <main> le
          conteneur de défilement et garde la console collée en bas, ouverte ou repliée.
          Sans cela, une page longue fait défiler le document entier et la console sort de l'écran. */}
      <SidebarProvider className="h-svh overflow-hidden">
        {/* Lien d'évitement : au premier Tab, saute la vingtaine de liens du menu. */}
        <a
          href="#main-content"
          className="sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-2"
        >
          {t("nav.skipToContent")}
        </a>
        <Sidebar collapsible="icon">
          {/* `contents` : repères (navigation, préférences) sans toucher à la mise en page de la sidebar. */}
          <nav aria-label={t("nav.mainLabel")} className="contents">
          <SidebarHeader className="px-3 py-3 group-data-[collapsible=icon]:px-0">
            <div className="flex w-full items-center gap-2 px-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
              <AppLogo className="size-7" />
              <span className="text-sm font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
                {t("app.name")}
              </span>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {mainNav.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link to={item.href} aria-current={isActivePath(location.pathname, item.href) ? "page" : undefined} />}
                        isActive={isActivePath(location.pathname, item.href)}
                        tooltip={item.label}
                        data-tour={item.tour}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>{t("nav.apis")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {apiNav.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link to={item.href} aria-current={isActivePath(location.pathname, item.href) ? "page" : undefined} />}
                        isActive={isActivePath(location.pathname, item.href)}
                        tooltip={item.label}
                        data-tour={item.tour}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>{t("nav.visualizers")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visualizersNav.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link to={item.href} aria-current={isActivePath(location.pathname, item.href) ? "page" : undefined} />}
                        isActive={isActivePath(location.pathname, item.href)}
                        tooltip={item.label}
                        data-tour={item.tour}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>{t("nav.administration")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {adminNav.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link to={item.href} aria-current={isActivePath(location.pathname, item.href) ? "page" : undefined} />}
                        isActive={isActivePath(location.pathname, item.href)}
                        tooltip={item.label}
                        data-tour={item.tour}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          </nav>
          <section aria-label={t("nav.preferences")} className="contents">
          <SidebarFooter>
            <SidebarMenu>
              {/* Guide d'aide : au-dessus du thème, toujours à portée quel que soit l'écran. */}
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<Link to={GUIDE_NAV.href} aria-current={isActivePath(location.pathname, GUIDE_NAV.href) ? "page" : undefined} />}
                  isActive={isActivePath(location.pathname, GUIDE_NAV.href)}
                  tooltip={t(GUIDE_NAV.labelKey)}
                  data-tour={GUIDE_NAV.tour}
                >
                  <GUIDE_NAV.icon />
                  <span>{t(GUIDE_NAV.labelKey)}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <ZoomControl />
              </SidebarMenuItem>
              <SidebarMenuItem>
                <ThemeSwitcher />
              </SidebarMenuItem>
              <SidebarMenuItem>
                <LanguageSwitcher />
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
          </section>
        </Sidebar>
        {/* `min-w-0` est indispensable : SidebarInset est `w-full` dans un flex en ligne,
            donc sans lui il réclame 100% de la largeur EN PLUS de la sidebar et déborde.
            Combiné à l'overflow-hidden du wrapper, ce débordement rognerait le contenu
            (bouton d'enregistrement inatteignable) au lieu de l'adapter. */}
        <SidebarInset className="min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            {/* <header> hors de <main> : repère « bannière » (fil d'Ariane, recherche). */}
            <SidebarTrigger />
            <Separator orientation="vertical" className="mr-1 h-4" />
            <div className="min-w-0 flex-1">
              <AppBreadcrumbs />
            </div>
            <div className="ml-auto flex shrink-0 items-center" data-tour="header-search">
              <GlobalSearch />
            </div>
          </header>
          {/* Enveloppe positionnée : le lanceur de l'assistant s'ancre au coin bas-droit de la zone
              de contenu, au-dessus de la console — jamais recouvert par elle, ouverte ou repliée. */}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <main ref={mainRef} id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-auto p-6 outline-none">
            {/*
             * Transition d'entrée de page. Le `key` sur le chemin force le remontage à chaque
             * navigation — y compris entre deux fiches d'une même route (/clients/a -> /clients/b),
             * où React Router garderait sinon le composant monté. Volontairement indexé sur
             * `pathname` seul : inclure la query relancerait l'animation à chaque changement de
             * filtre, alors que la page, elle, ne change pas.
             *
             * Le conteneur REPREND le contrat de hauteur du <main> (`flex flex-col flex-1
             * min-h-0`) : une quinzaine d'écrans s'appuient sur cette chaîne pour leurs zones de
             * défilement internes, qu'un simple <div> intercalé ferait s'effondrer.
             *
             * Durée courte (200 ms) : les pages enchaînent ensuite sur leurs propres squelettes
             * de chargement, et une entrée plus longue donnerait deux mouvements successifs.
             */}
            {/*
             * La frontière de suspension ENVELOPPE le conteneur animé, et non l'inverse.
             *
             * Les pages étant chargées à la demande (voir App.tsx), la première visite d'un
             * écran suspend le rendu. Avec l'ordre inverse, le conteneur se montait aussitôt
             * autour du squelette d'attente : son animation d'entrée — qui ne joue qu'à la
             * création de l'élément — était donc terminée quand le code de la page arrivait,
             * et celle-ci apparaissait sans transition. D'où le symptôme « la transition ne
             * marche que la deuxième fois » (la deuxième fois, le morceau est en cache, il n'y
             * a plus de suspension). Ici le conteneur ne naît qu'avec la page : l'animation
             * accompagne toujours du contenu réel, chargé ou non.
             */}
            <Suspense
              fallback={
                <div className="flex min-h-0 flex-1 flex-col">
                  <Skeleton className="h-full min-h-64 w-full" />
                </div>
              }
            >
              <div
                key={location.pathname}
                className="flex min-h-0 flex-1 flex-col duration-200 ease-out animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
              >
                <Outlet />
              </div>
            </Suspense>
          </main>
          <AssistantLauncher />
          </div>
          {/* Enveloppe neutre (`shrink-0`) : seulement une cible pour la visite guidée. */}
          <div className="shrink-0" data-tour="console">
            <ConsoleFooter />
          </div>
        </SidebarInset>
      </SidebarProvider>
      </TourProvider>
      </ConsoleProvider>
    </BreadcrumbProvider>
  );
}
