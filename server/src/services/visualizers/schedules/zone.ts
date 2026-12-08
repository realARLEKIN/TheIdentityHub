/**
 * Fuseaux horaires sans dépendance : passage d'une heure « murale » d'un fuseau (ce qu'écrit une
 * planification : 05:00 Europe/Paris) à un instant, et d'un instant à l'heure murale d'un autre
 * fuseau (celui de l'affichage). Les changements d'heure sont pris en compte par Intl.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    formatters.set(tz, f);
  }
  return f;
}

/** Abréviations encore rencontrées dans les planifications (« CST ») ramenées à un fuseau IANA. */
const ALIASES: Record<string, string> = {
  CST: "America/Chicago",
  CDT: "America/Chicago",
  EST: "America/New_York",
  EDT: "America/New_York",
  MST: "America/Denver",
  MDT: "America/Denver",
  PST: "America/Los_Angeles",
  PDT: "America/Los_Angeles",
  GMT: "UTC",
  Z: "UTC",
};

/** Fuseau IANA utilisable, ou null si inconnu. */
export function normalizeZone(tz: string | null | undefined): string | null {
  const v = tz?.trim();
  if (!v) return null;
  const candidate = ALIASES[v.toUpperCase()] ?? v;
  try {
    formatter(candidate).format(0);
    return candidate;
  } catch {
    return null;
  }
}

export type Wall = { y: number; m: number; d: number; h: number; mi: number };

export function instantToWall(instant: number, tz: string): Wall {
  const parts = Object.fromEntries(formatter(tz).formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), h: Number(parts.hour) % 24, mi: Number(parts.minute) };
}

/** Décalage du fuseau à cet instant, en minutes (UTC+1 → 60). */
function offset(instant: number, tz: string): number {
  const w = instantToWall(instant, tz);
  return Math.round((Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - Math.floor(instant / 60000) * 60000) / 60000);
}

/** Instant d'une heure murale ; une heure sautée au passage à l'heure d'été glisse d'une heure. */
export function wallToInstant(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = guess - offset(guess, tz) * 60000;
  const second = guess - offset(first, tz) * 60000;
  return second;
}

/** Jour suivant / précédent d'une date murale (sans fuseau). */
export function addDays(y: number, m: number, d: number, n: number): [number, number, number] {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
}

export const isoDate = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
