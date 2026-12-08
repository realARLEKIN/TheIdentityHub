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

type ChampAAjouter = { cle: string; type: CapabilityContractField["type"]; required: boolean };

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
  onAdd: (champs: ChampAAjouter[]) => void;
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
  const { data: environnements } = useEnvironnements();
  const detecter = useDetectCapabilityFields();
  const { push } = useConsole();
  const getErrorMessage = useApiErrorMessage();

  // Implémenteur choisi : une requête OU une séquence (voir son `type`).
  const [implementerId, setImplementerId] = useState("");
  const [environnementId, setEnvironnementId] = useState("");
  const [detection, setDetection] = useState<FieldDetection | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<RunConfirmation | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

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
    () => (environnements ?? []).filter((e) => e.solutionId === implementerChoisi?.solutionId),
    [environnements, implementerChoisi]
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
    setSelection(new Set(res.fields.filter((f) => !existingKeys.has(f.cle.toLowerCase())).map((f) => f.cle)));
  }

  async function lancer(confirmed = false) {
    if (!implementerChoisi || !environnementId) return;
    const env = envDispo.find((e) => e.id === environnementId);
    const envLabel = env ? `${env.client?.nom ?? ""} · ${env.classification} (${env.nomTenant})` : environnementId;
    const source = implementerChoisi.nom;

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
      const res = await detecter.mutateAsync({ ...cible, environnementId, confirmed });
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

  function basculer(cle: string) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(cle)) next.delete(cle);
      else next.add(cle);
      return next;
    });
  }

  async function ajouter() {
    if (!detection) return;
    const champs = detection.fields
      .filter((f) => selection.has(f.cle) && !existingKeys.has(f.cle.toLowerCase()))
      // Un champ présent partout est vraisemblablement obligatoire : défaut ajustable ensuite.
      .map<ChampAAjouter>((f) => ({ cle: f.cle, type: f.type, required: f.presentInAll }));
    if (champs.length > 0) {
      onAdd(champs);
      // Un contrat sans mapping d'extraction n'est pas enregistrable (le serveur le refuse à
      // l'enregistrement de la requête) : on complète directement le mapping de la requête
      // échantillonnée avec les chemins qu'on vient de détecter — c'est exactement le chemin
      // qui a produit ces champs, pas la peine de le faire retaper. `rootPathUsed` est aussi
      // réécrit : c'est la racine RÉELLEMENT utilisée par la détection (peut différer de la
      // config actuelle si elle était vide et que la racine a été déduite automatiquement).
      if (requestDetail) {
        const mapping = { ...requestDetail.extraction.mapping };
        for (const champ of champs) {
          if (!mapping[champ.cle]?.trim()) mapping[champ.cle] = champ.cle;
        }
        try {
          await updateRequest.mutateAsync({
            id: requestDetail.id,
            data: { extraction: { rootPath: detection.rootPathUsed, mapping } },
          });
          onMappingApplied?.({ implementerId: requestDetail.id, rootPath: detection.rootPathUsed, mapping });
          toast.success(t("apiCapabilities.detect.mappingUpdated", { name: requestDetail.nom }));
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
                  ? `${r.nom} · ${r.solutionNom} · ${t("apiCapabilities.detect.sequenceSuffix")}`
                  : `${r.nom} · ${r.solutionNom}`,
            }))}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("apiCapabilities.detect.environmentLabel")}</Label>
          <SearchableSelect aria-label={t("apiCapabilities.detect.environmentLabel")}
            className="w-full"
            value={environnementId}
            onValueChange={setEnvironnementId}
            placeholder={t("apiCapabilities.detect.pickEnvironment")}
            options={envDispo.map((e) => ({
              value: e.id,
              label: `${e.client?.nom ?? ""} · ${e.classification} (${e.nomTenant})`,
            }))}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!implementerId || !environnementId || detecter.isPending}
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

      {erreur && <p className="text-xs text-destructive">{erreur}</p>}

      {/* 428 : la requête exige une confirmation. On ne contourne pas le garde-fou —
          l'utilisateur confirme explicitement, et on relance avec `confirmed`. */}
      {confirmation && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs dark:border-amber-800 dark:bg-amber-950">
          <div className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-3.5" /> {t("apiCapabilities.detect.confirmTitle")}
          </div>
          <p className="text-amber-700 dark:text-amber-400">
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
          {detection.fields.map((champ) => {
            const dejaPresent = existingKeys.has(champ.cle.toLowerCase());
            return (
              <label
                key={champ.cle}
                className="flex items-center gap-2 text-sm data-[disabled=true]:opacity-60"
                data-disabled={dejaPresent}
              >
                <input
                  type="checkbox"
                  className="size-4"
                  checked={dejaPresent || selection.has(champ.cle)}
                  disabled={dejaPresent}
                  onChange={() => basculer(champ.cle)}
                />
                <span className="font-mono">{champ.cle}</span>
                <Badge variant="outline" className="px-1 py-0 text-[11px]">
                  {t(`apiCapabilities.form.types.${champ.type}`)}
                </Badge>
                {/* Champ d'un élément de liste : la ligne portera PLUSIEURS valeurs. */}
                {champ.cle.includes(LIST_MARKER) && (
                  <Badge variant="secondary" className="px-1 py-0 text-[11px]">
                    {t("apiCapabilities.detect.listField")}
                  </Badge>
                )}
                {champ.presentInAll && !dejaPresent && (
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
