import { useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import { accessIsEmpty, signInSvg, standardAccess } from "@/lib/specifications/access";
import { svgUrl } from "@/lib/specifications/diagram";
import { ACCESS_COLUMNS, ACCESS_LISTS, point, type AccessList, type SpecAccess, type SpecAccessRow, type Specification } from "@/lib/specifications/types";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CommitField, StatusChip } from "./fields";
import { RowPanel, RowsCard } from "./RowsTable";

/** Comment on se connecte à la plateforme, et ce qu'on peut y faire : quatre tableaux, une ligne à la fois. */
export function AccessSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.access.${key}`, params);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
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
          <RowsCard
            key={list}
            id={`access-${list}`}
            title={w(`lists.${list}.title`)}
            hint={w(`lists.${list}.hint`)}
            add={{ label: w(`lists.${list}.add`), onClick: () => add(list) }}
            name={w(`lists.${list}.name`)}
            columns={ACCESS_COLUMNS[list].map((c, i) => ({ label: w(`columns.${c}`), value: (r: SpecAccessRow) => r.cells[i] }))}
            rows={access[list]}
            selected={selected?.row}
            onPick={(r) => setPicked({ list, id: r.id })}
            detail={(r) => r.custom && <Badge variant="secondary" className="mt-1 block w-fit">{w("custom")}</Badge>}
            status={(r) => <StatusChip status={r.status} />}
            footer={list === "roles" && access.unusedRoles.length > 0 && <p className="border-t px-4 py-3 text-sm text-muted-foreground">{w("unused", { count: access.unusedRoles.length, names: access.unusedRoles.join(", ") })}</p>}
          >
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
          </RowsCard>
        ))}
      </div>
      {selected && (
        <RowPanel
          key={selected.list + selected.row.id}
          spec={spec}
          row={selected.row}
          name={w(`lists.${selected.list}.name`)}
          columns={ACCESS_COLUMNS[selected.list].map((c) => w(`columns.${c}`))}
          onChange={(fn) => patch(selected.list, selected.row.id, fn)}
          onRemove={() => change((a) => ({ ...a, [selected.list]: a[selected.list].filter((r) => r.id !== selected.row.id) }))}
        />
      )}
    </div>
  );
}
