import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueries } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  Clock,
  FileText,
  KeyRound,
  Play,
  Puzzle,
  Search,
  Send,
  Server,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useSolutions } from "@/hooks/useSolutions";
import { useAuthMethods } from "@/hooks/useAuthMethods";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useProcedures } from "@/hooks/useProcedures";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useConsole } from "@/contexts/console-context";
import { listApiRequests } from "@/lib/api";
import { ALL_NAV } from "@/lib/navigation";
import { TOOLBOX_TOOLS } from "@/lib/toolbox/tools";
import { ajouterRecent, filtrerRecherche, type SearchGroup, type Searchable } from "@/lib/globalSearch";
import { EntityAvatar } from "@/components/EntityAvatar";
import { HealthStatusBadge } from "@/components/HealthStatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { HealthStatus } from "@/lib/types";

type RowAction = { label: string; icon: LucideIcon; run: () => void };

type Entry = Searchable & {
  /** Ouvrir = naviguer vers `href`, ou exécuter `run` (entrées du groupe « Actions »). */
  href?: string;
  run?: () => void;
  logo?: string | null;
  /** Nom d'où tirer les initiales de l'avatar, quand le titre n'en donne pas de lisibles. */
  avatarName?: string;
  icon?: LucideIcon;
  health?: HealthStatus;
  checking?: boolean;
  /** Actions directes sur le résultat, atteintes à la souris ou par Tab. */
  actions?: RowAction[];
};

const GROUP_ICONS: Record<SearchGroup, LucideIcon> = {
  client: Building2,
  environment: Server,
  page: FileText,
  action: Activity,
  solution: Puzzle,
  apiRequest: Send,
  procedure: FileText,
  toolboxTool: Search,
  authMethod: KeyRound,
};

const CLE_RECENTS = "ih.search.recents";

