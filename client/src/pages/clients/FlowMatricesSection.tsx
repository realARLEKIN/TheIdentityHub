import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { ArrowRight, Plus, Waypoints } from "lucide-react";
import { useCreateFlowMatrix, useDeleteFlowMatrix, useFlowMatrices } from "@/hooks/useFlowMatrix";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { SearchableSelect } from "@/components/SearchableSelect";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";

/**
 * Boîte de création d'une matrice.
 *
 * La classification n'est plus saisie librement : elle est CHOISIE parmi celles réellement
 * déclarées par les environnements du client. Une matrice de flux décrit l'architecture d'un
 * environnement existant — une classification tapée à la main pouvait donc ne correspondre à
 * aucun d'eux (faute de frappe, casse différente), produisant une matrice orpheline que rien
 * ne rattachait. Les classifications déjà pourvues d'une matrice sont retirées de la liste :
 * la base impose l'unicité (clientId, classification), on évite ainsi de proposer un choix
 * qui ne peut que répondre 409.
 */
function NewMatrixDialog({ clientId, open, onOpenChange }: { clientId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const { data: environnements, isLoading: envLoading } = useEnvironnements({ clientId });
  const { data: matrices } = useFlowMatrices(clientId);
  const createMatrix = useCreateFlowMatrix(clientId);
  const [classification, setClassification] = useState("");

  const disponibles = useMemo(() => {
    const dejaPrises = new Set((matrices ?? []).map((m) => m.classification.toLocaleLowerCase()));
    const uniques = new Map<string, string>();
    for (const env of environnements ?? []) {
      const cle = env.classification.toLocaleLowerCase();
      if (!dejaPrises.has(cle) && !uniques.has(cle)) uniques.set(cle, env.classification);
    }
    return [...uniques.values()].sort((a, b) => a.localeCompare(b));
  }, [environnements, matrices]);

  const aucunEnvironnement = !envLoading && (environnements?.length ?? 0) === 0;
  const toutesPrises = !envLoading && !aucunEnvironnement && disponibles.length === 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!classification) return;
    try {
      await createMatrix.mutateAsync({ classification });
      toast.success(t("clientDetail.matrices.createSuccess"));
      setClassification("");
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error(t("clientDetail.matrices.alreadyExists", { classification }));
      } else {
        toast.error(err instanceof ApiError ? err.message : t("clientDetail.matrices.createFailed"));
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setClassification(""); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("clientDetail.matrices.newTitle")}</DialogTitle>
          <DialogDescription>{t("clientDetail.matrices.newDescription")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          {envLoading && <Skeleton className="h-9 w-full" />}

          {aucunEnvironnement && (
            <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              {t("clientDetail.matrices.noEnvironment")}
            </p>
          )}
          {toutesPrises && (
            <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              {t("clientDetail.matrices.allClassificationsUsed")}
            </p>
          )}

          {!envLoading && disponibles.length > 0 && (
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("clientDetail.matrices.classificationLabel")}</label>
              <SearchableSelect aria-label={t("clientDetail.matrices.classificationLabel")}
                className="w-full"
                value={classification}
                onValueChange={setClassification}
                placeholder={t("clientDetail.matrices.classificationPlaceholder")}
                options={disponibles.map((c) => ({ value: c, label: c }))}
              />
            </div>
          )}

          <DialogFooter>
            <Button type="submit" disabled={!classification || createMatrix.isPending}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Section dédiée de la fiche Client : une matrice de flux par classification
 * (production, development…), accès direct au diagramme.
 */
export function FlowMatricesSection({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const { data: matrices, isLoading } = useFlowMatrices(clientId);
  const deleteMatrix = useDeleteFlowMatrix();
  const [creation, setCreation] = useState(false);

  async function onDelete(id: string) {
    try {
      await deleteMatrix.mutateAsync(id);
      toast.success(t("clientDetail.matrices.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("clientDetail.matrices.deleteFailed"));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          <Waypoints className="size-4" />
          {t("clientDetail.matrices.title")}
        </CardTitle>
        <Button type="button" size="sm" onClick={() => setCreation(true)}>
          <Plus /> {t("clientDetail.matrices.new")}
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading && <Skeleton className="h-16 w-full" />}
        {!isLoading && matrices?.length === 0 && (
          <p className="py-4 text-center text-sm text-muted-foreground">{t("clientDetail.matrices.empty")}</p>
        )}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {matrices?.map((matrix) => (
            <div
              key={matrix.id}
              className="group flex items-center justify-between gap-2 rounded-lg border p-3 transition-colors hover:bg-muted/40"
            >
              <Link
                to={`/clients/${clientId}/flow-matrices/${matrix.id}`}
                className="min-w-0 flex-1"
              >
                <p className="truncate text-sm font-medium capitalize">{matrix.classification}</p>
                <p className="text-xs text-muted-foreground">
                  {t("clientDetail.matrices.counts", {
                    zones: matrix._count?.zones ?? 0,
                    systemes: matrix._count?.systemes ?? 0,
                  })}
                </p>
              </Link>
              <div className="flex shrink-0 items-center">
                <ConfirmDeleteButton
                  size="icon-sm"
                  title={t("clientDetail.matrices.deleteTitle", { classification: matrix.classification })}
                  description={t("clientDetail.matrices.deleteDescription")}
                  onConfirm={() => onDelete(matrix.id)}
                />
                <Button variant="ghost" size="icon-sm" render={<Link to={`/clients/${clientId}/flow-matrices/${matrix.id}`} />}>
                  <ArrowRight />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>

      <NewMatrixDialog clientId={clientId} open={creation} onOpenChange={setCreation} />
    </Card>
  );
}
