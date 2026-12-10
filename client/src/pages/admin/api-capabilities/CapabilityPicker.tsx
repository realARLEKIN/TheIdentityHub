import { useTranslation } from "react-i18next";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/SearchableSelect";
import { CapabilityDialog, cleSuggeree } from "./CapabilityDialog";
import type { ApiCapability, CapabilityImplementer } from "@/lib/types";

const AUCUNE = "__none__";

/**
 * Choix de la capability d'une requête ou d'une séquence — avec création et retouche SUR PLACE.
 *
 * Le parcours coûtait jusqu'ici trois allers-retours entre deux écrans : écrire la requête,
 * partir créer la capability, revenir la lier, puis y retourner pour détecter son contrat (la
 * détection ne listant que les implémenteurs DÉJÀ liés). Les deux boutons ci-dessous
 * suppriment ces trajets : la capability se crée depuis ici et se retrouve liée aussitôt, et
 * la boîte reçoit la requête courante comme candidat d'échantillonnage.
 *
 * L'échantillonnage appelle l'API pour de vrai, à partir de ce qui est ENREGISTRÉ côté
 * serveur : tant que la requête est neuve ou modifiée, on ne propose pas de détecter depuis
 * elle — cela sonderait une version qui n'est pas celle affichée.
 */
export function CapabilityPicker({
  capabilities,
  value,
  onChange,
  nomSuggere,
  candidat,
  avertirEnregistrer,
  onMappingApplied,
}: {
  capabilities: ApiCapability[];
  value: string | null;
  onChange: (capabilityId: string | null) => void;
  /** Nom de l'objet courant : sert d'étiquette et de clé proposées à la création. */
  nomSuggere: string;
  /** La requête/séquence courante, quand elle est enregistrée et à jour. */
  candidat?: CapabilityImplementer;
  /** Vrai quand la détection est hors d'atteinte faute d'enregistrement. */
  avertirEnregistrer?: boolean;
  /** La détection a réécrit l'extraction de cet implémenteur — l'éditeur doit se recaler. */
  onMappingApplied?: (info: { implementerId: string; rootPath: string; mapping: Record<string, string> }) => void;
}) {
  const { t } = useTranslation();
  const selectionnee = capabilities.find((c) => c.id === value) ?? null;
  const name = nomSuggere.trim();

  return (
    <div className="space-y-2">
      <Label>{t("apiCatalog.general.capabilityLabel")}</Label>
      <div className="flex items-center gap-1.5">
        <SearchableSelect aria-label={t("apiCatalog.general.capabilityLabel")}
          value={value ?? AUCUNE}
          onValueChange={(v) => onChange(v === AUCUNE ? null : v)}
          className="min-w-0 flex-1"
          options={[
            { value: AUCUNE, label: t("apiCatalog.general.noCapability") },
            ...capabilities.map((c) => ({ value: c.id, label: `${c.label} (${c.key})` })),
          ]}
        />
        <CapabilityDialog
          defauts={name ? { label: name, key: cleSuggeree(name) } : undefined}
          candidatDetection={candidat}
          onMappingApplied={onMappingApplied}
          onCreated={(creee) => onChange(creee.id)}
          trigger={
            <Button type="button" variant="outline" size="icon" title={t("apiCatalog.general.newCapability")}>
              <Plus />
              <span className="sr-only">{t("apiCatalog.general.newCapability")}</span>
            </Button>
          }
        />
        {selectionnee && (
          <CapabilityDialog
            capability={selectionnee}
            candidatDetection={candidat}
            onMappingApplied={onMappingApplied}
            trigger={
              <Button type="button" variant="outline" size="icon" title={t("apiCatalog.general.editCapability")}>
                <Pencil />
                <span className="sr-only">{t("apiCatalog.general.editCapability")}</span>
              </Button>
            }
          />
        )}
      </div>
      {/* Ce que le contrat contient, sans avoir à ouvrir quoi que ce soit : c'est lui qui
          dicte les champs à mapper juste en dessous. */}
      {selectionnee && (
        <p className="text-xs text-muted-foreground">
          {t("apiCapabilities.kinds." + selectionnee.kind)} ·{" "}
          {t("apiCatalog.general.capabilityFieldCount", { count: selectionnee.contract.fields.length })}
        </p>
      )}
      {avertirEnregistrer && (
        <p className="text-xs text-muted-foreground">{t("apiCatalog.general.saveBeforeDetect")}</p>
      )}
    </div>
  );
}
