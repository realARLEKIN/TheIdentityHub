import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SearchableSelect } from "@/components/SearchableSelect";
import { PathCombobox } from "@/components/PathCombobox";
import { cn } from "@/lib/utils";
import { resoudreCible, solutionsImplementant, type CatalogueBulk } from "@/lib/bulk/target";
import { aliasAvant } from "@/lib/bulk/tree";
import { BULK_CONDITION_OPERATORS, type ApiRequest, type BulkStep, type BulkStepSource } from "@/lib/types";
import { MethodBadge } from "@/pages/admin/api-catalog/MethodBadge";
import { KIND_STYLE, type StepKind } from "./stepKinds";

/** Miroir de WAIT_MAX_SECONDS côté serveur. */
const WAIT_MAX_SECONDS = 300;
/** Valeur du sélecteur « servie par » quand aucune solution n'est épinglée. */
const AUTO = "__auto";

/*
 * Base UI affiche la valeur BRUTE dans le déclencheur d'une liste tant qu'on ne lui donne pas de
 * projection : ces tables donnent le libellé de chaque valeur.
 */
const LIBELLES_CIBLE: Record<string, string> = {
  request: "bulk.designer.targetRequest",
  sequence: "bulk.designer.targetSequence",
  capability: "bulk.designer.targetCapability",
};
const LIBELLES_ERREUR: Record<string, string> = {
  stopRow: "bulk.designer.onErrorStopRow",
  continue: "bulk.designer.onErrorContinue",
};
const LIBELLES_SOURCE: Record<string, string> = {
  none: "bulk.designer.sourceNone",
  column: "bulk.designer.sourceColumn",
  output: "bulk.designer.sourceOutput",
  constant: "bulk.designer.sourceConstant",
};

