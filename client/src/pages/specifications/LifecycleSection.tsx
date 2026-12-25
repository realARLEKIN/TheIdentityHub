import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Workflow } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import type { SpecMatrix } from "@/lib/specifications/document";
import { flowDifferences, flowOf, stepTitle } from "@/lib/specifications/flow";
import { standardEvent } from "@/lib/specifications/lifecycle";
import { EVENTS, type EventKey, type LifecycleEvent, type SpecFlow, type Specification } from "@/lib/specifications/types";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FlowWorkspace } from "./FlowWorkspace";
import { CommitField, StatusChip } from "./fields";

export function LifecycleSection({ spec, matrix, update, onRead }: { spec: Specification; matrix: SpecMatrix; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const { types } = spec.content.identityModel;
  const [key, setKey] = useState<EventKey>("joiner");
  const [pickedType, setType] = useState("");
  const [picked, setPicked] = useState("");
  // Annulation : l'événement entier avant chaque modification, le temps que l'écran reste ouvert.
  const [past, setPast] = useState<{ key: EventKey; event: LifecycleEvent }[]>([]);

  const event = spec.content.lifecycle[key];
  const type = types.find((x) => x.id === pickedType) ?? types[0];
  const own = type && event.typeFlows[type.id] ? type.id : undefined;
  const flow = flowOf(event, own);

  const change = (fn: (e: LifecycleEvent) => LifecycleEvent) =>
    update((c) => {
      const before = c.lifecycle[key];
      const next = fn(before);
      // Un champ quitté puis démonté enregistre deux fois la même valeur : rien à annuler.
      if (JSON.stringify(next) === JSON.stringify(before)) return c;
      setPast((p) => [...p, { key, event: before }].slice(-50));
      return { ...c, lifecycle: { ...c.lifecycle, [key]: next } };
    });
  const changeFlow = (fn: (f: SpecFlow) => SpecFlow) =>
    change((e) => {
      const before = own ? e.typeFlows[own] : e.flow;
      const next = before && fn(before);
      if (!next || next === before) return e;
      return own ? { ...e, typeFlows: { ...e.typeFlows, [own]: next } } : { ...e, flow: next };
    });
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setKey(last.key);
    update((c) => ({ ...c, lifecycle: { ...c.lifecycle, [last.key]: last.event } }));
  };

  const open = (e: EventKey) => flowOf(spec.content.lifecycle[e], type?.id).steps.filter((s) => s.status === "toConfirm").length;
  const empty = !event.flow.steps.length && !Object.keys(event.typeFlows).length;
  const sharedIds = own ? new Set(event.flow.steps.map((s) => s.id)) : undefined;
  const differences = own ? flowDifferences(event.flow, flow) : null;
  const following = types.filter((x) => !event.typeFlows[x.id]);
  const targets = [...flow.steps].sort((a, b) => a.row - b.row).filter((s) => s.lane === "application");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <ToggleGroup aria-label={t("specifications.lifecycle.event")} value={key} onValueChange={setKey}>
            {EVENTS.map((e) => (
              <ToggleGroupItem key={e} value={e}>
                {t(`specifications.events.${e}`)}
                {open(e) > 0 && (
                  <Badge variant="secondary" className="ml-1.5 bg-warning/10 text-warning">
                    {open(e)} <span className="sr-only">{t("specifications.status.toConfirm")}</span>
                  </Badge>
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        {types.length > 1 && (
          <div className="flex max-w-full items-center gap-2">
            <span className="shrink-0 text-sm">{t("specifications.lifecycle.type")}</span>
            <div className="overflow-x-auto">
              <ToggleGroup aria-label={t("specifications.lifecycle.type")} value={type.id} onValueChange={setType}>
                {types.map((x) => (
                  <ToggleGroupItem key={x.id} value={x.id}>
                    {x.name}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
        )}
      </div>

      <FlowWorkspace
        id={`${key}-${own ?? ""}`}
        flow={flow}
        picked={picked}
        setPicked={setPicked}
        sharedIds={sharedIds}
        platform={t(`specifications.platforms.${spec.platform}`)}
        systems={matrix.systems.map((s) => s.name)}
        change={changeFlow}
        undo={past.length ? undo : undefined}
        empty={
          empty && (
            <EmptyState icon={Workflow} title={t("specifications.lifecycle.empty")} description={t("specifications.lifecycle.emptyHint")}>
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={() => change(() => standardEvent(key, i18n.getFixedT(spec.language)))}>
                  {t("specifications.lifecycle.useStandard")}
                </Button>
                <Button type="button" variant="outline" onClick={onRead}>
                  {t("specifications.lifecycle.read")}
                </Button>
              </div>
            </EmptyState>
          )
        }
      >
        {types.length > 1 && !empty && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            {own ? (
              <>
                <p>
                  {t("specifications.lifecycle.ownFlow", { name: type.name })} {differences && t("specifications.lifecycle.differences", { count: differences.length })}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => change((e) => ({ ...e, typeFlows: Object.fromEntries(Object.entries(e.typeFlows).filter(([id]) => id !== own)) }))}>
                  {t("specifications.lifecycle.backToShared")}
                </Button>
              </>
            ) : (
              <>
                <p>{t("specifications.lifecycle.sharedFlow", { names: following.map((x) => x.name).join(", ") })}</p>
                {following.length > 1 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => change((e) => ({ ...e, typeFlows: { ...e.typeFlows, [type.id]: e.flow } }))}>
                    {t("specifications.lifecycle.split", { name: type.name })}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        <CommitField key={`trigger-${key}`} label={t("specifications.lifecycle.trigger")} value={event.trigger} onCommit={(trigger) => change((e) => ({ ...e, trigger }))} />
      </FlowWorkspace>

      {targets.length > 0 && (
        <section className="overflow-hidden rounded-lg border bg-card">
          <div className="p-4">
            <h2 className="text-base font-medium">{t("specifications.lifecycle.applications")}</h2>
            <p className="text-sm text-muted-foreground">{t("specifications.lifecycle.applicationsHint")}</p>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("specifications.lifecycle.application")}</TableHead>
                <TableHead>{t("specifications.lifecycle.action")}</TableHead>
                <TableHead>{t("specifications.lifecycle.when")}</TableHead>
                <TableHead>{t("specifications.architecture.status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {targets.flatMap((s) =>
                (s.applications.length ? s.applications : [stepTitle(s, t)]).map((app) => (
                  <TableRow key={`${s.id}-${app}`} className="align-top [&>td]:whitespace-normal">
                    <TableCell>
                      <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" onClick={() => setPicked(s.id)}>
                        {app}
                      </Button>
                    </TableCell>
                    <TableCell>{s.action || "–"}</TableCell>
                    <TableCell>{s.when || "–"}</TableCell>
                    <TableCell>
                      <StatusChip status={s.status} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  );
}
