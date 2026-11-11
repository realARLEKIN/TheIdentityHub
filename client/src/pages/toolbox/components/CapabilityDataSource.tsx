import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Loader2 } from "lucide-react";
import { useCapabilities, useCapabilityImplementers, useRunApiRequest, useRunSequence } from "@/hooks/useApiCatalog";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useI18nMessage } from "@/lib/i18nMessage";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RunConfirmDialog } from "@/pages/admin/api-catalog/RunConfirmDialog";
import type { RunConfirmation } from "@/lib/types";

/**
 * Troisième source de données pour l'outil Qualité de données, en plus du copier/coller et de
 * l'import de fichier : exécuter en direct une capability de type « collection » (une liste)
 * sur un Environnement, et importer le résultat. Volontairement distinct de la détection de
 * champs (`CapabilityFieldDetection`) qui n'échantillonne QUE des noms/types — ici on a besoin
 * des VRAIES valeurs pour les dédoublonner, donc une exécution complète (`runApiRequest`/
 * `runSequence`), pas un échantillonnage.
 */
export type CapabilityDataMeta = {
  /** Plafond de pagination atteint côté serveur : la liste importée est probablement incomplète. */
  truncated: boolean;
  /** Séquences uniquement — nombre d'éléments dont une étape d'itération a échoué (absents du résultat). */
  itemErrors?: number;
};

