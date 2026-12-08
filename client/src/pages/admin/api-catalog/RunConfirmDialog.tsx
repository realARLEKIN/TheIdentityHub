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
import type { RunConfirmation } from "@/lib/types";

/**
 * Confirmation d'une requête mutante. Déclenchée EXCLUSIVEMENT par un 428 du serveur
 * (la charge `confirmation`), jamais par une décision côté client. Sur un environnement
 * de classification `production`, la friction est renforcée : il faut ressaisir le nom
 * du tenant, à l'image de la case de consentement des suppressions en cascade.
 */
export function RunConfirmDialog({
  confirmation,
  isRunning,
  onCancel,
  onConfirm,
}: {
  confirmation: RunConfirmation | null;
  isRunning: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [tenantInput, setTenantInput] = useState("");

  useEffect(() => {
    if (confirmation) setTenantInput("");
  }, [confirmation]);

  const isProduction = confirmation?.environnement.classification.toLowerCase() === "production";
  const tenantConfirmed = !isProduction || tenantInput.trim() === confirmation?.environnement.tenant;

  return (
    <AlertDialog open={confirmation !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("apiCatalog.confirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("apiCatalog.confirm.description")}</AlertDialogDescription>
        </AlertDialogHeader>

        {confirmation && (
          <div className="space-y-3 text-sm">
            <dl className="space-y-1.5 rounded-md border bg-muted/30 p-3">
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">{t("apiCatalog.confirm.methodLabel")}</dt>
                <dd className="font-mono font-semibold">{confirmation.method}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">{t("apiCatalog.confirm.urlLabel")}</dt>
                <dd className="min-w-0 break-all font-mono text-xs">{confirmation.url}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">{t("apiCatalog.confirm.environmentLabel")}</dt>
                <dd className="min-w-0 break-words">{confirmation.environnement.nom}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">{t("apiCatalog.confirm.classificationLabel")}</dt>
                <dd>{confirmation.environnement.classification}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-muted-foreground">{t("apiCatalog.confirm.tenantLabel")}</dt>
                <dd className="font-mono">{confirmation.environnement.tenant}</dd>
              </div>
            </dl>

            {isProduction && (
              <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
                <div className="flex items-start gap-2 text-destructive">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <p>{t("apiCatalog.confirm.productionWarning")}</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="confirm-tenant">{t("apiCatalog.confirm.tenantPromptLabel")}</Label>
                  <Input
                    id="confirm-tenant"
                    value={tenantInput}
                    onChange={(e) => setTenantInput(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <Button variant="destructive" disabled={!tenantConfirmed || isRunning} onClick={onConfirm}>
            {t("apiCatalog.confirm.confirmButton")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
