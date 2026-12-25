import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/api";
import type { DeleteDependents } from "@/lib/types";

const DEPENDENT_LABEL_KEYS: Record<keyof DeleteDependents, string> = {
  environments: "deleteDialog.dependents.environnements",
  flowMatrices: "deleteDialog.dependents.flowMatrices",
  specifications: "deleteDialog.dependents.specifications",
  solutions: "deleteDialog.dependents.solutions",
  apiRequests: "deleteDialog.dependents.apiRequests",
  apiSequences: "deleteDialog.dependents.apiSequences",
  dashboards: "deleteDialog.dependents.dashboards",
  procedures: "deleteDialog.dependents.procedures",
  comparatorTypes: "deleteDialog.dependents.comparatorTypes",
};

/**
 * Suppression "bloquée par défaut, cascade explicite" :
 * 1. La confirmation initiale tente la suppression SANS cascade.
 * 2. Si le serveur refuse (409 + détail des dépendants), le dialogue bascule en mode
 *    averti : liste chiffrée de ce qui serait détruit + case à cocher obligatoire
 *    avant de pouvoir confirmer la cascade. Rien n'est jamais détruit silencieusement.
 */
export function DeleteWithDependentsButton({
  title,
  description,
  onDelete,
  onDeleted,
  trigger,
}: {
  title: string;
  description: string;
  /** Doit propager l'ApiError du serveur (409 → dependents) sans l'avaler. */
  onDelete: (cascade: boolean) => Promise<void>;
  onDeleted?: () => void;
  /** Bouton déclencheur ; par défaut une icône corbeille discrète. */
  trigger?: React.ReactElement;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dependents, setDependents] = useState<DeleteDependents | null>(null);
  const [cascadeAccepted, setCascadeAccepted] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setDependents(null);
      setCascadeAccepted(false);
    }
  }

  async function attempt(cascade: boolean) {
    setIsDeleting(true);
    try {
      await onDelete(cascade);
      toast.success(t("deleteDialog.success"));
      setOpen(false);
      onDeleted?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.dependents) {
        // Refus attendu : on affiche le détail et on demande une décision éclairée.
        setDependents(err.dependents);
        setCascadeAccepted(false);
      } else {
        toast.error(err instanceof ApiError ? err.message : t("deleteDialog.failed"));
      }
    } finally {
      setIsDeleting(false);
    }
  }

  const dependentEntries = Object.entries(dependents ?? {}).filter(([, count]) => (count ?? 0) > 0) as [
    keyof DeleteDependents,
    number,
  ][];

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {/* Icône seule par défaut : le titre du dialogue (« Supprimer … ? ») lui sert de nom accessible. */}
      <AlertDialogTrigger render={trigger ?? <Button type="button" variant="ghost" size="icon" aria-label={title} title={title} />}>
        {!trigger && <Trash2 />}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {dependents === null ? description : t("deleteDialog.blockedDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {dependents !== null && (
          <div className="space-y-3 rounded-md border border-destructive/40 bg-destructive/10 p-3">
            <div className="flex items-start gap-2 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <ul className="list-disc space-y-0.5 pl-4">
                {dependentEntries.map(([key, count]) => (
                  <li key={key}>{t(DEPENDENT_LABEL_KEYS[key], { count })}</li>
                ))}
              </ul>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="cascade-accept"
                checked={cascadeAccepted}
                onCheckedChange={(checked) => setCascadeAccepted(checked === true)}
              />
              <Label htmlFor="cascade-accept" className="text-sm font-normal">
                {t("deleteDialog.cascadeLabel")}
              </Label>
            </div>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          {dependents === null ? (
            <Button variant="destructive" disabled={isDeleting} onClick={() => attempt(false)}>
              {t("common.delete")}
            </Button>
          ) : (
            <Button variant="destructive" disabled={!cascadeAccepted || isDeleting} onClick={() => attempt(true)}>
              {t("deleteDialog.cascadeConfirm")}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
