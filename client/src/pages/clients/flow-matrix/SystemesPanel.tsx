import { useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Server } from "lucide-react";
import { useCreateSysteme, useDeleteSysteme, useSystemes, useUpdateSysteme, useZones } from "@/hooks/useFlowMatrix";
import { PanelEmpty, PanelRow, PanelShell } from "./PanelShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { SearchableSelect, type SearchableSelectOption } from "@/components/SearchableSelect";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import type { System, Zone } from "@/lib/types";

const NO_ZONE = "__none__";

function zoneOptions(zones: Zone[] | undefined, noZoneLabel: string): SearchableSelectOption[] {
  return [
    { value: NO_ZONE, label: noZoneLabel },
    ...(zones ?? []).map((z) => ({
      value: z.id,
      label: z.name,
      render: (
        <>
          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: z.color }} />
          {z.name}
        </>
      ),
    })),
  ];
}

export function EditSystemeDialog({
  matrixId,
  system,
  trigger,
  open: openControle,
  onOpenChange: onOpenChangeControle,
}: {
  matrixId: string;
  system: System;
  /** Absent quand la boîte est pilotée de l'extérieur (clic dans le diagramme). */
  trigger?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [openInterne, setOpenInterne] = useState(false);
  const controle = openControle !== undefined;
  const open = controle ? openControle : openInterne;
  const setOpen = (v: boolean) => (controle ? onOpenChangeControle?.(v) : setOpenInterne(v));
  const { data: zones } = useZones(matrixId);
  const [name, setNom] = useState(system.name);
  const [description, setDescription] = useState(system.description ?? "");
  const [ip, setIp] = useState(system.ip ?? "");
  const [domain, setDomaine] = useState(system.domain ?? "");
  const [zoneId, setZoneId] = useState(system.zoneId ?? NO_ZONE);
  const updateSysteme = useUpdateSysteme(matrixId);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setNom(system.name);
      setDescription(system.description ?? "");
      setIp(system.ip ?? "");
      setDomaine(system.domain ?? "");
      setZoneId(system.zoneId ?? NO_ZONE);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await updateSysteme.mutateAsync({
        id: system.id,
        data: {
          name,
          description: description || null,
          ip: ip || null,
          domain: domain || null,
          zoneId: zoneId === NO_ZONE ? null : zoneId,
        },
      });
      toast.success(t("flowMatrix.systemes.updateSuccess"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.systemes.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.systemes.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="sys-nom">{t("flowMatrix.systemes.nameLabel")}</Label>
            <Input id="sys-nom" value={name} onChange={(e) => setNom(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sys-description">{t("flowMatrix.systemes.descriptionLabel")}</Label>
            <Textarea id="sys-description" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="sys-ip">{t("flowMatrix.systemes.ipLabel")}</Label>
              <Input id="sys-ip" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="10.0.0.1" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sys-domaine">{t("flowMatrix.systemes.domainLabel")}</Label>
              <Input
                id="sys-domaine"
                value={domain}
                onChange={(e) => setDomaine(e.target.value)}
                placeholder="app.exemple.com"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sys-zone">{t("flowMatrix.systemes.zoneLabel")}</Label>
            <SearchableSelect
              id="sys-zone"
              value={zoneId}
              onValueChange={(v) => setZoneId(v || NO_ZONE)}
              className="w-full"
              placeholder={t("flowMatrix.systemes.zonePlaceholder")}
              options={zoneOptions(zones, t("flowMatrix.systemes.noZone"))}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={updateSysteme.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SystemesPanel({ matrixId }: { matrixId: string }) {
  const { t } = useTranslation();
  const { data: systems, isLoading } = useSystemes(matrixId);
  const { data: zones } = useZones(matrixId);
  const createSysteme = useCreateSysteme(matrixId);
  const deleteSysteme = useDeleteSysteme(matrixId);

  const [name, setNom] = useState("");
  const [zoneId, setZoneId] = useState(NO_ZONE);
  const [ip, setIp] = useState("");
  const [domain, setDomaine] = useState("");

  async function onQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await createSysteme.mutateAsync({
        name: name.trim(),
        zoneId: zoneId === NO_ZONE ? null : zoneId,
        ip: ip.trim() || undefined,
        domain: domain.trim() || undefined,
      });
      setNom("");
      setIp("");
      setDomaine("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.systemes.saveFailed"));
    }
  }

  async function onDelete(id: string) {
    try {
      await deleteSysteme.mutateAsync(id);
      toast.success(t("flowMatrix.systemes.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.systemes.deleteFailed"));
    }
  }

  return (
    <PanelShell
      icon={Server}
      title={t("flowMatrix.tabs.systemes")}
      count={systems?.length ?? 0}
      addLabel={t("flowMatrix.systemes.namePlaceholder")}
      form={
        <form className="space-y-2" onSubmit={onQuickAdd}>
          <div className="flex items-center gap-2">
            <Input
              value={name}
              onChange={(e) => setNom(e.target.value)}
              placeholder={t("flowMatrix.systemes.namePlaceholder")}
              className="h-8 flex-1"
              autoFocus
            />
            <SearchableSelect aria-label={t("a11y.zone")}
              value={zoneId}
              onValueChange={(v) => setZoneId(v || NO_ZONE)}
              className="h-8 w-32 shrink-0"
              placeholder={t("flowMatrix.systemes.zoneLabel")}
              options={zoneOptions(zones, t("flowMatrix.systemes.noZone"))}
            />
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder={t("flowMatrix.systemes.ipLabel")}
              className="h-8 font-mono text-xs"
            />
            <Input
              value={domain}
              onChange={(e) => setDomaine(e.target.value)}
              placeholder={t("flowMatrix.systemes.domainLabel")}
              className="h-8 font-mono text-xs"
            />
            <Button type="submit" size="icon-sm" disabled={!name.trim() || createSysteme.isPending} aria-label={t("flowMatrix.systemes.new")} title={t("flowMatrix.systemes.new")}>
              <Plus />
            </Button>
          </div>
        </form>
      }
    >
      {isLoading && <Skeleton className="h-8 w-full" />}
      {!isLoading && systems?.length === 0 && <PanelEmpty>{t("flowMatrix.systemes.empty")}</PanelEmpty>}
      {systems?.map((system) => (
        <PanelRow
          key={system.id}
          actions={
            <>
              <EditSystemeDialog
                matrixId={matrixId}
                system={system}
                trigger={
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={t("a11y.editNamed", { name: system.name })} title={t("common.edit")}>
                    <Pencil />
                  </Button>
                }
              />
              <ConfirmDeleteButton
                size="icon-xs"
                title={t("flowMatrix.systemes.deleteTitle", { name: system.name })}
                description={t("flowMatrix.systemes.deleteDescription")}
                onConfirm={() => onDelete(system.id)}
              />
            </>
          }
        >
          <span
            className="size-3 shrink-0 rounded-[4px] ring-1 ring-inset ring-black/10"
            style={{ backgroundColor: system.zone?.color ?? "#94a3b8" }}
            title={system.zone?.name ?? t("flowMatrix.systemes.noZone")}
          />
          <span className="min-w-0 flex-1 truncate text-sm">{system.name}</span>
          {/* Adresse en chasse fixe : c'est une donnée technique qu'on compare colonne par
              colonne d'une ligne à l'autre, la proportionnelle la rend illisible. */}
          {(system.ip || system.domain) && (
            <span className="max-w-[45%] shrink-0 truncate font-mono text-[11px] text-muted-foreground">
              {system.ip || system.domain}
            </span>
          )}
        </PanelRow>
      ))}
    </PanelShell>
  );
}
