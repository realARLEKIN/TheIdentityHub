/**
 * Critères de date des widgets : lecture des dates de la donnée et des références relatives
 * (« today - 30d »).
 *
 * Module PUR, sans dépendance : il est recopié côté client (`client/src/lib/dateCriteria.ts`)
 * pour afficher la date calculée pendant la saisie. Toute modification doit être reportée
 * dans les deux fichiers — `server/src/lib/dateCriteria.test.ts` les compare sur un jeu de vecteurs.
 *
 * Choix structurants (cf. spécification, « Critères de date ») :
 * - l'ISO 8601 est toujours accepté, car univoque ;
 * - une date jour/mois ambiguë (`03/04/2026`) n'est JAMAIS devinée en lecture automatique ;
 * - tout est calculé en heure LOCALE du poste, sauf une date portant un fuseau explicite.
 */

export const DATE_OPERATORS = ["date_before", "date_after", "date_on_or_before", "date_on_or_after", "date_on"] as const;
export type DateOperator = (typeof DATE_OPERATORS)[number];

export const DATE_FORMATS = ["auto", "dmy", "mdy", "ymd", "unix_s", "unix_ms"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export function isDateOperator(operateur: string): operateur is DateOperator {
  return (DATE_OPERATORS as readonly string[]).includes(operateur);
}

/** Une date lue dans la donnée. `jour` : jour civil LOCAL, `AAAA-MM-JJ`. */
export type LectureDate = { instant: number; jour: string };

/** Référence résolue. `precision` dit si la comparaison porte sur des jours ou des instants. */
export type ReferenceDate = { instant: number; jour: string; precision: "jour" | "instant" };

const pad = (n: number, largeur = 2) => String(n).padStart(largeur, "0");

function jourLocal(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Nombre de jours d'un mois (1–12). */
function joursDansMois(annee: number, mois: number): number {
  return new Date(annee, mois, 0).getDate();
}

/** Composantes hors bornes (31/02, 25:00…) : `false`, plutôt qu'un débordement silencieux de `Date`. */
function composantesValides(a: number, m: number, j: number, h: number, mi: number, s: number): boolean {
  return m >= 1 && m <= 12 && j >= 1 && j <= joursDansMois(a, m) && h <= 23 && mi <= 59 && s <= 59;
}

function lecture(d: Date): LectureDate {
  return { instant: d.getTime(), jour: jourLocal(d) };
}

const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i;
const RE_NUMERIQUE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

function lireIso(texte: string): LectureDate | null {
  const m = RE_ISO.exec(texte);
  if (!m) return null;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [h, mi, s] = [Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  if (!composantesValides(a, mo, j, h, mi, s)) return null;

  if (m[7]) {
    // Fuseau explicite : l'instant est absolu, indépendant du poste.
    let decalageMinutes = 0;
    if (m[7].toUpperCase() !== "Z") {
      const signe = m[7][0] === "-" ? -1 : 1;
      const chiffres = m[7].slice(1).replace(":", "");
      decalageMinutes = signe * (Number(chiffres.slice(0, 2)) * 60 + Number(chiffres.slice(2, 4)));
    }
    const instant = Date.UTC(a, mo - 1, j, h, mi, s) - decalageMinutes * 60_000;
    return lecture(new Date(instant));
  }
  return lecture(new Date(a, mo - 1, j, h, mi, s));
}

function lireNumerique(texte: string, format: "auto" | "dmy" | "mdy" | "ymd"): LectureDate | null {
  const m = RE_NUMERIQUE.exec(texte);
  if (!m) return null;
  const [p1, p2, p3] = [m[1], m[2], m[3]];
  let a: number;
  let mo: number;
  let j: number;

  if (p1.length === 4) {
    // Année en tête : seule la lecture année-mois-jour est plausible, quel que soit le format.
    [a, mo, j] = [Number(p1), Number(p2), Number(p3)];
  } else if (p3.length === 4) {
    if (format === "ymd") return null;
    const x = Number(p1);
    const y = Number(p2);
    if (format === "dmy") [j, mo] = [x, y];
    else if (format === "mdy") [mo, j] = [x, y];
    else if (x > 12 && y <= 12) [j, mo] = [x, y];
    else if (y > 12 && x <= 12) [mo, j] = [x, y];
    else if (x === y) [j, mo] = [x, y];
    // Lecture automatique ambiguë (03/04/2026) : refusée, jamais devinée.
    else return null;
    a = Number(p3);
  } else {
    // Année sur deux chiffres : refusée partout (« 26 » = 1926 ou 2026 ?).
    return null;
  }

  const [h, mi, s] = [Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  if (!composantesValides(a, mo, j, h, mi, s)) return null;
  return lecture(new Date(a, mo - 1, j, h, mi, s));
}

/**
 * Lit une valeur de la donnée comme date, selon le format du critère. `null` si ce n'est pas
 * une date lisible : le critère n'est alors pas satisfait.
 */
export function lireDate(valeur: unknown, format: DateFormat = "auto"): LectureDate | null {
  if (valeur === null || valeur === undefined || typeof valeur === "boolean") return null;

  if (format === "unix_s" || format === "unix_ms") {
    const n =
      typeof valeur === "number"
        ? valeur
        : typeof valeur === "string" && /^-?\d+(\.\d+)?$/.test(valeur.trim())
          ? Number(valeur.trim())
          : Number.NaN;
    if (!Number.isFinite(n)) return null;
    const d = new Date(format === "unix_s" ? n * 1000 : n);
    return Number.isNaN(d.getTime()) ? null : lecture(d);
  }

  // Hors horodatage, un nombre n'est pas une date : 20260915 n'est pas un jour.
  if (typeof valeur !== "string") return null;
  const texte = valeur.trim();
  return lireIso(texte) ?? lireNumerique(texte, format);
}

const RE_DECALAGE = /\s*([+-])\s*(\d+)\s*(min|mo|h|d|w|y)\s*$/i;

function ajouterMois(d: Date, n: number): Date {
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const annee = Math.floor(total / 12);
  const mois = total - annee * 12;
  // Borné à la fin du mois d'arrivée : 31 janvier + 1 mois = dernier jour de février.
  const jour = Math.min(d.getDate(), joursDansMois(annee, mois + 1));
  return new Date(annee, mois, jour, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

function decaler(d: Date, n: number, unite: string): Date {
  switch (unite) {
    case "min":
      return new Date(d.getTime() + n * 60_000);
    case "h":
      return new Date(d.getTime() + n * 3_600_000);
    case "d":
    case "w": {
      // Calendaire, pas 24 h fixes : un changement d'heure ne décale pas l'heure locale.
      const r = new Date(d.getTime());
      r.setDate(r.getDate() + (unite === "w" ? 7 * n : n));
      return r;
    }
    case "mo":
      return ajouterMois(d, n);
    default:
      return ajouterMois(d, 12 * n);
  }
}

/**
 * Résout la valeur d'un critère de date : `today`, `now` ou une date littérale, suivie de
 * décalages `± N unité`. `null` si l'expression n'est pas comprise.
 */
export function resoudreReference(expression: string, format: DateFormat, maintenant: Date): ReferenceDate | null {
  let reste = expression.trim();
  const decalages: { n: number; unite: string }[] = [];
  for (let m = RE_DECALAGE.exec(reste); m; m = RE_DECALAGE.exec(reste)) {
    decalages.unshift({ n: (m[1] === "-" ? -1 : 1) * Number(m[2]), unite: m[3].toLowerCase() });
    reste = reste.slice(0, m.index).trim();
  }
  if (!reste) return null;

  let base: Date;
  let precision: ReferenceDate["precision"];
  const motCle = reste.toLowerCase();
  if (motCle === "today") {
    base = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
    precision = "jour";
  } else if (motCle === "now") {
    base = new Date(maintenant.getTime());
    precision = "instant";
  } else {
    // Littéral : ISO toujours, sinon selon le format du critère (jamais un horodatage Unix,
    // qu'on ne saisit pas à la main).
    const lu = lireIso(reste) ?? (format === "unix_s" || format === "unix_ms" ? null : lireNumerique(reste, format));
    if (!lu) return null;
    base = new Date(lu.instant);
    precision = /\d{1,2}:\d{2}/.test(reste) ? "instant" : "jour";
  }

  for (const { n, unite } of decalages) {
    if (unite === "min" || unite === "h") precision = "instant";
    base = decaler(base, n, unite);
  }
  return { instant: base.getTime(), jour: jourLocal(base), precision };
}

/**
 * Compare une date de la donnée à la référence. Une référence au JOUR compare des jours
 * civils — « au plus tard aujourd'hui » inclut tout aujourd'hui ; `date_on` compare toujours
 * des jours.
 */
export function comparerDates(operateur: DateOperator, donnee: LectureDate, reference: ReferenceDate): boolean {
  if (operateur === "date_on") return donnee.jour === reference.jour;
  if (reference.precision === "jour") {
    const [a, b] = [donnee.jour, reference.jour];
    if (operateur === "date_before") return a < b;
    if (operateur === "date_after") return a > b;
    if (operateur === "date_on_or_before") return a <= b;
    return a >= b;
  }
  const [a, b] = [donnee.instant, reference.instant];
  if (operateur === "date_before") return a < b;
  if (operateur === "date_after") return a > b;
  if (operateur === "date_on_or_before") return a <= b;
  return a >= b;
}
