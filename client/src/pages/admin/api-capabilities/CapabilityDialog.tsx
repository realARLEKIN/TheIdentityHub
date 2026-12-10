import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { useCreateCapability, useUpdateCapability } from "@/hooks/useApiCatalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/SearchableSelect";
import { applyDropToGroups, SortableProvider, SortableRow, type SortableDropTarget } from "@/components/Sortable";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { CapabilityFieldDetection } from "../CapabilityFieldDetection";
import type {
  ApiCapability,
  CapabilityContractField,
  CapabilityImplementer,
  CapabilityKind,
} from "@/lib/types";

const KINDS: CapabilityKind[] = ["collection", "item", "scalar"];
const FIELD_TYPES: CapabilityContractField["type"][] = ["string", "number", "boolean", "object", "array"];
/** Groupe unique du glisser-déposer des champs (liste à plat, pas de dossiers). */
const FIELDS_GROUP = "fields";

function emptyField(): CapabilityContractField {
  return { key: "", label: "", type: "string", required: false };
}

/**
 * Clé suggérée à partir d'un nom libre : « Lister les comptes » → `lister.les.comptes`.
 *
 * Une suggestion, pas une contrainte — le champ reste librement modifiable. Elle évite
 * surtout la page blanche quand la capability se crée depuis l'éditeur d'une requête.
 */
export function cleSuggeree(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
}

/**
 * Création / édition d'une capability, montable depuis n'importe où.
 *
 * Vit dans son propre fichier parce qu'elle sert désormais à DEUX endroits : l'écran des
 * capabilities, et l'éditeur d'une requête ou d'une séquence du catalogue — où l'on peut
 * ainsi créer la capability sans quitter ce qu'on est en train d'écrire, puis la lier
 * immédiatement (`onCreated`).
 */
