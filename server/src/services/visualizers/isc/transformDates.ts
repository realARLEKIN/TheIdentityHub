/**
 * Dates des transforms ISC (dateFormat, dateMath, dateCompare), recalculées hors du tenant.
 *
 * ISC s'appuie sur SimpleDateFormat (Java) : on en reprend les lettres courantes, en lecture
 * comme en écriture. Tout est en UTC, le fuseau du service ISC. Une lettre non reprise rend
 * le format « non recalculable » plutôt qu'une valeur approximative.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Écart entre l'époque Windows (1601) et l'époque Unix, en millisecondes. */
const WIN32_OFFSET_MS = 11644473600000n;

const NAMED: Record<string, string> = {
  ISO8601: "yyyy-MM-dd'T'HH:mm:ss.SSSZ",
  LDAP: "yyyyMMddHHmmss.Z",
  PEOPLE_SOFT: "MM/dd/yyyy",
};

type Token = { letter: string; count: number } | { literal: string };

function tokenize(pattern: string): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < pattern.length; ) {
    const c = pattern[i];
    if (c === "'") {
      // '' = apostrophe ; 'texte' = littéral
      if (pattern[i + 1] === "'") {
        out.push({ literal: "'" });
        i += 2;
        continue;
      }
      const end = pattern.indexOf("'", i + 1);
      const stop = end === -1 ? pattern.length : end;
      out.push({ literal: pattern.slice(i + 1, stop).replace(/''/g, "'") });
      i = stop + 1;
    } else if (/[A-Za-z]/.test(c)) {
      let j = i;
      while (pattern[j] === c) j++;
      out.push({ letter: c, count: j - i });
      i = j;
    } else {
      out.push({ literal: c });
      i++;
    }
  }
  return out;
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");
const NUMERIC = new Set(["y", "M", "d", "H", "h", "k", "K", "m", "s", "S", "D", "u"]);

