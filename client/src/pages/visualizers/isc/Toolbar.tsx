import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IscIdentityModel, IscMechanism } from "@/lib/visualizers";
import { ALL_MECHANISMS, MECH_COLOR } from "./lineage";
import { KindIcon } from "./FlowCanvas";
import { buildIndex, search, type SearchHit } from "./search";
import type { Workspace } from "./useWorkspace";

const GROUPS: SearchHit["kind"][] = ["identity", "source", "target", "transform", "rule"];

/** Barre commune aux vues Flux et Matrice : recherche, profil d'identité, couches de provisioning. */
export function Toolbar({
  model,
  ws,
  onPick,
  legend = false,
}: {
  model: IscIdentityModel;
  ws: Workspace;
  onPick: (port: string, intent: "up" | "down" | null) => void;
  legend?: boolean;
}) {
  const { t } = useTranslation();
  const present = useMemo(() => {
    const s = new Set<IscMechanism>();
    for (const e of model.edges) e.mechanisms?.forEach((m) => s.add(m));
    for (const n of model.nodes) n.rows?.forEach((r) => r.mechanisms?.forEach((m) => s.add(m)));
    return ALL_MECHANISMS.filter((m) => s.has(m));
  }, [model]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchBox model={model} ws={ws} onPick={onPick} />
      <select
        id="isc-profile"
        aria-label={t("visualizer.isc.flow.profile")}
        value={ws.profileId}
        onChange={(e) => ws.setProfileId(e.target.value)}
        className="h-8 rounded-md border bg-background px-2 text-sm"
      >
        <option value="all">{t("visualizer.isc.flow.allProfiles")}</option>
        {model.profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.authoritativeSourceName ? `${p.name} (${p.authoritativeSourceName})` : p.name}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("visualizer.isc.flow.layers")}>
        {present.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={ws.layers.has(m)}
            onClick={() => ws.toggleLayer(m)}
            className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs", ws.layers.has(m) ? "bg-card" : "text-muted-foreground opacity-60")}
          >
            <span className="size-2 rounded-full" style={{ background: MECH_COLOR[m] }} />
            {t(`visualizer.isc.mech.${m}`)}
          </button>
        ))}
      </div>
      {legend && (
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <Legend color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendMapping")} />
          <Legend dash="6 4" color={MECH_COLOR.S} label={t("visualizer.isc.mech.S")} />
          <Legend dash="2 4" color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendInferred")} />
          <span>↻ {t("visualizer.isc.flow.legendRoundTrip")}</span>
        </div>
      )}
    </div>
  );
}

function Legend({ dash, color, label }: { dash?: string; color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <svg width="20" height="6" aria-hidden="true">
        <line x1="0" y1="3" x2="20" y2="3" stroke={color} strokeWidth="2" strokeDasharray={dash} />
      </svg>
      {label}
    </span>
  );
}

function SearchBox({ model, ws, onPick }: { model: IscIdentityModel; ws: Workspace; onPick: (port: string, intent: "up" | "down" | null) => void }) {
  const { t } = useTranslation();
  const index = useMemo(() => buildIndex(model), [model]);
  const result = useMemo(() => search(index, ws.query), [index, ws.query]);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // Liste à plat dans l'ordre d'affichage : la réponse d'abord, puis les groupes.
  const items = useMemo(() => {
    const list: { hit: SearchHit; answer: boolean }[] = [];
    if (result.answer) list.push({ hit: result.answer, answer: true });
    for (const g of GROUPS) for (const h of result.hits.filter((x) => x.kind === g)) list.push({ hit: h, answer: false });
    return list;
  }, [result]);

  // « / » place le curseur dans la recherche, comme dans la plupart des outils.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && !(e.target as HTMLElement)?.isContentEditable) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, []);

  function pick(i: number) {
    const it = items[i];
    if (!it) return;
    setOpen(false);
    onPick(it.hit.port, it.answer ? result.intent : null);
  }

  let index_ = -1;
  return (
    <div ref={boxRef} className="relative min-w-48 flex-1 basis-64" style={{ maxWidth: 440 }}>
      <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
      <input
        ref={inputRef}
        id="isc-search"
        type="search"
        autoComplete="off"
        value={ws.query}
        placeholder={t("visualizer.isc.search.placeholder")}
        aria-label={t("visualizer.isc.search.label")}
        onChange={(e) => {
          ws.setQuery(e.target.value);
          setOpen(true);
          setCursor(0);
        }}
        onFocus={() => ws.query && setOpen(true)}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") {
            setCursor((c) => Math.min(c + 1, items.length - 1));
            e.preventDefault();
          } else if (e.key === "ArrowUp") {
            setCursor((c) => Math.max(c - 1, 0));
            e.preventDefault();
          } else if (e.key === "Enter") {
            pick(cursor);
            e.preventDefault();
          } else if (e.key === "Escape") setOpen(false);
        }}
        className="h-8 w-full rounded-md border bg-background pr-2 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {open && ws.query.trim() && (
        <div role="listbox" className="absolute top-9 right-0 left-0 z-30 max-h-96 overflow-auto rounded-lg border bg-popover p-1 text-sm shadow-lg">
          {items.length === 0 && <p className="p-2 text-muted-foreground">{t("visualizer.isc.search.none")}</p>}
          {result.answer && (
            <>
              <p className="px-2 pt-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{t("visualizer.isc.search.answer")}</p>
              {(() => {
                index_++;
                const i = index_;
                return (
                  <ResultRow key="answer" active={cursor === i} onClick={() => pick(i)} hit={result.answer}>
                    <span className="font-medium text-primary">{t(`visualizer.isc.search.${result.intent === "down" ? "where" : "how"}`, { name: result.answer.label })}</span>
                  </ResultRow>
                );
              })()}
            </>
          )}
          {GROUPS.map((g) => {
            const hits = result.hits.filter((h) => h.kind === g);
            if (!hits.length) return null;
            return (
              <div key={g}>
                <p className="px-2 pt-2 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{t(`visualizer.isc.search.groups.${g}`)}</p>
                {hits.map((h) => {
                  index_++;
                  const i = index_;
                  return (
                    <ResultRow key={h.port} active={cursor === i} onClick={() => pick(i)} hit={h}>
                      <span className="min-w-0 truncate font-mono">{h.label}</span>
                      <span className="ml-auto shrink-0 truncate pl-2 text-xs text-muted-foreground">
                        {h.inDefinition ? t("visualizer.isc.search.inDefinition") : h.context}
                      </span>
                    </ResultRow>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ResultRow({ active, onClick, hit, children }: { active: boolean; onClick: () => void; hit: SearchHit; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left", active ? "bg-accent" : "hover:bg-muted")}
    >
      <KindIcon kind={hit.kind} className="size-5 text-[11px]" />
      {children}
    </button>
  );
}
