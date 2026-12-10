import { SectionTabs } from "@/components/SectionTabs";
import { SOLUTIONS_TABS } from "@/lib/navigation";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useAuthMethods, useDeleteAuthMethod, useDuplicateAuthMethod } from "@/hooks/useAuthMethods";
import { PageHeader } from "@/components/PageHeader";
import { DeleteWithDependentsButton } from "@/components/DeleteWithDependentsButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";

export function AdminAuthMethodsListPage() {
  const { t } = useTranslation();
  const modeLabels: Record<string, string> = {
    token_request: t("admin.authMethods.modes.tokenRequest"),
    basic: t("admin.authMethods.modes.basic"),
    custom: t("admin.authMethods.modes.custom"),
  };

  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.authMethods") }]);
  const { data: authMethods, isLoading } = useAuthMethods();
  const deleteAuthMethod = useDeleteAuthMethod();
  const duplicateAuthMethod = useDuplicateAuthMethod();
  const navigate = useNavigate();
  const getErrorMessage = useApiErrorMessage();

  // La copie s'ouvre aussitôt : on duplique une méthode presque toujours pour la modifier.
  const dupliquer = async (id: string) => {
    try {
      const copie = await duplicateAuthMethod.mutateAsync({ id, suffix: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.name }));
      navigate(`/admin/auth-methods/${copie.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  };

  const { lignes, sort, trier } = useTableSort(authMethods ?? [], {
    // Le mode se trie sur son libellé traduit, celui que l'utilisateur voit.
    name: (am) => am.name,
    mode: (am) => modeLabels[am.definition.mode],
    fields: (am) => am.definition.fields.map((c) => c.label).join(", "),
    solutions: (am) => am._count?.solutions ?? 0,
  });

  return (
    <div>
      <SectionTabs entries={SOLUTIONS_TABS} label={t("nav.solutions")} />
      <PageHeader
        title={t("admin.authMethods.list.title")}
        description={t("admin.authMethods.list.description")}
        actions={
          <Button render={<Link to="/admin/auth-methods/new" />}>
            <Plus /> {t("admin.authMethods.list.newMethod")}
          </Button>
        }
      />

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableTableHead sortKey="name" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.name")}
              </SortableTableHead>
              <SortableTableHead sortKey="mode" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.mode")}
              </SortableTableHead>
              <SortableTableHead sortKey="fields" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.fields")}
              </SortableTableHead>
              <SortableTableHead sortKey="solutions" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.solutions")}
              </SortableTableHead>
              <TableHead className="w-20">
                <span className="sr-only">{t("a11y.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {!isLoading && authMethods?.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                  {t("admin.authMethods.list.empty")}
                </TableCell>
              </TableRow>
            )}

            {lignes.map((am) => (
              <TableRow key={am.id}>
                <TableCell className="font-medium">
                  <Link to={`/admin/auth-methods/${am.id}`} className="hover:underline underline-offset-4">
                    {am.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{modeLabels[am.definition.mode]}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {am.definition.fields.map((c) => c.label).join(", ")}
                </TableCell>
                <TableCell>{am._count?.solutions ?? 0}</TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <DuplicateButton onDuplicate={() => dupliquer(am.id)} />
                    <DeleteWithDependentsButton
                      title={t("admin.authMethods.deleteTitle", { name: am.name })}
                      description={t("admin.authMethods.deleteDescription")}
                      onDelete={(cascade) => deleteAuthMethod.mutateAsync({ id: am.id, cascade })}
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
