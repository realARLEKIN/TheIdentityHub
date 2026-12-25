import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Trash2, Undo2, X } from "lucide-react";
import { addAfter, link, moveStep, newStep, patchStep, removeStep, setLane, shiftStep, stepTitle, unlink } from "@/lib/specifications/flow";
import { LANES, type FlowStep, type Lane, type SpecFlow } from "@/lib/specifications/types";
import { SearchableSelect } from "@/components/SearchableSelect";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FlowEditor } from "./FlowEditor";
import { CommitField, PointEditor } from "./fields";

/** Un flux et l'étape choisie, à éditer : commun aux événements de cycle de vie et aux processus métier. */
export function FlowWorkspace({ id, flow, picked, setPicked, sharedIds, platform, systems, change, undo, empty, children }: {
  /** Ce que montre le flux : un autre flux est un autre formulaire. */
  id: string;
  flow: SpecFlow;
  picked: string;
  setPicked: (id: string) => void;
  sharedIds?: Set<string>;
  platform: string;
  systems: string[];
  change: (fn: (f: SpecFlow) => SpecFlow) => void;
  /** Absent : rien à annuler. */
  undo?: () => void;
  empty: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const selected = flow.steps.find((s) => s.id === picked) ?? flow.steps.find((s) => s.status === "toConfirm") ?? flow.steps[0];
  const create = (lane: Lane) => newStep(crypto.randomUUID(), lane, 0, lane === "application" ? {} : { name: t(`specifications.lifecycle.newStep.${lane}`) });
  const add = (lane: Lane) => {
    const step = create(lane);
    change((f) => addAfter(f, selected?.id, step));
    setPicked(step.id);
  };
  return (
    <div className="grid items-start gap-4 @min-[70rem]:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-4 rounded-lg border bg-card p-4">
        {children}
        <FlowEditor
          flow={flow}
          selected={selected?.id}
          sharedIds={sharedIds}
          onSelect={setPicked}
          onAdd={add}
          onDrop={(what, at) => {
            if ("move" in what) {
              change((f) => moveStep(f, what.move, at.lane, at.row, at.insert));
              setPicked(what.move);
            } else {
              // Déposée où l'on veut, une étape neuve suit quand même l'étape choisie.
              const step = create(what.add);
              change((f) => moveStep({ steps: [...f.steps, { ...step, row: 1_000 }], links: selected ? [...f.links, what.add === "source" ? { from: step.id, to: selected.id } : { from: selected.id, to: step.id }] : f.links }, step.id, at.lane, at.row, at.insert));
              setPicked(step.id);
            }
          }}
        />
        {empty}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{flow.steps.length > 0 && t("specifications.lifecycle.hint")}</p>
          <Button type="button" variant="ghost" size="sm" disabled={!undo} onClick={undo}>
            <Undo2 /> {t("specifications.lifecycle.undo")}
          </Button>
        </div>
      </div>
      {/* `key` : une autre étape est un autre formulaire, le champ en cours est enregistré sur la bonne. */}
      {selected && <StepPanel key={`${id}-${selected.id}`} step={selected} flow={flow} platform={platform} systems={systems} change={change} />}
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
