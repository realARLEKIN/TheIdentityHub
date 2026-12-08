import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/SearchableSelect";
import { PathCombobox } from "@/components/PathCombobox";
import { STATUS_ROLES } from "@/lib/dataviz";
import type {
  ApiCapability,
  Compliance,
  ComplianceDirection,
  FilterCondition,
  FilterEntry,
  FilterOperator,
  ListConditionGroup,
  ListQuantifier,
  Widget,
  WidgetAggregation,
  WidgetFilter,
  WidgetType,
} from "@/lib/types";
import {
  COMPLIANCE_DIRECTIONS,
  COMPLIANCE_ELIGIBLE_TYPES,
  DATE_FORMATS,
  FILTER_OPERATORS,
  isDateOperator,
  isListGroup,
  LIST_MARKER,
  LIST_QUANTIFIERS,
  WIDGET_TYPES,
  type DateFormat,
} from "@/lib/types";
import { resoudreReference } from "@/lib/dateCriteria";
import { DateFormulaHelp } from "./DateFormulaHelp";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";

/** Opérateurs qui n'ont pas de valeur à comparer. */
const OPERATORS_SANS_VALEUR: FilterOperator[] = ["is_null", "is_not_null"];

/** Agrégations compatibles par type — miroir du contrôle serveur (dashboard.schema.ts). */
const COMPATIBLE: Record<WidgetType, WidgetAggregation["mode"][]> = {
  stat: ["count", "sum", "ratio"],
  gauge: ["ratio"],
  pie: ["countBy", "sum"],
  bar: ["countBy", "sum"],
  table: ["raw"],
};

/** Agrégation vierge pour un mode donné (changement de mode dans le sélecteur). */
function defaultForMode(mode: WidgetAggregation["mode"], field: string): WidgetAggregation {
  switch (mode) {
    case "count":
      return { mode: "count" };
    case "countBy":
      return { mode: "countBy", field };
    case "sum":
      return { mode: "sum", field, groupBy: null };
    case "ratio":
      return { mode: "ratio", field, equals: "" };
    case "raw":
      return { mode: "raw", fields: [] };
  }
}

/** Agrégation par défaut d'un type de widget (changement de type). */
function defaultAggregation(type: WidgetType, field: string): WidgetAggregation {
  return defaultForMode(COMPATIBLE[type][0], field);
}

