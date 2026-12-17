import { Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { ChevronRight, Settings2 } from "lucide-react";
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
import { ClientSwitcher } from "./ClientSwitcher";
import { DisplayMenu } from "./DisplayMenu";
import { ConsoleFooter } from "./ConsoleFooter";
import { AssistantLauncher } from "@/components/assistant/AssistantPanel";
import { BreadcrumbProvider } from "@/contexts/breadcrumb-context";
import { ConsoleProvider } from "@/contexts/console-context";
import { AppLogo } from "@/components/AppLogo";
import { bienvenueFaite } from "@/lib/firstRun";
import { TourProvider } from "@/components/tour/TourProvider";
import { CONFIG_NAV, EXPLORE_NAV, GUIDE_NAV, MAIN_NAV, SETTINGS_NAV, pageTransitionKey, type NavEntry } from "@/lib/navigation";

/** Délai avant d'afficher le squelette d'attente d'une page chargée à la demande. */
const DELAI_SQUELETTE_MS = 200;

/**
 * Squelette d'attente différé : un morceau de page qui arrive en moins de 200 ms ne fait
 * jamais clignoter un grand bloc gris avant le contenu ; au-delà, l'attente reste signalée.
 */
function PageFallback() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const minuteur = window.setTimeout(() => setVisible(true), DELAI_SQUELETTE_MS);
    return () => window.clearTimeout(minuteur);
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {visible && <Skeleton className="h-full min-h-64 w-full duration-(--motion-base) ease-standard animate-in fade-in-0" />}
    </div>
  );
}

function isActivePath(current: string, target: string) {
  if (target === "/") return current === "/";
  return current === target || current.startsWith(`${target}/`);
}

/** L'entrée est active sur son écran et sur ceux qu'elle regroupe en onglets. */
function isActiveEntry(current: string, entry: NavEntry) {
  return [entry.href, ...(entry.also ?? [])].some((href) => isActivePath(current, href));
}

function NavLinks({ entries, pathname }: { entries: NavEntry[]; pathname: string }) {
  const { t } = useTranslation();
  return (
    <SidebarMenu>
      {entries.map((item) => (
        <SidebarMenuItem key={item.href}>
          <SidebarMenuButton
            render={<Link to={item.href} aria-current={isActiveEntry(pathname, item) ? "page" : undefined} />}
            isActive={isActiveEntry(pathname, item)}
            // Entrée active à la couleur principale : la barre suit le Branding.
            className="data-active:bg-sidebar-primary/25 data-active:shadow-[inset_3px_0_0_var(--sidebar-primary)]"
            tooltip={t(item.labelKey)}
            data-tour={item.tour}
          >
            <item.icon />
            <span>{t(item.labelKey)}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

const CLE_CONFIG = "nav.config.open";

/**
 * Section « Configuration », repliée par défaut. Un <details> natif plutôt qu'un état React seul :
 * la visite guidée peut l'ouvrir de façon synchrone avant de mesurer sa cible, et l'élément
 * annonce déjà son état ouvert/fermé aux lecteurs d'écran.
 */
function ConfigSection({ pathname }: { pathname: string }) {
  const { t } = useTranslation();
  const dedans = CONFIG_NAV.some((e) => isActiveEntry(pathname, e));
  const [ouverte, setOuverte] = useState(() => dedans || localStorage.getItem(CLE_CONFIG) === "1");
  // Arriver sur un écran de configuration (raccourci, recherche) déplie la section : l'entrée active reste visible.
  useEffect(() => {
    if (dedans) setOuverte(true);
  }, [dedans]);

  return (
    <SidebarGroup>
      <details
        open={ouverte}
        onToggle={(e) => {
          const open = e.currentTarget.open;
          setOuverte(open);
          localStorage.setItem(CLE_CONFIG, open ? "1" : "0");
        }}
        className="group/config"
      >
        <summary className="flex h-8 list-none items-center gap-2 rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 ring-sidebar-ring outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0 [&::-webkit-details-marker]:hidden">
          <Settings2 aria-hidden className="hidden size-4 shrink-0 group-data-[collapsible=icon]:block" />
          <span className="flex-1 group-data-[collapsible=icon]:sr-only">{t("nav.configuration")}</span>
          <ChevronRight aria-hidden className="size-3.5 shrink-0 transition-transform group-open/config:rotate-90 group-data-[collapsible=icon]:hidden" />
        </summary>
        <SidebarGroupContent className="pt-1">
          <NavLinks entries={CONFIG_NAV} pathname={pathname} />
        </SidebarGroupContent>
      </details>
    </SidebarGroup>
  );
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
          {/* Entrées décrites une seule fois (lib/navigation.ts), partagées avec l'accueil et la visite. */}
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <NavLinks entries={MAIN_NAV} pathname={location.pathname} />
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>{t("nav.explore")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <NavLinks entries={EXPLORE_NAV} pathname={location.pathname} />
              </SidebarGroupContent>
            </SidebarGroup>

            <ConfigSection pathname={location.pathname} />
          </SidebarContent>
          </nav>
          <nav aria-label={t("nav.footerLabel")} className="contents">
          <SidebarFooter>
            <NavLinks entries={[GUIDE_NAV, SETTINGS_NAV]} pathname={location.pathname} />
            <SidebarMenu>
              <SidebarMenuItem>
                <DisplayMenu />
              </SidebarMenuItem>
            </SidebarMenu>
            {/* Mention de propriété, visible sur chaque page ; masquée quand la barre est réduite aux icônes. */}
            <p className="truncate px-2 pt-1 text-[11px] text-muted-foreground group-data-[collapsible=icon]:hidden" title={t("nav.copyright")}>
              {t("nav.copyright")}
            </p>
          </SidebarFooter>
          </nav>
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
            <ClientSwitcher />
            <div className="flex shrink-0 items-center" data-tour="header-search">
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
             * Les onglets d'une même section (Solutions, Catalogue d'API, Réglages) partagent une clé
             * (`pageTransitionKey`) : changer d'onglet ne fait pas glisser la barre d'onglets.
             *
             * Durée courte (jeton « base », 180 ms) : les pages enchaînent ensuite sur leurs propres squelettes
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
            <Suspense fallback={<PageFallback />}>
              <div
                key={pageTransitionKey(location.pathname)}
                className="flex min-h-0 flex-1 flex-col duration-(--motion-base) ease-standard animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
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
