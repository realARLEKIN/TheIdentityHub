import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { resoudreCible, type CatalogueBulk } from "@/lib/bulk/target";
import { parcourir } from "@/lib/bulk/tree";
import type { BulkStep } from "@/lib/types";
import type { FlowNodeView } from "./ScenarioFlow";

/**
 * Types d'étape du concepteur, dans l'ordre de la palette. Les couleurs forment une palette
 * CATÉGORIELLE (un type = une teinte), seule exception admise aux jetons sémantiques.
 */
export const STEP_KINDS = ["request", "capability", "sequence", "condition", "forEach", "set", "wait", "stop"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const KIND_STYLE: Record<StepKind, { tone: string; dot: string }> = {
  request: { tone: "text-blue-700 dark:text-blue-400", dot: "bg-blue-600" },
  capability: { tone: "text-violet-700 dark:text-violet-400", dot: "bg-violet-600" },
  sequence: { tone: "text-emerald-700 dark:text-emerald-400", dot: "bg-emerald-600" },
  condition: { tone: "text-amber-700 dark:text-amber-400", dot: "bg-amber-600" },
  forEach: { tone: "text-pink-700 dark:text-pink-400", dot: "bg-pink-600" },
  set: { tone: "text-slate-600 dark:text-slate-300", dot: "bg-slate-500" },
  wait: { tone: "text-cyan-700 dark:text-cyan-400", dot: "bg-cyan-600" },
  stop: { tone: "text-red-700 dark:text-red-400", dot: "bg-red-600" },
};

/** Étapes qui appellent le catalogue (les autres sont des étapes de flux). */
export function estAppel(step: BulkStep): boolean {
  const k = step.target.kind;
  return k === "request" || k === "sequence" || k === "capability";
}

/** Tous les alias de l'arbre : sorties, valeurs calculées, éléments de boucle. */
export function aliasDuScenario(steps: BulkStep[]): string[] {
  const alias: string[] = [];
  parcourir(steps, (s) => {
    for (const o of s.outputs) alias.push(o.as);
    if (s.target.kind === "set" || s.target.kind === "forEach") alias.push(s.target.as);
  });
  return alias;
}

/** Premier alias libre de la forme `base`, `base2`… (un alias est unique dans l'arbre). */
function aliasLibre(base: string, pris: string[]): string {
  if (!pris.includes(base)) return base;
  let n = 2;
  while (pris.includes(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

export function nouvelleEtape(kind: StepKind, steps: BulkStep[]): BulkStep {
  const base = { mappings: [], outputs: [], onError: "stopRow" as const };
  const pris = aliasDuScenario(steps);
  switch (kind) {
    case "request":
    case "sequence":
      return { ...base, target: { kind, id: "" } };
    case "capability":
      return { ...base, target: { kind, key: "" } };
    case "wait":
      return { ...base, target: { kind, seconds: 10 } };
    case "condition":
      return { ...base, target: { kind, left: "", operator: "isNotEmpty", right: "", then: [], else: [] } };
    case "forEach":
      return { ...base, target: { kind, items: "", separator: ";", as: aliasLibre("item", pris), steps: [] } };
    case "set":
      return { ...base, target: { kind, as: aliasLibre("value", pris), value: "" } };
    case "stop":
      return { ...base, target: { kind, outcome: "skipped" } };
  }
}

/** Ce qu'affiche le schéma pour une étape : type, titre, résumé. */
export function useDescribeStep(catalogue: CatalogueBulk) {
  const { t } = useTranslation();
  return useCallback(
    (step: BulkStep): FlowNodeView => {
      const k = step.target.kind as StepKind;
      const tone = KIND_STYLE[k].tone;
      const kind = t(`bulk.flow.kinds.${k}`);
      const s = step.target;
      switch (s.kind) {
        case "request":
        case "sequence":
        case "capability": {
          const cible = resoudreCible(s, catalogue);
          return {
            kind: cible.method ? `${kind} · ${cible.method}` : kind,
            tone,
            title: step.name || cible.label || t("bulk.designer.unresolvedStep"),
            sub: cible.solution?.name,
            warning: !cible.label,
          };
        }
        case "wait":
          return { kind, tone, title: step.name || t("bulk.designer.waitLabel", { seconds: s.seconds }) };
        case "condition": {
          const regle = [s.left || "…", t(`bulk.flow.op.${s.operator}`), s.operator === "isEmpty" || s.operator === "isNotEmpty" ? "" : s.right]
            .filter(Boolean)
            .join(" ");
          return { kind, tone, title: step.name || regle, sub: step.name ? regle : undefined, warning: !s.left.trim() };
        }
        case "forEach":
          return {
            kind,
            tone,
            title: step.name || t("bulk.flow.forEachTitle", { as: s.as }),
            sub: t("bulk.flow.forEachSub", { items: s.items || "…", separator: s.separator }),
            warning: !s.items.trim(),
          };
        case "set":
          return { kind, tone, title: step.name || `{${s.as}}`, sub: `= ${s.value}` };
        case "stop":
          return { kind, tone, title: step.name || t(s.outcome === "failed" ? "bulk.flow.stopFailed" : "bulk.flow.stopSkipped") };
      }
    },
    [catalogue, t]
  );
}