export function WidgetEditor({
  widget,
  capabilities,
  onChange,
  onRemove,
  headerless = false,
}: {
  widget: Widget;
  /** Capabilities réellement implémentées par la Solution. */
  capabilities: ApiCapability[];
  onChange: (widget: Widget) => void;
  onRemove: () => void;
  /** Masque l'en-tête intégré (titre + suppression) : l'appelant fournit le sien (éditeur autonome). */
  headerless?: boolean;
}) {
  const { t } = useTranslation();

  const capability = capabilities.find((c) => c.cle === widget.capabilityKey) ?? null;

  /**
   * Champs proposables : le contrat de la capability (connu SANS exécuter quoi que ce soit)
   * plus `__status`, que les séquences posent sur chaque ligne.
   */
  const fields = useMemo(() => {
    const list = (capability?.contract.fields ?? []).map((f) => f.cle);
    return [...list, "__status"];
  }, [capability]);

  /**
   * Listes proposables pour un critère sur une liste, avec les champs de leurs éléments.
   *
   * Seule une liste présente ELLE-MÊME au contrat (champ de type `array`) est proposée. Un
   * chemin `conditions[].attribute` ne suffit pas : il ne transporte qu'une projection des
   * valeurs, sans les éléments. Proposer `conditions` à partir de lui seul donnerait un
   * critère qui ne trouve jamais d'élément, donc un widget à 0 sans la moindre erreur.
   *
   * Les chemins `liste[].champ` servent ensuite à nommer les sous-champs des listes retenues.
   * Sur un chemin à plusieurs niveaux, c'est le DERNIER marqueur qui sépare la liste de son
   * sous-champ : `a[].b[].c` → liste `a[].b`, sous-champ `c`.
   */
  const listes = useMemo(() => {
    const champs = capability?.contract.fields ?? [];
    const map = new Map<string, Set<string>>();
    for (const f of champs) {
      if (f.type === "array") map.set(f.cle, new Set());
    }
    for (const f of champs) {
      const coupure = f.cle.lastIndexOf(`${LIST_MARKER}.`);
      if (coupure > 0) map.get(f.cle.slice(0, coupure))?.add(f.cle.slice(coupure + LIST_MARKER.length + 1));
    }
    return map;
  }, [capability]);

  const fieldOptions = fields.map((f) => ({ value: f, label: f }));
  const aggregation = widget.aggregation;

  // Un regroupement sur un champ de liste range une ligne sous chacune de ses valeurs : le
  // total d'un camembert peut alors dépasser le nombre de lignes, ce qui mérite d'être dit.
  const groupeSurListe =
    (aggregation.mode === "countBy" && aggregation.field.includes(LIST_MARKER)) ||
    (aggregation.mode === "sum" && (aggregation.groupBy ?? "").includes(LIST_MARKER));

  // Le champ « Colonnes » (mode raw) tient son texte BRUT en état local : la virgule et les
  // espaces de séparation sont de la saisie en cours, pas encore des colonnes. Sans cela, la
  // dérivation `fields.join(", ")` re-normaliserait à chaque frappe et « avalerait » la virgule
  // tapée (split→trim→filter supprime le segment vide juste après). Le modèle reste, lui, parsé.
  const [columnsText, setColumnsText] = useState(
    aggregation.mode === "raw" ? aggregation.fields.join(", ") : ""
  );
  // Resynchronise sur un changement de widget ou de mode (ex. bascule vers « Table »), jamais
  // pendant la frappe (le mode ne change pas quand on tape).
  useEffect(() => {
    if (widget.aggregation.mode === "raw") setColumnsText(widget.aggregation.fields.join(", "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.id, widget.aggregation.mode]);

  function patch(p: Partial<Widget>) {
    onChange({ ...widget, ...p });
  }

  function onTypeChange(type: WidgetType) {
    // On conserve l'agrégation si elle reste compatible, sinon on repart d'un défaut sensé.
    const keep = COMPATIBLE[type].includes(aggregation.mode);
    patch({ type, aggregation: keep ? aggregation : defaultAggregation(type, fields[0] ?? "") });
  }

  function patchAggregation(next: WidgetAggregation) {
    patch({ aggregation: next });
  }

  /** Correspondances du champ courant : c'est là que « 1 » devient « OK ». */
  const mappingField =
    aggregation.mode === "countBy" || aggregation.mode === "ratio"
      ? aggregation.field
      : aggregation.mode === "sum"
        ? (aggregation.groupBy ?? "")
        : "";
  const mapping = widget.valueMappings.find((m) => m.field === mappingField);

  /** Correspondances d'un champ donné — réutilisé par l'agrégation ET par le champ de sévérité. */
  function setMappingEntriesForField(field: string, entries: { value: string; label: string; couleur?: string }[]) {
    const others = widget.valueMappings.filter((m) => m.field !== field);
    patch({ valueMappings: field ? [...others, { field, entries }] : others });
  }

  // Sévérité : indépendante du champ d'agrégation — un widget « table » (mode raw, sans
  // mappingField) peut très bien vouloir tinter ses lignes par un champ `status` de son cru.
  const severityField = widget.severityField ?? "";
  const severityMapping = widget.valueMappings.find((m) => m.field === severityField);
  // Si le champ de sévérité EST le champ d'agrégation, on ne montre qu'UN éditeur de
  // correspondances (celui ci-dessus) : les deux viseraient la même entrée du tableau.
  const severitySharesMappingField = !!severityField && severityField === mappingField;

  // Critères : filtrage des lignes avant agrégation. `null` (pas de condition) = aucun filtre.
  const conditions: FilterEntry[] = widget.filter?.conditions ?? [];
  function setConditions(next: FilterEntry[]) {
    const filter: WidgetFilter | null =
      next.length > 0 ? { match: widget.filter?.match ?? "all", conditions: next } : null;
    patch({ filter });
  }
  function updateCondition(index: number, p: Partial<FilterCondition>) {
    setConditions(conditions.map((c, i) => (i === index && !isListGroup(c) ? { ...c, ...p } : c)));
  }
  function replaceEntry(index: number, entry: FilterEntry) {
    setConditions(conditions.map((c, i) => (i === index ? entry : c)));
  }
  const premiereListe = [...listes.keys()][0] ?? "";

  return (
    <div className={headerless ? "space-y-3" : "space-y-3 rounded-md border p-3"}>
      {!headerless && (
        <div className="flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            value={widget.titre}
            placeholder={t("dashboards.widget.titlePlaceholder")}
            onChange={(e) => patch({ titre: e.target.value })}
          />
          <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label={t("a11y.removeWidget")} title={t("a11y.removeWidget")}>
            <Trash2 />
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs">{t("dashboards.widget.type")}</Label>
          <SearchableSelect aria-label={t("dashboards.widget.type")}
            className="w-full"
            value={widget.type}
            onValueChange={(v) => onTypeChange(v as WidgetType)}
            options={WIDGET_TYPES.map((type) => ({ value: type, label: t(`dashboards.types.${type}`) }))}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("dashboards.widget.source")}</Label>
          <SearchableSelect aria-label={t("dashboards.widget.source")}
            className="w-full"
            value={widget.capabilityKey}
            onValueChange={(v) => patch({ capabilityKey: v })}
            placeholder={t("dashboards.widget.pickCapability")}
            options={capabilities.map((c) => ({ value: c.cle, label: `${c.label} (${c.cle})` }))}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("dashboards.widget.width")}</Label>
          <SearchableSelect aria-label={t("dashboards.widget.width")}
            className="w-full"
            value={String(widget.layout.w)}
            onValueChange={(v) => patch({ layout: { w: Number(v) } })}
            options={[1, 2, 3, 4].map((w) => ({ value: String(w), label: t("dashboards.widget.columns", { count: w }) }))}
          />
        </div>
      </div>

      {/* Agrégation : comment les lignes de la capability deviennent la donnée du widget. */}
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs">{t("dashboards.widget.aggregation")}</Label>
          <SearchableSelect aria-label={t("dashboards.widget.aggregation")}
            className="w-full"
            value={aggregation.mode}
            onValueChange={(mode) =>
              patchAggregation(defaultForMode(mode as WidgetAggregation["mode"], fields[0] ?? ""))
            }
            options={COMPATIBLE[widget.type].map((mode) => ({
              value: mode,
              label: t(`dashboards.aggregations.${mode}`),
            }))}
          />
        </div>

        {(aggregation.mode === "countBy" || aggregation.mode === "ratio") && (
          <div className="space-y-1">
            <Label className="text-xs">{t("dashboards.widget.field")}</Label>
            <SearchableSelect aria-label={t("dashboards.widget.field")}
              className="w-full"
              value={aggregation.field}
              onValueChange={(field) => patchAggregation({ ...aggregation, field })}
              options={fieldOptions}
            />
          </div>
        )}

        {aggregation.mode === "ratio" && (
          <div className="space-y-1">
            <Label className="text-xs">{t("dashboards.widget.equals")}</Label>
            <Input
              className="font-mono"
              value={aggregation.equals}
              placeholder="1"
              onChange={(e) => patchAggregation({ ...aggregation, equals: e.target.value })}
            />
          </div>
        )}

        {aggregation.mode === "sum" && (
          <>
            <div className="space-y-1">
              <Label className="text-xs">{t("dashboards.widget.sumField")}</Label>
              <SearchableSelect aria-label={t("dashboards.widget.sumField")}
                className="w-full"
                value={aggregation.field}
                onValueChange={(field) => patchAggregation({ ...aggregation, field })}
                options={fieldOptions}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("dashboards.widget.groupBy")}</Label>
              <SearchableSelect aria-label={t("dashboards.widget.groupBy")}
                className="w-full"
                value={aggregation.groupBy ?? ""}
                onValueChange={(groupBy) => patchAggregation({ ...aggregation, groupBy: groupBy || null })}
                options={fieldOptions}
              />
            </div>
          </>
        )}

        {aggregation.mode === "raw" && (
          <div className="space-y-1 @md:col-span-2">
            <Label className="text-xs">{t("dashboards.widget.columnsLabel")}</Label>
            <Input
              className="font-mono"
              value={columnsText}
              placeholder={fields.join(", ")}
              onChange={(e) => {
                setColumnsText(e.target.value);
                patchAggregation({
                  mode: "raw",
                  fields: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                });
              }}
            />
          </div>
        )}
      </div>

      {groupeSurListe && <p className="text-xs text-muted-foreground">{t("dashboards.widget.listFieldNote")}</p>}

      {/* Critères : restreindre les lignes avant agrégation, pour une analyse fine
          (ex. « deleteThreshold > 40 », « un attribut ne contient pas statusColumn »). */}
      <div className="space-y-2 rounded-md border border-dashed p-2">
        {/* Passe à la ligne plutôt que de comprimer : le panneau d'édition est étroit, et deux
            boutons d'ajout à côté du texte d'aide l'écrasaient en une colonne illisible. */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-48 flex-1">
            <Label className="text-xs">{t("dashboards.widget.filterTitle")}</Label>
            <p className="text-xs text-muted-foreground">{t("dashboards.widget.filterHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {conditions.length > 1 && (
              <SearchableSelect aria-label={t("dashboards.widget.filterTitle")}
                className="w-28"
                value={widget.filter?.match ?? "all"}
                onValueChange={(m) => patch({ filter: { match: m as "all" | "any", conditions } })}
                options={[
                  { value: "all", label: t("dashboards.widget.matchAll") },
                  { value: "any", label: t("dashboards.widget.matchAny") },
                ]}
              />
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConditions([...conditions, { field: fields[0] ?? "", operator: "contains", value: "" }])}
            >
              <Plus /> {t("dashboards.widget.addCriterion")}
            </Button>
            {/* Proposé seulement quand le contrat déclare au moins une liste : sans elle, il
                n'y aurait rien à choisir dans le groupe. */}
            {listes.size > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setConditions([
                    ...conditions,
                    { kind: "list", array: premiereListe, quantifier: "any", match: "all", conditions: [] },
                  ])
                }
              >
                <Plus /> {t("dashboards.widget.addListCriterion")}
              </Button>
            )}
          </div>
        </div>
        {conditions.length === 0 && (
          <p className="px-1 text-xs text-muted-foreground">{t("dashboards.widget.noCriterion")}</p>
        )}
        {conditions.map((cond, index) =>
          isListGroup(cond) ? (
            <ListCriterionEditor
              key={index}
              group={cond}
              listes={listes}
              onChange={(group) => replaceEntry(index, group)}
              onRemove={() => setConditions(conditions.filter((_, i) => i !== index))}
            />
          ) : (
          <div key={index} className="flex flex-wrap items-center gap-2">
            {/* Attributs du contrat de la capability proposés en liste, mais champ toujours libre :
                on peut viser un attribut hors contrat, y compris un chemin pointillé imbriqué.
                Largeur minimale garantie : sur un panneau étroit, l'opérateur et la valeur passent
                à la ligne plutôt que de réduire le champ à une case vide. */}
            <PathCombobox
              className="min-w-48 flex-1"
              value={cond.field}
              options={fields}
              placeholder={t("dashboards.widget.filterFieldPlaceholder")}
              onValueChange={(field) => updateCondition(index, { field })}
            />
            <SearchableSelect aria-label={t("a11y.operator")}
              className="w-44"
              value={cond.operator}
              onValueChange={(op) => updateCondition(index, { operator: op as FilterOperator })}
              options={FILTER_OPERATORS.map((op) => ({ value: op, label: t(`dashboards.operators.${op}`) }))}
            />
            <CriterionValue cond={cond} onPatch={(p) => updateCondition(index, p)} />
            <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setConditions(conditions.filter((_, i) => i !== index))}
            >
              <Trash2 />
            </Button>
            <CriterionDateHint cond={cond} />
          </div>
          )
        )}
      </div>

      {/* Correspondances d'affichage : traduire une valeur brute peu lisible. */}
      {mappingField && (
        <div className="rounded-md border border-dashed p-2">
          <MappingEntriesEditor
            field={mappingField}
            entries={mapping?.entries ?? []}
            onChange={(entries) => setMappingEntriesForField(mappingField, entries)}
          />
        </div>
      )}

      {/* Sévérité : quel champ tinte les lignes de la modale de détail (clic sur une tuile). */}
      <div className="space-y-2 rounded-md border border-dashed p-2">
        <div>
          <Label className="text-xs">{t("dashboards.widget.severityField")}</Label>
          <p className="text-xs text-muted-foreground">{t("dashboards.widget.severityFieldHint")}</p>
        </div>
        <SearchableSelect aria-label={t("dashboards.widget.severityField")}
          className="w-full @md:w-64"
          value={severityField}
          onValueChange={(field) => patch({ severityField: field || null })}
          placeholder={t("dashboards.widget.severityFieldPlaceholder")}
          options={[{ value: "", label: t("dashboards.widget.severityFieldNone") }, ...fieldOptions]}
        />
        {severityField && severitySharesMappingField && (
          <p className="text-xs text-muted-foreground">{t("dashboards.widget.severityFieldSameAsMapping")}</p>
        )}
        {severityField && !severitySharesMappingField && (
          <MappingEntriesEditor
            field={severityField}
            entries={severityMapping?.entries ?? []}
            onChange={(entries) => setMappingEntriesForField(severityField, entries)}
          />
        )}
      </div>

      <ComplianceEditor widget={widget} patch={patch} />
    </div>
  );
}

