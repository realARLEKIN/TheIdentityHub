import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueries } from "@tanstack/react-query";
import { Building2, FileText, KeyRound, Puzzle, Search, Send, Server, type LucideIcon } from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useSolutions } from "@/hooks/useSolutions";
import { useAuthMethods } from "@/hooks/useAuthMethods";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useProcedures } from "@/hooks/useProcedures";
import { listApiRequests } from "@/lib/api";
import { TOOLBOX_TOOLS } from "@/lib/toolbox/tools";
import { EntityAvatar } from "@/components/EntityAvatar";
import { Input } from "@/components/ui/input";

type SearchResult = {
  type: "client" | "solution" | "authMethod" | "environnement" | "apiRequest" | "procedure" | "toolboxTool";
  id: string;
  title: string;
  subtitle?: string;
  href: string;
  logo?: string | null;
  /** Icône propre au résultat (ex. un outil Toolbox précis) — sinon, celle de son `type`. */
  icon?: LucideIcon;
};

const TYPE_ICONS: Record<SearchResult["type"], LucideIcon> = {
  client: Building2,
  solution: Puzzle,
  authMethod: KeyRound,
  environnement: Server,
  apiRequest: Send,
  procedure: FileText,
  toolboxTool: Search,
};

export function GlobalSearch() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const typeLabels: Record<SearchResult["type"], string> = {
    client: t("search.types.client"),
    solution: t("search.types.solution"),
    authMethod: t("search.types.authMethod"),
    environnement: t("search.types.environnement"),
    apiRequest: t("search.types.apiRequest"),
    procedure: t("search.types.procedure"),
    toolboxTool: t("search.types.toolboxTool"),
  };
  const { data: clients } = useClients();
  const { data: solutions } = useSolutions();
  const { data: authMethods } = useAuthMethods();
  const { data: environnements } = useEnvironnements();
  const { data: procedures } = useProcedures();

  // Les requêtes du catalogue sont cadrées par Solution : on interroge chaque Solution
  // pour les rendre cherchables globalement (mêmes clés de cache que useApiRequests).
  const apiRequestQueries = useQueries({
    queries: (solutions ?? []).map((s) => ({
      queryKey: ["api-requests", s.id],
      queryFn: () => listApiRequests(s.id),
    })),
  });

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Ctrl+K (⌘K) partout, et « / » hors d'un champ de saisie : la recherche au clavier.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allResults = useMemo<SearchResult[]>(() => {
    const results: SearchResult[] = [];

    for (const c of clients ?? []) {
      results.push({
        type: "client",
        id: c.id,
        title: c.nom,
        subtitle: c.description ?? undefined,
        href: `/clients/${c.id}`,
        logo: c.logo,
      });
    }
    for (const s of solutions ?? []) {
      results.push({
        type: "solution",
        id: s.id,
        title: s.nom,
        subtitle: s.authMethod?.nom,
        href: `/admin/solutions/${s.id}`,
        logo: s.logo,
      });
    }
    for (const am of authMethods ?? []) {
      results.push({
        type: "authMethod",
        id: am.id,
        title: am.nom,
        href: `/admin/auth-methods/${am.id}`,
      });
    }
    for (const env of environnements ?? []) {
      results.push({
        type: "environnement",
        id: env.id,
        title: `${env.classification} (${env.nomTenant})`,
        subtitle: `${env.client?.nom ?? ""} · ${env.solution?.nom ?? ""}`,
        href: `/clients/${env.clientId}/environnements/${env.id}`,
        logo: env.solution?.logo,
      });
    }
    (solutions ?? []).forEach((s, i) => {
      for (const r of apiRequestQueries[i]?.data ?? []) {
        results.push({
          type: "apiRequest",
          id: r.id,
          title: r.nom,
          subtitle: `${s.nom}${r.capability ? ` · ${r.capability.cle}` : ""}`,
          href: `/admin/api-catalog?solution=${s.id}&request=${r.id}`,
          logo: s.logo,
        });
      }
    });
    for (const p of procedures ?? []) {
      results.push({
        type: "procedure",
        id: p.id,
        title: p.nom,
        subtitle: [p.solution?.nom, ...p.tags].filter(Boolean).join(" · ") || undefined,
        href: `/procedures?procedure=${p.id}`,
      });
    }
    // Outils Toolbox : statiques (pas d'entité en base), cherchables au même titre que le
    // reste par cohérence — cf. lib/toolbox/tools.ts.
    for (const tool of TOOLBOX_TOOLS) {
      results.push({
        type: "toolboxTool",
        id: tool.href,
        title: t(tool.titleKey),
        subtitle: t(tool.descKey),
        href: tool.href,
        icon: tool.icon,
      });
    }

    return results;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, solutions, authMethods, environnements, procedures, apiRequestQueries.map((q) => q.dataUpdatedAt).join(",")]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    return allResults
      .map((r) => {
        const haystack = `${r.title} ${r.subtitle ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return null;
        const score = r.title.toLowerCase().startsWith(q) ? 0 : 1;
        return { ...r, score };
      })
      .filter((r): r is SearchResult & { score: number } => r !== null)
      .sort((a, b) => a.score - b.score || a.title.localeCompare(b.title))
      .slice(0, 8);
  }, [allResults, query]);

  function goTo(result: SearchResult) {
    navigate(result.href);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || matches.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      goTo(matches[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  return (
    <div className="relative w-80 shrink-0">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder={t("search.placeholder")}
        aria-label={t("search.label")}
        aria-keyshortcuts="Control+K"
        role="combobox"
        aria-expanded={open && query.trim() !== ""}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches.length ? `${listId}-${activeIndex}` : undefined}
        className="h-8 pr-14 pl-8"
      />
      <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border bg-muted px-1.5 font-sans text-[11px] text-muted-foreground">
        Ctrl K
      </kbd>

      {open && query.trim() !== "" && (
        <div className="absolute top-full z-50 mt-1 w-full overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md">
          {matches.length === 0 ? (
            <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t("search.noResults")}</p>
          ) : (
            <ul id={listId} role="listbox" aria-label={t("search.label")} className="max-h-96 overflow-y-auto py-1">
              {matches.map((result, index) => {
                const Icon = result.icon ?? TYPE_ICONS[result.type];
                return (
                  <li key={`${result.type}-${result.id}`} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}>
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => goTo(result)}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm ${
                        index === activeIndex ? "bg-accent text-accent-foreground" : ""
                      }`}
                    >
                      {result.logo !== undefined ? (
                        <EntityAvatar logo={result.logo} name={result.title} size="sm" />
                      ) : (
                        <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted">
                          <Icon aria-hidden className="size-3.5 text-muted-foreground" />
                        </div>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{result.title}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {result.subtitle && <span className="truncate">{result.subtitle}</span>}
                          <span className="shrink-0">· {typeLabels[result.type]}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
