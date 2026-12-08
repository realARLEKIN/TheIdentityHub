import { getAllByPath, getByPath, hasListMarker } from "../../lib/objectPath";
import { comparerDates, lireDate, resoudreReference } from "../../lib/dateCriteria";
import type { FilterCondition, ListConditionGroup, Widget } from "../../schemas/dashboard.schema";

/**
 * Transformation des lignes d'une capability en données affichables par un widget.
 *
 * Calculé côté SERVEUR : le front reçoit des données déjà agrégées, jamais la réponse
 * brute de l'API cible — même garantie que le `stripRawBody` des autres consommateurs.
 *
 * Les correspondances (`valueMappings`) ne servent qu'à l'AFFICHAGE : elles traduisent une
 * valeur brute peu lisible (`1`, `0`, `ACTIVE`) en libellé + couleur, sans jamais altérer
 * la donnée sous-jacente ni le regroupement.
 */

export type SeriesPoint = { key: string; label: string; value: number; couleur?: string };

export type WidgetData =
  | { kind: "scalar"; value: number; total?: number; label?: string; couleur?: string }
  | { kind: "series"; points: SeriesPoint[] }
  | { kind: "rows"; columns: string[]; rows: Record<string, unknown>[] };

/**
 * Détail ligne à ligne d'un widget, quel que soit son type — c'est la donnée que la modale
 * de détail affiche au clic sur une tuile. `severities`, si `severityField` est déclaré, a le
 * MÊME index que `rows` : la couleur/le libellé de statut de chaque ligne, résolus depuis la
 * valeur BRUTE (avant tout mapping d'affichage), pour ne pas dépendre du libellé déjà substitué.
 */
export type WidgetDetailData = {
  columns: string[];
  rows: Record<string, unknown>[];
  severities?: ({ label: string; couleur?: string } | null)[];
};

/**
 * Verdict de conformité d'un widget.
 *
 * `value` est la valeur RÉELLEMENT jugée, renvoyée avec le niveau : elle n'est pas toujours
 * celle qu'affiche la tuile (un ratio s'évalue en pourcentage, un tableau sur son nombre de
 * lignes). L'écran peut ainsi expliquer le verdict sans le recalculer — donc sans risquer
 * d'en donner une seconde version.
 */
export type ComplianceVerdict = {
  level: "good" | "warning" | "critical";
  value: number;
  /** Unité de `value`, pour l'énoncé affiché. */
  unit: "count" | "percent";
};

type MappingEntry = { label: string; couleur?: string };

/** Sortie d'une capability -> lignes exploitables. Un objet seul compte pour une ligne. */
export function normalizeRows(extracted: unknown): Record<string, unknown>[] {
  if (Array.isArray(extracted)) {
    return extracted.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  }
  if (extracted && typeof extracted === "object") return [extracted as Record<string, unknown>];
  return [];
}