/** Date (ms UTC) écrite selon un motif SimpleDateFormat ; null si une lettre n'est pas reprise. */
export function formatPattern(ms: number, pattern: string): string | null {
  const d = new Date(ms);
  let out = "";
  for (const t of tokenize(pattern)) {
    if ("literal" in t) {
      out += t.literal;
      continue;
    }
    const n = t.count;
    const h = d.getUTCHours();
    switch (t.letter) {
      case "G": out += "AD"; break;
      case "y": out += n === 2 ? pad(d.getUTCFullYear() % 100, 2) : pad(d.getUTCFullYear(), n); break;
      case "M":
      case "L": out += n >= 4 ? MONTHS[d.getUTCMonth()] : n === 3 ? MONTHS[d.getUTCMonth()].slice(0, 3) : pad(d.getUTCMonth() + 1, n); break;
      case "d": out += pad(d.getUTCDate(), n); break;
      case "D": out += pad(Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1, n); break;
      case "E": out += n >= 4 ? DAYS[d.getUTCDay()] : DAYS[d.getUTCDay()].slice(0, 3); break;
      case "u": out += pad(d.getUTCDay() || 7, n); break;
      case "a": out += h < 12 ? "AM" : "PM"; break;
      case "H": out += pad(h, n); break;
      case "k": out += pad(h || 24, n); break;
      case "K": out += pad(h % 12, n); break;
      case "h": out += pad(h % 12 || 12, n); break;
      case "m": out += pad(d.getUTCMinutes(), n); break;
      case "s": out += pad(d.getUTCSeconds(), n); break;
      case "S": out += pad(d.getUTCMilliseconds(), n); break;
      case "Z": out += "+0000"; break;
      case "X": out += "Z"; break;
      case "z": out += "UTC"; break;
      default: return null;
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (list: string[], short: boolean) => list.map((x) => (short ? x.slice(0, 3) : x)).join("|");

/**
 * Lecture selon un motif SimpleDateFormat (UTC). Comme Java, le texte après la date est ignoré,
 * un champ numérique collé à un autre a la largeur de son motif, et une date hors bornes
 * déborde (31/02 → 03/03). Null si le texte ne suit pas le motif.
 */
export function parsePattern(text: string, pattern: string, now = Date.now()): number | null {
  const tokens = tokenize(pattern);
  const parts: { letter: string; count: number }[] = [];
  let re = "^";
  let unknown = false;
  tokens.forEach((t, i) => {
    if ("literal" in t) {
      re += esc(t.literal);
      return;
    }
    const next = tokens[i + 1];
    const adjacent = next && "letter" in next && NUMERIC.has(next.letter);
    const num = adjacent ? `(\\d{${t.count}})` : "(\\d+)";
    let g: string | null;
    switch (t.letter) {
      case "M":
      case "L": g = t.count >= 3 ? `(${names(MONTHS, t.count === 3)})` : num; break;
      case "E": g = `(${names(DAYS, t.count < 4)})`; break;
      case "a": g = "(AM|PM)"; break;
      case "G": g = "(AD|BC)"; break;
      case "Z":
      case "X": g = "(Z|[+-]\\d{2}:?\\d{2}|[+-]\\d{2})"; break;
      case "z": g = "(UTC|GMT|Z)"; break;
      default: g = NUMERIC.has(t.letter) ? num : null;
    }
    if (g === null) {
      unknown = true;
      return;
    }
    re += g;
    parts.push(t);
  });
  if (unknown) return null;
  const m = new RegExp(re, "i").exec(text.trim());
  if (!m) return null;
  let year = 1970, month = 0, day = 1, hour = 0, minute = 0, second = 0, msec = 0, offsetMin = 0;
  let pm: boolean | null = null;
  let hour12 = false;
  parts.forEach((p, i) => {
    const v = m[i + 1];
    const n = Number(v);
    switch (p.letter) {
      case "y":
        // Année sur deux chiffres : fenêtre Java de 80 ans avant à 20 ans après aujourd'hui.
        if (p.count <= 2 && v.length <= 2) {
          const cur = new Date(now).getUTCFullYear();
          year = 2000 + n > cur + 20 ? 1900 + n : 2000 + n;
        } else year = n;
        break;
      case "M":
      case "L":
        month = p.count >= 3 ? MONTHS.findIndex((x) => x.toLowerCase().startsWith(v.toLowerCase().slice(0, 3))) : n - 1;
        break;
      case "d": day = n; break;
      case "D": month = 0; day = n; break;
      case "H":
      case "k": hour = n % 24; break;
      case "h":
      case "K": hour = n % 12; hour12 = true; break;
      case "a": pm = v.toUpperCase() === "PM"; break;
      case "m": minute = n; break;
      case "s": second = n; break;
      case "S": msec = n; break;
      case "Z":
      case "X": {
        const z = /^([+-])(\d{2}):?(\d{2})?$/.exec(v);
        offsetMin = z ? (z[1] === "-" ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? 0)) : 0;
        break;
      }
    }
  });
  if (hour12 && pm) hour += 12;
  return Date.UTC(year, month, day, hour, minute, second, msec) - offsetMin * 60000;
}

/** Date ISO 8601 (avec ou sans heure, décalage `Z`, `+0000` ou `+00:00`) ; null sinon. */
export function parseIso(text: string): number | null {
  const s = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(s)) return null;
  // Décalages Java (+0000) ou abrégés (-00) remis au format ISO ; seulement après l'heure.
  const fixed = /T/.test(s) ? s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/(T[^+-]*[+-]\d{2})$/, "$1:00") : s;
  // Sans décalage, une date-heure est lue en UTC (fuseau du service ISC).
  const withZone = /T/.test(fixed) && !/(Z|[+-]\d{2}:\d{2})$/i.test(fixed) ? fixed + "Z" : fixed;
  const ms = Date.parse(withZone);
  return Number.isNaN(ms) ? null : ms;
}

