import { SectionTabs } from "@/components/SectionTabs";
import { SOLUTIONS_TABS } from "@/lib/navigation";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PackagePlus, Plus } from "lucide-react";
import { PlatformKitCards } from "@/components/PlatformKits";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useDeleteSolution, useSolutions } from "@/hooks/useSolutions";
import { PageHeader } from "@/components/PageHeader";
import { EntityAvatar } from "@/components/EntityAvatar";
import { DeleteWithDependentsButton } from "@/components/DeleteWithDependentsButton";
import { DuplicateSolutionDialog } from "./DuplicateSolutionDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";

export function AdminSolutionsListPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.solutions") }]);
  const { data: solutions, isLoading } = useSolutions();
  const deleteSolution = useDeleteSolution();
  const [kits, setKits] = useState(false);

  const { lignes, sort, trier } = useTableSort(solutions ?? [], {
    name: (s) => s.name,
    authMethod: (s) => s.authMethod?.name,
    tenantUrl: (s) => s.formatUrlTenant,
    apiUrl: (s) => s.formatUrlApi,
  });

  return (
    <div>
      <SectionTabs entries={SOLUTIONS_TABS} label={t("nav.solutions")} />
      <PageHeader
        title={t("admin.solutions.list.title")}
        description={t("admin.solutions.list.description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setKits(true)}>
              <PackagePlus /> {t("kits.title")}
            </Button>
            <Button render={<Link to="/admin/solutions/new" />}>
              <Plus /> {t("admin.solutions.list.newSolution")}
            </Button>
          </div>
        }
      />
      <Dialog open={kits} onOpenChange={setKits}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("kits.title")}</DialogTitle>
            <DialogDescription>{t("kits.hint")}</DialogDescription>
          </DialogHeader>
          <PlatformKitCards />
        </DialogContent>
      </Dialog>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableTableHead sortKey="name" sort={sort} onSort={trier}>
                {t("admin.solutions.list.table.name")}
              </SortableTableHead>
              <SortableTableHead sortKey="authMethod" sort={sort} onSort={trier}>
                {t("admin.solutions.list.table.authMethod")}
              </SortableTableHead>
              <SortableTableHead sortKey="tenantUrl" sort={sort} onSort={trier}>
                {t("admin.solutions.list.table.tenantUrl")}
              </SortableTableHead>
              <SortableTableHead sortKey="apiUrl" sort={sort} onSort={trier}>
                {t("admin.solutions.list.table.apiUrl")}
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

            {!isLoading && solutions?.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                  {t("admin.solutions.list.empty")}
                </TableCell>
              </TableRow>
            )}

            {lignes.map((solution) => (
              <TableRow key={solution.id}>
                <TableCell className="font-medium">
                  <Link
                    to={`/admin/solutions/${solution.id}`}
                    className="flex items-center gap-2 hover:underline underline-offset-4"
                  >
                    <EntityAvatar logo={solution.logo} name={solution.name} size="sm" />
                    {solution.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{solution.authMethod?.name}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{solution.formatUrlTenant}</TableCell>
                <TableCell className="text-muted-foreground">{solution.formatUrlApi}</TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <DuplicateSolutionDialog solution={solution} />
                    <DeleteWithDependentsButton
                      title={t("admin.solutions.deleteTitle", { name: solution.name })}
                      description={t("admin.solutions.deleteDescription")}
                      onDelete={(cascade) => deleteSolution.mutateAsync({ id: solution.id, cascade })}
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
