/**
 * Expressions cron des plateformes, lues pour les placer sur un agenda.
 *
 * Deux saveurs :
 *   - `quartz` (planifications de sources SailPoint ISC, déclencheurs Saviynt) : secondes minutes
 *     heures jour-du-mois mois jour-de-semaine [année], `?` pour « sans objet », jours 1 = dimanche ;
 *   - `unix` (déclencheurs SCHEDULED des workflows ISC) : minutes heures jour-du-mois mois
 *     jour-de-semaine, jours 0 (ou 7) = dimanche, raccourcis @hourly / @daily / @weekly / @monthly.
 * Les formes `L`, `W` et `#` (dernier jour, jour ouvré, n-ième jour) ne sont pas lues : l'expression
 * est alors signalée comme non interprétée plutôt que placée à tort.
 */

export type CronFlavor = "quartz" | "unix";

export type Cron = {
  minutes: number[];
  hours: number[];
  /** Jours du mois 1-31. */
  days: Set<number>;
  /** Mois 1-12. */
  months: Set<number>;
  /** Jours de semaine, 0 = dimanche (comme Date.getDay). */
  weekdays: Set<number>;
  years: Set<number> | null;
  daysAny: boolean;
  weekdaysAny: boolean;
};

export class CronError extends Error {}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MACROS: Record<string, string> = { "@hourly": "0 * * * *", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@weekly": "0 0 * * 0", "@monthly": "0 0 1 * *", "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *" };

function field(src: string, min: number, max: number, names?: { list: string[]; base: number }): { values: number[]; any: boolean } {
  if (src === "*" || src === "?") return { values: range(min, max, 1), any: true };
  if (/[LW#]/i.test(src)) throw new CronError(`Unsupported token in "${src}"`);
  const num = (s: string) => {
    const up = s.toUpperCase();
    if (names) {
      const i = names.list.indexOf(up);
      if (i >= 0) return i + names.base;
    }
    if (!/^\d+$/.test(s)) throw new CronError(`Invalid value "${s}"`);
    return Number(s);
  };
  const out = new Set<number>();
  for (const part of src.split(",")) {
    const [base, stepRaw] = part.split("/");
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    if (!Number.isInteger(step) || step < 1) throw new CronError(`Invalid step in "${part}"`);
    let lo: number;
    let hi: number;
    if (base === "*" || base === "?") [lo, hi] = [min, max];
    else if (base.includes("-")) [lo, hi] = base.split("-").map(num) as [number, number];
    else [lo, hi] = [num(base), stepRaw === undefined ? num(base) : max];
    if (lo < min || hi > max || lo > hi) throw new CronError(`Out of range "${part}"`);
    for (const v of range(lo, hi, step)) out.add(v);
  }
  return { values: [...out].sort((a, b) => a - b), any: false };
}

function range(lo: number, hi: number, step: number) {
  const r: number[] = [];
  for (let v = lo; v <= hi; v += step) r.push(v);
  return r;
}

export function parseCron(expr: string, flavor: CronFlavor): Cron {
  let text = expr.trim();
  if (flavor === "unix" && MACROS[text.toLowerCase()]) text = MACROS[text.toLowerCase()];
  const parts = text.split(/\s+/);
  if (flavor === "quartz" && (parts.length < 6 || parts.length > 7)) throw new CronError("A Quartz expression has 6 or 7 fields");
  if (flavor === "unix" && parts.length !== 5) throw new CronError("A cron expression has 5 fields");
  const [min, hour, dom, mon, dow, year] = flavor === "quartz" ? parts.slice(1) : parts;
  const weekdays =
    flavor === "quartz"
      ? field(dow, 1, 7, { list: DAYS, base: 1 })
      : field(dow, 0, 7, { list: DAYS, base: 0 });
  const days = field(dom, 1, 31);
  return {
    minutes: field(min, 0, 59).values,
    hours: field(hour, 0, 23).values,
    days: new Set(days.values),
    months: new Set(field(mon, 1, 12, { list: MONTHS, base: 1 }).values),
    weekdays: new Set(weekdays.values.map((d) => (flavor === "quartz" ? d - 1 : d % 7))),
    years: year && year !== "*" ? new Set(field(year, 1970, 2199).values) : null,
    daysAny: days.any,
    weekdaysAny: weekdays.any,
  };
}

function matchesDay(c: Cron, d: Date) {
  if (!c.months.has(d.getMonth() + 1)) return false;
  if (c.years && !c.years.has(d.getFullYear())) return false;
  const dom = c.days.has(d.getDate());
  const dow = c.weekdays.has(d.getDay());
  // Les deux restreints : l'un OU l'autre (règle cron) ; sinon les deux doivent convenir.
  return c.daysAny || c.weekdaysAny ? dom && dow : dom || dow;
}

/** Départs entre `from` (inclus) et `to` (exclu), dans le fuseau du navigateur ; au plus `cap`. */
export function occurrences(c: Cron, from: Date, to: Date, cap = 20000): Date[] {
  const out: Date[] = [];
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (day < to && out.length < cap) {
    if (matchesDay(c, day)) {
      for (const h of c.hours)
        for (const m of c.minutes) {
          const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
          if (at >= from && at < to) out.push(at);
        }
    }
    day.setDate(day.getDate() + 1);
  }
  return out;
}

/** Pas régulier d'une liste (minutes ou heures) partant de 0 et couvrant tout l'intervalle, ou null. */
function evenStep(values: number[], span: number): number | null {
  if (values.length < 2) return null;
  const step = values[1] - values[0];
  if (values.some((v, i) => i > 0 && v - values[i - 1] !== step)) return null;
  return span % step === 0 && values[0] === 0 && values.length === span / step ? step : null;
}

export type CronSummary =
  | { kind: "everyMinutes"; step: number; hours: number[] }
  | { kind: "everyHours"; step: number; minute: number }
  | { kind: "times"; times: string[] };

/** Lecture humaine des heures : « toutes les 10 min », « toutes les 4 h à :30 » ou la liste des heures. */
export function summarizeTime(c: Cron): CronSummary {
  const minStep = evenStep(c.minutes, 60);
  if (minStep) return { kind: "everyMinutes", step: minStep, hours: c.hours.length === 24 ? [] : c.hours };
  const hourStep = c.minutes.length === 1 ? evenStep(c.hours, 24) : null;
  if (hourStep && c.hours.length > 3) return { kind: "everyHours", step: hourStep, minute: c.minutes[0] };
  const pad = (n: number) => String(n).padStart(2, "0");
  return { kind: "times", times: c.hours.flatMap((h) => c.minutes.map((m) => `${pad(h)}:${pad(m)}`)) };
}
