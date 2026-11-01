import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { IscIdentityModel, IscMechanism } from "@/lib/visualizers";
import { ALL_MECHANISMS, MECH_COLOR, edgeVisible, type Filters } from "./lineage";
import { FlowCanvas } from "./FlowCanvas";
import { visibleModel } from "./layout";
import { ExplainPanel } from "./ExplainPanel";

/**
 * Vue « Flux » : filtres (profil d'identité, couches de provisioning), canevas de lignage et
 * panneau d'explication. Tous les profils et toutes les couches sont affichés par défaut.
 */
export function FlowView({ model }: { model: IscIdentityModel }) {
  const { t } = useTranslation();
  // Couches réellement présentes sur ce tenant, dans l'ordre canonique.
  const present = useMemo(() => {
    const s = new Set<IscMechanism>();
    for (const e of model.edges) e.mechanisms?.forEach((m) => s.add(m));
    for (const n of model.nodes) n.rows?.forEach((r) => r.mechanisms?.forEach((m) => s.add(m)));
    return ALL_MECHANISMS.filter((m) => s.has(m));
  }, [model]);

  const [profileId, setProfileId] = useState<string>("all");
  const [layers, setLayers] = useState<Set<IscMechanism>>(() => new Set(ALL_MECHANISMS));
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ port: string; at: number } | null>(null);

  const filters: Filters = useMemo(() => ({ profileId, layers }), [profileId, layers]);
  const visible = useMemo(() => visibleModel(model, filters, (e) => edgeVisible(e, filters)), [model, filters]);

  const select = useCallback((p: string | null, withFocus = false) => {
    setSelected(p);
    if (p && withFocus) setFocus({ port: p, at: Date.now() });
  }, []);
  const toggle = (m: IscMechanism) =>
    setLayers((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          id="isc-profile"
          aria-label={t("visualizer.isc.flow.profile")}
          value={profileId}
          onChange={(e) => setProfileId(e.target.value)}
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
              aria-pressed={layers.has(m)}
              onClick={() => toggle(m)}
              className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs", layers.has(m) ? "bg-card" : "text-muted-foreground opacity-60")}
            >
              <span className="size-2 rounded-full" style={{ background: MECH_COLOR[m] }} />
              {t(`visualizer.isc.mech.${m}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <Legend dash={undefined} color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendMapping")} />
          <Legend dash="6 4" color={MECH_COLOR.S} label={t("visualizer.isc.mech.S")} />
          <Legend dash="2 4" color="var(--muted-foreground)" label={t("visualizer.isc.flow.legendInferred")} />
          <span>↻ {t("visualizer.isc.flow.legendRoundTrip")}</span>
        </div>
      </div>
      <div className="grid h-[72svh] min-h-[520px] grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-h-[420px] overflow-hidden rounded-lg border bg-muted/20">
          <FlowCanvas visible={visible} filters={filters} selected={selected} focus={focus} onSelect={select} />
        </div>
        <aside className="min-h-0 overflow-auto rounded-lg border bg-card p-3" aria-live="polite">
          <ExplainPanel model={model} filters={filters} selected={selected} onSelect={select} />
        </aside>
      </div>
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
