import { formatXml } from "./xml";
import { isStructuredComparable, type CompareSideState } from "./compareSource";

/**
 * Diff ligne à ligne CÔTE À CÔTE du comparateur de la Toolbox.
 *
 * Module pur, sans dépendance : une plus longue sous-séquence commune (LCS) est un algorithme
 * raisonnable à écrire soi-même à cette échelle — même choix de principe que Levenshtein (Lot E).
 *
 * Trois étages :
 *  1. `toDiffText` — le texte comparé, éventuellement NORMALISÉ (cf. plus bas) ;
 *  2. `diffSideBySide` — les lignes en vis-à-vis : identiques, retirées, ajoutées, ou modifiées
 *     quand une ligne retirée et une ligne ajoutée se ressemblent assez pour être une même ligne
 *     retouchée ;
 *  3. `charSegments` / `foldRows` — le surlignage au caractère d'une ligne modifiée, et le repli
 *     des longues séries de lignes identiques.
 */

// ---------------------------------------------------------------------------------------------
// Normalisation JSON — sans JSON.parse
// ---------------------------------------------------------------------------------------------

/*
 * « Ignorer la mise en forme » : deux JSON identiques mais indentés ou espacés différemment
 * (3 espaces contre 2, `"clé":valeur` contre `"clé": valeur`) ne doivent produire AUCUNE ligne de
 * différence. Le texte est donc réimprimé dans une forme unique avant comparaison.
 *
 * Réimprimé à partir du TEXTE, par un petit analyseur qui garde chaque élément tel qu'il est écrit,
 * et non par `JSON.parse` + `JSON.stringify`. L'aller-retour par une valeur JavaScript MASQUERAIT
 * de vraies différences : une clé en double est silencieusement écrasée par la dernière, un entier
 * au-delà de 2⁵³ est arrondi (deux identifiants différents deviennent égaux). Pour un comparateur,
 * cacher une vraie différence est pire qu'en montrer une fausse — ici seuls les espaces changent,
 * clés, nombres et chaînes (échappements compris) sont recopiés à l'identique.
 */

type JsonNoeud =
  | { t: "obj"; entrees: { cle: string; valeur: JsonNoeud }[] }
  | { t: "tab"; elements: JsonNoeud[] }
  | { t: "lit"; brut: string };

function analyserJson(texte: string): JsonNoeud {
  let i = 0;
  const espaces = () => {
    while (i < texte.length && (texte[i] === " " || texte[i] === "\t" || texte[i] === "\n" || texte[i] === "\r")) i++;
  };
  const erreur = () => new Error(`JSON inattendu à la position ${i}`);

  const chaine = (): string => {
    const debut = i++;
    while (i < texte.length && texte[i] !== '"') i += texte[i] === "\\" ? 2 : 1;
    if (i >= texte.length) throw erreur();
    i++;
    return texte.slice(debut, i);
  };

  const valeur = (): JsonNoeud => {
    espaces();
    const c = texte[i];
    if (c === "{") {
      i++;
      const entrees: { cle: string; valeur: JsonNoeud }[] = [];
      espaces();
      if (texte[i] === "}") return i++, { t: "obj", entrees };
      for (;;) {
        espaces();
        if (texte[i] !== '"') throw erreur();
        const cle = chaine();
        espaces();
        if (texte[i++] !== ":") throw erreur();
        entrees.push({ cle, valeur: valeur() });
        espaces();
        if (texte[i] === ",") { i++; continue; }
        if (texte[i] === "}") return i++, { t: "obj", entrees };
        throw erreur();
      }
    }
    if (c === "[") {
      i++;
      const elements: JsonNoeud[] = [];
      espaces();
      if (texte[i] === "]") return i++, { t: "tab", elements };
      for (;;) {
        elements.push(valeur());
        espaces();
        if (texte[i] === ",") { i++; continue; }
        if (texte[i] === "]") return i++, { t: "tab", elements };
        throw erreur();
      }
    }
    if (c === '"') return { t: "lit", brut: chaine() };
    // Nombre, true, false, null : recopiés tels qu'écrits — un « 1.0 » reste « 1.0 ».
    const debut = i;
    while (i < texte.length && /[-+.0-9a-zA-Z]/.test(texte[i])) i++;
    if (i === debut) throw erreur();
    return { t: "lit", brut: texte.slice(debut, i) };
  };

  const racine = valeur();
  espaces();
  if (i !== texte.length) throw erreur();
  return racine;
}

/** Au-delà, un tableau de valeurs simples repasse sur plusieurs lignes. */
const LARGEUR_TABLEAU_EN_LIGNE = 60;

