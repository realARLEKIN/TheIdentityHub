import { useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { ArrowRight, Pencil, Plus, Waypoints } from "lucide-react";
import { PanelEmpty, PanelRow, PanelShell } from "./PanelShell";
import {
  useConnexions,
  useCreateConnexion,
  useDeleteConnexion,
  useSystemes,
  useUpdateConnexion,
} from "@/hooks/useFlowMatrix";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { SearchableSelect } from "@/components/SearchableSelect";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import type { Connexion } from "@/lib/types";

function SystemeSelect({
  value,
  onChange,
  systemes,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  systemes: { id: string; nom: string }[] | undefined;
  placeholder: string;
  className?: string;
}) {
  return (
    <SearchableSelect aria-label={placeholder}
      value={value}
      onValueChange={onChange}
      className={className}
      placeholder={placeholder}
      options={(systemes ?? []).map((s) => ({ value: s.id, label: s.nom }))}
    />
  );
}

export function EditConnexionDialog({
  matrixId,
  connexion,
  trigger,
  open: openControle,
  onOpenChange: onOpenChangeControle,
}: {
  matrixId: string;
  connexion: Connexion;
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
  const { data: systemes } = useSystemes(matrixId);
  const [sourceId, setSourceId] = useState(connexion.sourceId);
  const [destinationId, setDestinationId] = useState(connexion.destinationId);
  const [protocole, setProtocole] = useState(connexion.protocole);
  const [port, setPort] = useState(connexion.port);
  const updateConnexion = useUpdateConnexion(matrixId);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setSourceId(connexion.sourceId);
      setDestinationId(connexion.destinationId);
      setProtocole(connexion.protocole);
      setPort(connexion.port);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await updateConnexion.mutateAsync({ id: connexion.id, data: { sourceId, destinationId, protocole, port } });
      toast.success(t("flowMatrix.connexions.updateSuccess"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.connexions.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrix.connexions.editTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{t("flowMatrix.connexions.sourceLabel")}</Label>
              <SystemeSelect
                value={sourceId}
                onChange={setSourceId}
                systemes={systemes}
                placeholder={t("flowMatrix.connexions.systemPlaceholder")}
                className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label>{t("flowMatrix.connexions.destinationLabel")}</Label>
              <SystemeSelect
                value={destinationId}
                onChange={setDestinationId}
                systemes={systemes}
                placeholder={t("flowMatrix.connexions.systemPlaceholder")}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="conn-protocole">{t("flowMatrix.connexions.protocolLabel")}</Label>
              <Input id="conn-protocole" value={protocole} onChange={(e) => setProtocole(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="conn-port">{t("flowMatrix.connexions.portLabel")}</Label>
              <Input id="conn-port" value={port} onChange={(e) => setPort(e.target.value)} required />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="submit"
              disabled={updateConnexion.isPending || !sourceId || !destinationId || sourceId === destinationId}
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConnexionsPanel({ matrixId }: { matrixId: string }) {
  const { t } = useTranslation();
  const { data: connexions, isLoading } = useConnexions(matrixId);
  const { data: systemes } = useSystemes(matrixId);
  const createConnexion = useCreateConnexion(matrixId);
  const deleteConnexion = useDeleteConnexion(matrixId);

  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [protocole, setProtocole] = useState("");
  const [port, setPort] = useState("");

  const canAdd = sourceId && destinationId && sourceId !== destinationId && protocole.trim() && port.trim();

  async function onQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!canAdd) return;
    try {
      await createConnexion.mutateAsync({ sourceId, destinationId, protocole: protocole.trim(), port: port.trim() });
      setProtocole("");
      setPort("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.connexions.saveFailed"));
    }
  }

  async function onDelete(id: string) {
    try {
      await deleteConnexion.mutateAsync(id);
      toast.success(t("flowMatrix.connexions.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.connexions.deleteFailed"));
    }
  }

  const hasEnoughSystemes = (systemes?.length ?? 0) >= 2;

  return (
    <PanelShell
      icon={Waypoints}
      title={t("flowMatrix.tabs.connexions")}
      count={connexions?.length ?? 0}
      addLabel={t("flowMatrix.connexions.new")}
      canAdd={hasEnoughSystemes}
      form={
        <form className="space-y-2" onSubmit={onQuickAdd}>
          <div className="grid grid-cols-2 gap-2">
            <SystemeSelect
              value={sourceId}
              onChange={setSourceId}
              systemes={systemes}
              placeholder={t("flowMatrix.connexions.sourceLabel")}
              className="h-8 w-full"
            />
            <SystemeSelect
              value={destinationId}
              onChange={setDestinationId}
              systemes={systemes}
              placeholder={t("flowMatrix.connexions.destinationLabel")}
              className="h-8 w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={protocole}
              onChange={(e) => setProtocole(e.target.value)}
              placeholder={t("flowMatrix.connexions.protocolLabel")}
              className="h-8"
            />
            <Input
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder={t("flowMatrix.connexions.portLabel")}
              className="h-8 font-mono text-xs"
            />
            <Button type="submit" size="icon-sm" disabled={!canAdd || createConnexion.isPending} aria-label={t("flowMatrix.connexions.new")} title={t("flowMatrix.connexions.new")}>
              <Plus />
            </Button>
          </div>
        </form>
      }
    >
      {isLoading && <Skeleton className="h-8 w-full" />}
      {!isLoading && !hasEnoughSystemes && <PanelEmpty>{t("flowMatrix.connexions.needTwoSystemes")}</PanelEmpty>}
      {!isLoading && hasEnoughSystemes && connexions?.length === 0 && (
        <PanelEmpty>{t("flowMatrix.connexions.empty")}</PanelEmpty>
      )}
      {connexions?.map((connexion) => (
        <PanelRow
          key={connexion.id}
          actions={
            <>
              <EditConnexionDialog
                matrixId={matrixId}
                connexion={connexion}
                trigger={
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={t("common.edit")} title={t("common.edit")}>
                    <Pencil />
                  </Button>
                }
              />
              <ConfirmDeleteButton
                size="icon-xs"
                title={t("flowMatrix.connexions.deleteTitle")}
                description={t("flowMatrix.connexions.deleteDescription")}
                onConfirm={() => onDelete(connexion.id)}
              />
            </>
          }
        >
          {/* Le trajet occupe une ligne, le couple protocole/port la seconde : sur 380 px de
              large, tout aligner horizontalement tronquait les deux noms de systèmes, qui sont
              pourtant l'information première. */}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="min-w-0 truncate">{connexion.source?.nom}</span>
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{connexion.destination?.nom}</span>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              {connexion.protocole}/{connexion.port}
            </span>
          </div>
        </PanelRow>
      ))}
    </PanelShell>
  );
}
