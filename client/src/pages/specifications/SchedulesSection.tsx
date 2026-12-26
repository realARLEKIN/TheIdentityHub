import { useTranslation } from "react-i18next";
import { CalendarClock, Pencil, Plus } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import { categoryName, commonZone, SAVIYNT_CATEGORIES, SCHEDULE_CATEGORIES, sortSchedules, standardSchedules } from "@/lib/specifications/schedules";
import { point, type Specification, type SpecSchedule } from "@/lib/specifications/types";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommitField, PointEditor, StatusChip } from "./fields";

/** Ce qui tourne en tâche de fond, et quand. Lu par la même lecture que l'agenda des planifications. */
export function SchedulesSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const { schedules } = spec.content;
  const platform = t(`specifications.platforms.${spec.platform}`);
  const usual = spec.platform === "isc" ? SCHEDULE_CATEGORIES : SAVIYNT_CATEGORIES;
  const categories = [...new Set([...usual, ...schedules.map((s) => s.category)])];
  const change = (f: (list: SpecSchedule[]) => SpecSchedule[]) => update((c) => ({ ...c, schedules: f(c.schedules) }));
  const patch = (id: string, p: Partial<SpecSchedule>) => change((list) => list.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const add = () => change((list) => [...list, { id: crypto.randomUUID(), category: usual[0], name: t("specifications.schedules.new"), when: "", timeZone: commonZone(list), enabled: true, platform: "", ...point("toConfirm") }]);

  if (!schedules.length) {
    return (
      <EmptyState
        icon={CalendarClock}
        title={t("specifications.schedules.empty")}
        description={t("specifications.schedules.emptyHint")}
      >
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={onRead}>
              {t("specifications.lifecycle.read")}
            </Button>
            <Button type="button" variant="outline" onClick={() => change(() => standardSchedules(platformT(i18n.getFixedT(spec.language), spec.platform), spec.platform))}>
              {t("specifications.schedules.useStandard")}
            </Button>
            <Button type="button" variant="outline" onClick={add}>
              <Plus /> {t("specifications.schedules.add")}
            </Button>
          </div>
      </EmptyState>
    );
  }
  return (
    <div className="space-y-4">
      {schedules.some((s) => !s.timeZone) && (
        <div className="max-w-xl rounded-md border border-warning/40 bg-warning/10 p-3">
          <CommitField
            label={t("specifications.schedules.missingZone")}
            hint={t("specifications.schedules.missingZoneHint")}
            placeholder="Europe/Paris"
            value=""
            onCommit={(timeZone) => change((list) => list.map((s) => (s.timeZone ? s : { ...s, timeZone })))}
          />
        </div>
      )}
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="text-base font-medium">{t("specifications.schedules.count", { count: schedules.length })}</h2>
          <Button type="button" variant="outline" size="sm" onClick={add}>
            <Plus /> {t("specifications.schedules.add")}
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              {(["type", "name", "when", "timeZone"] as const).map((c) => (
                <TableHead key={c}>{t(`specifications.schedules.${c}`)}</TableHead>
              ))}
              <TableHead>{t("specifications.architecture.status")}</TableHead>
              <TableHead className="sr-only">{t("specifications.architecture.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortSchedules(schedules).map((s) => (
              <TableRow key={s.id} className="[&>td]:whitespace-normal">
                <TableCell>{categoryName(s.category, t)}</TableCell>
                <TableCell className="font-medium [overflow-wrap:anywhere]">
                  {s.name}
                  {!s.enabled && <span className="block text-xs font-normal text-muted-foreground">{t("visualizer.schedules.status.disabled")}</span>}
                </TableCell>
                <TableCell>{s.when || "–"}</TableCell>
                <TableCell>{s.timeZone || "–"}</TableCell>
                <TableCell>
                  <StatusChip status={s.status} />
                </TableCell>
                <TableCell className="text-right">
                  <Popover>
                    <PopoverTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.schedules.edit", { name: s.name })} />}>
                      <Pencil />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-3 overflow-y-auto">
                      <PointEditor value={s} onChange={(p) => patch(s.id, p)} />
                      <div className="space-y-1.5">
                        <Label htmlFor={`type-${s.id}`}>{t("specifications.schedules.type")}</Label>
                        <SearchableSelect id={`type-${s.id}`} className="w-full" value={s.category} onValueChange={(category) => category && patch(s.id, { category })} options={categories.map((c) => ({ value: c, label: categoryName(c, t) }))} />
                      </div>
                      <CommitField required label={t("specifications.schedules.name")} value={s.name} onCommit={(name) => patch(s.id, { name })} />
                      <CommitField label={t("specifications.schedules.when")} placeholder={t("specifications.schedules.whenPlaceholder")} value={s.when} onCommit={(when) => patch(s.id, { when })} />
                      <CommitField label={t("specifications.schedules.timeZone")} placeholder="Europe/Paris" value={s.timeZone} onCommit={(timeZone) => patch(s.id, { timeZone })} />
                      <div className="flex items-center gap-2">
                        <Switch id={`enabled-${s.id}`} checked={s.enabled} onCheckedChange={(enabled) => patch(s.id, { enabled })} />
                        <Label htmlFor={`enabled-${s.id}`}>{t("specifications.schedules.enabled")}</Label>
                      </div>
                      <CommitField label={t("specifications.identity.platform", { platform })} hint={t("specifications.identity.platformHint")} value={s.platform} onCommit={(value) => patch(s.id, { platform: value })} />
                      <ConfirmDeleteButton title={t("specifications.schedules.remove")} description={t("specifications.identity.removeAttributeDescription", { name: s.name })} onConfirm={() => change((list) => list.filter((x) => x.id !== s.id))} />
                    </PopoverContent>
                  </Popover>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
