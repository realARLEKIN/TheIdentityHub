import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import type { SpecAccessRow, Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommitField, PointEditor } from "./fields";

/** Un tableau dont chaque ligne s'ouvre dans le panneau de droite. `detail` : sous le nom ; `status` : à la place de l'état de la ligne. */
export function RowsCard<R extends { id: string; name: string }>({
  id,
  title,
  hint,
  add,
  name,
  columns,
  rows,
  selected,
  onPick,
  detail,
  status,
  children,
  footer,
}: {
  id: string;
  title: ReactNode;
  hint?: string;
  add?: { label: string; onClick: () => void };
  name: string;
  columns: { label: string; value: (row: R) => string | undefined }[];
  rows: R[];
  selected?: R;
  onPick: (row: R) => void;
  detail?: (row: R) => ReactNode;
  status: (row: R) => ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 id={id} className="text-base font-medium [overflow-wrap:anywhere]">{title}</h2>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {add && (
          <Button type="button" variant="outline" size="sm" onClick={add.onClick}>
            <Plus /> {add.label}
          </Button>
        )}
      </div>
      {children}
      {rows.length > 0 && (
        <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
          <TableHeader>
            <TableRow>
              <TableHead>{name}</TableHead>
              {columns.map((c) => (
                <TableHead key={c.label}>{c.label}</TableHead>
              ))}
              <TableHead>{t("specifications.architecture.status")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className={cn("cursor-pointer align-top [&>td]:whitespace-pre-line [&>td]:[overflow-wrap:anywhere]", r === selected && "bg-muted/60")} onClick={() => onPick(r)}>
                <TableCell className="font-medium">
                  <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" aria-pressed={r === selected}>
                    {r.name}
                  </Button>
                  {detail?.(r)}
                </TableCell>
                {columns.map((c) => (
                  <TableCell key={c.label}>{c.value(r) || "–"}</TableCell>
                ))}
                <TableCell>{status(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {footer}
    </section>
  );
}

/** La ligne choisie : son état, sa question, et une case par colonne. */
export function RowPanel({ spec, row, name, columns, onChange, onRemove }: { spec: Specification; row: SpecAccessRow; name: string; columns: string[]; onChange: (fn: (r: SpecAccessRow) => Partial<SpecAccessRow>) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <section aria-label={row.name} className="space-y-4 rounded-lg border bg-card p-4 @min-[60rem]:sticky @min-[60rem]:top-0">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-medium [overflow-wrap:anywhere]">{row.name}</h2>
        <ConfirmDeleteButton title={t("specifications.access.remove")} description={t("specifications.identity.removeAttributeDescription", { name: row.name })} onConfirm={onRemove} />
      </div>
      <PointEditor value={row} onChange={(p) => onChange(() => p)} />
      <CommitField required label={name} value={row.name} onCommit={(value) => onChange(() => ({ name: value }))} />
      {columns.map((c, i) => (
        <CommitField key={c} multiline label={c} value={row.cells[i] ?? ""} onCommit={(value) => onChange((r) => ({ cells: columns.map((_, j) => (j === i ? value : (r.cells[j] ?? ""))) }))} />
      ))}
      <CommitField multiline label={t("specifications.identity.platform", { platform: t(`specifications.platforms.${spec.platform}`) })} hint={t("specifications.identity.platformHint")} value={row.platform} onCommit={(platform) => onChange(() => ({ platform }))} />
    </section>
  );
}
