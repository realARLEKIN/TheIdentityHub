/**
 * Une planification, quelle que soit sa forme d'origine, ramenée à une même règle « jours × heures ×
 * minutes » lue dans le fuseau de la planification :
 *   - cron Quartz (6-7 champs : planifications de sources ISC, déclencheurs Saviynt) ou Unix
 *     (5 champs : déclencheurs SCHEDULED des workflows ISC), détecté au nombre de champs ;
 *   - planification structurée ISC (campagnes de certification, recherches planifiées) :
 *     type DAILY / WEEKLY / MONTHLY / ANNUALLY / CALENDAR et sélecteurs days / hours / months ;
 *   - attributs d'un déclencheur de workflow sans cronString (frequency daily / weekly / yearly).
 * Une forme non gérée (`#`, `W`, `L` en jour de semaine…) lève une RuleError : la planification
 * est alors signalée comme non interprétée plutôt que placée à tort.
 */

export class RuleError extends Error {}

export type Rule = {
  minutes: number[];
  hours: number[];
  months: Set<number>;
  /** Jours du mois (1-31) et jours comptés depuis la fin (0 = dernier jour, 1 = avant-dernier…). */
  dom: Set<number>;
  domFromEnd: Set<number>;
  domAny: boolean;
  /** Jours de semaine, 0 = dimanche. */
  dow: Set<number>;
  dowAny: boolean;
  years: Set<number> | null;
  /** Dates précises « AAAA-MM-JJ » (CALENDAR) ou « MM-JJ » (ANNUALLY sans mois) : remplacent les autres critères de jour. */
  dates?: Set<string>;
  monthDays?: Set<string>;
  /** Plus aucun départ après cet instant (expiration). */
  until?: number;
};

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MACROS: Record<string, string> = { "@hourly": "0 * * * *", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@weekly": "0 0 * * 0", "@monthly": "0 0 1 * *", "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *" };

const range = (lo: number, hi: number, step = 1) => {
  const r: number[] = [];
  for (let v = lo; v <= hi; v += step) r.push(v);
  return r;
};
const all = (lo: number, hi: number) => new Set(range(lo, hi));

/* ─── Cron ─────────────────────────────────────────────────────────────────── */

function cronField(src: string, min: number, max: number, names?: { list: string[]; base: number }): { values: number[]; any: boolean } {
  if (src === "*" || src === "?") return { values: range(min, max), any: true };
  const num = (s: string) => {
    if (names) {
      const i = names.list.indexOf(s.toUpperCase());
      if (i >= 0) return i + names.base;
    }
    if (!/^\d+$/.test(s)) throw new RuleError(`Unsupported value "${s}"`);
    return Number(s);
  };
  const out = new Set<number>();
  for (const part of src.split(",")) {
    const [base, stepRaw] = part.split("/");
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    if (!Number.isInteger(step) || step < 1) throw new RuleError(`Invalid step in "${part}"`);
    let lo: number;
    let hi: number;
    if (base === "*" || base === "?") [lo, hi] = [min, max];
    else if (base.includes("-")) [lo, hi] = base.split("-").map(num) as [number, number];
    else [lo, hi] = [num(base), stepRaw === undefined ? num(base) : max];
    if (lo < min || hi > max || lo > hi) throw new RuleError(`Out of range "${part}"`);
    for (const v of range(lo, hi, step)) out.add(v);
  }
  return { values: [...out].sort((a, b) => a - b), any: false };
}

/** Jour du mois Quartz : nombres, plages, pas, et `L` / `L-n` (dernier jour, n jours avant). */
function quartzDom(src: string): { dom: Set<number>; fromEnd: Set<number>; any: boolean } {
  if (src === "*" || src === "?") return { dom: all(1, 31), fromEnd: new Set(), any: true };
  const dom = new Set<number>();
  const fromEnd = new Set<number>();
  const plain: string[] = [];
  for (const part of src.split(",")) {
    const m = /^L(?:-(\d+))?$/i.exec(part);
    if (m) fromEnd.add(Number(m[1] ?? 0));
    else if (/W/i.test(part)) throw new RuleError(`Unsupported token "${part}" (nearest weekday)`);
    else plain.push(part);
  }
  if (plain.length) for (const v of cronField(plain.join(","), 1, 31).values) dom.add(v);
  return { dom, fromEnd, any: false };
}

export function parseCron(expr: string): Rule {
  let text = expr.trim();
  if (MACROS[text.toLowerCase()]) text = MACROS[text.toLowerCase()];
  const parts = text.split(/\s+/);
  if (parts.length < 5 || parts.length > 7) throw new RuleError("A cron expression has 5 (Unix) or 6-7 (Quartz) fields");
  const quartz = parts.length >= 6;
  const [min, hour, domSrc, mon, dowSrc, year] = quartz ? parts.slice(1) : parts;
  if (/[#L]/i.test(dowSrc)) throw new RuleError(`Unsupported token in day of week "${dowSrc}"`);
  const dow = quartz ? cronField(dowSrc, 1, 7, { list: DAYS, base: 1 }) : cronField(dowSrc, 0, 7, { list: DAYS, base: 0 });
  const dom = quartzDom(domSrc);
  return {
    minutes: cronField(min, 0, 59).values,
    hours: cronField(hour, 0, 23).values,
    months: new Set(cronField(mon, 1, 12, { list: MONTHS, base: 1 }).values),
    dom: dom.dom,
    domFromEnd: dom.fromEnd,
    domAny: dom.any,
    dow: new Set(dow.values.map((d) => (quartz ? d - 1 : d % 7))),
    dowAny: dow.any,
    years: year && year !== "*" && year !== "?" ? new Set(cronField(year, 1970, 2199).values) : null,
  };
}

/* ─── Planification structurée ISC ─────────────────────────────────────────── */

type Selector = { type?: string; values?: unknown[]; interval?: number | null } | null | undefined;
export type IscSchedule = { type?: string; days?: Selector; hours?: Selector; months?: Selector; expiration?: string | null; timeZoneId?: string | null };

const strs = (s: Selector) => (Array.isArray(s?.values) ? s.values.map((v) => String(v).trim()) : []);

/** Valeurs numériques d'un sélecteur : liste (avec pas à partir d'une valeur unique) ou plage. */
function numbers(s: Selector, min: number, max: number, label: string, wrap?: (lo: number, hi: number) => number): number[] {
  const values = strs(s).map((v) => {
    if (!/^\d+$/.test(v)) throw new RuleError(`Unsupported ${label} value "${v}"`);
    return Number(v);
  });
  if (!values.length) return [];
  const step = s?.interval && s.interval > 0 ? s.interval : 1;
  if (s?.type === "RANGE") {
    const lo = values[0];
    let hi = values[1] ?? values[0];
    if (hi < lo) hi = wrap ? wrap(lo, hi) : max;
    return range(lo, Math.min(hi, max), step);
  }
  if (values.length === 1 && step > 1) return range(values[0], max, step);
  for (const v of values) if (v < min || v > max) throw new RuleError(`${label} out of range: ${v}`);
  return [...new Set(values)].sort((a, b) => a - b);
}

/** Jour de semaine ISC : nom (MON, Monday) ou numéro 1-7, 1 = dimanche. */
function weekday(v: string): number {
  const n = Number(v);
  if (Number.isInteger(n) && n >= 1 && n <= 7) return n - 1;
  const i = DAYS.indexOf(v.slice(0, 3).toUpperCase());
  if (i < 0) throw new RuleError(`Unsupported day "${v}"`);
  return i;
}

function monthDays(s: Selector): { dom: Set<number>; fromEnd: Set<number> } {
  const dom = new Set<number>();
  const fromEnd = new Set<number>();
  const vals = strs(s);
  const end = (v: string) => /^L(?:-(\d+))?$/i.exec(v);
  if (s?.type === "RANGE" && vals.length === 2) {
    const lo = Number(vals[0]);
    const e = end(vals[1]);
    // « du 20 au dernier jour » : 20-31, bornés au mois réel par matchesDay.
    const hi = e ? 31 - Number(e[1] ?? 0) : Number(vals[1]);
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) throw new RuleError(`Unsupported day range "${vals.join("-")}"`);
    for (const d of range(lo, hi)) dom.add(d);
    if (e) fromEnd.add(Number(e[1] ?? 0));
    return { dom, fromEnd };
  }
  for (const v of vals) {
    const e = end(v);
    if (e) fromEnd.add(Number(e[1] ?? 0));
    else if (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 31) dom.add(Number(v));
    else throw new RuleError(`Unsupported day "${v}"`);
  }
  return { dom, fromEnd };
}

function parseInstant(v: string | null | undefined): number | undefined {
  if (!v) return undefined;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v.replace(" ", "T") : `${v.replace(" ", "T")}Z`);
  return Number.isNaN(t) ? undefined : t;
}

export function fromIscSchedule(s: IscSchedule): Rule {
  const type = String(s.type ?? "").toUpperCase();
  // « 9 à 5 » en plage d'heures : 9 h à 17 h (heures ouvrées) plutôt qu'une plage vide.
  const hours = numbers(s.hours, 0, 23, "hour", (lo, hi) => (hi + 12 >= lo ? hi + 12 : 23));
  // ISC ne documente `months` que pour ANNUALLY ; s'il est présent ailleurs, il restreint quand même.
  const months = numbers(s.months, 1, 12, "month");
  const base: Rule = {
    minutes: [0],
    hours: hours.length ? hours : [0],
    months: new Set(months.length ? months : range(1, 12)),
    dom: all(1, 31),
    domFromEnd: new Set(),
    domAny: true,
    dow: all(0, 6),
    dowAny: true,
    years: null,
    until: parseInstant(s.expiration),
  };
  switch (type) {
    case "DAILY":
      return base;
    case "WEEKLY": {
      const vals = strs(s.days);
      if (!vals.length) return base;
      let days: number[];
      if (s.days?.type === "RANGE" && vals.length === 2) {
        const [a, b] = [weekday(vals[0]), weekday(vals[1])];
        days = a <= b ? range(a, b) : [...range(a, 6), ...range(0, b)];
      } else days = vals.map(weekday);
      return { ...base, dow: new Set(days), dowAny: false };
    }
    case "MONTHLY": {
      const { dom, fromEnd } = monthDays(s.days);
      return { ...base, dom, domFromEnd: fromEnd, domAny: false };
    }
    case "ANNUALLY": {
      const vals = strs(s.days);
      if (vals.some((v) => v.startsWith("--"))) return { ...base, monthDays: new Set(vals.map((v) => v.slice(2))) };
      const { dom, fromEnd } = monthDays(s.days);
      return { ...base, dom, domFromEnd: fromEnd, domAny: false };
    }
    case "CALENDAR":
      return { ...base, dates: new Set(strs(s.days).map((v) => v.slice(0, 10))) };
    default:
      throw new RuleError(`Unsupported schedule type "${s.type ?? ""}"`);
  }
}

/* ─── Déclencheur de workflow ISC ──────────────────────────────────────────── */

export type WorkflowSchedule = { frequency?: string | null; cronString?: string | null; timeZone?: string | null; weeklyDays?: string[] | null; weeklyTimes?: string[] | null; yearlyTimes?: string[] | null };

/** Heure et minute écrites dans un horodatage (« 1969-12-31T09:00:00.000Z » → 9 h 00). */
function wallTime(v: string): [number, number] {
  const m = /T?(\d{2}):(\d{2})/.exec(v);
  if (!m) throw new RuleError(`Unsupported time "${v}"`);
  return [Number(m[1]), Number(m[2])];
}

export function fromWorkflow(a: WorkflowSchedule): Rule {
  if (a.cronString?.trim()) return parseCron(a.cronString);
  const freq = String(a.frequency ?? "").toLowerCase();
  const times = (freq === "yearly" ? a.yearlyTimes : a.weeklyTimes) ?? [];
  if (!times.length) throw new RuleError(`Workflow schedule "${a.frequency ?? ""}" without times`);
  const hm = times.map(wallTime);
  const minutes = [...new Set(hm.map(([, m]) => m))];
  if (minutes.length > 1) throw new RuleError("Workflow times with different minutes are not supported");
  const base: Rule = { minutes, hours: [...new Set(hm.map(([h]) => h))].sort((x, y) => x - y), months: all(1, 12), dom: all(1, 31), domFromEnd: new Set(), domAny: true, dow: all(0, 6), dowAny: true, years: null };
  if (freq === "daily") return base;
  if (freq === "weekly") return { ...base, dow: new Set((a.weeklyDays ?? []).map(weekday)), dowAny: false };
  if (freq === "yearly") return { ...base, monthDays: new Set(times.map((t) => t.slice(5, 10))) };
  throw new RuleError(`Unsupported workflow frequency "${a.frequency ?? ""}"`);
}

/* ─── Jours et lecture humaine ─────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Le jour (date murale dans le fuseau de la planification) est-il un jour de départ ? */
export function matchesDay(r: Rule, y: number, m: number, d: number): boolean {
  if (r.dates) return r.dates.has(`${y}-${pad(m)}-${pad(d)}`);
  if (r.monthDays) return r.monthDays.has(`${pad(m)}-${pad(d)}`);
  if (!r.months.has(m)) return false;
  if (r.years && !r.years.has(y)) return false;
  const last = daysIn(y, m);
  const domOk = (r.dom.has(d) && d <= last) || r.domFromEnd.has(last - d);
  const dowOk = r.dow.has(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  // Les deux restreints : l'un OU l'autre (règle cron) ; sinon les deux doivent convenir.
  return r.domAny || r.dowAny ? domOk && dowOk : domOk || dowOk;
}

/** Pas régulier partant de 0 et couvrant tout l'intervalle, ou null. */
function evenStep(values: number[], span: number): number | null {
  if (values.length < 2 || values[0] !== 0) return null;
  const step = values[1] - values[0];
  if (values.some((v, i) => i > 0 && v - values[i - 1] !== step)) return null;
  return span % step === 0 && values.length === span / step ? step : null;
}

export type RuleSummary = {
  days:
    | { kind: "everyDay" }
    | { kind: "weekdays"; values: number[] }
    | { kind: "monthDays"; values: string[] }
    | { kind: "dates"; values: string[] }
    | { kind: "monthDaysOrWeekdays"; monthDays: string[]; weekdays: number[] };
  months: number[] | null;
  time: { kind: "everyMinutes"; step: number; fromHour: number; toHour: number } | { kind: "everyHours"; step: number; minute: number } | { kind: "times"; times: string[] };
};

/** Lecture « humaine » d'une règle, que le client traduit. */
export function summarize(r: Rule): RuleSummary {
  const monthDayList = [...[...r.dom].sort((a, b) => a - b).map(String), ...[...r.domFromEnd].sort().map((n) => (n ? `L-${n}` : "L"))];
  const weekdays = [...r.dow].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const days: RuleSummary["days"] = r.dates
    ? { kind: "dates", values: [...r.dates].sort() }
    : r.monthDays
      ? { kind: "dates", values: [...r.monthDays].sort().map((v) => `--${v}`) }
      : !r.domAny && !r.dowAny
        ? { kind: "monthDaysOrWeekdays", monthDays: monthDayList, weekdays }
        : !r.domAny
          ? { kind: "monthDays", values: monthDayList }
          : !r.dowAny && r.dow.size < 7
            ? { kind: "weekdays", values: weekdays }
            : { kind: "everyDay" };
  const minStep = evenStep(r.minutes, 60);
  const contiguous = r.hours.every((h, i) => i === 0 || h === r.hours[i - 1] + 1);
  const time: RuleSummary["time"] =
    minStep && contiguous
      ? { kind: "everyMinutes", step: minStep, fromHour: r.hours[0], toHour: r.hours[r.hours.length - 1] }
      : r.minutes.length === 1 && evenStep(r.hours, 24) && r.hours.length > 3
        ? { kind: "everyHours", step: evenStep(r.hours, 24)!, minute: r.minutes[0] }
        : { kind: "times", times: r.hours.flatMap((h) => r.minutes.map((m) => `${pad(h)}:${pad(m)}`)) };
  return { days, months: r.months.size < 12 && !r.dates && !r.monthDays ? [...r.months].sort((a, b) => a - b) : null, time };
}
