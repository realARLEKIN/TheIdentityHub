import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type CsvRunConfirmation = {
  methods: string[];
  rows: number;
  environnements: number;
  /** Tenants de classification `production` visés, s'il y en a. */
  productionTenants: string[];
};

/**
 * Confirmation d'une opération de MASSE. Déclenchée exclusivement par un 428 du serveur, comme
 * pour un appel unitaire — mais une seule fois pour tout le lot : demander ligne par ligne
 * transformerait la confirmation en réflexe.
 *
 * Dès qu'une production est visée, il faut ressaisir le nombre de lignes affiché. La friction
 * habituelle (retaper le nom du tenant) ne convient pas ici : plusieurs tenants peuvent être
 * visés d'un même geste, et ce qui doit être lu et compris avant de valider, c'est justement
 * l'AMPLEUR — combien d'appels vont réellement partir.
 */
export function CsvRunConfirmDialog({
  confirmation,
  isRunning,
  onCancel,
  onConfirm,
}: {
  confirmation: CsvRunConfirmation | null;
  isRunning: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [saisie, setSaisie] = useState("");

  useEffect(() => {
    if (confirmation) setSaisie("");
  }, [confirmation]);

  const production = (confirmation?.productionTenants.length ?? 0) > 0;
  const total = (confirmation?.rows ?? 0) * (confirmation?.environnements ?? 0);
  const valide = !production || saisie.trim() === String(confirmation?.rows ?? 0);

  return (
    <AlertDialog open={confirmation !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("csvFlow.confirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("csvFlow.confirm.description")}</AlertDialogDescription>
        </AlertDialogHeader>

        {confirmation && (
          <div className="space-y-3 text-sm">
            <dl className="space-y-1.5 rounded-md border bg-muted/30 p-3">
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("csvFlow.confirm.methodsLabel")}</dt>
                <dd className="font-mono font-semibold">{confirmation.methods.join(", ")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("csvFlow.confirm.rowsLabel")}</dt>
                <dd className="font-semibold">{confirmation.rows}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("csvFlow.confirm.environmentsLabel")}</dt>
                <dd>{confirmation.environnements}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("csvFlow.confirm.totalLabel")}</dt>
                <dd className="font-semibold">{t("csvFlow.confirm.totalValue", { count: total })}</dd>
              </div>
            </dl>

            {production && (
              <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
                <div className="flex items-start gap-2 text-destructive">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <p>
                    {t("csvFlow.confirm.productionWarning", {
                      tenants: confirmation.productionTenants.join(", "),
                    })}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="csv-confirm-rows">
                    {t("csvFlow.confirm.rowsPromptLabel", { count: confirmation.rows })}
                  </Label>
                  <Input
                    id="csv-confirm-rows"
                    value={saisie}
                    onChange={(e) => setSaisie(e.target.value)}
                    autoComplete="off"
                    inputMode="numeric"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <Button variant="destructive" disabled={!valide || isRunning} onClick={onConfirm}>
            {t("csvFlow.confirm.confirmButton")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