/**
 * Niveau de conformité : deux seuils et un sens de lecture.
 *
 * N'apparaît que pour les types qui exposent UNE valeur à juger. Un camembert montre une
 * répartition : proposer d'y accrocher un verdict laisserait croire qu'il en existe un.
 *
 * L'unité est rappelée à l'écran, car elle n'est pas devinable : un ratio se juge en
 * POURCENTAGE (« conforme ≥ 95 »), un tableau sur son NOMBRE DE LIGNES, une tuile sur sa
 * valeur. Sans ce rappel, on saisit 0,95 là où il faut 95.
 */
function ComplianceEditor({
  widget,
  patch,
}: {
  widget: Widget;
  patch: (p: Partial<Widget>) => void;
}) {
  const { t } = useTranslation();

  if (!COMPLIANCE_ELIGIBLE_TYPES.includes(widget.type)) return null;

  const compliance = widget.compliance ?? null;
  const estRatio = widget.aggregation.mode === "ratio";
  const uniteCle = estRatio
    ? "dashboards.compliance.unitPercent"
    : widget.type === "table"
      ? "dashboards.compliance.unitRows"
      : "dashboards.compliance.unitValue";

  // Défaut à l'activation : le cas le plus courant — un décompte de violations, conforme à 0.
  // Sur un ratio, l'inverse est bien plus fréquent (un taux de couverture), d'où l'autre sens.
  const defaut: Compliance = estRatio
    ? { direction: "higher_is_better", good: 95, warning: 80 }
    : { direction: "lower_is_better", good: 0, warning: 5 };

  return (
    <div className="space-y-2 rounded-md border border-dashed p-2">
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox
          className="mt-0.5"
          checked={compliance !== null}
          onCheckedChange={(v) => patch({ compliance: v === true ? defaut : null })}
        />
        <span>
          <span className="font-medium">{t("dashboards.compliance.enable")}</span>
          <span className="block text-xs text-muted-foreground">{t("dashboards.compliance.hint")}</span>
        </span>
      </label>

      {compliance && (
        <div className="space-y-2 pl-6">
          <div>
            <Label className="text-xs">{t("dashboards.compliance.direction")}</Label>
            <SearchableSelect aria-label={t("dashboards.compliance.direction")}
              className="w-full @md:w-72"
              value={compliance.direction}
              onValueChange={(direction) =>
                patch({ compliance: { ...compliance, direction: direction as ComplianceDirection } })
              }
              options={COMPLIANCE_DIRECTIONS.map((d) => ({
                value: d,
                label: t(`dashboards.compliance.directions.${d}`),
              }))}
            />
          </div>

          <p className="text-xs text-muted-foreground">{t(uniteCle)}</p>

          <div className="grid grid-cols-2 gap-2 @md:w-72">
            <div>
              <Label className="text-xs">{t("dashboards.compliance.goodThreshold")}</Label>
              <Input
                type="number"
                value={String(compliance.good)}
                onChange={(e) => patch({ compliance: { ...compliance, good: Number(e.target.value) } })}
              />
            </div>
            <div>
              <Label className="text-xs">{t("dashboards.compliance.warningThreshold")}</Label>
              <Input
                type="number"
                value={String(compliance.warning)}
                onChange={(e) => patch({ compliance: { ...compliance, warning: Number(e.target.value) } })}
              />
            </div>
          </div>

          {/* Énoncé en toutes lettres des trois bandes : c'est la seule façon de vérifier d'un
              coup d'œil que les seuils disent bien ce qu'on croit avoir saisi. */}
          <p className="text-xs text-muted-foreground">
            {t(
              compliance.direction === "lower_is_better"
                ? "dashboards.compliance.summaryLower"
                : "dashboards.compliance.summaryHigher",
              { good: compliance.good, warning: compliance.warning }
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Valeur d'un critère. Pour un opérateur de date : le format de lecture de la donnée et la
 * formule de référence (« today - 30d ») à la place du champ texte simple.
 */
function CriterionValue({
  cond,
  onPatch,
}: {
  cond: FilterCondition;
  onPatch: (p: Partial<FilterCondition>) => void;
}) {
  const { t } = useTranslation();
  if (OPERATORS_SANS_VALEUR.includes(cond.operator)) return null;

  if (!isDateOperator(cond.operator)) {
    return (
      <Input
        className="w-32 font-mono"
        value={cond.value}
        placeholder={t("dashboards.widget.filterValue")}
        onChange={(e) => onPatch({ value: e.target.value })}
      />
    );
  }

  const format = cond.dateFormat ?? "auto";
  const invalide = !!cond.value.trim() && !resoudreReference(cond.value, format, new Date());
  return (
    <>
      <SearchableSelect aria-label={t("a11y.dateFormat")}
        className="w-44"
        value={format}
        onValueChange={(f) => onPatch({ dateFormat: f as DateFormat })}
        options={DATE_FORMATS.map((f) => ({ value: f, label: t(`dashboards.dateFormats.${f}`) }))}
      />
      <Input
        className="min-w-36 flex-1 font-mono"
        value={cond.value}
        aria-invalid={invalide}
        placeholder={t("dashboards.widget.dateValuePlaceholder")}
        onChange={(e) => onPatch({ value: e.target.value })}
      />
      <DateFormulaHelp />
    </>
  );
}

/**
 * Sous un critère de date : la date réellement calculée, ou pourquoi la formule n'est pas
 * comprise. C'est ce qui permet de vérifier « today - 1mo » AVANT d'enregistrer, plutôt que
 * de découvrir un widget vide à l'exécution.
 *
 * Pleine largeur (`basis-full`) : la ligne du critère passe à la ligne, l'explication reste
 * sous le critère qu'elle concerne.
 */
function CriterionDateHint({ cond }: { cond: FilterCondition }) {
  const { t, i18n } = useTranslation();
  if (!isDateOperator(cond.operator)) return null;

  const texte = cond.value.trim();
  const reference = texte ? resoudreReference(texte, cond.dateFormat ?? "auto", new Date()) : null;
  const apercu = reference
    ? new Intl.DateTimeFormat(
        i18n.language,
        reference.precision === "jour" ? { dateStyle: "full" } : { dateStyle: "full", timeStyle: "short" }
      ).format(new Date(reference.instant))
    : null;

  return (
    <p className={cn("basis-full px-1 text-xs", texte && !reference ? "text-destructive" : "text-muted-foreground")}>
      {!texte
        ? t("dashboards.widget.dateHint")
        : reference
          ? t("dashboards.widget.datePreview", { date: apercu })
          : t("dashboards.widget.dateInvalid")}
    </p>
  );
}

/**
 * Critère sur une liste : la liste, son quantificateur, et des sous-critères évalués sur le
 * MÊME élément.
 *
 * Présenté en bloc indenté, et non comme une suite de critères ordinaires, parce que c'est
 * précisément ce qui le distingue : trois lignes « attribute = statuskey », « condition =
 * EQUALS », « objectValue = 1 » écrites à plat pourraient se satisfaire sur trois éléments
 * différents. Dans ce bloc, elles décrivent UN élément.
 */
function ListCriterionEditor({
  group,
  listes,
  onChange,
  onRemove,
}: {
  group: ListConditionGroup;
  listes: Map<string, Set<string>>;
  onChange: (group: ListConditionGroup) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const sousChamps = [...(listes.get(group.array) ?? [])];

  // Une liste absente du contrat (widget importé, contrat modifié depuis) reste affichée et
  // sélectionnée : la faire disparaître du sélecteur la ferait changer sans que l'on y touche.
  const options = [...listes.keys()].map((l) => ({ value: l, label: l }));
  if (group.array && !listes.has(group.array)) options.unshift({ value: group.array, label: group.array });

  function patchSub(index: number, p: Partial<FilterCondition>) {
    onChange({ ...group, conditions: group.conditions.map((c, i) => (i === index ? { ...c, ...p } : c)) });
  }

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Label className="shrink-0 text-xs">{t("dashboards.widget.listLabel")}</Label>
        <SearchableSelect aria-label={t("dashboards.widget.listLabel")}
          className="min-w-40 flex-1"
          value={group.array}
          onValueChange={(array) => array && onChange({ ...group, array })}
          placeholder={t("dashboards.widget.listPlaceholder")}
          options={options}
        />
        <SearchableSelect aria-label={t("dashboards.widget.quantifierLabel")}
          className="min-w-40 flex-1"
          value={group.quantifier}
          onValueChange={(q) => onChange({ ...group, quantifier: q as ListQuantifier })}
          options={LIST_QUANTIFIERS.map((q) => ({ value: q, label: t(`dashboards.widget.quantifiers.${q}`) }))}
        />
        {group.conditions.length > 1 && (
          <SearchableSelect aria-label={t("dashboards.widget.matchLabel")}
            className="w-28"
            value={group.match}
            onValueChange={(m) => onChange({ ...group, match: m as "all" | "any" })}
            options={[
              { value: "all", label: t("dashboards.widget.matchAll") },
              { value: "any", label: t("dashboards.widget.matchAny") },
            ]}
          />
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange({
                ...group,
                conditions: [...group.conditions, { field: sousChamps[0] ?? ".", operator: "equals", value: "" }],
              })
            }
          >
            <Plus /> {t("dashboards.widget.addSubCriterion")}
          </Button>
          <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label={t("a11y.removeCriterion")} title={t("a11y.removeCriterion")}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {t("dashboards.widget.listHint")}
        {group.quantifier === "all" && ` ${t("dashboards.widget.quantifierAllNote")}`}
      </p>

      {group.conditions.length === 0 && (
        <p className="px-1 text-xs text-muted-foreground">
          {t(`dashboards.widget.listNoSubCriterion.${group.quantifier}`)}
        </p>
      )}

      {group.conditions.map((cond, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2 pl-4">
          <span className="text-muted-foreground" aria-hidden>
            └
          </span>
          {/* Même règle que les critères simples : le champ testé reste lisible, ce sont
              l'opérateur et la valeur qui passent à la ligne. */}
          <PathCombobox
            className="min-w-40 flex-1"
            value={cond.field}
            options={[...sousChamps, "."]}
            placeholder={t("dashboards.widget.elementFieldPlaceholder")}
            onValueChange={(field) => patchSub(index, { field })}
          />
          <SearchableSelect aria-label={t("a11y.operator")}
            className="w-44"
            value={cond.operator}
            onValueChange={(op) => patchSub(index, { operator: op as FilterOperator })}
            options={FILTER_OPERATORS.map((op) => ({ value: op, label: t(`dashboards.operators.${op}`) }))}
          />
          <CriterionValue cond={cond} onPatch={(p) => patchSub(index, p)} />
          <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onChange({ ...group, conditions: group.conditions.filter((_, i) => i !== index) })}
          >
            <Trash2 />
          </Button>
          <CriterionDateHint cond={cond} />
        </div>
      ))}
    </div>
  );
}

/** Éditeur de correspondances valeur→libellé/couleur d'un champ — partagé par l'agrégation et la sévérité. */
function MappingEntriesEditor({
  field,
  entries,
  onChange,
}: {
  field: string;
  entries: { value: string; label: string; couleur?: string }[];
  onChange: (entries: { value: string; label: string; couleur?: string }[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-xs">{t("dashboards.widget.mappings", { field })}</Label>
          <p className="text-xs text-muted-foreground">{t("dashboards.widget.mappingsHint")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...entries, { value: "", label: "", couleur: "neutral" }])}
        >
          <Plus /> {t("dashboards.widget.addMapping")}
        </Button>
      </div>
      {entries.map((entry, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            className="w-24 font-mono"
            value={entry.value}
            placeholder="1"
            onChange={(e) => onChange(entries.map((x, i) => (i === index ? { ...x, value: e.target.value } : x)))}
          />
          <span className="text-muted-foreground">→</span>
          <Input
            className="min-w-0 flex-1"
            value={entry.label}
            placeholder={t("dashboards.widget.mappingLabel")}
            onChange={(e) => onChange(entries.map((x, i) => (i === index ? { ...x, label: e.target.value } : x)))}
          />
          <SearchableSelect aria-label={t("a11y.color")}
            className="w-36"
            value={entry.couleur ?? "neutral"}
            onValueChange={(couleur) => onChange(entries.map((x, i) => (i === index ? { ...x, couleur } : x)))}
            options={STATUS_ROLES.map((role) => ({ value: role, label: t(`dashboards.colors.${role}`) }))}
          />
          <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon" onClick={() => onChange(entries.filter((_, i) => i !== index))}>
            <Trash2 />
          </Button>
        </div>
      ))}
    </div>
  );
}
