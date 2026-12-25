import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { NotebookPen, Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useDeleteSpecification, useSpecifications } from "@/hooks/useSpecifications";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { EntityAvatar } from "@/components/EntityAvatar";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function SpecificationsPage() {
  const { t, i18n } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.specifications") }]);
  const { clientId } = useActiveClient();
  const { data, isLoading, error } = useSpecifications();
  const remove = useDeleteSpecification();
  const apiError = useApiErrorMessage();
  const shown = data?.filter((s) => !clientId || s.clientId === clientId);

  async function onDelete(id: string) {
    try {
      await remove.mutateAsync(id);
      toast.success(t("specifications.deleted"));
    } catch (err) {
      toast.error(apiError(err, "specifications.deleteFailed"));
    }
  }

  const create = (
    <Button render={<Link to="/specifications/new" />}>
      <Plus /> {t("specifications.new")}
    </Button>
  );
  return (
    <div>
      <PageHeader title={t("specifications.title")} description={t("specifications.description")} actions={shown?.length ? create : undefined} />
      {isLoading && <Skeleton className="h-24 w-full" />}
      {error && <p className="text-sm text-destructive">{apiError(error, "specifications.errors.loadFailed")}</p>}
      {shown?.length === 0 && (
        <EmptyState icon={NotebookPen} title={t("specifications.empty")} description={t("specifications.emptyHint")}>
          {create}
        </EmptyState>
      )}
      <ul className="space-y-2">
        {shown?.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40">
            <Link to={`/specifications/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3">
              <EntityAvatar logo={s.client.logo} name={s.client.name} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{s.client.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[t(`specifications.platforms.${s.platform}`), s.matrix?.classification ?? t("specifications.noMatrix"), t(`specifications.languages.${s.language}`), t("specifications.updated", { date: new Date(s.updatedAt).toLocaleDateString(i18n.language) })].join(" · ")}
                </span>
              </span>
            </Link>
            <ConfirmDeleteButton title={t("specifications.deleteTitle")} description={t("specifications.deleteDescription", { client: s.client.name })} onConfirm={() => onDelete(s.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
