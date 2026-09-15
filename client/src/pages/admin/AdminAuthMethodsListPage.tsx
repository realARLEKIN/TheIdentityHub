import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useAuthMethods, useDeleteAuthMethod } from "@/hooks/useAuthMethods";
import { PageHeader } from "@/components/PageHeader";
import { DeleteWithDependentsButton } from "@/components/DeleteWithDependentsButton";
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

  useSetBreadcrumb([{ label: t("nav.administration") }, { label: t("nav.authMethods") }]);
  const { data: authMethods, isLoading } = useAuthMethods();
  const deleteAuthMethod = useDeleteAuthMethod();

  const { lignes, sort, trier } = useTableSort(authMethods ?? [], {
    // Le mode se trie sur son libellé traduit, celui que l'utilisateur voit.
    nom: (am) => am.nom,
    mode: (am) => modeLabels[am.definition.mode],
    champs: (am) => am.definition.champs.map((c) => c.label).join(", "),
    solutions: (am) => am._count?.solutions ?? 0,
  });

  return (
    <div>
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
              <SortableTableHead cle="nom" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.name")}
              </SortableTableHead>
              <SortableTableHead cle="mode" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.mode")}
              </SortableTableHead>
              <SortableTableHead cle="champs" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.fields")}
              </SortableTableHead>
              <SortableTableHead cle="solutions" sort={sort} onSort={trier}>
                {t("admin.authMethods.list.table.solutions")}
              </SortableTableHead>
              <TableHead className="w-12" />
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
                    {am.nom}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{modeLabels[am.definition.mode]}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {am.definition.champs.map((c) => c.label).join(", ")}
                </TableCell>
                <TableCell>{am._count?.solutions ?? 0}</TableCell>
                <TableCell>
                  <DeleteWithDependentsButton
                    title={t("admin.authMethods.deleteTitle", { name: am.nom })}
                    description={t("admin.authMethods.deleteDescription")}
                    onDelete={(cascade) => deleteAuthMethod.mutateAsync({ id: am.id, cascade })}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