/** Comparaison en chaîne : une API renvoie indifféremment 1, "1" ou true pour le même état. */
function asKey(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function asNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Index des correspondances d'un widget : champ -> (valeur brute -> libellé/couleur). */
function mappingIndex(widget: Widget): Map<string, Map<string, MappingEntry>> {
  const index = new Map<string, Map<string, MappingEntry>>();
  for (const mapping of widget.valueMappings) {
    const entries = new Map<string, MappingEntry>();
    for (const entry of mapping.entries) {
      entries.set(entry.value, { label: entry.label, couleur: entry.couleur });
    }
    index.set(mapping.field, entries);
  }
  return index;
}

/** Ordre déclaré des correspondances d'un champ : sert à stabiliser l'ordre des séries. */
function declaredOrder(widget: Widget, field: string): string[] {
  return widget.valueMappings.find((m) => m.field === field)?.entries.map((e) => e.value) ?? [];
}

/**
 * Résolution d'un champ tolérante : d'abord la clé à plat (sortie mappée, ex. `deleteThreshold`
 * ou même `connectionAttributes.host` posé comme clé littérale), sinon un chemin pointillé dans
 * un objet imbriqué (réponse brute non mappée). Couvre les deux formes de lignes possibles.
 */
function resolveField(row: Record<string, unknown>, field: string): unknown {
  const flat = row[field];
  return flat !== undefined ? flat : getByPath(row, field);
}

/** `contains` : sous-chaîne (insensible à la casse) ; sur un tableau, un élément qui la contient. */
function containsValue(actual: unknown, needleRaw: string): boolean {
  const needle = needleRaw.toLowerCase();
  if (actual === null || actual === undefined) return false;
  if (Array.isArray(actual)) return actual.some((el) => String(el).toLowerCase().includes(needle));
  const haystack = typeof actual === "object" ? JSON.stringify(actual) : String(actual);
  return haystack.toLowerCase().includes(needle);
}

/** Comparaison numérique : `false` dès qu'une des deux valeurs n'est pas un nombre fini. */
function numericCompare(actual: unknown, value: string, cmp: (a: number, b: number) => boolean): boolean {
  const a = Number(actual);
  const b = Number(value);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return cmp(a, b);
}

/**
 * Toutes les valeurs d'un champ de LISTE (`conditions[].attribute`) pour une ligne.
 *
 * Clé à plat d'abord, comme `resolveField` : l'extraction mappée pose la liste projetée sous la
 * clé littérale `conditions[].attribute`. À défaut, le chemin est traversé dans la ligne brute.
 */
function resolveValues(row: Record<string, unknown>, field: string): unknown[] {
  const flat = row[field];
  if (flat !== undefined) return Array.isArray(flat) ? flat : [flat];
  return getAllByPath(row, field);
}

/** Texte d'une valeur de liste : un objet reste lisible au lieu de « [object Object] ». */
function asText(value: unknown): string {
  return value !== null && typeof value === "object" ? JSON.stringify(value) : asKey(value);
}

/** Valeur numérique d'un champ ; sur un champ de liste, la somme de ses éléments. */
function numericValue(row: Record<string, unknown>, field: string): number {
  if (!hasListMarker(field)) return asNumber(getByPath(row, field));
  return resolveValues(row, field).reduce<number>((total, v) => total + asNumber(v), 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Critère simple sur UNE valeur — la logique d'origine, à l'identique. Tout critère dont le
 * champ ne traverse pas de liste passe exclusivement par ici : c'est ce qui garantit que les
 * widgets existants donnent exactement le même résultat qu'avant.
 */
function evaluateScalar(actual: unknown, condition: FilterCondition): boolean {
  const estNul = actual === null || actual === undefined;
  switch (condition.operator) {
    case "is_null":
      return estNul;
    case "is_not_null":
      return !estNul;
    case "equals":
      return asKey(actual) === condition.value;
    case "not_equals":
      return asKey(actual) !== condition.value;
    case "contains":
      return containsValue(actual, condition.value);
    case "not_contains":
      return !containsValue(actual, condition.value);
    case "gt":
      return numericCompare(actual, condition.value, (a, b) => a > b);
    case "lt":
      return numericCompare(actual, condition.value, (a, b) => a < b);
    case "gte":
      return numericCompare(actual, condition.value, (a, b) => a >= b);
    case "lte":
      return numericCompare(actual, condition.value, (a, b) => a <= b);
    case "date_before":
    case "date_after":
    case "date_on_or_before":
    case "date_on_or_after":
    case "date_on": {
      // Donnée ou référence illisible : critère non satisfait, comme une comparaison
      // numérique hors nombre. La référence ne peut l'être qu'avec un widget antérieur à la
      // validation, le schéma la refusant à l'enregistrement.
      const format = condition.dateFormat ?? "auto";
      const donnee = lireDate(actual, format);
      const reference = resoudreReference(condition.value, format, new Date());
      return donnee !== null && reference !== null && comparerDates(condition.operator, donnee, reference);
    }
  }
}

/**
 * Critère simple sur un champ de liste : vrai si AU MOINS UNE valeur le satisfait.
 *
 * Un opérateur négatif est la négation de son positif sur l'ENSEMBLE : « ne contient pas »
 * signifie « aucune valeur ne contient », jamais « au moins une valeur ne contient pas » —
 * c'est déjà ce que faisait `not_contains` sur un tableau de valeurs simples.
 */
function evaluateOnValues(values: unknown[], condition: FilterCondition): boolean {
  const presentes = values.filter((v) => v !== null && v !== undefined);
  switch (condition.operator) {
    case "is_null":
      return presentes.length === 0;
    case "is_not_null":
      return presentes.length > 0;
    case "not_equals":
      return !presentes.some((v) => evaluateScalar(v, { ...condition, operator: "equals" }));
    case "not_contains":
      return !presentes.some((v) => evaluateScalar(v, { ...condition, operator: "contains" }));
    default:
      return presentes.some((v) => evaluateScalar(v, condition));
  }
}

function evaluateLeaf(source: Record<string, unknown>, condition: FilterCondition): boolean {
  return hasListMarker(condition.field)
    ? evaluateOnValues(resolveValues(source, condition.field), condition)
    : evaluateScalar(resolveField(source, condition.field), condition);
}

/** Dans un critère sur une liste, `.` désigne l'élément lui-même (liste de valeurs simples). */
const ELEMENT_ITSELF = ".";

function evaluateOnElement(element: unknown, condition: FilterCondition): boolean {
  if (condition.field.trim() === ELEMENT_ITSELF) return evaluateScalar(element, condition);
  if (!isRecord(element)) return evaluateScalar(undefined, condition);
  return evaluateLeaf(element, condition);
}

/** Éléments de la liste visée par un groupe — son chemin peut lui-même traverser des listes. */
function listElements(row: Record<string, unknown>, path: string): unknown[] {
  const flat = row[path];
  if (!hasListMarker(path)) {
    const brut = flat !== undefined ? flat : getByPath(row, path);
    if (Array.isArray(brut)) return brut;
    return brut === null || brut === undefined ? [] : [brut];
  }
  const valeurs = flat !== undefined ? (Array.isArray(flat) ? flat : [flat]) : getAllByPath(row, path);
  return valeurs.flatMap((v) => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]));
}

/** Critère sur une liste : ses sous-critères s'évaluent sur le MÊME élément (cf. le schéma). */
function evaluateGroup(row: Record<string, unknown>, group: ListConditionGroup): boolean {
  const elements = listElements(row, group.array);
  const correspond = (element: unknown): boolean => {
    if (group.conditions.length === 0) return true;
    const resultats = group.conditions.map((c) => evaluateOnElement(element, c));
    return group.match === "any" ? resultats.some(Boolean) : resultats.every(Boolean);
  };
  switch (group.quantifier) {
    case "any":
      return elements.some(correspond);
    case "all":
      return elements.length > 0 && elements.every(correspond);
    case "none":
      return !elements.some(correspond);
  }
}

function evaluateCondition(row: Record<string, unknown>, entry: FilterCondition | ListConditionGroup): boolean {
  return "kind" in entry ? evaluateGroup(row, entry) : evaluateLeaf(row, entry);
}

function applyFilter(rows: Record<string, unknown>[], widget: Widget): Record<string, unknown>[] {
  const filter = widget.filter;
  if (!filter || filter.conditions.length === 0) return rows;
  return rows.filter((row) => {
    const resultats = filter.conditions.map((c) => evaluateCondition(row, c));
    return filter.match === "any" ? resultats.some(Boolean) : resultats.every(Boolean);
  });
}

/**
 * Regroupe et agrège, puis applique les correspondances.
 * Ordre des séries : d'abord les valeurs déclarées dans les correspondances (dans l'ordre
 * de déclaration, pour qu'un « OK / En échec » reste stable d'une exécution à l'autre),
 * puis les valeurs non déclarées par effectif décroissant.
 */
function buildSeries(
  rows: Record<string, unknown>[],
  field: string,
  widget: Widget,
  valueOf: (rowsOfGroup: Record<string, unknown>[]) => number
): SeriesPoint[] {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    // Un champ de liste range la ligne sous CHAQUE valeur distincte qu'elle porte, une seule
    // fois par valeur même répétée : on compte des lignes, pas des éléments. Une liste vide
    // tombe sous « — », comme un champ absent.
    const cles = hasListMarker(field)
      ? [...new Set(resolveValues(row, field).map(asText))]
      : [asKey(getByPath(row, field))];
    for (const key of cles.length > 0 ? cles : [""]) {
      const bucket = groups.get(key);
      if (bucket) bucket.push(row);
      else groups.set(key, [row]);
    }
  }

  const mappings = mappingIndex(widget).get(field);
  const order = declaredOrder(widget, field);
  const points: SeriesPoint[] = [...groups.entries()].map(([key, groupRows]) => {
    const mapped = mappings?.get(key);
    return {
      key,
      label: mapped?.label ?? (key === "" ? "—" : key),
      value: valueOf(groupRows),
      couleur: mapped?.couleur,
    };
  });

  return points.sort((a, b) => {
    const ia = order.indexOf(a.key);
    const ib = order.indexOf(b.key);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return b.value - a.value;
  });
}

