import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Trash2, Undo2, Workflow, X } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import type { SpecMatrix } from "@/lib/specifications/document";
import { addAfter, flowDifferences, flowOf, link, moveStep, newStep, patchStep, removeStep, setLane, shiftStep, stepTitle, unlink } from "@/lib/specifications/flow";
import { standardEvent } from "@/lib/specifications/lifecycle";
import { EVENTS, LANES, type EventKey, type FlowStep, type Lane, type LifecycleEvent, type SpecFlow, type Specification } from "@/lib/specifications/types";
import { EmptyState } from "@/components/EmptyState";
import { SearchableSelect } from "@/components/SearchableSelect";
import { TagInput } from "@/components/TagInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FlowEditor } from "./FlowEditor";
import { CommitField, PointEditor, StatusChip } from "./fields";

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
  const selected = flow.steps.find((s) => s.id === picked) ?? flow.steps.find((s) => s.status === "toConfirm") ?? flow.steps[0];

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

  const create = (lane: Lane) => newStep(crypto.randomUUID(), lane, 0, lane === "application" ? {} : { name: t(`specifications.lifecycle.newStep.${lane}`) });
  const add = (lane: Lane) => {
    const step = create(lane);
    changeFlow((f) => addAfter(f, selected?.id, step));
    setPicked(step.id);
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

      <div className="grid items-start gap-4 @min-[70rem]:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-4 rounded-lg border bg-card p-4">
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
          <FlowEditor
            flow={flow}
            selected={selected?.id}
            sharedIds={sharedIds}
            onSelect={setPicked}
            onAdd={add}
            onDrop={(what, at) => {
              if ("move" in what) {
                changeFlow((f) => moveStep(f, what.move, at.lane, at.row, at.insert));
                setPicked(what.move);
              } else {
                // Déposée où l'on veut, une étape neuve suit quand même l'étape choisie.
                const step = create(what.add);
                changeFlow((f) => moveStep({ steps: [...f.steps, { ...step, row: 1_000 }], links: selected ? [...f.links, what.add === "source" ? { from: step.id, to: selected.id } : { from: selected.id, to: step.id }] : f.links }, step.id, at.lane, at.row, at.insert));
                setPicked(step.id);
              }
            }}
          />
          {empty && (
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
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{flow.steps.length > 0 && t("specifications.lifecycle.hint")}</p>
            <Button type="button" variant="ghost" size="sm" disabled={!past.length} onClick={undo}>
              <Undo2 /> {t("specifications.lifecycle.undo")}
            </Button>
          </div>
        </div>
        {selected && (
          // `key` : une autre étape est un autre formulaire, le champ en cours est enregistré sur la bonne.
          <StepPanel key={`${key}-${own ?? ""}-${selected.id}`} step={selected} flow={flow} platform={t(`specifications.platforms.${spec.platform}`)} systems={matrix.systems.map((s) => s.name)} change={changeFlow} />
        )}
      </div>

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

function StepPanel({ step, flow, platform, systems, change }: { step: FlowStep; flow: SpecFlow; platform: string; systems: string[]; change: (fn: (f: SpecFlow) => SpecFlow) => void }) {
  const { t } = useTranslation();
  const patch = (p: Partial<FlowStep>) => change((f) => patchStep(f, step.id, p));
  const field = (name: "name" | "action" | "when" | "condition" | "message" | "platform", options: { label?: string; hint?: string; multiline?: boolean } = {}) => (
    <CommitField label={options.label ?? t(`specifications.lifecycle.fields.${name}`)} hint={options.hint} multiline={options.multiline} value={step[name]} onCommit={(v) => patch({ [name]: v })} />
  );
  const before = flow.links.filter((l) => l.to === step.id).flatMap((l) => flow.steps.filter((s) => s.id === l.from));
  const others = flow.steps.filter((s) => s.id !== step.id && !before.includes(s));
  const last = Math.max(...flow.steps.map((s) => s.row));
  // Deux étapes peuvent porter le même nom (la même application) : le détail les départage.
  const label = (s: FlowStep) => [stepTitle(s, t), s.action].filter(Boolean).join(": ");
  return (
    <section aria-label={stepTitle(step, t)} className="space-y-4 rounded-lg border bg-card p-4 @min-[70rem]:sticky @min-[70rem]:top-0">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-medium [overflow-wrap:anywhere]">{stepTitle(step, t)}</h2>
        <div className="flex shrink-0">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.lifecycle.moveUp")} title={t("specifications.lifecycle.moveUp")} disabled={step.row === 0} onClick={() => change((f) => shiftStep(f, step.id, -1))}>
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.lifecycle.moveDown")} title={t("specifications.lifecycle.moveDown")} disabled={step.row === last && !flow.steps.some((s) => s.id !== step.id && s.row === step.row)} onClick={() => change((f) => shiftStep(f, step.id, 1))}>
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.lifecycle.delete")} title={t("specifications.lifecycle.delete")} onClick={() => change((f) => removeStep(f, step.id))}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <PointEditor value={step} onChange={patch} />
      <div className="space-y-1.5">
        <Label htmlFor="step-lane">{t("specifications.lifecycle.doneBy")}</Label>
        <SearchableSelect id="step-lane" className="w-full" value={step.lane} onValueChange={(v) => v && change((f) => setLane(f, step.id, v as Lane))} options={LANES.map((l) => ({ value: l, label: t(`specifications.lifecycle.lanes.${l}`) }))} />
      </div>
      {step.lane === "application" ? (
        <>
          <div className="space-y-1.5">
            <p className="text-sm leading-none font-medium">{t("specifications.lifecycle.lanes.application")}</p>
            <TagInput tags={step.applications} suggestions={systems} placeholder={t("specifications.lifecycle.applicationPlaceholder")} onChange={(applications) => patch({ applications })} />
            <p className="text-xs text-muted-foreground">{t("specifications.lifecycle.applicationHint")}</p>
          </div>
          {field("action")}
        </>
      ) : (
        field("name")
      )}
      {field("when")}
      {field("condition", { hint: t("specifications.lifecycle.conditionHint") })}
      {step.lane !== "application" && field("message", { hint: t("specifications.lifecycle.messageHint") })}
      <div className="space-y-1.5">
        <p className="text-sm leading-none font-medium">{t("specifications.lifecycle.after")}</p>
        <ul className="space-y-1">
          {before.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/60 py-0.5 pr-0.5 pl-2 text-sm">
              <span className="[overflow-wrap:anywhere]">{label(s)}</span>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={t("specifications.lifecycle.removeArrow", { step: label(s) })} onClick={() => change((f) => unlink(f, s.id, step.id))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
        {others.length > 0 && <SearchableSelect aria-label={t("specifications.lifecycle.addArrow")} className="w-full" placeholder={t("specifications.lifecycle.addArrow")} value="" onValueChange={(v) => v && change((f) => link(f, v, step.id))} options={others.map((s) => ({ value: s.id, label: label(s) }))} />}
      </div>
      {field("platform", { multiline: true, label: t("specifications.identity.platform", { platform }), hint: t("specifications.identity.platformHint") })}
    </section>
  );
}