/** Panneau d'édition de l'étape sélectionnée dans le schéma. */
export function StepInspector({
  step,
  path,
  steps,
  catalogue,
  onChange,
  onDelete,
}: {
  step: BulkStep;
  path: string;
  steps: BulkStep[];
  catalogue: CatalogueBulk;
  onChange: (step: BulkStep) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const kind = step.target.kind as StepKind;
  const alias = useMemo(() => aliasAvant(steps, path), [steps, path]);
  const patch = (p: Partial<BulkStep>) => onChange({ ...step, ...p });
  const id = (suffixe: string) => `bulk-step-${path}-${suffixe}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className={cn("flex-1 text-xs font-bold tracking-wide uppercase", KIND_STYLE[kind].tone)}>
          {t(`bulk.flow.kinds.${kind}`)}
        </span>
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onDelete}>
          <Trash2 />
          {kind === "condition" || kind === "forEach" ? t("bulk.flow.deleteWithSteps") : t("bulk.flow.deleteStep")}
        </Button>
      </div>

      <div className="space-y-1">
        <Label htmlFor={id("name")} className="text-xs">
          {t("bulk.designer.stepNameLabel")}
        </Label>
        <Input id={id("name")} value={step.name ?? ""} onChange={(e) => patch({ name: e.target.value || undefined })} />
      </div>

      {(kind === "request" || kind === "sequence" || kind === "capability") && (
        <CallFields step={step} catalogue={catalogue} alias={alias} onChange={onChange} idPrefix={id("call")} />
      )}

      {step.target.kind === "wait" && (
        <div className="space-y-1">
          <Label htmlFor={id("seconds")} className="text-xs">
            {t("bulk.designer.waitUnit")}
          </Label>
          <Input
            id={id("seconds")}
            type="number"
            min={1}
            max={WAIT_MAX_SECONDS}
            className="w-28"
            value={step.target.seconds}
            onChange={(e) => {
              const seconds = Math.min(WAIT_MAX_SECONDS, Math.max(1, Math.round(Number(e.target.value) || 1)));
              patch({ target: { kind: "wait", seconds } });
            }}
          />
          <p className="text-xs text-muted-foreground">{t("bulk.designer.waitHint")}</p>
        </div>
      )}

      {step.target.kind === "condition" &&
        (() => {
          const c = step.target;
          const sansDroite = c.operator === "isEmpty" || c.operator === "isNotEmpty";
          return (
            <div className="space-y-3">
              <TemplateField
                id={id("left")}
                label={t("bulk.flow.conditionLeft")}
                value={c.left}
                placeholder="{identityId}"
                onChange={(left) => patch({ target: { ...c, left } })}
              />
              <div className="space-y-1">
                <Label className="text-xs">{t("bulk.flow.conditionOperator")}</Label>
                <Select
                  value={c.operator}
                  onValueChange={(v) => patch({ target: { ...c, operator: v as typeof c.operator } })}
                >
                  <SelectTrigger aria-label={t("bulk.flow.conditionOperator")} className="w-full">
                    <SelectValue>{(v: string) => t(`bulk.flow.op.${v}`)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {BULK_CONDITION_OPERATORS.map((op) => (
                      <SelectItem key={op} value={op}>
                        {t(`bulk.flow.op.${op}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!sansDroite && (
                <TemplateField
                  id={id("right")}
                  label={t("bulk.flow.conditionRight")}
                  value={c.right}
                  placeholder={c.operator === "matches" ? "@corp\\.com$" : ""}
                  onChange={(right) => patch({ target: { ...c, right } })}
                />
              )}
              <p className="text-xs text-muted-foreground">{t("bulk.flow.conditionHint")}</p>
            </div>
          );
        })()}

      {step.target.kind === "forEach" &&
        (() => {
          const f = step.target;
          return (
            <div className="space-y-3">
              <TemplateField
                id={id("items")}
                label={t("bulk.flow.forEachItems")}
                value={f.items}
                placeholder="{groups}"
                onChange={(items) => patch({ target: { ...f, items } })}
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor={id("sep")} className="text-xs">
                    {t("bulk.flow.forEachSeparator")}
                  </Label>
                  <Input id={id("sep")} value={f.separator} onChange={(e) => patch({ target: { ...f, separator: e.target.value } })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={id("as")} className="text-xs">
                    {t("bulk.flow.aliasLabel")}
                  </Label>
                  <Input id={id("as")} value={f.as} onChange={(e) => patch({ target: { ...f, as: e.target.value } })} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t("bulk.flow.forEachHint", { as: `{{${f.as || "item"}}}` })}</p>
            </div>
          );
        })()}

      {step.target.kind === "set" &&
        (() => {
          const s = step.target;
          return (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor={id("as")} className="text-xs">
                  {t("bulk.flow.aliasLabel")}
                </Label>
                <Input id={id("as")} value={s.as} onChange={(e) => patch({ target: { ...s, as: e.target.value } })} />
              </div>
              <TemplateField
                id={id("value")}
                label={t("bulk.flow.setValue")}
                value={s.value}
                placeholder="{firstName}.{lastName}@corp.com"
                onChange={(value) => patch({ target: { ...s, value } })}
              />
              <p className="text-xs text-muted-foreground">{t("bulk.flow.setHint")}</p>
            </div>
          );
        })()}

      {step.target.kind === "stop" && (
        <div className="space-y-2">
          <Label className="text-xs">{t("bulk.flow.stopOutcome")}</Label>
          <ToggleGroup
            size="sm"
            value={step.target.outcome}
            onValueChange={(outcome) => patch({ target: { kind: "stop", outcome } })}
            aria-label={t("bulk.flow.stopOutcome")}
          >
            <ToggleGroupItem value="skipped">{t("bulk.flow.outcomeSkipped")}</ToggleGroupItem>
            <ToggleGroupItem value="failed">{t("bulk.flow.outcomeFailed")}</ToggleGroupItem>
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">{t("bulk.flow.stopHint")}</p>
        </div>
      )}

      {!(kind === "request" || kind === "sequence" || kind === "capability") && alias.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("bulk.flow.availableNames", { names: alias.map((a) => `{${a}}`).join(", ") })}
        </p>
      )}
    </div>
  );
}