function imprimerJson(noeud: JsonNoeud, niveau: number, trierCles: boolean): string {
  const retrait = "  ".repeat(niveau);
  const retraitEnfant = "  ".repeat(niveau + 1);
  if (noeud.t === "lit") return noeud.brut;

  if (noeud.t === "tab") {
    if (noeud.elements.length === 0) return "[]";
    // Un tableau COURT de valeurs simples reste sur une ligne, comme on l'écrit à la main :
    // `["true", true]` éclaté sur quatre lignes se lirait plus mal et décalerait toute la
    // numérotation par rapport au fichier d'origine.
    if (noeud.elements.every((e) => e.t === "lit")) {
      const enLigne = `[${noeud.elements.map((e) => (e as { brut: string }).brut).join(", ")}]`;
      if (enLigne.length <= LARGEUR_TABLEAU_EN_LIGNE) return enLigne;
    }
    return `[\n${noeud.elements.map((e) => retraitEnfant + imprimerJson(e, niveau + 1, trierCles)).join(",\n")}\n${retrait}]`;
  }

  if (noeud.entrees.length === 0) return "{}";
  let entrees = noeud.entrees;
  if (trierCles) {
    // Tri STABLE sur la clé décodée : deux clés en double restent côte à côte, dans leur ordre
    // d'origine — un doublon reste visible, il n'est pas fondu.
    const decodee = (cle: string) => {
      try {
        return JSON.parse(cle) as string;
      } catch {
        return cle;
      }
    };
    entrees = [...entrees].sort((a, b) => {
      const x = decodee(a.cle);
      const y = decodee(b.cle);
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }
  return `{\n${entrees.map((e) => `${retraitEnfant}${e.cle}: ${imprimerJson(e.valeur, niveau + 1, trierCles)}`).join(",\n")}\n${retrait}}`;
}

/** Forme canonique d'un texte JSON, ou `null` s'il ne se laisse pas analyser. */
export function normalizeJsonText(texte: string, ignoreKeyOrder: boolean): string | null {
  try {
    return imprimerJson(analyserJson(texte), 0, ignoreKeyOrder);
  } catch {
    return null;
  }
}

export type TextDiffOptions = { ignoreFormatting: boolean; ignoreKeyOrder: boolean };

/**
 * Texte réellement comparé pour un côté.
 *
 * Avec `ignoreFormatting`, un côté JSON est réimprimé dans la forme canonique : le texte collé
 * s'il existe (fidèle à ce qui a été écrit), sinon la valeur obtenue par appel API. L'appelant ne
 * l'active que si les DEUX côtés sont du JSON — normaliser un seul côté comparerait une forme
 * canonique à un texte brut, et toutes les lignes différeraient.
 *
 * Sans, comportement d'origine : un XML est repassé par le formatter (deux XML équivalents mais
 * mis en forme différemment donneraient sinon un diff illisible), le reste est comparé tel quel.
 */
export function toDiffText(side: CompareSideState, options: TextDiffOptions): string {
  if (options.ignoreFormatting && isStructuredComparable(side.comparable)) {
    const normalise = normalizeJsonText(side.raw ?? JSON.stringify(side.comparable), options.ignoreKeyOrder);
    if (normalise !== null) return normalise;
  }
  if (side.raw !== null) {
    if (side.format === "xml") {
      const formatted = formatXml(side.raw, { indent: "  " });
      return formatted.ok ? formatted.value : side.raw;
    }
    return side.raw;
  }
  if (typeof side.comparable === "string") return side.comparable;
  return JSON.stringify(side.comparable, null, 2);
}

// ---------------------------------------------------------------------------------------------
// Lignes en vis-à-vis
// ---------------------------------------------------------------------------------------------

export type DiffLineRef = { num: number; text: string };
export type SideBySideRow =
  | { type: "equal"; left: DiffLineRef; right: DiffLineRef }
  | { type: "modified"; left: DiffLineRef; right: DiffLineRef }
  | { type: "removed"; left: DiffLineRef }
  | { type: "added"; right: DiffLineRef };

/** Fins de ligne Windows ramenées à `\n`, saut de ligne final ignoré — il n'est pas une ligne. */
function decouper(texte: string): string[] {
  const t = texte.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  return t === "" ? [] : t.split("\n");
}

type Op = { t: "=" | "-" | "+"; i: number; j: number };

/**
 * LCS classique, table en `Uint32Array` (le tableau de tableaux de nombres d'origine pesait
 * plusieurs fois plus lourd). O(n·m) en temps et en mémoire : l'appelant retire d'abord les
 * lignes communes de début et de fin, ce qui ramène la plupart des comparaisons réelles — un
 * fichier dont seul le milieu change — à une table minuscule.
 */
function lcs<T>(a: T[], b: T[]): Op[] {
  const n = a.length;
  const m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push({ t: "=", i: i++, j: j++ });
    else if (table[i + 1][j] >= table[i][j + 1]) ops.push({ t: "-", i: i++, j });
    else ops.push({ t: "+", i, j: j++ });
  }
  while (i < n) ops.push({ t: "-", i: i++, j });
  while (j < m) ops.push({ t: "+", i, j: j++ });
  return ops;
}

/** Ressemblance par paires de caractères (coefficient de Dice) : linéaire, quelle que soit la ligne. */
function dice(x: string, y: string): number {
  const paires = new Map<string, number>();
  for (let k = 0; k < x.length - 1; k++) {
    const p = x.slice(k, k + 2);
    paires.set(p, (paires.get(p) ?? 0) + 1);
  }
  let communes = 0;
  for (let k = 0; k < y.length - 1; k++) {
    const p = y.slice(k, k + 2);
    const reste = paires.get(p);
    if (reste) {
      communes++;
      paires.set(p, reste - 1);
    }
  }
  return (2 * communes) / (x.length - 1 + (y.length - 1));
}

/**
 * Deux lignes sont « la même ligne retouchée » si elles ne diffèrent que par leur retrait, ou se
 * ressemblent assez. Les très courtes (`}` contre `},`) n'ont pas de paires à comparer : on les
 * juge sur leurs caractères communs, ce qui reste instantané à cette taille.
 */
function semblables(x: string, y: string): boolean {
  const a = x.trim();
  const b = y.trim();
  if (a === b) return true;
  if (!a || !b) return false;
  if (Math.min(a.length, b.length) < 4) {
    const communs = lcs([...a], [...b]).filter((op) => op.t === "=").length;
    return (2 * communs) / (a.length + b.length) >= 0.6;
  }
  return dice(a, b) >= 0.6;
}

/**
 * Nombre de lignes ajoutées examinées pour trouver le vis-à-vis d'une ligne retirée. Assez large
 * pour enjamber un bloc inséré entre deux lignes retouchées, assez court pour que l'alignement
 * reste linéaire sur un gros fichier.
 */
const FENETRE_ALIGNEMENT = 20;

/**
 * Dans un bloc de changement, une ligne retirée et une ligne ajoutée SEMBLABLES sont posées en
 * vis-à-vis (ligne modifiée, différence surlignée au caractère) ; les autres restent seules, face à
 * une case vide. C'est ce qui aligne les deux volets — sans cela, un bloc de changement s'affichait
 * comme toutes ses suppressions puis tous ses ajouts.
 */
function aligner(retirees: number[], ajoutees: number[], a: string[], b: string[], sortie: SideBySideRow[]) {
  let j = 0;
  for (const ia of retirees) {
    let trouve = -1;
    for (let k = j; k < Math.min(ajoutees.length, j + FENETRE_ALIGNEMENT); k++) {
      if (semblables(a[ia], b[ajoutees[k]])) {
        trouve = k;
        break;
      }
    }
    if (trouve === -1) {
      sortie.push({ type: "removed", left: { num: ia + 1, text: a[ia] } });
      continue;
    }
    while (j < trouve) {
      const ib = ajoutees[j++];
      sortie.push({ type: "added", right: { num: ib + 1, text: b[ib] } });
    }
    const ib = ajoutees[j++];
    sortie.push({ type: "modified", left: { num: ia + 1, text: a[ia] }, right: { num: ib + 1, text: b[ib] } });
  }
  while (j < ajoutees.length) {
    const ib = ajoutees[j++];
    sortie.push({ type: "added", right: { num: ib + 1, text: b[ib] } });
  }
}

export function diffSideBySide(texteGauche: string, texteDroite: string): SideBySideRow[] {
  const a = decouper(texteGauche);
  const b = decouper(texteDroite);
  const egale = (i: number, j: number): SideBySideRow => ({
    type: "equal",
    left: { num: i + 1, text: a[i] },
    right: { num: j + 1, text: b[j] },
  });

  // Lignes communes de début et de fin, retirées avant la LCS : sa table ne porte plus que sur
  // la partie qui change.
  let debut = 0;
  while (debut < a.length && debut < b.length && a[debut] === b[debut]) debut++;
  let finA = a.length;
  let finB = b.length;
  while (finA > debut && finB > debut && a[finA - 1] === b[finB - 1]) {
    finA--;
    finB--;
  }

  const lignes: SideBySideRow[] = [];
  for (let k = 0; k < debut; k++) lignes.push(egale(k, k));

  let retirees: number[] = [];
  let ajoutees: number[] = [];
  const vider = () => {
    if (retirees.length || ajoutees.length) aligner(retirees, ajoutees, a, b, lignes);
    retirees = [];
    ajoutees = [];
  };
  for (const op of lcs(a.slice(debut, finA), b.slice(debut, finB))) {
    if (op.t === "=") {
      vider();
      lignes.push(egale(op.i + debut, op.j + debut));
    } else if (op.t === "-") retirees.push(op.i + debut);
    else ajoutees.push(op.j + debut);
  }
  vider();

  for (let k = 0; k < a.length - finA; k++) lignes.push(egale(finA + k, finB + k));
  return lignes;
}

export function summarizeSideBySide(rows: SideBySideRow[]) {
  let equal = 0;
  let removed = 0;
  let added = 0;
  for (const r of rows) {
    if (r.type === "equal") equal++;
    else if (r.type === "removed") removed++;
    else if (r.type === "added") added++;
    else {
      // Une ligne modifiée compte des deux côtés, comme dans DiffChecker : elle est à la fois
      // une suppression (l'ancienne version) et un ajout (la nouvelle).
      removed++;
      added++;
    }
  }
  return { equal, removed, added };
}

// ---------------------------------------------------------------------------------------------
// Surlignage au caractère et repli
// ---------------------------------------------------------------------------------------------

export type DiffSegment = { text: string; changed: boolean };

/** Au-delà de ce produit de longueurs, la ligne est marquée entière : la LCS deviendrait lente. */
const PLAFOND_SURLIGNAGE = 250_000;

function fusionner(caracteres: { c: string; changed: boolean }[]): DiffSegment[] {
  const out: DiffSegment[] = [];
  for (const { c, changed } of caracteres) {
    const dernier = out[out.length - 1];
    if (dernier && dernier.changed === changed) dernier.text += c;
    else out.push({ text: c, changed });
  }
  return out;
}

/**
 * Ce qui diffère entre les deux versions d'une ligne modifiée — et seulement cela. Sur `}` contre
 * `},`, seule la virgule ressort. Itère sur les caractères réels (`Array.from`) et non sur les
 * unités UTF-16 : un émoji ou un caractère hors plan de base ne se coupe pas en deux.
 */
export function charSegments(gauche: string, droite: string): { left: DiffSegment[]; right: DiffSegment[] } {
  const a = Array.from(gauche);
  const b = Array.from(droite);
  if (a.length * b.length > PLAFOND_SURLIGNAGE) {
    return { left: [{ text: gauche, changed: true }], right: [{ text: droite, changed: true }] };
  }
  const g: { c: string; changed: boolean }[] = [];
  const d: { c: string; changed: boolean }[] = [];
  for (const op of lcs(a, b)) {
    if (op.t === "=") {
      g.push({ c: a[op.i], changed: false });
      d.push({ c: b[op.j], changed: false });
    } else if (op.t === "-") g.push({ c: a[op.i], changed: true });
    else d.push({ c: b[op.j], changed: true });
  }
  return { left: fusionner(g), right: fusionner(d) };
}

export type DiffViewItem = { kind: "row"; row: SideBySideRow } | { kind: "fold"; start: number; count: number };

/**
 * « Différences uniquement » : les longues séries de lignes identiques sont REPLIÉES, en gardant
 * `contexte` lignes autour de chaque différence, et non plus retirées. Les retirer laissait des
 * lignes orphelines sans rien pour les situer dans le fichier ; un pli se déplie d'un clic.
 */
export function foldRows(rows: SideBySideRow[], contexte: number, deplies: ReadonlySet<number>): DiffViewItem[] {
  const items: DiffViewItem[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].type !== "equal") {
      items.push({ kind: "row", row: rows[i++] });
      continue;
    }
    let fin = i;
    while (fin < rows.length && rows[fin].type === "equal") fin++;
    const avant = i === 0 ? 0 : contexte;
    const apres = fin === rows.length ? 0 : contexte;
    const caches = fin - i - avant - apres;
    // Un pli d'une seule ligne prendrait autant de place que la ligne elle-même.
    if (caches > 1 && !deplies.has(i)) {
      for (let k = i; k < i + avant; k++) items.push({ kind: "row", row: rows[k] });
      items.push({ kind: "fold", start: i, count: caches });
      for (let k = fin - apres; k < fin; k++) items.push({ kind: "row", row: rows[k] });
    } else {
      for (let k = i; k < fin; k++) items.push({ kind: "row", row: rows[k] });
    }
    i = fin;
  }
  return items;
}
