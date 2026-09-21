import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";
import { API_METHODS, type ApiMethod } from "@/lib/types";

/**
 * Réglages de comportement de l'application, distincts du Branding (identité visuelle).
 * Vocation à accueillir les futurs réglages d'exécution du catalogue d'API.
 */
export function AdminExecutionSettingsPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.administration") }, { label: t("nav.executionSettings") }]);

  const { data: settings, isLoading } = useSettings();
  const updateSettings = useUpdateSettings();

  // Texte brut en état local : la saisie en cours ("", "0", un nombre partiel) n'est pas
  // encore une valeur enregistrable — on ne commit qu'à la perte de focus. Resynchronisé
  // depuis le serveur (première charge, ou après un `reset` du Branding qui repasse ce
  // champ à sa valeur par défaut).
  const [maxItemsText, setMaxItemsText] = useState("0");
  useEffect(() => {
    if (settings) setMaxItemsText(String(settings.maxIterationItems));
  }, [settings?.maxIterationItems]); // eslint-disable-line react-hooks/exhaustive-deps

  const [pageSizeText, setPageSizeText] = useState("50");
  useEffect(() => {
    if (settings) setPageSizeText(String(settings.defaultPageSize));
  }, [settings?.defaultPageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  const [concurrencyText, setConcurrencyText] = useState("4");
  useEffect(() => {
    if (settings) setConcurrencyText(String(settings.supervisionConcurrency));
  }, [settings?.supervisionConcurrency]); // eslint-disable-line react-hooks/exhaustive-deps

  const [csvConcurrencyText, setCsvConcurrencyText] = useState("4");
  useEffect(() => {
    if (settings) setCsvConcurrencyText(String(settings.csvFlowConcurrency));
  }, [settings?.csvFlowConcurrency]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Bascule d'une méthode dans la liste de celles demandant confirmation. Enregistré
   * immédiatement : c'est un réglage à effet unitaire, pas un formulaire à valider.
   */
  async function toggleConfirmMethod(method: ApiMethod, checked: boolean) {
    const current = settings?.confirmMethods ?? [];
    const next = checked ? [...current, method] : current.filter((m) => m !== method);
    try {
      await updateSettings.mutateAsync({ confirmMethods: next });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.executionSettings.updateFailed"));
    }
  }

  /** Enregistré à la perte de focus : une valeur invalide ou négative retombe sur 0 (illimité). */
  async function commitMaxItems() {
    const parsed = Number(maxItemsText);
    const next = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    setMaxItemsText(String(next));
    if (next === settings?.maxIterationItems) return;
    try {
      await updateSettings.mutateAsync({ maxIterationItems: next });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.executionSettings.updateFailed"));
    }
  }

  /** Enregistré à la perte de focus : borné à [1, 1000], retombe sur la valeur courante si invalide. */
  async function commitPageSize() {
    const parsed = Number(pageSizeText);
    const fallback = settings?.defaultPageSize ?? 50;
    const next = Number.isFinite(parsed) && parsed >= 1 ? Math.min(Math.floor(parsed), 1000) : fallback;
    setPageSizeText(String(next));
    if (next === settings?.defaultPageSize) return;
    try {
      await updateSettings.mutateAsync({ defaultPageSize: next });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.executionSettings.updateFailed"));
    }
  }

  /** Enregistré à la perte de focus : borné à [1, 16], retombe sur la valeur courante si invalide. */
  async function commitConcurrency() {
    const parsed = Number(concurrencyText);
    const fallback = settings?.supervisionConcurrency ?? 4;
    const next = Number.isFinite(parsed) && parsed >= 1 ? Math.min(Math.floor(parsed), 16) : fallback;
    setConcurrencyText(String(next));
    if (next === settings?.supervisionConcurrency) return;
    try {
      await updateSettings.mutateAsync({ supervisionConcurrency: next });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.executionSettings.updateFailed"));
    }
  }

  /** Enregistré à la perte de focus : borné à [1, 16], retombe sur la valeur courante si invalide. */
  async function commitCsvConcurrency() {
    const parsed = Number(csvConcurrencyText);
    const fallback = settings?.csvFlowConcurrency ?? 4;
    const next = Number.isFinite(parsed) && parsed >= 1 ? Math.min(Math.floor(parsed), 16) : fallback;
    setCsvConcurrencyText(String(next));
    if (next === settings?.csvFlowConcurrency) return;
    try {
      await updateSettings.mutateAsync({ csvFlowConcurrency: next });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.executionSettings.updateFailed"));
    }
  }

  if (isLoading || !settings) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t("admin.executionSettings.title")}
          description={t("admin.executionSettings.description")}
        />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("admin.executionSettings.title")}
        description={t("admin.executionSettings.description")}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.confirmMethods.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.confirmMethods.description")}</p>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {API_METHODS.map((method) => (
              <label key={method} className="flex items-center gap-2 text-sm">
                <Switch
                  checked={(settings.confirmMethods ?? []).includes(method)}
                  onCheckedChange={(checked) => toggleConfirmMethod(method, checked)}
                  disabled={updateSettings.isPending}
                />
                <span className="font-mono">{method}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.confirmMethods.hint")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.maxIterationItems.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.maxIterationItems.description")}</p>
          <div className="space-y-1">
            <Label htmlFor="max-iteration-items" className="text-xs">
              {t("admin.maxIterationItems.label")}
            </Label>
            <Input
              id="max-iteration-items"
              type="number"
              min={0}
              className="w-40 font-mono"
              value={maxItemsText}
              onChange={(e) => setMaxItemsText(e.target.value)}
              onBlur={commitMaxItems}
              disabled={updateSettings.isPending}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.maxIterationItems.hint")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.defaultPageSize.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.defaultPageSize.description")}</p>
          <div className="space-y-1">
            <Label htmlFor="default-page-size" className="text-xs">
              {t("admin.defaultPageSize.label")}
            </Label>
            <Input
              id="default-page-size"
              type="number"
              min={1}
              max={1000}
              className="w-40 font-mono"
              value={pageSizeText}
              onChange={(e) => setPageSizeText(e.target.value)}
              onBlur={commitPageSize}
              disabled={updateSettings.isPending}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.defaultPageSize.hint")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.supervisionConcurrency.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.supervisionConcurrency.description")}</p>
          <div className="space-y-1">
            <Label htmlFor="supervision-concurrency" className="text-xs">
              {t("admin.supervisionConcurrency.label")}
            </Label>
            <Input
              id="supervision-concurrency"
              type="number"
              min={1}
              max={16}
              className="w-40 font-mono"
              value={concurrencyText}
              onChange={(e) => setConcurrencyText(e.target.value)}
              onBlur={commitConcurrency}
              disabled={updateSettings.isPending}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.supervisionConcurrency.hint")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("admin.csvFlowConcurrency.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("admin.csvFlowConcurrency.description")}</p>
          <div className="space-y-1">
            <Label htmlFor="csv-flow-concurrency" className="text-xs">
              {t("admin.csvFlowConcurrency.label")}
            </Label>
            <Input
              id="csv-flow-concurrency"
              type="number"
              min={1}
              max={16}
              className="w-40 font-mono"
              value={csvConcurrencyText}
              onChange={(e) => setCsvConcurrencyText(e.target.value)}
              onBlur={commitCsvConcurrency}
              disabled={updateSettings.isPending}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.csvFlowConcurrency.hint")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
