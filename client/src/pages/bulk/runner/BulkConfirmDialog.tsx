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
import type { BulkConfirmEnvironnement } from "@/lib/api";

export type BulkConfirmation = {
  methods: string[];
  rows: number;
  environnements: BulkConfirmEnvironnement[];
};

/**
 * Confirmation d'une opération de MASSE. Déclenchée exclusivement par un 428 du serveur, comme
 * pour un appel unitaire — mais une seule fois pour tout le lot : demander ligne par ligne
 * transformerait la confirmation en réflexe.
 *
 * Les tenants visés sont listés nommément : un scénario peut en traverser plusieurs, et c'est
 * précisément ce qu'il faut relire avant de valider. Dès qu'une production est visée, il faut
 * ressaisir le nombre de lignes affiché — la friction porte sur l'AMPLEUR, la seule chose qui
 * ne se devine pas quand plusieurs tenants sont engagés d'un même geste.
 */
export function BulkConfirmDialog({
  confirmation,
  isRunning,
  onCancel,
  onConfirm,
}: {
  confirmation: BulkConfirmation | null;
  isRunning: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [saisie, setSaisie] = useState("");

  useEffect(() => {
    if (confirmation) setSaisie("");
  }, [confirmation]);

  const production = (confirmation?.environnements ?? []).filter(
    (e) => e.classification.toLowerCase() === "production"
  );
  const valide = production.length === 0 || saisie.trim() === String(confirmation?.rows ?? 0);

  return (
    <AlertDialog open={confirmation !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("bulk.confirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("bulk.confirm.description")}</AlertDialogDescription>
        </AlertDialogHeader>

        {confirmation && (
          <div className="space-y-3 text-sm">
            <dl className="space-y-1.5 rounded-md border bg-muted/30 p-3">
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("bulk.confirm.methodsLabel")}</dt>
                <dd className="font-mono font-semibold">{confirmation.methods.join(", ")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("bulk.confirm.rowsLabel")}</dt>
                <dd className="font-semibold">{confirmation.rows}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-36 shrink-0 text-muted-foreground">{t("bulk.confirm.targetsLabel")}</dt>
                <dd className="min-w-0 space-y-0.5">
                  {confirmation.environnements.map((e) => (
                    <div key={e.id} className="break-words">
                      <span className="font-medium">{e.solutionNom}</span>{" "}
                      <span className="font-mono text-xs">{e.nomTenant}</span>{" "}
                      <span className="text-muted-foreground">({e.classification})</span>
                    </div>
                  ))}
                </dd>
              </div>
            </dl>

            {production.length > 0 && (
              <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                <div className="flex items-start gap-2 text-destructive">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <p>
                    {t("bulk.confirm.productionWarning", {
                      tenants: production.map((e) => e.nomTenant).join(", "),
                    })}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bulk-confirm-rows">
                    {t("bulk.confirm.rowsPromptLabel", { count: confirmation.rows })}
                  </Label>
                  <Input
                    id="bulk-confirm-rows"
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
            {t("bulk.confirm.confirmButton")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