function TemplateField({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input id={id} className="font-mono text-sm" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Étape d'appel : cible, solution, gestion d'erreur, entrées et sorties. */
function CallFields({
  step,
  catalogue,
  alias,
  onChange,
  idPrefix,
}: {
  step: BulkStep;
  catalogue: CatalogueBulk;
  alias: string[];
  onChange: (step: BulkStep) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  const cible = useMemo(() => resoudreCible(step.target, catalogue), [step.target, catalogue]);
  const patch = (p: Partial<BulkStep>) => onChange({ ...step, ...p });
  const target = step.target;

  // Les cibles sont préfixées de leur SOLUTION : deux solutions ont souvent une requête du même nom.
  const nomSolution = useMemo(() => new Map(catalogue.solutions.map((s) => [s.id, s.name])), [catalogue.solutions]);
  const options = useMemo(
    () => ({
      request: catalogue.requests.map((r) => ({ value: r.id, label: `${nomSolution.get(r.solutionId) ?? ""} · ${r.name}` })),
      sequence: catalogue.sequences.map((s) => ({ value: s.id, label: `${nomSolution.get(s.solutionId) ?? ""} · ${s.name}` })),
      capability: catalogue.capabilities.map((c) => ({ value: c.key, label: `${c.key} — ${c.label}` })),
    }),
    [catalogue, nomSolution]
  );

  if (target.kind !== "request" && target.kind !== "sequence" && target.kind !== "capability") return null;
  const valeurCible = target.kind === "capability" ? target.key : target.id;
  const solutionsPossibles = target.kind === "capability" ? solutionsImplementant(target.key, catalogue) : [];

  function setSource(param: string, source: BulkStepSource | null) {
    const autres = step.mappings.filter((m) => m.param !== param);
    patch({ mappings: source ? [...autres, { param, source }] : autres });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* Changer de type de cible remet à zéro les correspondances : les paramètres diffèrent. */}
        <Select
          value={target.kind}
          onValueChange={(v) =>
            patch({ target: v === "capability" ? { kind: "capability", key: "" } : { kind: v as "request" | "sequence", id: "" }, mappings: [] })
          }
        >
          <SelectTrigger aria-label={t("bulk.flow.targetKind")} className="w-36">
            <SelectValue>{(v: string) => t(LIBELLES_CIBLE[v] ?? v)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="request">{t("bulk.designer.targetRequest")}</SelectItem>
            <SelectItem value="sequence">{t("bulk.designer.targetSequence")}</SelectItem>
            <SelectItem value="capability">{t("bulk.designer.targetCapability")}</SelectItem>
          </SelectContent>
        </Select>
        {cible.method && <MethodBadge method={cible.method as ApiRequest["method"]} />}
        <div className="min-w-48 flex-1">
          <SearchableSelect
            aria-label={t("bulk.flow.target")}
            value={valeurCible}
            onValueChange={(value) =>
              patch({
                target: target.kind === "capability" ? { kind: "capability", key: value } : { kind: target.kind, id: value },
                mappings: [],
              })
            }
            className="w-full"
            placeholder={t("bulk.designer.pickTarget")}
            options={options[target.kind]}
          />
        </div>
      </div>

      {/* Quelle solution sert l'étape — l'information clé d'un scénario qui en mêle plusieurs. */}
      {cible.solution && (
        <p className="text-xs text-muted-foreground">
          {cible.solutionIndicative
            ? t("bulk.designer.solutionAtRunTime", { name: cible.solution.name })
            : t("bulk.designer.solutionFixed", { name: cible.solution.name })}
        </p>
      )}

      {/* Épinglage : seulement utile quand plusieurs solutions implémentent la clé. */}
      {target.kind === "capability" && solutionsPossibles.length > 1 && (
        <div className="space-y-1">
          <Label className="text-xs">{t("bulk.designer.servedByLabel")}</Label>
          <SearchableSelect
            aria-label={t("bulk.designer.servedByLabel")}
            value={target.solutionId ?? AUTO}
            onValueChange={(v) => patch({ target: { kind: "capability", key: target.key, solutionId: v === AUTO ? null : v } })}
            className="w-full"
            options={[
              { value: AUTO, label: t("bulk.designer.servedByAuto") },
              ...solutionsPossibles.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </div>
      )}

      <div className="space-y-1">
        <Label className="text-xs">{t("bulk.designer.onErrorLabel")}</Label>
        <Select value={step.onError} onValueChange={(v) => patch({ onError: v as BulkStep["onError"] })}>
          <SelectTrigger aria-label={t("bulk.designer.onErrorLabel")} className="w-full">
            <SelectValue>{(v: string) => t(LIBELLES_ERREUR[v] ?? v)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="stopRow">{t("bulk.designer.onErrorStopRow")}</SelectItem>
            <SelectItem value="continue">{t("bulk.designer.onErrorContinue")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Correspondances : ce qui alimente chaque paramètre déclaré. */}
      {!cible.label ? (
        <p className="text-xs text-muted-foreground">{t("bulk.designer.targetUnresolved")}</p>
      ) : cible.params.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("bulk.designer.noParams")}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-medium">{t("bulk.designer.mappingsTitle")}</p>
          {cible.params.map((param) => {
            const mapping = step.mappings.find((m) => m.param === param.key);
            const kind = mapping?.source.kind ?? "none";
            return (
              <div key={param.key} className="space-y-1 rounded-md border p-2">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs" title={param.key}>
                    {param.key}
                    {param.required && <span className="text-destructive"> *</span>}
                  </span>
                  <Select
                    value={kind}
                    onValueChange={(v) => {
                      if (v === "none") return setSource(param.key, null);
                      if (v === "column") return setSource(param.key, { kind: "column", name: "" });
                      if (v === "constant") return setSource(param.key, { kind: "constant", value: "" });
                      setSource(param.key, { kind: "output", alias: alias[0] ?? "" });
                    }}
                  >
                    <SelectTrigger aria-label={t("a11y.valueSource", { name: param.key })} className="w-36">
                      <SelectValue>{(v: string) => t(LIBELLES_SOURCE[v] ?? v)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("bulk.designer.sourceNone")}</SelectItem>
                      <SelectItem value="column">{t("bulk.designer.sourceColumn")}</SelectItem>
                      <SelectItem value="output" disabled={alias.length === 0}>
                        {t("bulk.designer.sourceOutput")}
                      </SelectItem>
                      <SelectItem value="constant">{t("bulk.designer.sourceConstant")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {mapping?.source.kind === "column" && (
                  <Input
                    aria-label={t("bulk.designer.columnPlaceholder")}
                    value={mapping.source.name}
                    placeholder={t("bulk.designer.columnPlaceholder")}
                    onChange={(e) => setSource(param.key, { kind: "column", name: e.target.value })}
                  />
                )}
                {mapping?.source.kind === "constant" && (
                  <Input
                    aria-label={t("bulk.designer.sourceConstant")}
                    value={mapping.source.value}
                    placeholder={t(param.type === "file" ? "bulk.designer.fileConstantPlaceholder" : "bulk.designer.constantPlaceholder")}
                    onChange={(e) => setSource(param.key, { kind: "constant", value: e.target.value })}
                  />
                )}
                {mapping?.source.kind === "output" && (
                  <SearchableSelect
                    aria-label={t("a11y.valueSource", { name: param.key })}
                    value={mapping.source.alias}
                    onValueChange={(v) => setSource(param.key, { kind: "output", alias: v })}
                    className="w-full"
                    placeholder={t("bulk.designer.pickAlias")}
                    options={alias.map((a) => ({ value: a, label: a }))}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sorties : ce que l'étape rend disponible aux suivantes, pour la MÊME ligne. */}
      <div className="space-y-2">
        <p className="text-xs font-medium">{t("bulk.designer.outputsTitle")}</p>
        {step.outputs.map((output, oIndex) => (
          <div key={oIndex} className="flex flex-wrap items-center gap-2">
            <Input
              id={`${idPrefix}-out-${oIndex}`}
              aria-label={t("bulk.designer.aliasPlaceholder")}
              className="w-28"
              value={output.as}
              placeholder={t("bulk.designer.aliasPlaceholder")}
              onChange={(e) => patch({ outputs: step.outputs.map((o, i) => (i === oIndex ? { ...o, as: e.target.value } : o)) })}
            />
            <span className="text-muted-foreground">←</span>
            <PathCombobox
              className="min-w-32 flex-1"
              size="sm"
              value={output.fromPath}
              options={cible.fields}
              placeholder={t("bulk.designer.pathPlaceholder")}
              onValueChange={(fromPath) => patch({ outputs: step.outputs.map((o, i) => (i === oIndex ? { ...o, fromPath } : o)) })}
            />
            <Button
              aria-label={t("a11y.removeRow")}
              title={t("a11y.removeRow")}
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => patch({ outputs: step.outputs.filter((_, i) => i !== oIndex) })}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => patch({ outputs: [...step.outputs, { as: "", fromPath: "" }] })}>
          <Plus /> {t("bulk.designer.addOutput")}
        </Button>
      </div>
    </div>
  );
}
