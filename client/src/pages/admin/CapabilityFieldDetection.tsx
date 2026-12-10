import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Wand2 } from "lucide-react";
import {
  useApiRequest,
  useCapabilityImplementers,
  useDetectCapabilityFields,
  useUpdateApiRequest,
} from "@/hooks/useApiCatalog";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useConsole } from "@/contexts/console-context";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { LIST_MARKER } from "@/lib/types";
import type {
  CapabilityContractField,
  CapabilityImplementer,
  FieldDetection,
  RunConfirmation,
} from "@/lib/types";

type ChampAAjouter = { key: string; type: CapabilityContractField["type"]; required: boolean };

/**
 * Détection des champs d'une capability par échantillonnage d'une requête qui l'implémente.
 *
 * L'échantillonnage lance un VRAI appel : on choisit donc la requête et l'environnement (ses
 * credentials). Seuls les noms de champ et leur type reviennent — jamais les valeurs. L'ajout
 * est **additif** : un champ déjà présent au contrat n'est ni recoché ni écrasé.
 */
export function CapabilityFieldDetection({
  capabilityId,
  candidat,
  open,
  existingKeys,
  onAdd,
  onMappingApplied,
}: {
  /** Absent tant que la capability n'existe pas : on échantillonne alors le seul `candidat`. */
  capabilityId?: string;
  /**
   * Implémenteur proposé d'office, même s'il n'est pas encore lié à la capability.
   *
   * L'échantillonnage n'a jamais eu besoin du lien — il prend un `requestId` ou un
   * `sequenceId`. Seule la LISTE des implémenteurs venait du lien, ce qui rendait la
   * détection inutilisable sur une capability neuve.
   */
  candidat?: CapabilityImplementer;
  open: boolean;
  /** Clés déjà présentes au contrat, en minuscules (pour ne pas les redétecter). */
  existingKeys: Set<string>;
  onAdd: (fields: ChampAAjouter[]) => void;
  /**
   * L'extraction de la requête échantillonnée vient d'être RÉÉCRITE en base.
   *
   * Un éditeur ouvert sur cette même requête travaille sur un brouillon chargé avant cette
   * réécriture : sans être prévenu, il réenverrait son ancien mapping et le serveur le
   * refuserait, le contrat exigeant désormais les champs qu'on vient de détecter.
   */
  onMappingApplied?: (info: { implementerId: string; rootPath: string; mapping: Record<string, string> }) => void;
}) {
  const { t } = useTranslation();
  const { data: implementers } = useCapabilityImplementers(capabilityId, open);

  // Le candidat en tête, et sans doublon s'il est déjà lié : c'est celui qu'on veut
  // échantillonner par défaut, puisque c'est celui qu'on est en train d'écrire.
  const implementeurs = useMemo(() => {
    const lies = implementers ?? [];
    if (!candidat) return lies;
    return lies.some((i) => i.id === candidat.id) ? lies : [candidat, ...lies];
  }, [implementers, candidat]);
  const { data: environments } = useEnvironnements();
  const detecter = useDetectCapabilityFields();
  const { push } = useConsole();
  const getErrorMessage = useApiErrorMessage();

  // Implémenteur choisi : une requête OU une séquence (voir son `type`).
  const [implementerId, setImplementerId] = useState("");
  const [environmentId, setEnvironnementId] = useState("");
  const [detection, setDetection] = useState<FieldDetection | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);
  const [error, setErreur] = useState<string | null>(null);

  const implementerChoisi = useMemo(
    () => implementeurs.find((r) => r.id === implementerId) ?? null,
    [implementeurs, implementerId]
  );

  // Détail complet de la requête échantillonnée — seulement quand l'implémenteur EST une
  // requête (une séquence n'a pas de mapping d'extraction propre) : nécessaire pour fusionner
  // le mapping détecté avec l'extraction déjà enregistrée plutôt que de l'écraser.
  const requestPourMapping = implementerChoisi?.type === "request" ? implementerChoisi.id : undefined;
  const { data: requestDetail } = useApiRequest(requestPourMapping);
  const updateRequest = useUpdateApiRequest(implementerChoisi?.solutionId ?? "");

  // Environnements de la SOLUTION de l'implémenteur choisi : il ne s'exécute que là.
  const envDispo = useMemo(
    () => (environments ?? []).filter((e) => e.solutionId === implementerChoisi?.solutionId),
    [environments, implementerChoisi]
  );

  // Sélection par défaut : premier implémenteur, puis premier environnement de sa solution.
  useEffect(() => {
    if (!implementerId && implementeurs.length > 0) setImplementerId(implementeurs[0].id);
  }, [implementeurs, implementerId]);

  useEffect(() => {
    // Quand l'implémenteur change, on recale l'environnement sur un valide et on vide le résultat.
    setEnvironnementId(envDispo[0]?.id ?? "");
    setDetection(null);
    setConfirmation(null);
  }, [implementerId]); // eslint-disable-line react-hooks/exhaustive-deps

  function appliquerResultat(res: FieldDetection) {
    setDetection(res);
    setConfirmation(null);
    // Pré-cocher uniquement les champs ABSENTS du contrat.
    setSelection(new Set(res.fields.filter((f) => !existingKeys.has(f.key.toLowerCase())).map((f) => f.key)));
  }

  async function lancer(confirmed = false) {
    if (!implementerChoisi || !environmentId) return;
    const env = envDispo.find((e) => e.id === environmentId);
    const envLabel = env ? `${env.client?.name ?? ""} · ${env.classification} (${env.tenantName})` : environmentId;
    const source = implementerChoisi.name;

    if (!confirmed) {
      push({
        level: "info",
        source,
        message: t("apiCatalog.console.start", { name: source, environment: envLabel }),
      });
    }
    try {
      // Une séquence s'échantillonne par `sequenceId`, une requête par `requestId`.
      const cible =
        implementerChoisi.type === "sequence"
          ? { sequenceId: implementerChoisi.id }
          : { requestId: implementerChoisi.id };
      const res = await detecter.mutateAsync({ ...cible, environmentId, confirmed });
      appliquerResultat(res);
      push({
        level: "success",
        source,
        message: t("apiCatalog.console.success", {
          name: source,
          message: t("apiCapabilities.detect.summary", { count: res.fields.length, sampled: res.sampledItems }),
        }),
      });
    } catch (err) {
      if (err instanceof ApiError && err.confirmation) {
        setConfirmation(err.confirmation);
        return;
      }
      setDetection(null);
      setConfirmation(null);
      // Le message d'erreur est porté par l'ApiError (clé i18n si le serveur en fournit une) ;
      // on l'affiche en ligne.
      const message = getErrorMessage(err, "apiCapabilities.detect.failed");
      setErreur(message);
      push({ level: "error", source, message });
    }
  }

  function basculer(key: string) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function ajouter() {
    if (!detection) return;
    const fields = detection.fields
      .filter((f) => selection.has(f.key) && !existingKeys.has(f.key.toLowerCase()))
      // Un champ présent partout est vraisemblablement obligatoire : défaut ajustable ensuite.
      .map<ChampAAjouter>((f) => ({ key: f.key, type: f.type, required: f.presentInAll }));
    if (fields.length > 0) {
      onAdd(fields);
      // Un contrat sans mapping d'extraction n'est pas enregistrable (le serveur le refuse à
      // l'enregistrement de la requête) : on complète directement le mapping de la requête
      // échantillonnée avec les chemins qu'on vient de détecter — c'est exactement le chemin
      // qui a produit ces champs, pas la peine de le faire retaper. `rootPathUsed` est aussi
      // réécrit : c'est la racine RÉELLEMENT utilisée par la détection (peut différer de la
      // config actuelle si elle était vide et que la racine a été déduite automatiquement).
      if (requestDetail) {
        const mapping = { ...requestDetail.extraction.mapping };
        for (const field of fields) {
          if (!mapping[field.key]?.trim()) mapping[field.key] = field.key;
        }
        try {
          await updateRequest.mutateAsync({
            id: requestDetail.id,
            data: { extraction: { rootPath: detection.rootPathUsed, mapping } },
          });
          onMappingApplied?.({ implementerId: requestDetail.id, rootPath: detection.rootPathUsed, mapping });
          toast.success(t("apiCapabilities.detect.mappingUpdated", { name: requestDetail.name }));
        } catch (err) {
          toast.error(getErrorMessage(err, "apiCapabilities.detect.mappingUpdateFailed"));
        }
      }
    }
    setDetection(null);
    setSelection(new Set());
  }

  if (implementeurs.length === 0) {
    return (
      <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        {t("apiCapabilities.detect.noImplementer")}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <Wand2 className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">{t("apiCapabilities.detect.title")}</span>
      </div>
      <p className="text-xs text-muted-foreground">{t("apiCapabilities.detect.hint")}</p>

      <div className="grid gap-2 @md:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">{t("apiCapabilities.detect.requestLabel")}</Label>
          <SearchableSelect aria-label={t("apiCapabilities.detect.requestLabel")}
            className="w-full"
            value={implementerId}
            onValueChange={setImplementerId}
            options={implementeurs.map((r) => ({
              value: r.id,
              label:
                r.type === "sequence"
                  ? `${r.name} · ${r.solutionName} · ${t("apiCapabilities.detect.sequenceSuffix")}`
                  : `${r.name} · ${r.solutionName}`,
            }))}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("apiCapabilities.detect.environmentLabel")}</Label>
          <SearchableSelect aria-label={t("apiCapabilities.detect.environmentLabel")}
            className="w-full"
            value={environmentId}
            onValueChange={setEnvironnementId}
            placeholder={t("apiCapabilities.detect.pickEnvironment")}
            options={envDispo.map((e) => ({
              value: e.id,
              label: `${e.client?.name ?? ""} · ${e.classification} (${e.tenantName})`,
            }))}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!implementerId || !environmentId || detecter.isPending}
          onClick={() => {
            setErreur(null);
            lancer(false);
          }}
        >
          <Wand2 /> {detecter.isPending ? t("apiCapabilities.detect.running") : t("apiCapabilities.detect.run")}
        </Button>
        {envDispo.length === 0 && implementerChoisi && (
          <span className="text-xs text-muted-foreground">{t("apiCapabilities.detect.noEnvironment")}</span>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {/* 428 : la requête exige une confirmation. On ne contourne pas le garde-fou —
          l'utilisateur confirme explicitement, et on relance avec `confirmed`. */}
      {confirmation && (
        <div className="space-y-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-warning">
            <AlertTriangle className="size-3.5" /> {t("apiCapabilities.detect.confirmTitle")}
          </div>
          <p className="text-warning">
            {confirmation.method} {confirmation.url}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => lancer(true)} disabled={detecter.isPending}>
            {t("apiCapabilities.detect.confirmRun")}
          </Button>
        </div>
      )}

      {detection && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {detection.shape === "none"
              ? t("apiCapabilities.detect.nothing")
              : t("apiCapabilities.detect.summary", { count: detection.fields.length, sampled: detection.sampledItems })}
          </p>
          {detection.fields.map((field) => {
            const dejaPresent = existingKeys.has(field.key.toLowerCase());
            return (
              <label
                key={field.key}
                className="flex items-center gap-2 text-sm data-[disabled=true]:opacity-60"
                data-disabled={dejaPresent}
              >
                <input
                  type="checkbox"
                  className="size-4"
                  checked={dejaPresent || selection.has(field.key)}
                  disabled={dejaPresent}
                  onChange={() => basculer(field.key)}
                />
                <span className="font-mono">{field.key}</span>
                <Badge variant="outline" className="px-1 py-0 text-[11px]">
                  {t(`apiCapabilities.form.types.${field.type}`)}
                </Badge>
                {/* Champ d'un élément de liste : la ligne portera PLUSIEURS valeurs. */}
                {field.key.includes(LIST_MARKER) && (
                  <Badge variant="secondary" className="px-1 py-0 text-[11px]">
                    {t("apiCapabilities.detect.listField")}
                  </Badge>
                )}
                {field.presentInAll && !dejaPresent && (
                  <span className="text-[11px] text-muted-foreground">{t("apiCapabilities.detect.inAll")}</span>
                )}
                {dejaPresent && (
                  <span className="text-[11px] text-muted-foreground">{t("apiCapabilities.detect.alreadyPresent")}</span>
                )}
              </label>
            );
          })}
          {detection.shape !== "none" && (
            <Button type="button" size="sm" onClick={ajouter} disabled={selection.size === 0}>
              {t("apiCapabilities.detect.add", { count: selection.size })}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
