import type { BulkStep } from "@/lib/types";

/**
 * Opérations sur l'arbre d'étapes d'un scénario, sans état ni rendu.
 *
 * Un CHEMIN désigne une étape (`2`, `2.then.0`, `3.steps.1`) — même format que le serveur, qui
 * l'utilise comme clé du plan, des compteurs d'exécution et des échecs. Un chemin de LISTE
 * désigne une liste d'étapes : `""` (niveau principal), `2.then`, `3.steps`.
 */

export type BrancheCle = "then" | "else" | "steps";

export function branches(step: BulkStep): { key: BrancheCle; steps: BulkStep[] }[] {
  const t = step.target;
  if (t.kind === "condition") return [{ key: "then", steps: t.then }, { key: "else", steps: t.else }];
  if (t.kind === "forEach") return [{ key: "steps", steps: t.steps }];
  return [];
}

export function cheminDans(liste: string, index: number): string {
  return liste ? `${liste}.${index}` : String(index);
}

/** Sépare un chemin d'étape en chemin de liste + rang. */
export function decouper(path: string): { liste: string; index: number } {
  const i = path.lastIndexOf(".");
  return i < 0 ? { liste: "", index: Number(path) } : { liste: path.slice(0, i), index: Number(path.slice(i + 1)) };
}

/** La liste désignée par un chemin de liste, ou `undefined`. */
export function listeA(steps: BulkStep[], liste: string): BulkStep[] | undefined {
  if (!liste) return steps;
  const parts = liste.split(".");
  let courante: BulkStep[] = steps;
  for (let i = 0; i < parts.length; i += 2) {
    const step = courante[Number(parts[i])];
    const cle = parts[i + 1] as BrancheCle | undefined;
    const b = step && branches(step).find((x) => x.key === cle);
    if (!b) return undefined;
    courante = b.steps;
  }
  return courante;
}

export function etapeA(steps: BulkStep[], path: string): BulkStep | undefined {
  const { liste, index } = decouper(path);
  return listeA(steps, liste)?.[index];
}

/** Copie de l'arbre où la liste désignée est remplacée par `fn(liste)`. */
function modifierListe(steps: BulkStep[], liste: string, fn: (l: BulkStep[]) => BulkStep[]): BulkStep[] {
  if (!liste) return fn(steps);
  const [tete, cle, ...reste] = liste.split(".");
  const i = Number(tete);
  return steps.map((step, j) => {
    if (j !== i) return step;
    const t = step.target;
    const sous = reste.join(".");
    if (t.kind === "condition" && (cle === "then" || cle === "else")) {
      return { ...step, target: { ...t, [cle]: modifierListe(t[cle], sous, fn) } };
    }
    if (t.kind === "forEach" && cle === "steps") return { ...step, target: { ...t, steps: modifierListe(t.steps, sous, fn) } };
    return step;
  });
}

export function inserer(steps: BulkStep[], liste: string, index: number, step: BulkStep): BulkStep[] {
  return modifierListe(steps, liste, (l) => [...l.slice(0, index), step, ...l.slice(index)]);
}

export function remplacer(steps: BulkStep[], path: string, step: BulkStep): BulkStep[] {
  const { liste, index } = decouper(path);
  return modifierListe(steps, liste, (l) => l.map((s, i) => (i === index ? step : s)));
}

export function supprimer(steps: BulkStep[], path: string): BulkStep[] {
  const { liste, index } = decouper(path);
  return modifierListe(steps, liste, (l) => l.filter((_, i) => i !== index));
}

/**
 * Déplace une étape (avec ses branches) vers une position d'insertion. Refuse de la poser dans
 * son propre sous-arbre. Renvoie le nouvel arbre et le nouveau chemin de l'étape.
 */
export function deplacer(
  steps: BulkStep[],
  from: string,
  liste: string,
  index: number
): { steps: BulkStep[]; path: string } | null {
  if (liste === from || liste.startsWith(`${from}.`)) return null;
  const step = etapeA(steps, from);
  if (!step) return null;
  const src = decouper(from);
  // Retirer d'abord décale les rangs suivants de la même liste, et les chemins qui passent par elle.
  let cible = liste;
  let rang = index;
  if (src.liste === liste && src.index < index) rang -= 1;
  const prefixe = src.liste ? `${src.liste}.` : "";
  if (cible.startsWith(prefixe) && cible !== src.liste) {
    const suite = cible.slice(prefixe.length).split(".");
    const n = Number(suite[0]);
    if (n > src.index) {
      suite[0] = String(n - 1);
      cible = prefixe + suite.join(".");
    }
  }
  const sans = supprimer(steps, from);
  return { steps: inserer(sans, cible, rang, step), path: cheminDans(cible, rang) };
}

/** Visite en profondeur, dans l'ordre du serveur. */
export function parcourir(steps: BulkStep[], visite: (step: BulkStep, path: string, depth: number) => void, liste = "", depth = 0) {
  steps.forEach((step, i) => {
    const path = cheminDans(liste, i);
    visite(step, path, depth);
    for (const b of branches(step)) parcourir(b.steps, visite, `${path}.${b.key}`, depth + 1);
  });
}

/** Toutes les étapes, à plat, dans l'ordre de parcours. */
export function aplatir(steps: BulkStep[]): BulkStep[] {
  const tout: BulkStep[] = [];
  parcourir(steps, (s) => tout.push(s));
  return tout;
}

/** Alias produits AVANT une étape (ordre de parcours) : ceux qu'elle peut lire. */
export function aliasAvant(steps: BulkStep[], path: string): string[] {
  const alias: string[] = [];
  let fini = false;
  parcourir(steps, (step, p) => {
    if (fini) return;
    if (p === path) {
      fini = true;
      return;
    }
    const t = step.target;
    // L'élément courant d'une boucle n'existe que dans son corps.
    if (t.kind === "forEach" && path.startsWith(`${p}.`)) alias.push(t.as);
    if (t.kind === "set") alias.push(t.as);
    for (const o of step.outputs) alias.push(o.as);
  });
  return [...new Set(alias.filter(Boolean))];
}