/** Colonnes déclarées (ou toutes les clés rencontrées), avec correspondances d'affichage appliquées. */
function mapRowsForOutput(
  rows: Record<string, unknown>[],
  widget: Widget,
  fields: string[]
): { columns: string[]; rows: Record<string, unknown>[] } {
  const columns = fields.length > 0 ? fields : [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const mappings = mappingIndex(widget);
  const mappedRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const column of columns) {
      if (hasListMarker(column)) {
        // Une cellule par ligne : les valeurs de la liste, traduites une à une, jointes.
        const entrees = mappings.get(column);
        out[column] = resolveValues(row, column)
          .map((v) => entrees?.get(asKey(v))?.label ?? asText(v))
          .join(", ");
        continue;
      }
      const raw = getByPath(row, column);
      const mapped = mappings.get(column)?.get(asKey(raw));
      out[column] = mapped ? mapped.label : raw;
    }
    return out;
  });
  return { columns, rows: mappedRows };
}

/**
 * Détail ligne à ligne, pour TOUS les types de widget (pas seulement `table`/`raw`) : c'est
 * la donnée de la modale ouverte au clic sur une tuile. Réutilise le MÊME filtre que
 * `computeWidgetData` (même lignes que celles agrégées).
 *
 * Colonnes : le contrat de la capability (rechargé à CHAQUE exécution, jamais mis en cache —
 * cf. `resolveCapability`) fait foi quand il déclare des champs. Sans ça, la modale continuerait
 * d'afficher les clés laissées par l'extraction de la requête même après suppression d'un champ
 * du contrat, puisque le mapping d'extraction (propre à chaque requête/solution) n'est jamais
 * lui-même purgé en cascade — les deux structures divergeraient silencieusement. À défaut de
 * contrat déclaré (capability legacy ou sans contrat), on retombe sur TOUTES les clés
 * rencontrées, comme avant.
 */