export function CapabilityDialog({
  capability,
  trigger,
  defauts,
  candidatDetection,
  onCreated,
  onMappingApplied,
}: {
  capability?: ApiCapability;
  trigger: React.ReactElement;
  /** Valeurs de départ à la CRÉATION (nom de la requête d'où l'on vient, par exemple). */
  defauts?: { key?: string; label?: string };
  /**
   * Implémenteur à proposer d'emblée à la détection, même s'il n'est pas encore lié.
   *
   * C'est ce qui casse l'œuf et la poule : la détection ne listait que les implémenteurs
   * DÉJÀ liés, donc une capability neuve n'en avait aucun et il fallait aller lier la
   * requête ailleurs avant de pouvoir détecter son contrat. L'échantillonnage lui-même
   * n'a jamais eu besoin du lien (il prend un requestId ou un sequenceId, pas la capability).
   */
  candidatDetection?: CapabilityImplementer;
  onCreated?: (capability: ApiCapability) => void;
  /** Relayé tel quel : voir CapabilityFieldDetection. */
  onMappingApplied?: (info: { implementerId: string; rootPath: string; mapping: Record<string, string> }) => void;
}) {
  const { t } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  const isEdit = !!capability;
  const [open, setOpen] = useState(false);
  const [key, setCle] = useState("");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<CapabilityKind>("collection");
  const [fields, setFields] = useState<CapabilityContractField[]>([]);

  const createCapability = useCreateCapability();
  const updateCapability = useUpdateCapability();

  function reset() {
    setCle(capability?.key ?? defauts?.key ?? "");
    setLabel(capability?.label ?? defauts?.label ?? "");
    setDescription(capability?.description ?? "");
    setKind(capability?.kind ?? "collection");
    setFields(capability?.contract.fields.map((f) => ({ ...f })) ?? []);
  }

  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function updateField(index: number, patch: Partial<CapabilityContractField>) {
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  }

  /**
   * Réordonner les champs affecte directement l'ordre des colonnes du tableau de détail
   * affiché en Supervision (clic sur un widget) : `computeWidgetDetail` en fait foi côté
   * serveur. Les ids du glisser-déposer sont des index de position (les champs n'ont pas
   * d'identifiant stable propre) — valable pour une recomposition en un seul geste.
   */
  function handleFieldDrop(dragId: string, target: SortableDropTarget) {
    const ids = fields.map((_, i) => String(i));
    const next = applyDropToGroups([{ groupId: FIELDS_GROUP, ids }], dragId, target);
    setFields(next.sort((a, b) => a.position - b.position).map((n) => fields[Number(n.id)]));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (isEdit) {
        const data = {
          key: key.trim(),
          label: label.trim(),
          description: description.trim() || null,
          kind,
          contract: {
            fields: fields.map((f) => ({
              key: f.key.trim(),
              label: f.label?.trim() || undefined,
              type: f.type,
              required: f.required,
            })),
          },
        };
        await updateCapability.mutateAsync({ id: capability!.id, data });
        toast.success(t("apiCapabilities.form.updateSuccess"));
      } else {
        const creee = await createCapability.mutateAsync({
          key: key.trim(),
          label: label.trim(),
          description: description.trim() || undefined,
          kind,
          contract: {
            fields: fields.map((f) => ({
              key: f.key.trim(),
              label: f.label?.trim() || undefined,
              type: f.type,
              required: f.required,
            })),
          },
        });
        toast.success(t("apiCapabilities.form.createSuccess"));
        // Rattachement immédiat côté appelant : c'est tout l'intérêt d'ouvrir cette boîte
        // depuis l'éditeur d'une requête — la capability à peine créée y est déjà choisie.
        onCreated?.(creee);
      }
      setOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCapabilities.form.saveFailed"));
    }
  }

  const isSubmitting = createCapability.isPending || updateCapability.isPending;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[85vh] w-[90vw] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("apiCapabilities.form.editTitle") : t("apiCapabilities.form.newTitle")}
          </DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="cap-cle">{t("apiCapabilities.form.keyLabel")}</Label>
              <Input
                id="cap-cle"
                value={key}
                onChange={(e) => setCle(e.target.value)}
                placeholder={t("apiCapabilities.form.keyPlaceholder")}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cap-kind">{t("apiCapabilities.form.kindLabel")}</Label>
              <SearchableSelect
                id="cap-kind"
                value={kind}
                onValueChange={(v) => setKind(v as CapabilityKind)}
                className="w-full"
                options={KINDS.map((k) => ({ value: k, label: t(`apiCapabilities.kinds.${k}`) }))}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cap-label">{t("apiCapabilities.form.labelLabel")}</Label>
            <Input id="cap-label" value={label} onChange={(e) => setLabel(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cap-description">{t("apiCapabilities.form.descriptionLabel")}</Label>
            <Textarea
              id="cap-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <Label>{t("apiCapabilities.form.contractTitle")}</Label>
                <p className="text-xs text-muted-foreground">{t("apiCapabilities.form.contractHint")}</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => setFields((p) => [...p, emptyField()])}>
                <Plus /> {t("apiCapabilities.form.addField")}
              </Button>
            </div>

            {/* Préremplir le contrat par échantillonnage. Possible dès la création lorsque
                l'appelant fournit un candidat (la requête qu'on vient d'enregistrer). */}
            {(capability || candidatDetection) && (
              <CapabilityFieldDetection
                capabilityId={capability?.id}
                candidat={candidatDetection}
                onMappingApplied={onMappingApplied}
                open={open}
                existingKeys={
                  new Set(fields.map((f) => f.key.trim().toLowerCase()).filter(Boolean))
                }
                onAdd={(fields) =>
                  setFields((prev) => [
                    ...prev,
                    ...fields.map((c) => ({ key: c.key, label: "", type: c.type, required: c.required })),
                  ])
                }
              />
            )}

            {fields.length === 0 && (
              <p className="px-1 text-xs text-muted-foreground">{t("apiCapabilities.form.noFields")}</p>
            )}
            <SortableProvider onDrop={handleFieldDrop}>
              <div className="space-y-2">
                {fields.map((field, index) => (
                  <SortableRow key={index} id={String(index)} groupId={FIELDS_GROUP}>
                    <div className="flex items-end gap-2 rounded-md border p-2">
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs">{t("apiCapabilities.form.fieldKeyLabel")}</Label>
                        <Input
                          value={field.key}
                          onChange={(e) => updateField(index, { key: e.target.value })}
                          required
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs">{t("apiCapabilities.form.fieldLabelLabel")}</Label>
                        <Input
                          value={field.label ?? ""}
                          onChange={(e) => updateField(index, { label: e.target.value })}
                        />
                      </div>
                      <div className="w-32 space-y-1">
                        <Label className="text-xs">{t("apiCapabilities.form.fieldTypeLabel")}</Label>
                        <SearchableSelect aria-label={t("apiCapabilities.form.fieldTypeLabel")}
                          value={field.type}
                          onValueChange={(v) => updateField(index, { type: v as CapabilityContractField["type"] })}
                          className="w-full"
                          options={FIELD_TYPES.map((ty) => ({ value: ty, label: t(`apiCapabilities.form.types.${ty}`) }))}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 pb-2">
                        <Switch
                          checked={field.required}
                          onCheckedChange={(required) => updateField(index, { required })}
                          id={`cap-field-required-${index}`}
                        />
                        <Label htmlFor={`cap-field-required-${index}`} className="text-xs">
                          {t("apiCapabilities.form.fieldRequiredLabel")}
                        </Label>
                      </div>
                      <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setFields((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </SortableRow>
                ))}
              </div>
            </SortableProvider>
          </div>

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isEdit ? t("common.save") : t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
