import { useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Plus } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { accessIsEmpty, signInSvg, standardAccess } from "@/lib/specifications/access";
import { svgUrl } from "@/lib/specifications/diagram";
import { ACCESS_COLUMNS, ACCESS_LISTS, point, type AccessList, type SpecAccess, type SpecAccessRow, type Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommitField, PointEditor, StatusChip } from "./fields";

/** Comment on se connecte à la plateforme, et ce qu'on peut y faire : quatre tableaux, une ligne à la fois. */
export function AccessSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.access.${key}`, params);
  const documentT = i18n.getFixedT(spec.language);
  const { access } = spec.content;
  const [picked, setPicked] = useState<{ list: AccessList; id: string }>();
  const change = (fn: (a: SpecAccess) => SpecAccess) => update((c) => ({ ...c, access: fn(c.access) }));

  const all = ACCESS_LISTS.flatMap((list) => access[list].map((row) => ({ list, row })));
  const selected = all.find((x) => x.list === picked?.list && x.row.id === picked.id) ?? all.find((x) => x.row.status === "toConfirm") ?? all[0];
  const patch = (list: AccessList, id: string, fn: (r: SpecAccessRow) => Partial<SpecAccessRow>) => change((a) => ({ ...a, [list]: a[list].map((r) => (r.id === id ? { ...r, ...fn(r) } : r)) }));
  const add = (list: AccessList) => {
    const id = crypto.randomUUID();
    change((a) => ({ ...a, [list]: [...a[list], { id, name: documentT(`specifications.access.lists.${list}.new`), cells: ACCESS_COLUMNS[list].map(() => ""), custom: false, platform: "", ...point("toConfirm") }] }));
    setPicked({ list, id });
  };

  if (accessIsEmpty(access)) {
    return (
      <EmptyState icon={KeyRound} title={w("empty")} description={w("emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardAccess(documentT))}>
            {w("useStandard")}
          </Button>
        </div>
      </EmptyState>
    );
  }
  const drawing = access.provider && signInSvg(access.provider, t);
  return (
    <div className="grid items-start gap-4 @min-[60rem]:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {ACCESS_LISTS.map((list) => (
          <section key={list} aria-labelledby={`access-${list}`} className="overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <h2 id={`access-${list}`} className="text-base font-medium">{w(`lists.${list}.title`)}</h2>
                <p className="text-sm text-muted-foreground">{w(`lists.${list}.hint`)}</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => add(list)}>
                <Plus /> {w(`lists.${list}.add`)}
              </Button>
            </div>
            {list === "signIns" && (
              <div className="space-y-4 px-4 pb-4">
                <div className="max-w-sm">
                  <CommitField label={w("provider")} hint={w("providerHint")} value={access.provider} onCommit={(provider) => change((a) => ({ ...a, provider }))} />
                </div>
                {drawing && (
                  <div className="rounded-md bg-white p-3">
                    <img src={svgUrl(drawing.svg)} width={drawing.width} height={drawing.height} alt={w("drawing.title")} className="mx-auto h-auto max-w-full" />
                  </div>
                )}
              </div>
            )}
            {access[list].length > 0 && (
              <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
                <TableHeader>
                  <TableRow>
                    <TableHead>{w(`lists.${list}.name`)}</TableHead>
                    {ACCESS_COLUMNS[list].map((c) => (
                      <TableHead key={c}>{w(`columns.${c}`)}</TableHead>
                    ))}
                    <TableHead>{t("specifications.architecture.status")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {access[list].map((r) => (
                    <TableRow key={r.id} className={cn("cursor-pointer align-top [&>td]:whitespace-pre-line [&>td]:[overflow-wrap:anywhere]", r === selected?.row && "bg-muted/60")} onClick={() => setPicked({ list, id: r.id })}>
                      <TableCell className="font-medium">
                        <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" aria-pressed={r === selected?.row}>
                          {r.name}
                        </Button>
                        {r.custom && <Badge variant="secondary" className="mt-1 block w-fit">{w("custom")}</Badge>}
                      </TableCell>
                      {ACCESS_COLUMNS[list].map((c, i) => (
                        <TableCell key={c}>{r.cells[i] || "–"}</TableCell>
                      ))}
                      <TableCell>
                        <StatusChip status={r.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {list === "roles" && access.unusedRoles.length > 0 && <p className="border-t px-4 py-3 text-sm text-muted-foreground">{w("unused", { count: access.unusedRoles.length, names: access.unusedRoles.join(", ") })}</p>}
          </section>
        ))}
      </div>
      {selected && (
        <section key={selected.list + selected.row.id} aria-label={selected.row.name} className="space-y-4 rounded-lg border bg-card p-4 @min-[60rem]:sticky @min-[60rem]:top-0">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base font-medium [overflow-wrap:anywhere]">{selected.row.name}</h2>
            <ConfirmDeleteButton title={w("remove")} description={t("specifications.identity.removeAttributeDescription", { name: selected.row.name })} onConfirm={() => change((a) => ({ ...a, [selected.list]: a[selected.list].filter((r) => r.id !== selected.row.id) }))} />
          </div>
          <PointEditor value={selected.row} onChange={(p) => patch(selected.list, selected.row.id, () => p)} />
          <CommitField required label={w(`lists.${selected.list}.name`)} value={selected.row.name} onCommit={(name) => patch(selected.list, selected.row.id, () => ({ name }))} />
          {ACCESS_COLUMNS[selected.list].map((c, i) => (
            <CommitField key={c} multiline label={w(`columns.${c}`)} value={selected.row.cells[i] ?? ""} onCommit={(value) => patch(selected.list, selected.row.id, (r) => ({ cells: ACCESS_COLUMNS[selected.list].map((_, j) => (j === i ? value : (r.cells[j] ?? ""))) }))} />
          ))}
          <CommitField multiline label={t("specifications.identity.platform", { platform: t(`specifications.platforms.${spec.platform}`) })} hint={t("specifications.identity.platformHint")} value={selected.row.platform} onCommit={(platform) => patch(selected.list, selected.row.id, () => ({ platform }))} />
        </section>
      )}
    </div>
  );
}
