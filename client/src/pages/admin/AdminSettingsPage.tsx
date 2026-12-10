import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { RotateCcw, Search, Upload } from "lucide-react";
import { SectionTabs } from "@/components/SectionTabs";
import { PageHeader } from "@/components/PageHeader";
import { InfoHint } from "@/components/InfoHint";
import { NumberStepper } from "@/components/NumberStepper";
import { ColorCustomSwatch, ColorPresets, estCouleurPersonnalisee } from "@/components/ColorPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useResetSettings, useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SETTINGS_TABS } from "@/lib/navigation";
import { uploadLogo } from "@/lib/api";
import { applyContrast } from "@/lib/branding";
import { THEME_PRESETS, useAppTheme } from "@/lib/appTheme";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { champsModifies, HEX_COLOR, type SettingsDraft } from "@/lib/settingsForm";
import { API_METHODS, UI_CONTRAST_LEVELS, type AppSettings } from "@/lib/types";
import { cn } from "@/lib/utils";

type SectionId = "appearance" | "execution" | "data";
type Row = {
  id: string;
  section: SectionId;
  /** Libellé court, pour l'index de gauche. */
  nav: string;
  label: string;
  description: string;
  /** Explication longue, à la demande (bulle) plutôt qu'en toutes lettres sous chaque réglage. */
  hint?: string;
  /** Contrôle à droite de la ligne. */
  control?: ReactNode;
  /** Contenu sous la description (la palette de couleurs, trop large pour la droite). */
  below?: ReactNode;
};

const SECTIONS: SectionId[] = ["appearance", "execution", "data"];
const PAGE_SIZES = [10, 25, 50, 100];

/**
 * Paramètres : apparence, exécution, réinitialisation — sur toute la largeur, une ligne par
 * réglage (nom et description à gauche, contrôle à droite), avec un index à gauche qui filtre
 * et mène au réglage.
 *
 * Les réglages forment UN formulaire : on modifie, puis une barre d'enregistrement dit ce qui
 * a changé, avec « Annuler ». Seul le logo s'enregistre au téléversement — un fichier choisi
 * n'a rien d'un brouillon. Le contraste s'applique en aperçu dès le choix, et revient à la
 * valeur enregistrée si l'on annule ou quitte la page.
 */
export function AdminSettingsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.settings") }]);
  const { data: settings, isLoading } = useSettings();

  if (isLoading || !settings) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <SectionTabs entries={SETTINGS_TABS} label={t("nav.settings")} />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  return <SettingsForm settings={settings} />;
}