export function computeWidgetDetail(widget: Widget, extracted: unknown, contractFields: string[] = []): WidgetDetailData {
  const rows = applyFilter(normalizeRows(extracted), widget);
  const { columns, rows: mappedRows } = mapRowsForOutput(rows, widget, contractFields);
  if (!widget.severityField) return { columns, rows: mappedRows };

  const mappings = mappingIndex(widget).get(widget.severityField);
  const severities = rows.map((row) => {
    // Sur un champ de liste, la première valeur qui a une correspondance donne la teinte.
    const raw = hasListMarker(widget.severityField!)
      ? resolveValues(row, widget.severityField!).find((v) => mappings?.has(asKey(v)))
      : resolveField(row, widget.severityField!);
    const mapped = mappings?.get(asKey(raw));
    return mapped ? { label: mapped.label, couleur: mapped.couleur } : null;
  });
  return { columns, rows: mappedRows, severities };
}

export function computeWidgetData(widget: Widget, extracted: unknown): WidgetData {
  const rows = applyFilter(normalizeRows(extracted), widget);
  const aggregation = widget.aggregation;

  switch (aggregation.mode) {
    case "count":
      return { kind: "scalar", value: rows.length };

    case "sum": {
      if (aggregation.groupBy) {
        return {
          kind: "series",
          points: buildSeries(rows, aggregation.groupBy, widget, (group) =>
            group.reduce((total, row) => total + numericValue(row, aggregation.field), 0)
          ),
        };
      }
      return {
        kind: "scalar",
        value: rows.reduce((total, row) => total + numericValue(row, aggregation.field), 0),
      };
    }

    case "countBy":
      return { kind: "series", points: buildSeries(rows, aggregation.field, widget, (group) => group.length) };

    case "ratio": {
      // Sur un champ de liste : les lignes dont AU MOINS UNE valeur vaut `equals`.
      const matching = rows.filter((row) =>
        hasListMarker(aggregation.field)
          ? resolveValues(row, aggregation.field).some((v) => asKey(v) === aggregation.equals)
          : asKey(getByPath(row, aggregation.field)) === aggregation.equals
      );
      const mapped = mappingIndex(widget).get(aggregation.field)?.get(aggregation.equals);
      return {
        kind: "scalar",
        value: matching.length,
        total: rows.length,
        label: mapped?.label,
        couleur: mapped?.couleur,
      };
    }

    case "raw":
      return { kind: "rows", ...mapRowsForOutput(rows, widget, aggregation.fields) };
  }
}