export function CapabilityDataSource({
  onData,
}: {
  onData: (rows: unknown[], sourceLabel: string, meta: CapabilityDataMeta) => void;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const { data: capabilities } = useCapabilities();
  const { data: environnements } = useEnvironnements();
  const runApiRequest = useRunApiRequest();
  const runSequence = useRunSequence();

  const collectionCapabilities = useMemo(() => (capabilities ?? []).filter((c) => c.kind === "collection"), [capabilities]);

  const [capabilityId, setCapabilityId] = useState("");
  const [implementerId, setImplementerId] = useState("");
  const [environnementId, setEnvironnementId] = useState("");
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: implementers } = useCapabilityImplementers(capabilityId, !!capabilityId);

  // La plupart des capabilities n'ont qu'un seul implémenteur par Solution (convention, pas une
  // contrainte du schéma) : dans ce cas on le résout silencieusement (déjà fait par l'effet
  // ci-dessous) et le sélecteur n'apporte rien — on ne l'affiche donc que s'il y a une vraie
  // ambiguïté à trancher (plusieurs requêtes/séquences déclarent implémenter la même capability).
  const showImplementerPicker = (implementers ?? []).length > 1;

  const implementerChoisi = useMemo(
    () => (implementers ?? []).find((r) => r.id === implementerId) ?? null,
    [implementers, implementerId]
  );

  // Environnements de la SOLUTION de l'implémenteur choisi : une requête/séquence ne s'exécute
  // que là où elle est déclarée, jamais sur un environnement d'une autre solution.
  const envDispo = useMemo(
    () => (environnements ?? []).filter((e) => e.solutionId === implementerChoisi?.solutionId),
    [environnements, implementerChoisi]
  );

  useEffect(() => {
    setImplementerId("");
    setError(null);
  }, [capabilityId]);

  useEffect(() => {
    if (!implementerId && implementers && implementers.length > 0) setImplementerId(implementers[0].id);
  }, [implementers, implementerId]);

  useEffect(() => {
    setEnvironnementId(envDispo[0]?.id ?? "");
    setConfirmation(null);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [implementerId]);

  const isPending = runApiRequest.isPending || runSequence.isPending;

  async function lancer(confirmed = false) {
    if (!implementerChoisi || !environnementId) return;
    setError(null);
    try {
      const res =
        implementerChoisi.type === "sequence"
          ? await runSequence.mutateAsync({ sequenceId: implementerChoisi.id, environnementId, inputs: {}, confirmed })
          : await runApiRequest.mutateAsync({ requestId: implementerChoisi.id, environnementId, inputs: {}, confirmed });
      setConfirmation(null);

      if (res.status !== "ok") {
        setError(tMessage(res.message));
        return;
      }
      if (!Array.isArray(res.extracted)) {
        setError(t("toolbox.dataQuality.capabilitySource.notAList"));
        return;
      }
      // `itemErrors` n'existe que sur `SequenceRunResult` (itération) — absent pour une requête
      // simple, jamais `undefined` par erreur de frappe : on le lit uniquement quand c'est une séquence.
      const itemErrors = implementerChoisi.type === "sequence" ? (res as { itemErrors?: number }).itemErrors : undefined;
      onData(res.extracted, implementerChoisi.nom, { truncated: res.truncated, itemErrors });
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setError(err instanceof ApiError ? err.message : t("toolbox.dataQuality.capabilitySource.failed"));
    }
  }

  return (
    <div className="space-y-3">
      {collectionCapabilities.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("toolbox.dataQuality.capabilitySource.noCapabilities")}</p>
      ) : (
        <>
          <div className={cn("grid gap-3", showImplementerPicker ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
            <div className="space-y-1">
              <Label className="text-xs">{t("toolbox.dataQuality.capabilitySource.capabilityLabel")}</Label>
              <SearchableSelect aria-label={t("toolbox.dataQuality.capabilitySource.capabilityLabel")}
                className="w-full"
                value={capabilityId}
                onValueChange={setCapabilityId}
                placeholder={t("toolbox.dataQuality.capabilitySource.capabilityPlaceholder")}
                options={collectionCapabilities.map((c) => ({ value: c.id, label: `${c.label} (${c.cle})` }))}
              />
            </div>
            {showImplementerPicker && (
              <div className="space-y-1">
                <Label className="text-xs">{t("toolbox.dataQuality.capabilitySource.implementerLabel")}</Label>
                <SearchableSelect aria-label={t("toolbox.dataQuality.capabilitySource.implementerLabel")}
                  className="w-full"
                  value={implementerId}
                  onValueChange={setImplementerId}
                  disabled={!capabilityId || (implementers ?? []).length === 0}
                  options={(implementers ?? []).map((r) => ({
                    value: r.id,
                    label: r.type === "sequence" ? `${r.nom} · ${r.solutionNom} (séquence)` : `${r.nom} · ${r.solutionNom}`,
                  }))}
                />
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">{t("toolbox.dataQuality.capabilitySource.environmentLabel")}</Label>
              <SearchableSelect aria-label={t("toolbox.dataQuality.capabilitySource.environmentLabel")}
                className="w-full"
                value={environnementId}
                onValueChange={setEnvironnementId}
                disabled={!implementerId || envDispo.length === 0}
                placeholder={t("toolbox.dataQuality.capabilitySource.environmentPlaceholder")}
                options={envDispo.map((e) => ({
                  value: e.id,
                  label: `${e.client?.nom ?? ""} · ${e.classification} (${e.nomTenant})`,
                }))}
              />
            </div>
          </div>

          {capabilityId && implementers && implementers.length === 0 && (
            <p className="text-xs text-muted-foreground">{t("toolbox.dataQuality.capabilitySource.noImplementer")}</p>
          )}
          {implementerChoisi && envDispo.length === 0 && (
            <p className="text-xs text-muted-foreground">{t("toolbox.dataQuality.capabilitySource.noEnvironment")}</p>
          )}

          <Button type="button" size="sm" onClick={() => lancer(false)} disabled={!environnementId || isPending}>
            {isPending ? <Loader2 className="animate-spin" /> : <Download />}
            {isPending ? t("toolbox.dataQuality.capabilitySource.running") : t("toolbox.dataQuality.capabilitySource.run")}
          </Button>

          {error && <p className="text-xs text-destructive">{error}</p>}
        </>
      )}

      <RunConfirmDialog
        confirmation={confirmation}
        isRunning={isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => lancer(true)}
      />
    </div>
  );
}
