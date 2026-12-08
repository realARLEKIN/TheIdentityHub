import { useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Layers, Pencil, Plus } from "lucide-react";
import { useCreateZone, useDeleteZone, useSystemes, useUpdateZone, useZones } from "@/hooks/useFlowMatrix";
import { PanelEmpty, PanelRow, PanelShell } from "./PanelShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ColorField, ColorSwatchInput } from "@/components/ColorPicker";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ApiError } from "@/lib/api";
import { descendanceEtSoi, zonesAPlat } from "@/lib/flowMatrix/zones";
import { nextZoneColor } from "@/lib/colorPalette";
import type { Zone } from "@/lib/types";

/** Valeur du sélecteur de zone parente quand la zone reste au premier niveau. */
const RACINE = "__racine__";

/**
 * Options de rattachement pour une zone : toutes les autres, décalées selon leur profondeur
 * pour que la hiérarchie se lise. La zone elle-même et SA DESCENDANCE sont retirées — les
 * proposer reviendrait à offrir un rattachement que le serveur refuse (boucle).
 */
function optionsDeParent(zones: Zone[], zoneId: string | null, libelleRacine: string) {
  const exclues = zoneId ? descendanceEtSoi(zoneId, zones) : new Set<string>();
  return [
    { value: RACINE, label: libelleRacine },
    ...zonesAPlat(zones)
      .filter((n) => !exclues.has(n.zone.id))
      .map((n) => ({
        value: n.zone.id,
        label: n.zone.nom,
        render: (
          <span className="flex items-center gap-2" style={{ paddingLeft: n.profondeur * 12 }}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: n.zone.couleur }} />
            {n.zone.nom}
          </span>
        ),
      })),
  ];
}

function EditZoneDialog({
  matrixId,
  zone,
  zones,
  trigger,
}: {
  matrixId: string;
  zone: Zone;
  zones: Zone[];
  trigger: React.ReactElement;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [nom, setNom] = useState(zone.nom);
  const [couleur, setCouleur] = useState(zone.couleur);
  const [parentId, setParentId] = useState(zone.parentId ?? RACINE);
  const updateZone = useUpdateZone(matrixId);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setNom(zone.nom);
      setCouleur(zone.couleur);
      setParentId(zone.parentId ?? RACINE);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await updateZone.mutateAsync({
        id: zone.id,
        data: { nom, couleur, parentId: parentId === RACINE ? null : parentId },
      });
      toast.success(t("flowMatrix.zones.updateSuccess"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.zones.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.zones.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="zone-nom">{t("flowMatrix.zones.nameLabel")}</Label>
            <Input id="zone-nom" value={nom} onChange={(e) => setNom(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="zone-color">{t("flowMatrix.zones.colorLabel")}</Label>
            <ColorField
              swatchId="zone-color"
              hexId="zone-color-hex"
              value={couleur}
              onChange={setCouleur}
              ariaLabel={t("flowMatrix.zones.colorLabel")}
              hexLabel={t("flowMatrix.zones.colorHexLabel")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="zone-parent">{t("flowMatrix.zones.parentLabel")}</Label>
            <SearchableSelect
              id="zone-parent"
              value={parentId}
              onValueChange={(v) => setParentId(v || RACINE)}
              className="w-full"
              options={optionsDeParent(zones, zone.id, t("flowMatrix.zones.noParent"))}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={updateZone.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ZonesPanel({ matrixId }: { matrixId: string }) {
  const { t } = useTranslation();
  const { data: zones, isLoading } = useZones(matrixId);
  const { data: systemes } = useSystemes(matrixId);
  const createZone = useCreateZone(matrixId);
  const deleteZone = useDeleteZone(matrixId);

  const [nom, setNom] = useState("");
  const suggestedColor = nextZoneColor(zones?.length ?? 0);
  const [couleur, setCouleur] = useState(suggestedColor);
  const [parentId, setParentId] = useState(RACINE);

  async function onQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!nom.trim()) return;
    try {
      await createZone.mutateAsync({ nom: nom.trim(), couleur, parentId: parentId === RACINE ? null : parentId });
      setNom("");
      setCouleur(nextZoneColor((zones?.length ?? 0) + 1));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.zones.saveFailed"));
    }
  }

  async function onDelete(id: string) {
    try {
      await deleteZone.mutateAsync(id);
      toast.success(t("flowMatrix.zones.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.zones.deleteFailed"));
    }
  }

  const systemeCount = (zoneId: string) => (systemes ?? []).filter((s) => s.zoneId === zoneId).length;

  return (
    <PanelShell
      icon={Layers}
      title={t("flowMatrix.tabs.zones")}
      count={zones?.length ?? 0}
      addLabel={t("flowMatrix.zones.namePlaceholder")}
      form={
        <form className="space-y-2" onSubmit={onQuickAdd}>
          <div className="flex items-center gap-2">
            <ColorSwatchInput
              value={couleur}
              onChange={setCouleur}
              className="size-8 shrink-0"
              ariaLabel={t("flowMatrix.zones.colorLabel")}
            />
            <Input
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              placeholder={t("flowMatrix.zones.namePlaceholder")}
              className="h-8"
              autoFocus
            />
            <Button type="submit" size="icon-sm" disabled={!nom.trim() || createZone.isPending} aria-label={t("flowMatrix.zones.new")} title={t("flowMatrix.zones.new")}>
              <Plus />
            </Button>
          </div>
          {/* Le rattachement n'est proposé qu'à partir de la deuxième zone : avec une seule,
              il n'y a rien à imbriquer et la ligne serait du bruit. */}
          {(zones?.length ?? 0) > 0 && (
            <SearchableSelect aria-label={t("a11y.parentZone")}
              value={parentId}
              onValueChange={(v) => setParentId(v || RACINE)}
              className="h-8 w-full"
              options={optionsDeParent(zones ?? [], null, t("flowMatrix.zones.noParent"))}
            />
          )}
        </form>
      }
    >
      {isLoading && <Skeleton className="h-8 w-full" />}
      {!isLoading && zones?.length === 0 && <PanelEmpty>{t("flowMatrix.zones.empty")}</PanelEmpty>}
      {/* La liste suit l'ARBRE : une zone imbriquée apparaît sous sa parente, décalée. */}
      {zonesAPlat(zones ?? []).map(({ zone, profondeur }) => (
        <PanelRow
          key={zone.id}
          actions={
            <>
              <EditZoneDialog
                matrixId={matrixId}
                zone={zone}
                zones={zones ?? []}
                trigger={
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={t("a11y.editNamed", { name: zone.nom })} title={t("common.edit")}>
                    <Pencil />
                  </Button>
                }
              />
              <ConfirmDeleteButton
                size="icon-xs"
                title={t("flowMatrix.zones.deleteTitle", { name: zone.nom })}
                description={t("flowMatrix.zones.deleteDescription")}
                onConfirm={() => onDelete(zone.id)}
              />
            </>
          }
        >
          {/* Pastille pleine bordée de sa propre teinte : la couleur EST l'identifiant visuel
              de la zone dans le diagramme, elle doit se retrouver telle quelle dans la liste. */}
          <span
            className="size-3 shrink-0 rounded-[4px] ring-1 ring-inset ring-black/10"
            style={{ backgroundColor: zone.couleur, marginLeft: profondeur * 14 }}
          />
          <span className="min-w-0 flex-1 truncate text-sm">{zone.nom}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
            {t("flowMatrix.zones.systemeCount", { count: systemeCount(zone.id) })}
          </span>
        </PanelRow>
      ))}
    </PanelShell>
  );
}