function SettingsForm({ settings }: { settings: AppSettings }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const updateSettings = useUpdateSettings();
  const resetSettings = useResetSettings();
  const appTheme = useAppTheme();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeRow, setActiveRow] = useState("primaryColor");

  const [edits, setEdits] = useState<Partial<SettingsDraft>>({});
  const current: SettingsDraft = { ...settings, ...edits };
  const changed = champsModifies(settings, edits);
  const hexInvalid = !HEX_COLOR.test(current.primaryColor.trim());
  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => setEdits((e) => ({ ...e, [key]: value }));

  // Aperçu du contraste ; la valeur enregistrée revient à l'annulation comme au départ de la page.
  useEffect(() => {
    applyContrast(current.uiContrast);
    return () => applyContrast(settings.uiContrast);
  }, [current.uiContrast, settings.uiContrast]);

  async function save() {
    const payload = Object.fromEntries(
      changed.map((k) => [k, k === "primaryColor" ? current.primaryColor.trim() : current[k]])
    ) as Partial<SettingsDraft>;
    try {
      await updateSettings.mutateAsync(payload);
      setEdits({});
      toast.success(t("admin.settings.saved"));
    } catch (err) {
      toast.error(apiError(err, "admin.settings.saveFailed"));
    }
  }

  async function onReset() {
    try {
      await resetSettings.mutateAsync();
      setEdits({});
      setResetOpen(false);
      toast.success(t("admin.settings.resetSuccess"));
    } catch (err) {
      toast.error(apiError(err, "admin.branding.resetFailed"));
    }
  }

  async function onLogoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { path } = await uploadLogo(file);
      await updateSettings.mutateAsync({ logo: path });
      toast.success(t("admin.branding.logoUpdateSuccess"));
    } catch (err) {
      toast.error(apiError(err, "admin.branding.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function removeLogo() {
    try {
      await updateSettings.mutateAsync({ logo: null });
      toast.success(t("admin.branding.logoRemoveSuccess"));
    } catch (err) {
      toast.error(apiError(err, "admin.branding.removeFailed"));
    }
  }

  const pageSizes = [...new Set([...PAGE_SIZES, current.defaultPageSize])].sort((a, b) => a - b);
  const hint = (key: string) => `${t(`admin.${key}.description`)} ${t(`admin.${key}.hint`)}`;

  const rows: Row[] = [
    {
      id: "primaryColor",
      section: "appearance",
      nav: t("admin.settings.nav.primaryColor"),
      label: t("admin.branding.primaryColorTitle"),
      description: t("admin.settings.rows.primaryColor"),
      control: <ColorPreview color={hexInvalid ? settings.primaryColor : current.primaryColor} />,
      below: (
        <div className="mt-3 space-y-2">
          {THEME_PRESETS[appTheme].primary && (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {t("admin.branding.themeOverrides", { name: t(`appTheme.${appTheme}`) })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <ColorPresets
              value={current.primaryColor}
              onChange={(c) => set("primaryColor", c)}
              label={t("admin.branding.presetsLabel")}
              trailing={
                <ColorCustomSwatch
                  value={current.primaryColor}
                  active={estCouleurPersonnalisee(current.primaryColor)}
                  onChange={(c) => set("primaryColor", c)}
                  ariaLabel={t("admin.branding.customLabel")}
                />
              }
            />
            <Input
              aria-label={t("admin.branding.hexLabel")}
              aria-invalid={hexInvalid}
              value={current.primaryColor}
              onChange={(e) => set("primaryColor", e.target.value)}
              className="h-8 w-28 font-mono uppercase"
              spellCheck={false}
            />
          </div>
          {hexInvalid && <p className="text-xs text-destructive">{t("admin.settings.hexInvalid")}</p>}
        </div>
      ),
    },
    {
      id: "uiContrast",
      section: "appearance",
      nav: t("admin.settings.nav.uiContrast"),
      label: t("admin.branding.contrastTitle"),
      description: t("admin.settings.rows.uiContrast"),
      hint: t("admin.branding.contrastHint"),
      control: (
        <ToggleGroup
          value={current.uiContrast}
          onValueChange={(v) => set("uiContrast", v)}
          aria-label={t("admin.branding.contrastTitle")}
        >
          {UI_CONTRAST_LEVELS.map((level) => (
            <ToggleGroupItem key={level} value={level} className="px-3">
              {t(`admin.branding.contrastLevel.${level}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ),
    },
    {
      id: "logo",
      section: "appearance",
      nav: t("admin.settings.nav.logo"),
      label: t("admin.branding.logoTitle"),
      description: t("admin.settings.rows.logo"),
      control: (
        <>
          <div className="flex size-8 items-center justify-center overflow-hidden rounded-md border bg-muted">
            {settings.logo ? (
              <img src={settings.logo} alt={t("admin.branding.logoAlt")} className="max-h-full max-w-full object-contain" />
            ) : (
              <span aria-hidden className="text-xs text-muted-foreground">—</span>
            )}
          </div>
          {settings.logo && (
            <Button variant="ghost" size="sm" onClick={removeLogo}>
              {t("admin.branding.logoRemove")}
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
            <Upload /> {settings.logo ? t("admin.branding.logoReplace") : t("common.logoImport")}
          </Button>
          <input ref={fileInputRef} type="file" accept=".png,.jpg,.jpeg,.svg,.webp" className="hidden" onChange={onLogoSelected} />
        </>
      ),
    },
    {
      id: "confirmMethods",
      section: "execution",
      nav: t("admin.settings.nav.confirmMethods"),
      label: t("admin.confirmMethods.title"),
      description: t("admin.settings.rows.confirmMethods"),
      hint: t("admin.confirmMethods.hint"),
      control: (
        <div role="group" aria-label={t("admin.confirmMethods.title")} className="flex flex-wrap gap-1.5">
          {API_METHODS.map((method) => {
            const on = current.confirmMethods.includes(method);
            return (
              <Button
                key={method}
                type="button"
                size="xs"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                className="font-mono"
                onClick={() =>
                  set("confirmMethods", on ? current.confirmMethods.filter((m) => m !== method) : [...current.confirmMethods, method])
                }
              >
                {method}
              </Button>
            );
          })}
        </div>
      ),
    },
    {
      id: "maxIterationItems",
      section: "execution",
      nav: t("admin.settings.nav.maxIterationItems"),
      label: t("admin.maxIterationItems.title"),
      description: t("admin.settings.rows.maxIterationItems"),
      hint: hint("maxIterationItems"),
      control: (
        <NumberStepper
          value={current.maxIterationItems}
          onChange={(v) => set("maxIterationItems", v)}
          min={0}
          max={Number.MAX_SAFE_INTEGER}
          label={t("admin.maxIterationItems.label")}
        />
      ),
    },
    {
      id: "defaultPageSize",
      section: "execution",
      nav: t("admin.settings.nav.defaultPageSize"),
      label: t("admin.defaultPageSize.title"),
      description: t("admin.settings.rows.defaultPageSize"),
      hint: hint("defaultPageSize"),
      control: (
        <ToggleGroup
          value={String(current.defaultPageSize)}
          onValueChange={(v) => set("defaultPageSize", Number(v))}
          aria-label={t("admin.defaultPageSize.label")}
        >
          {pageSizes.map((n) => (
            <ToggleGroupItem key={n} value={String(n)} className="px-3 tabular-nums">
              {n}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ),
    },
    {
      id: "parallelism",
      section: "execution",
      nav: t("admin.settings.nav.parallelism"),
      label: t("admin.settings.parallelism"),
      description: t("admin.settings.rows.parallelism"),
      hint: `${hint("supervisionConcurrency")} ${hint("bulkConcurrency")}`,
      control: (
        <>
          <span className="text-xs text-muted-foreground">{t("admin.settings.supervision")}</span>
          <NumberStepper
            value={current.supervisionConcurrency}
            onChange={(v) => set("supervisionConcurrency", v)}
            min={1}
            max={16}
            label={t("admin.supervisionConcurrency.title")}
          />
          <span className="ml-2 text-xs text-muted-foreground">{t("admin.settings.bulk")}</span>
          <NumberStepper
            value={current.bulkConcurrency}
            onChange={(v) => set("bulkConcurrency", v)}
            min={1}
            max={16}
            label={t("admin.bulkConcurrency.title")}
          />
        </>
      ),
    },
    {
      id: "reset",
      section: "data",
      nav: t("admin.settings.nav.reset"),
      label: t("admin.settings.resetTitle"),
      description: t("admin.settings.rows.reset"),
      control: (
        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogTrigger render={<Button variant="outline" size="sm" />}>
            <RotateCcw /> {t("admin.settings.resetTitle")}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("admin.settings.resetDialogTitle")}</AlertDialogTitle>
              <AlertDialogDescription>{t("admin.settings.rows.reset")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onReset}>
                {t("admin.settings.resetTitle")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ),
    },
  ];

  const q = query.trim().toLowerCase();
  const visible = q ? rows.filter((r) => `${r.nav} ${r.label} ${r.description} ${r.hint ?? ""}`.toLowerCase().includes(q)) : rows;
  const visibleIds = visible.map((r) => r.id).join();

  // Index : la ligne en tête de la zone visible est surlignée, au fil du défilement.
  useEffect(() => {
    const els = visibleIds.split(",").map((id) => document.getElementById(`setting-${id}`)).filter((el): el is HTMLElement => !!el);
    const vues = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = e.target.id.slice("setting-".length);
          if (e.isIntersecting) vues.add(id);
          else vues.delete(id);
        }
        const premiere = visibleIds.split(",").find((id) => vues.has(id));
        if (premiere) setActiveRow(premiere);
      },
      { rootMargin: "0px 0px -55% 0px" }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [visibleIds]);

  function goTo(id: string) {
    setActiveRow(id);
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`setting-${id}`)?.scrollIntoView({ behavior: reduit ? "auto" : "smooth", block: "start" });
  }

  const changedLabels: Record<keyof SettingsDraft, string> = {
    primaryColor: t("admin.branding.primaryColorTitle"),
    uiContrast: t("admin.branding.contrastTitle"),
    confirmMethods: t("admin.confirmMethods.title"),
    maxIterationItems: t("admin.maxIterationItems.title"),
    defaultPageSize: t("admin.defaultPageSize.title"),
    supervisionConcurrency: t("admin.supervisionConcurrency.title"),
    bulkConcurrency: t("admin.bulkConcurrency.title"),
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <SectionTabs entries={SETTINGS_TABS} label={t("nav.settings")} />
      <PageHeader title={t("admin.settings.title")} description={t("admin.settings.description")} />

      <div className="grid gap-6 md:grid-cols-[11.5rem_minmax(0,1fr)] md:gap-8">
        <nav aria-label={t("admin.settings.indexLabel")} className="space-y-4 self-start md:sticky md:top-0">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("admin.settings.find")}
              aria-label={t("admin.settings.find")}
              className="h-8 pl-8"
            />
          </div>
          {SECTIONS.map((s) => {
            const items = visible.filter((r) => r.section === s);
            if (!items.length) return null;
            return (
              <div key={s} className="hidden space-y-0.5 md:block">
                <p className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t(`admin.settings.${s}`)}</p>
                {items.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => goTo(r.id)}
                    aria-current={activeRow === r.id ? "location" : undefined}
                    className={cn(
                      "block w-full rounded-md px-2 py-1 text-left text-sm text-foreground/80 hover:bg-muted hover:text-foreground",
                      activeRow === r.id && "bg-primary/10 font-medium text-primary hover:bg-primary/10 hover:text-primary"
                    )}
                  >
                    {r.nav}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-8">
          {visible.length === 0 && (
            <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              {t("admin.settings.noMatch", { query: query.trim() })}
            </p>
          )}
          {SECTIONS.map((s) => {
            const items = visible.filter((r) => r.section === s);
            if (!items.length) return null;
            return (
              <section key={s} aria-labelledby={`settings-${s}`} className="space-y-2">
                <h2 id={`settings-${s}`} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(`admin.settings.${s}`)}
                </h2>
                <div className="divide-y rounded-xl border bg-card">
                  {items.map((r) => (
                    <SettingRow key={r.id} row={r} />
                  ))}
                </div>
              </section>
            );
          })}

          {changed.length > 0 && (
            <div
              role="region"
              aria-label={t("admin.settings.unsavedRegion")}
              // Marge à droite : le lanceur de l'assistant occupe le coin bas-droit.
              className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-xl border bg-popover px-4 py-2.5 shadow-lg duration-(--motion-base) ease-standard animate-in fade-in-0 slide-in-from-bottom-2 md:mr-16"
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
              <p className="min-w-0 flex-1 text-sm">
                {t("admin.settings.unsaved", { count: changed.length })}
                <span className="text-muted-foreground"> — {changed.map((k) => changedLabels[k]).join(", ")}</span>
              </p>
              <Button variant="outline" size="sm" onClick={() => setEdits({})}>
                {t("admin.settings.discard")}
              </Button>
              <Button size="sm" onClick={save} disabled={hexInvalid || updateSettings.isPending}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </div>
      </div>
      <UnsavedChangesGuard dirty={changed.length > 0} />
    </div>
  );
}

function SettingRow({ row }: { row: Row }) {
  const labelId = useId();
  return (
    <div
      id={`setting-${row.id}`}
      role="group"
      aria-labelledby={labelId}
      className="flex scroll-mt-4 flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5"
    >
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex items-center gap-1">
          <span id={labelId} className="text-sm font-medium">
            {row.label}
          </span>
          {row.hint && <InfoHint text={row.hint} />}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{row.description}</p>
        {row.below}
      </div>
      {row.control && <div className="flex shrink-0 flex-wrap items-center gap-2">{row.control}</div>}
    </div>
  );
}

/**
 * Aperçu de la couleur principale, avant enregistrement : barre latérale teintée (même dérivation
 * que `--sidebar` dans index.css) et bandeau de l'accueil, avec un bouton.
 */
function ColorPreview({ color }: { color: string }) {
  const { t } = useTranslation();
  return (
    <figure className="m-0 text-center">
      <figcaption className="mb-1 text-[11px] text-muted-foreground">{t("admin.settings.livePreview")}</figcaption>
      <div aria-hidden className="flex h-14 w-44 overflow-hidden rounded-md border">
        <div className="flex w-14 flex-col gap-1 p-1.5" style={{ background: `oklch(from ${color} 0.21 min(c, 0.045) h)` }}>
          <span className="h-1.5 rounded-full bg-white/20" />
          <span className="h-1.5 rounded-full" style={{ background: color }} />
          <span className="h-1.5 rounded-full bg-white/20" />
        </div>
        <div
          className="flex flex-1 items-end p-2"
          style={{ background: `linear-gradient(120deg, color-mix(in oklch, ${color} 14%, white), color-mix(in oklch, oklch(from ${color} l c calc(h + 45)) 12%, white))` }}
        >
          <span className="h-3.5 w-14 rounded" style={{ background: color }} />
        </div>
      </div>
    </figure>
  );
}
