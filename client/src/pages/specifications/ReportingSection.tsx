import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileBarChart } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import { reportColumns, reportingIsEmpty, standardReporting } from "@/lib/specifications/reviews";
import { point, REPORT_COLUMNS, REPORT_LISTS, type ReportList, type SpecAccessRow, type Specification, type SpecReporting } from "@/lib/specifications/types";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusChip } from "./fields";
import { RowPanel, RowsCard } from "./RowsTable";

/** Colonnes montrées dans chaque tableau ; les autres se lisent dans le panneau et dans « ce que les gens reçoivent ». */
const SHOWN: Record<ReportList, string[]> = { sent: ["when", "to"], taken: ["who", "where"], history: ["howLong"] };

/** Ce qui est envoyé, à qui, et combien de temps l'historique est gardé. */
export function ReportingSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t: base, i18n } = useTranslation();
  const t = platformT(base, spec.platform);
  const w = (key: string) => t(`specifications.reporting.${key}`);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
  const { reporting } = spec.content;
  const [picked, setPicked] = useState<{ list: ReportList; id: string }>();
  const change = (fn: (r: SpecReporting) => SpecReporting) => update((c) => ({ ...c, reporting: fn(c.reporting) }));

  if (reportingIsEmpty(reporting)) {
    return (
      <EmptyState icon={FileBarChart} title={w("empty")} description={t("specifications.access.emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardReporting(documentT))}>
            {t("specifications.access.useStandard")}
          </Button>
        </div>
      </EmptyState>
    );
  }

  const all = REPORT_LISTS.flatMap((list) => reporting[list].map((row) => ({ list, row })));
  const selected = all.find((x) => x.list === picked?.list && x.row.id === picked.id) ?? all.find((x) => x.row.status === "toConfirm") ?? all[0];
  const withRows = (list: ReportList, fn: (rows: SpecAccessRow[]) => SpecAccessRow[]) => change((r) => ({ ...r, [list]: fn(r[list]) }));
  const add = (list: ReportList) => {
    const id = crypto.randomUUID();
    withRows(list, (rows) => [...rows, { id, name: documentT(`specifications.reporting.lists.${list}.new`), cells: REPORT_COLUMNS[list].map(() => ""), custom: false, platform: "", ...point("toConfirm") }]);
    setPicked({ list, id });
  };
  const report = selected?.list === "sent" ? selected.row : reporting.sent[0];
  const columns = report ? reportColumns(report) : [];
  return (
    <div className="grid items-start gap-4 @min-[60rem]:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {REPORT_LISTS.map((list) => (
          <div key={list} className="space-y-4">
            <RowsCard
              id={`reporting-${list}`}
              title={w(`lists.${list}.title`)}
              hint={w(`lists.${list}.hint`)}
              add={{ label: w(`lists.${list}.add`), onClick: () => add(list) }}
              name={w(`lists.${list}.name`)}
              columns={REPORT_COLUMNS[list].flatMap((c, i) => (SHOWN[list].includes(c) ? [{ label: w(`columns.${c}`), value: (r: SpecAccessRow) => r.cells[i] }] : []))}
              rows={reporting[list]}
              selected={selected?.row}
              onPick={(r) => setPicked({ list, id: r.id })}
              detail={(r) => list === "sent" && r.cells[0] && <span className="block text-xs font-normal text-muted-foreground">{r.cells[0]}</span>}
              status={(r) => <StatusChip status={r.status} />}
            />
            {list === "sent" && report && (
              <section aria-labelledby="reporting-received" className="space-y-3 rounded-lg border bg-card p-4">
                <div>
                  <h2 id="reporting-received" className="text-base font-medium">{w("received.title")}</h2>
                  <p className="text-sm text-muted-foreground">{w("received.hint")}</p>
                </div>
                <p className="text-sm">
                  <span className="font-medium">{report.name}</span>. {report.cells[4]}
                </p>
                {columns.length ? (
                  <div className="overflow-hidden rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {columns.map((c, i) => (
                            <TableHead key={i}>{c}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody aria-hidden>
                        <TableRow>
                          {columns.map((_, i) => (
                            <TableCell key={i}>
                              <span className="block h-2 w-3/5 rounded bg-muted" />
                            </TableCell>
                          ))}
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{w("received.noColumns")}</p>
                )}
              </section>
            )}
          </div>
        ))}
      </div>
      {selected && (
        <RowPanel
          key={selected.list + selected.row.id}
          spec={spec}
          row={selected.row}
          name={w(`lists.${selected.list}.name`)}
          columns={REPORT_COLUMNS[selected.list].map((c) => w(`columns.${c}`))}
          onChange={(fn) => withRows(selected.list, (rows) => rows.map((r) => (r.id === selected.row.id ? { ...r, ...fn(r) } : r)))}
          onRemove={() => withRows(selected.list, (rows) => rows.filter((r) => r.id !== selected.row.id))}
        />
      )}
    </div>
  );
}