/**
 * Applique le niveau de conformité aux données calculées.
 *
 * Calculé ICI, côté serveur, et non à l'affichage : Supervision, l'aperçu de l'éditeur et
 * tout autre consommateur reçoivent le MÊME verdict. Deux évaluations séparées finiraient
 * tôt ou tard par diverger, et un tableau de bord qui affiche deux niveaux différents pour
 * la même donnée ne vaut plus rien.
 *
 * La valeur jugée dépend de la forme des données, et l'unité est renvoyée avec elle :
 *  - ratio (`total` présent) : le POURCENTAGE, car c'est ainsi qu'on énonce un taux de
 *    couverture — un seuil « conforme ≥ 95 » se saisit en pourcentage, pas en fraction ;
 *  - autre scalaire (décompte, somme) : la valeur elle-même ;
 *  - tableau : le NOMBRE DE LIGNES — un tableau de violations vide est précisément le cas
 *    conforme.
 *
 * Un total nul sur un ratio ne donne PAS 0 % : il n'y a rien à évaluer, donc pas de verdict.
 * Annoncer « 0 % de conformité » sur un périmètre vide serait une fausse alerte.
 */
export function evaluateCompliance(widget: Widget, data: WidgetData): ComplianceVerdict | null {
  if (!widget.compliance) return null;

  let value: number;
  let unit: ComplianceVerdict["unit"];

  if (data.kind === "scalar") {
    if (data.total !== undefined) {
      if (data.total === 0) return null;
      value = (data.value / data.total) * 100;
      unit = "percent";
    } else {
      value = data.value;
      unit = "count";
    }
  } else if (data.kind === "rows") {
    value = data.rows.length;
    unit = "count";
  } else {
    // Série : aucune valeur unique à juger (le schéma l'interdit déjà à l'enregistrement).
    return null;
  }

  const { direction, good, warning } = widget.compliance;
  const conforme = direction === "lower_is_better" ? value <= good : value >= good;
  const attention = direction === "lower_is_better" ? value <= warning : value >= warning;

  return { level: conforme ? "good" : attention ? "warning" : "critical", value, unit };
}
