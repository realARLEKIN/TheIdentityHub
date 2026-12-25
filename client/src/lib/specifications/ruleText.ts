import type { TFunction } from "i18next";
import type { TenantFacts } from "./types";

type Rule = TenantFacts["attributes"][number]["rules"][string];
/** Une règle lue, en phrases : une correspondance simple se lit « Source: attribut ». */
export function ruleText({ steps, inputs }: Pick<Rule, "steps" | "inputs">, t: TFunction): string {
  if (steps.length === 1 && steps[0].key.endsWith(".accountAttribute")) return inputs[0] ?? String(steps[0].params.label).replace(".", ": ");
  const previous = t("specifications.draft.previous");
  return steps.map((s) => t(s.key, Object.fromEntries(Object.entries(s.params).map(([k, v]) => [k, v === "@previous" ? previous : v])))).join(" ");
}
