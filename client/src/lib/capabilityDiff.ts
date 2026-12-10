/**
 * Diff de deux sorties EXTRAITES de capability (jamais du JSON brut : le contrat de
 * capability garantit une forme stable, c'est là que l'investissement du Lot 1 se rentabilise).
 *
 * Module PUR (aucune dépendance React) : réutilisable et testable en Node.
 */

export type DiffStatus = "both" | "onlyLeft" | "onlyRight" | "different";

export type DiffRow = {
  /** Clé d'appariement stable entre les deux côtés. */
  key: string;
  /** Libellé lisible (nom de l'élément, ou nom du champ pour un objet unique). */
  label: string;
  status: DiffStatus;
  left: unknown;
  right: unknown;
};

/** Sérialisation déterministe (clés triées) pour comparer deux valeurs par égalité structurelle. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(",")}}`;
}

function equalValues(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Clé d'appariement d'un élément de collection : `id` si présent, sinon la valeur sérialisée. */
function itemKey(item: unknown, index: number): string {
  if (isRecord(item)) {
    const id = item.id;
    if (id !== undefined && id !== null && id !== "") return String(id);
  }
  return `#${index}:${stableStringify(item)}`;
}

function itemLabel(item: unknown, fallback: string): string {
  if (isRecord(item)) {
    const name = item.name ?? item.name ?? item.label;
    if (typeof name === "string" && name.trim()) return name;
  }
  return fallback;
}

function statusFor(inLeft: boolean, inRight: boolean, left: unknown, right: unknown): DiffStatus {
  if (inLeft && !inRight) return "onlyLeft";
  if (!inLeft && inRight) return "onlyRight";
  return equalValues(left, right) ? "both" : "different";
}

/**
 * Compare deux sorties extraites. Deux cas :
 * - collections (tableaux) : appariement par `id`, une ligne par élément.
 * - objet unique (item/scalar) : une ligne par champ.
 * Le tri place les différences en tête (onlyLeft/onlyRight/different avant both).
 */
export function diffExtracted(left: unknown, right: unknown): DiffRow[] {
  const leftIsArray = Array.isArray(left);
  const rightIsArray = Array.isArray(right);

  let rows: DiffRow[];

  if (leftIsArray || rightIsArray) {
    const leftMap = new Map<string, unknown>();
    const rightMap = new Map<string, unknown>();
    (leftIsArray ? (left as unknown[]) : []).forEach((item, i) => leftMap.set(itemKey(item, i), item));
    (rightIsArray ? (right as unknown[]) : []).forEach((item, i) => rightMap.set(itemKey(item, i), item));

    const keys = new Set([...leftMap.keys(), ...rightMap.keys()]);
    rows = [...keys].map((key) => {
      const inLeft = leftMap.has(key);
      const inRight = rightMap.has(key);
      const l = leftMap.get(key);
      const r = rightMap.get(key);
      return {
        key,
        label: itemLabel(inLeft ? l : r, key),
        status: statusFor(inLeft, inRight, l, r),
        left: l ?? null,
        right: r ?? null,
      };
    });
  } else {
    // Objet unique (ou scalaire) : diff champ par champ.
    const leftObj = isRecord(left) ? left : {};
    const rightObj = isRecord(right) ? right : {};
    const keys = new Set([...Object.keys(leftObj), ...Object.keys(rightObj)]);
    if (keys.size === 0) {
      // Deux scalaires : une seule ligne « valeur ».
      rows = [
        {
          key: "value",
          label: "value",
          status: statusFor(left !== undefined, right !== undefined, left, right),
          left: left ?? null,
          right: right ?? null,
        },
      ];
    } else {
      rows = [...keys].map((key) => {
        const inLeft = key in leftObj;
        const inRight = key in rightObj;
        return {
          key,
          label: key,
          status: statusFor(inLeft, inRight, leftObj[key], rightObj[key]),
          left: inLeft ? leftObj[key] : null,
          right: inRight ? rightObj[key] : null,
        };
      });
    }
  }

  const order: Record<DiffStatus, number> = { onlyLeft: 0, onlyRight: 1, different: 2, both: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || a.label.localeCompare(b.label));
}

/** Compteurs pour l'en-tête du comparateur. */
export function summarizeDiff(rows: DiffRow[]): Record<DiffStatus, number> {
  const summary: Record<DiffStatus, number> = { both: 0, onlyLeft: 0, onlyRight: 0, different: 0 };
  for (const row of rows) summary[row.status] += 1;
  return summary;
}
