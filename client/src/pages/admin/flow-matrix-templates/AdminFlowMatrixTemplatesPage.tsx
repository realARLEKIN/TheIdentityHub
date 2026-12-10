import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { ArrowRight, LayoutTemplate, Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import {
  useCreateFlowMatrixTemplate,
  useDeleteFlowMatrixTemplate,
  useDuplicateFlowMatrixTemplate,
  useFlowMatrixTemplates,
} from "@/hooks/useFlowMatrixTemplates";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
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
 * Administration des modèles de matrice de flux.
 *
 * Un modèle est une architecture type, indépendante de tout client : on l'y crée de zéro, ou
 * bien il arrive depuis une matrice existante (bouton « Définir comme modèle ») ou par import
 * de package. Il ne référence rien d'autre que lui-même, d'où une liste plate sans filtre.
 */
function NewTemplateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const createTemplate = useCreateFlowMatrixTemplate();
  const [name, setNom] = useState("");
  const [description, setDescription] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const cree = await createTemplate.mutateAsync({ name: name.trim(), description: description.trim() || null });
      toast.success(t("flowMatrixTemplates.createSuccess"));
      setNom("");
      setDescription("");
      onOpenChange(false);
      // On enchaîne sur l'éditeur : un modèle vide n'a aucun intérêt tant qu'il l'est.
      navigate(`/admin/flow-matrix-templates/${cree.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("flowMatrixTemplates.newTitle")}</DialogTitle>
          <DialogDescription>{t("flowMatrixTemplates.newDescription")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="name">{t("flowMatrixTemplates.nameLabel")}</Label>
            <Input id="name" value={name} onChange={(e) => setNom(e.target.value)} autoFocus />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">{t("flowMatrixTemplates.descriptionLabel")}</Label>
            <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim() || createTemplate.isPending}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AdminFlowMatrixTemplatesPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("flowMatrixTemplates.title") }]);
  const { data: templates, isLoading } = useFlowMatrixTemplates();
  const deleteTemplate = useDeleteFlowMatrixTemplate();
  const duplicateTemplate = useDuplicateFlowMatrixTemplate();
  const [creation, setCreation] = useState(false);

  async function onDelete(id: string) {
    try {
      await deleteTemplate.mutateAsync(id);
      toast.success(t("flowMatrixTemplates.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.deleteFailed"));
    }
  }

  /** Depuis la liste, on reste sur la liste : la copie y apparaît, prête à être ouverte ou recopiée. */
  async function onDuplicate(id: string) {
    try {
      const copie = await duplicateTemplate.mutateAsync({ id, suffix: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.name }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  return (
    <div>
      <PageHeader
        title={t("flowMatrixTemplates.title")}
        description={t("flowMatrixTemplates.description")}
        actions={
          <Button type="button" onClick={() => setCreation(true)}>
            <Plus /> {t("flowMatrixTemplates.new")}
          </Button>
        }
      />

      {isLoading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      )}

      {!isLoading && templates?.length === 0 && (
        <div className="rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
          {t("flowMatrixTemplates.empty")}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates?.map((template) => (
          <Card key={template.id} className="h-full transition-shadow hover:shadow-md">
            <CardContent className="space-y-3 pt-4">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/admin/flow-matrix-templates/${template.id}`} className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate font-medium">
                    <LayoutTemplate className="size-4 shrink-0 text-muted-foreground" />
                    {template.name}
                  </p>
                </Link>
                <div className="flex shrink-0 items-center">
                  <DuplicateButton onDuplicate={() => onDuplicate(template.id)} />
                  <ConfirmDeleteButton
                    size="icon-sm"
                    title={t("flowMatrixTemplates.deleteTitle", { name: template.name })}
                    description={t("flowMatrixTemplates.deleteDescription")}
                    onConfirm={() => onDelete(template.id)}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    render={<Link to={`/admin/flow-matrix-templates/${template.id}`} />}
                  >
                    <ArrowRight />
                  </Button>
                </div>
              </div>
              <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
                {template.description || t("flowMatrixTemplates.noDescription")}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {t("flowMatrixTemplates.counts", {
                  zones: template.counts.zones,
                  systems: template.counts.systems,
                  connections: template.counts.connections,
                })}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <NewTemplateDialog open={creation} onOpenChange={setCreation} />
    </div>
  );
}
