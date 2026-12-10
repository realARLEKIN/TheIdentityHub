import { SectionTabs } from "@/components/SectionTabs";
import { API_TABS } from "@/lib/navigation";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useCapabilities, useDeleteCapability, useDuplicateCapability } from "@/hooks/useApiCatalog";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { CapabilityDialog } from "./api-capabilities/CapabilityDialog";
import type { ApiCapability } from "@/lib/types";

export function ApiCapabilitiesPage() {
  const { t } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  useSetBreadcrumb([{ label: t("nav.configuration") }, { label: t("nav.apiCapabilities") }]);
  const { data: capabilities, isLoading } = useCapabilities();
  const deleteCapability = useDeleteCapability();
  const duplicateCapability = useDuplicateCapability();

  const { lignes, sort, trier } = useTableSort(capabilities ?? [], {
    key: (c) => c.key,
    label: (c) => c.label,
    kind: (c) => t(`apiCapabilities.kinds.${c.kind}`),
    requetes: (c) => c.requestCount ?? 0,
  });

  async function onDelete(cap: ApiCapability) {
    try {
      await deleteCapability.mutateAsync(cap.id);
      toast.success(t("apiCapabilities.deleteSuccess"));
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCapabilities.deleteFailed"));
    }
  }

  /** On reste sur la liste : la copie y apparaît avec sa nouvelle clé, prête à être éditée. */
  async function onDuplicate(cap: ApiCapability) {
    try {
      const copie = await duplicateCapability.mutateAsync({ id: cap.id, suffix: t("common.copySuffix") });
      toast.success(t("apiCapabilities.duplicateSuccess", { name: copie.label, key: copie.key }));
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  }

  return (
    <div>
      <SectionTabs entries={API_TABS} label={t("nav.apiCatalog")} />
      <PageHeader
        title={t("apiCapabilities.title")}
        description={t("apiCapabilities.description")}
        actions={
          <CapabilityDialog
            trigger={
              <Button type="button">
                <Plus /> {t("apiCapabilities.new")}
              </Button>
            }
          />
        }
      />

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableTableHead sortKey="key" sort={sort} onSort={trier}>
                {t("apiCapabilities.table.key")}
              </SortableTableHead>
              <SortableTableHead sortKey="label" sort={sort} onSort={trier}>
                {t("apiCapabilities.table.label")}
              </SortableTableHead>
              <SortableTableHead sortKey="kind" sort={sort} onSort={trier}>
                {t("apiCapabilities.table.kind")}
              </SortableTableHead>
              <SortableTableHead sortKey="requetes" sort={sort} onSort={trier} align="right">
                {t("apiCapabilities.table.requests")}
              </SortableTableHead>
              <TableHead className="w-32 text-right">{t("apiCapabilities.table.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={5}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {!isLoading && capabilities?.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  {t("apiCapabilities.empty")}
                </TableCell>
              </TableRow>
            )}

            {lignes.map((cap) => (
              <TableRow key={cap.id}>
                <TableCell className="font-mono text-sm">{cap.key}</TableCell>
                <TableCell className="font-medium">{cap.label}</TableCell>
                <TableCell>
                  <Badge variant="outline">{t(`apiCapabilities.kinds.${cap.kind}`)}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {cap.requestCount ?? 0}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end">
                    <CapabilityDialog
                      capability={cap}
                      trigger={
                        <Button type="button" variant="ghost" size="icon" aria-label={t("a11y.editNamed", { name: cap.key })} title={t("common.edit")}>
                          <Pencil />
                        </Button>
                      }
                    />
                    <DuplicateButton size="icon" onDuplicate={() => onDuplicate(cap)} />
                    <ConfirmDeleteButton
                      title={t("apiCapabilities.deleteTitle", { name: cap.label })}
                      description={t("apiCapabilities.deleteDescription")}
                      onConfirm={() => onDelete(cap)}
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
