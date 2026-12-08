import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download, Loader2, RefreshCw, Search, Store, Upload } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { SectionTabs } from "@/components/SectionTabs";
import { EmptyState } from "@/components/EmptyState";
import { PlatformKitCards } from "@/components/PlatformKits";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { getPackRegistry, getRegistryPack } from "@/lib/api";
import { SOLUTIONS_TABS } from "@/lib/navigation";
import type { PackIndexEntry } from "@/lib/types";

/** Compare deux versions x.y.z (même règle que le serveur). */
const plusRecente = (a: string, b: string) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
};

/**
 * Marché des packs : les kits intégrés (ISC, Saviynt), puis les packs d'un registre public
 * (dépôt git). Installer ou mettre à jour un pack ouvre l'import, pack chargé : l'aperçu montre
 * chaque objet et les conflits avant que rien ne soit écrit.
 */
export function PacksPage() {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.packs") }]);
  const navigate = useNavigate();
  const registry = useQuery({ queryKey: ["pack-registry"], queryFn: getPackRegistry, retry: false });
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const installed = useMemo(() => new Map((registry.data?.installed ?? []).map((p) => [p.key, p.version])), [registry.data]);
  const platforms = useMemo(() => [...new Set((registry.data?.packs ?? []).map((p) => p.platform).filter((p): p is string => Boolean(p)))].sort(), [registry.data]);
  const shown = (registry.data?.packs ?? []).filter((p) => {
    const q = query.trim().toLowerCase();
    const text = `${p.name} ${p.publisher} ${p.description} ${p.tags.join(" ")}`.toLowerCase();
    return (!q || text.includes(q)) && (!platform || p.platform === platform);
  });

  async function open(entry: PackIndexEntry) {
    setOpening(entry.key);
    try {
      const pack = await getRegistryPack(entry.key);
      navigate("/admin/import-export", { state: { pack } });
    } catch (err) {
      toast.error(apiError(err, "packs.openFailed"));
    } finally {
      setOpening(null);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <SectionTabs entries={SOLUTIONS_TABS} label={t("nav.solutions")} />
        <PageHeader
          title={t("packs.title")}
          description={t("packs.description")}
          actions={
            <Button variant="outline" onClick={() => navigate("/admin/import-export", { state: { tab: "import" } })}>
              <Upload /> {t("packs.importFile")}
            </Button>
          }
        />
      </div>

      <section className="space-y-3" aria-labelledby="packs-builtin">
        <div>
          <h2 id="packs-builtin" className="text-sm font-medium text-muted-foreground">{t("packs.builtin")}</h2>
          <p className="text-xs text-muted-foreground">{t("kits.hint")}</p>
        </div>
        <PlatformKitCards />
      </section>

      <section className="space-y-3" aria-labelledby="packs-registry">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="packs-registry" className="text-sm font-medium text-muted-foreground">{t("packs.registry")}</h2>
            {registry.data?.url && <p className="truncate font-mono text-xs text-muted-foreground">{registry.data.url}</p>}
          </div>
          {registry.data?.url && (
            <Button variant="ghost" size="sm" onClick={() => registry.refetch()} disabled={registry.isFetching}>
              <RefreshCw className={registry.isFetching ? "animate-spin" : undefined} /> {t("packs.refresh")}
            </Button>
          )}
        </div>

        <RegistryAddress />

        {registry.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : registry.isError ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            {apiError(registry.error, "packs.openFailed")}
          </p>
        ) : !registry.data?.url ? null : registry.data.packs.length === 0 ? (
          <EmptyState icon={Store} title={t("packs.emptyRegistry")} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full max-w-sm">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("packs.search")} aria-label={t("packs.search")} className="pl-8" />
              </div>
              {platforms.length > 1 && (
                <ToggleGroup allowEmpty value={platform} onValueChange={setPlatform} size="sm" aria-label={t("packs.platform")}>
                  {platforms.map((p) => (
                    <ToggleGroupItem key={p} value={p}>
                      {p}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            </div>
            {shown.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("packs.noMatch")}</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((p) => (
                  <PackCard key={p.key} pack={p} installedVersion={installed.get(p.key)} busy={opening === p.key} onOpen={() => open(p)} />
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function PackCard({ pack, installedVersion, busy, onOpen }: { pack: PackIndexEntry; installedVersion: string | undefined; busy: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  const update = installedVersion !== undefined && plusRecente(pack.version, installedVersion);
  const contents = (Object.entries(pack.contents) as [keyof PackIndexEntry["contents"], number][]).filter(([, n]) => n > 0);
  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-2 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{pack.name}</p>
            <p className="text-xs text-muted-foreground">
              {t("packs.by", { publisher: pack.publisher })} · v{pack.version}
              {update && ` (${t("packs.installedVersion", { version: installedVersion })})`}
              {pack.platform && ` · ${pack.platform}`}
            </p>
          </div>
          {update ? (
            <span className="shrink-0 rounded-full border border-warning/40 bg-warning/10 px-2 text-xs text-warning">{t("packs.updateAvailable")}</span>
          ) : installedVersion !== undefined ? (
            <span className="shrink-0 rounded-full border border-success/40 bg-success/10 px-2 text-xs text-success">{t("packs.installed")}</span>
          ) : null}
        </div>
        {pack.description && <p className="line-clamp-3 text-sm text-muted-foreground">{pack.description}</p>}
        <div className="flex flex-wrap gap-1">
          {contents.map(([k, n]) => (
            <span key={k} className="rounded-full border px-1.5 text-[11px] leading-4 text-muted-foreground">
              {t(`packs.contents.${k}`, { count: n })}
            </span>
          ))}
          {pack.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-muted px-1.5 text-[11px] leading-4 text-muted-foreground">
              {tag}
            </span>
          ))}
        </div>
        <div className="mt-auto flex justify-end pt-1">
          <Button size="sm" variant={installedVersion !== undefined && !update ? "outline" : "default"} onClick={onOpen} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Download />}
            {update ? t("packs.update") : installedVersion !== undefined ? t("packs.reinstall") : t("packs.install")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Adresse du registre (index.json d'un dépôt public), enregistrée dans les réglages. */
function RegistryAddress() {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(settings?.packRegistryUrl ?? ""), [settings?.packRegistryUrl]);
  const changed = url.trim() !== (settings?.packRegistryUrl ?? "");

  async function save() {
    try {
      await update.mutateAsync({ packRegistryUrl: url.trim() || null });
      toast.success(t("packs.addressSaved"));
    } catch (err) {
      toast.error(apiError(err, "packs.addressInvalid"));
    }
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="min-w-72 flex-1 space-y-1">
        <Label htmlFor="pack-registry-url">{t("packs.address")}</Label>
        <Input id="pack-registry-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://raw.githubusercontent.com/<owner>/<repo>/main/index.json" />
      </div>
      <Button type="submit" variant="outline" disabled={!changed || update.isPending}>
        {t("common.save")}
      </Button>
    </form>
  );
}