/** dateFormat : lecture puis écriture, formats nommés compris. */
export function readDate(text: string, format: string, now = Date.now()): number | null {
  const s = text.trim();
  if (format === "ISO8601") return parseIso(s);
  if (format === "EPOCH_TIME_JAVA") return /^-?\d+$/.test(s) ? Number(s) : null;
  if (format === "EPOCH_TIME_WIN32") return /^\d+$/.test(s) ? Number(BigInt(s) / 10000n - WIN32_OFFSET_MS) : null;
  if (format === "LDAP") {
    // Temps généralisé LDAP : 20200101120000.0Z, 20200101120000Z, 20200101120000.0+0200
    const m = /^(\d{14})(?:\.\d+)?(Z|[+-]\d{4})?$/i.exec(s);
    return m ? parsePattern(m[1] + (m[2] && m[2].toUpperCase() !== "Z" ? m[2] : "+0000"), "yyyyMMddHHmmssZ", now) : null;
  }
  return parsePattern(s, NAMED[format] ?? format, now);
}

export function writeDate(ms: number, format: string): string | null {
  if (format === "ISO8601") return new Date(ms).toISOString();
  if (format === "EPOCH_TIME_JAVA") return String(ms);
  if (format === "EPOCH_TIME_WIN32") return String((BigInt(ms) + WIN32_OFFSET_MS) * 10000n);
  return formatPattern(ms, NAMED[format] ?? format);
}

function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const target = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(d.getUTCFullYear(), target + 1, 0)).getUTCDate();
  // Comme Java : le jour est ramené au dernier jour du mois d'arrivée (31/01 + 1 mois → 28/02).
  return Date.UTC(d.getUTCFullYear(), target, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

const UNIT_MS: Record<string, number> = { w: 604800000, d: 86400000, h: 3600000, m: 60000, s: 1000 };

function truncate(ms: number, unit: string): number {
  const d = new Date(ms);
  const y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate(), h = d.getUTCHours(), mi = d.getUTCMinutes(), s = d.getUTCSeconds();
  switch (unit) {
    case "y": return Date.UTC(y, 0, 1);
    case "M": return Date.UTC(y, mo, 1);
    case "d": return Date.UTC(y, mo, day);
    case "h": return Date.UTC(y, mo, day, h);
    case "m": return Date.UTC(y, mo, day, h, mi);
    default: return Date.UTC(y, mo, day, h, mi, s);
  }
}

const shift = (ms: number, n: number, unit: string) => (unit === "y" ? addMonths(ms, n * 12) : unit === "M" ? addMonths(ms, n) : ms + n * UNIT_MS[unit]);

/**
 * dateMath : `now` ou la date d'entrée, puis les opérations dans l'ordre (+1y, -3d, /h…).
 * Résultat en ms, ou null si l'expression est invalide (arrondi à la semaine compris, refusé par ISC).
 */
export function dateMath(expression: string, input: number | null, roundUp: boolean, now = Date.now()): number | null {
  const m = /^\s*(now)?(.*?)\s*$/.exec(expression)!;
  const ops = m[2];
  if (!/^(?:[+-]\d+[yMwdhms]|\/[yMdhms])*$/.test(ops)) return null;
  let ms = m[1] ? now : input;
  if (ms === null) return null;
  for (const op of ops.matchAll(/([+-])(\d+)([yMwdhms])|\/([yMdhms])/g)) {
    if (op[4]) {
      const t = truncate(ms, op[4]);
      ms = roundUp ? shift(t, 1, op[4]) : t;
    } else ms = shift(ms, (op[1] === "-" ? -1 : 1) * Number(op[2]), op[3]);
  }
  return ms;
}

/** Sortie de dateMath : yyyy-MM-dd'T'HH:mm (UTC). */
export const dateMathOutput = (ms: number) => formatPattern(ms, "yyyy-MM-dd'T'HH:mm")!;

/** Deux valeurs désignant le même instant (dates ISO écrites différemment : `Z`, `+0000`, millisecondes). */
export function sameInstant(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string" || !/T/.test(a) || !/T/.test(b)) return false;
  const x = parseIso(a);
  const y = parseIso(b);
  return x !== null && x === y;
}