function lireRecents(): string[] {
  try {
    const brut = JSON.parse(localStorage.getItem(CLE_RECENTS) ?? "[]");
    return Array.isArray(brut) ? brut.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Palette de recherche (Ctrl K, ou « / » hors d'un champ) : clients, environnements, écrans,
 * actions et contenus de configuration, groupés par type. Les résultats portent leurs propres
 * actions (lancer la supervision, vérifier la santé, rendre un client actif) pour agir sans
 * ouvrir la fiche d'abord. Vide, elle propose les dernières entrées ouvertes.
 */
/** Ouvre la recherche depuis une autre page : `window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))`. */
export const OPEN_SEARCH_EVENT = "ih:open-search";

export function GlobalSearch() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { data: clients } = useClients();
  const { data: solutions } = useSolutions();
  const { data: authMethods } = useAuthMethods();
  const { data: environments } = useEnvironnements();
  const { data: procedures } = useProcedures();
  const { clientId, client: activeClient, setClientId } = useActiveClient();
  const { results: health, runningEnvIds, isGlobalRunning, runEnvCheck, runGlobalCheck } = useConsole();

  // Les requêtes du catalogue sont cadrées par Solution : on interroge chaque Solution
  // pour les rendre cherchables globalement (mêmes clés de cache que useApiRequests).
  const apiRequestQueries = useQueries({
    queries: (solutions ?? []).map((s) => ({
      queryKey: ["api-requests", s.id],
      queryFn: () => listApiRequests(s.id),
    })),
  });

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  /** -1 = ouvrir le résultat ; sinon, l'index de l'action de la ligne active choisie par Tab. */
  const [actionIndex, setActionIndex] = useState(-1);
  const [recents, setRecents] = useState(lireRecents);
  const listId = useId();

  // Ctrl+K (⌘K) partout, et « / » hors d'un champ de saisie : la recherche au clavier.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const ouvrir = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, ouvrir);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, ouvrir);
    };
  }, []);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    const envCount = new Map<string, number>();
    for (const env of environments ?? []) envCount.set(env.clientId, (envCount.get(env.clientId) ?? 0) + 1);

    for (const c of clients ?? []) {
      out.push({
        group: "client",
        key: `client:${c.id}`,
        title: c.name,
        subtitle: [c.description, t("search.envCount", { count: envCount.get(c.id) ?? 0 })].filter(Boolean).join(" · "),
        href: `/clients/${c.id}`,
        logo: c.logo,
        actions: c.id === clientId ? [] : [{ label: t("search.makeActive"), icon: UserCheck, run: () => setClientId(c.id) }],
      });
    }
    for (const env of environments ?? []) {
      const status = health[env.id]?.result.status;
      out.push({
        group: "environment",
        key: `environnement:${env.id}`,
        // Lisible d'un coup d'œil : la solution et la classe d'abord, le tenant et la santé ensuite.
        title: `${env.solution?.name ?? ""} · ${env.classification}`,
        subtitle: [
          env.tenantName,
          env.client?.name,
          status ? t(`healthCheck.status.${status}`) : t("search.neverChecked"),
        ]
          .filter(Boolean)
          .join(" · "),
        href: `/clients/${env.clientId}/environments/${env.id}`,
        logo: env.solution?.logo,
        avatarName: env.solution?.name,
        health: status,
        checking: isGlobalRunning || runningEnvIds.includes(env.id),
        actions: env.active
          ? [
              {
                label: t("search.runSupervision"),
                icon: Play,
                run: () => navigate(`/supervision?clientId=${env.clientId}&environnementId=${env.id}&autorun=1`),
              },
              { label: t("search.check"), icon: Activity, run: () => void runEnvCheck(env.id) },
            ]
          : [],
      });
    }
    for (const nav of ALL_NAV) {
      out.push({ group: "page", key: `page:${nav.href}`, title: t(nav.labelKey), href: nav.href, icon: nav.icon });
    }
    out.push({
      group: "action",
      key: "action:checkAll",
      title: activeClient ? t("search.checkClient", { client: activeClient.name }) : t("search.checkEverything"),
      run: () => void runGlobalCheck(clientId || undefined),
      icon: Activity,
    });
    for (const s of solutions ?? []) {
      out.push({
        group: "solution",
        key: `solution:${s.id}`,
        title: s.name,
        subtitle: s.authMethod?.name,
        href: `/admin/solutions/${s.id}`,
        logo: s.logo,
      });
    }
    for (const am of authMethods ?? []) {
      out.push({ group: "authMethod", key: `authMethod:${am.id}`, title: am.name, href: `/admin/auth-methods/${am.id}` });
    }
    (solutions ?? []).forEach((s, i) => {
      for (const r of apiRequestQueries[i]?.data ?? []) {
        out.push({
          group: "apiRequest",
          key: `apiRequest:${r.id}`,
          title: r.name,
          subtitle: `${s.name}${r.capability ? ` · ${r.capability.key}` : ""}`,
          href: `/admin/api-catalog?solution=${s.id}&request=${r.id}`,
          logo: s.logo,
          avatarName: s.name,
        });
      }
    });
    for (const p of procedures ?? []) {
      out.push({
        group: "procedure",
        key: `procedure:${p.id}`,
        title: p.name,
        subtitle: [p.solution?.name, ...p.tags].filter(Boolean).join(" · ") || undefined,
        href: `/procedures?procedure=${p.id}`,
      });
    }
    // Outils Toolbox : statiques (pas d'entité en base), cherchables au même titre que le reste.
    for (const tool of TOOLBOX_TOOLS) {
      out.push({
        group: "toolboxTool",
        key: `toolboxTool:${tool.href}`,
        title: t(tool.titleKey),
        subtitle: t(tool.descKey),
        href: tool.href,
        icon: tool.icon,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    clients,
    solutions,
    authMethods,
    environments,
    procedures,
    health,
    runningEnvIds,
    isGlobalRunning,
    clientId,
    activeClient,
    t,
    apiRequestQueries.map((q) => q.dataUpdatedAt).join(","),
  ]);

  // Saisie vide : les dernières entrées ouvertes, puis les actions — jamais une palette muette.
  const groups = useMemo<{ group: SearchGroup | "recent"; items: Entry[] }[]>(() => {
    if (query.trim()) return filtrerRecherche(entries, query);
    const parCle = new Map(entries.map((e) => [e.key, e]));
    const recentes = recents.map((k) => parCle.get(k)).filter((e): e is Entry => !!e);
    return [
      ...(recentes.length ? [{ group: "recent" as const, items: recentes }] : []),
      { group: "action" as const, items: entries.filter((e) => e.group === "action") },
    ];
  }, [entries, query, recents]);

  const flat = groups.flatMap((g) => g.items);
  const active = flat[activeIndex];

  function close() {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
    setActionIndex(-1);
  }

  function execute(entry: Entry, action = -1) {
    const suivants = ajouterRecent(recents, entry.key);
    setRecents(suivants);
    localStorage.setItem(CLE_RECENTS, JSON.stringify(suivants));
    close();
    const a = entry.actions?.[action];
    if (a) a.run();
    else if (entry.run) entry.run();
    else if (entry.href) navigate(entry.href);
  }

  function move(index: number) {
    setActiveIndex(index);
    setActionIndex(-1);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (flat.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move((activeIndex + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move((activeIndex - 1 + flat.length) % flat.length);
    } else if (e.key === "Tab") {
      // Tab parcourt les actions de la ligne active, puis revient à « ouvrir ».
      const n = active?.actions?.length ?? 0;
      e.preventDefault();
      if (n) setActionIndex((i) => ((i + 1 + (e.shiftKey ? n : 1)) % (n + 1)) - 1);
    } else if (e.key === "Enter" && active) {
      e.preventDefault();
      execute(active, actionIndex);
    }
  }

  const groupLabel = (g: SearchGroup | "recent") => t(`search.groups.${g}`);

  let index = -1;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        aria-label={t("search.label")}
        aria-keyshortcuts="Control+K"
        className="h-8 w-9 justify-start gap-2 px-2.5 font-normal text-muted-foreground sm:w-64"
      >
        <Search aria-hidden className="size-4" />
        <span className="hidden flex-1 truncate text-left sm:inline">{t("search.placeholder")}</span>
        <kbd aria-hidden className="hidden rounded border bg-muted px-1.5 font-sans text-[11px] sm:inline">
          Ctrl K
        </kbd>
      </Button>

      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <DialogContent showCloseButton={false} className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">{t("search.label")}</DialogTitle>
          <div className="flex items-center gap-2 border-b px-3">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                move(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={t("search.palettePlaceholder")}
              aria-label={t("search.label")}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
              className="h-11 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            <kbd aria-hidden className="rounded border bg-muted px-1.5 font-sans text-[11px] text-muted-foreground">Esc</kbd>
          </div>

          <div id={listId} role="listbox" aria-label={t("search.label")} className="max-h-[60vh] overflow-y-auto p-1">
            {flat.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("search.noResults")}</p>
            ) : (
              groups.map((g) => (
                <div key={g.group} role="group" aria-label={groupLabel(g.group)} className="py-1">
                  <p aria-hidden className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {groupLabel(g.group)}
                  </p>
                  {g.items.map((entry) => {
                    index += 1;
                    const i = index;
                    const isActive = i === activeIndex;
                    return (
                      <Row
                        key={entry.key}
                        id={`${listId}-${i}`}
                        entry={entry}
                        recent={g.group === "recent"}
                        typeLabel={g.group === "recent" ? t(`search.types.${entry.group}`) : undefined}
                        active={isActive}
                        actionIndex={isActive ? actionIndex : -1}
                        onHover={() => i !== activeIndex && move(i)}
                        onRun={(a) => execute(entry, a)}
                      />
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div aria-hidden className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Hint keys="↑↓">{t("search.hints.move")}</Hint>
            <Hint keys="↵">{t("search.hints.open")}</Hint>
            <Hint keys="Tab">{t("search.hints.actions")}</Hint>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Hint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <kbd className="rounded border bg-background px-1.5 font-sans text-[11px]">{keys}</kbd>
      {children}
    </span>
  );
}

function Row({
  id,
  entry,
  recent,
  typeLabel,
  active,
  actionIndex,
  onHover,
  onRun,
}: {
  id: string;
  entry: Entry;
  recent: boolean;
  typeLabel?: string;
  active: boolean;
  actionIndex: number;
  onHover: () => void;
  onRun: (action: number) => void;
}) {
  const Icon = recent ? Clock : (entry.icon ?? GROUP_ICONS[entry.group]);
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      onMouseMove={onHover}
      // `mousedown` empêché : le champ garde le focus, et donc le clavier.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onRun(-1)}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm",
        active && "bg-accent text-accent-foreground",
        active && actionIndex === -1 && "ring-1 ring-primary/40"
      )}
    >
      {entry.logo !== undefined && !recent ? (
        <EntityAvatar logo={entry.logo} name={entry.avatarName ?? entry.title} size="sm" />
      ) : (
        <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted">
          <Icon aria-hidden className="size-3.5 text-muted-foreground" />
        </div>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{entry.title}</span>
        {(entry.subtitle || typeLabel) && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {(entry.health || entry.checking) && (
              <HealthStatusBadge status={entry.health} loading={entry.checking} showLabel={false} />
            )}
            <span className="truncate">{[typeLabel, entry.subtitle].filter(Boolean).join(" · ")}</span>
          </span>
        )}
      </span>
      {/* Actions visibles sur la ligne active seulement : la liste reste calme au survol. */}
      {active &&
        entry.actions?.map((a, n) => (
          <Button
            key={a.label}
            type="button"
            size="xs"
            variant={actionIndex === n ? "default" : "outline"}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onRun(n);
            }}
          >
            <a.icon aria-hidden /> {a.label}
          </Button>
        ))}
    </div>
  );
}
