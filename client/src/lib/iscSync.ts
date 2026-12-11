import type { IscProfileScan, IscScanCell } from "./visualizers";

/** Attribut en écart sur au moins une cible, avec les identités concernées. */
export type SyncGroup = {
  attr: string;
  label: string;
  identities: { id: string; name: string }[];
  /** Une cellule liste moins d'identités qu'elle n'en compte (200 noms au plus par cellule). */
  truncated: boolean;
  /** Au moins une cible en écart est alimentée par la synchronisation d'attributs (mécanisme S). */
  bySync: boolean;
};

/**
 * Attributs à synchroniser, tirés d'un balayage : seules les colonnes cibles comptent — l'écart
 * identité ↔ origine relève d'un rafraîchissement d'identité, pas de la synchronisation.
 */
export function syncGroups(rows: IscProfileScan["rows"], visible: (c: IscScanCell) => boolean = () => true): SyncGroup[] {
  const out: SyncGroup[] = [];
  for (const r of rows) {
    const cells = r.cells.filter((c) => c.sourceId && visible(c) && c.counts.bad + c.counts.drift > 0);
    if (!cells.length) continue;
    const ids = new Map<string, string>();
    for (const c of cells) for (const x of c.issues) ids.set(x.id, x.name);
    out.push({
      attr: r.attr,
      label: r.displayName ?? r.attr,
      identities: [...ids].map(([id, name]) => ({ id, name })),
      truncated: cells.some((c) => c.counts.bad + c.counts.drift > c.issues.length),
      bySync: cells.some((c) => c.mechanisms.includes("S")),
    });
  }
  return out;
}

/** Identités en écart sur l'un au moins des attributs choisis, sans doublon, par nom. */
export function syncCandidates(groups: SyncGroup[], attrs: string[]): { id: string; name: string }[] {
  const m = new Map<string, string>();
  for (const g of groups) if (attrs.includes(g.attr)) for (const x of g.identities) m.set(x.id, x.name);
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
