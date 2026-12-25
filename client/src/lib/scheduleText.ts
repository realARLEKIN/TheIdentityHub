import type { TFunction } from "i18next";
import type { RuleSummary } from "./schedules";

const pad = (n: number) => String(n).padStart(2, "0");
/** Minutes depuis minuit → « HH:MM » (24:00 pour la fin de journée). */
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** Nom court d'un jour de semaine (0 = dimanche) ou d'un mois (1-12). */
const weekdayName = (d: number, lang: string) => new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + d)));
const monthName = (m: number, lang: string) => new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, m - 1, 1)));

/** Lecture humaine d'une planification : « lun.–ven. · 06:00 »… Au-delà de `maxTimes` heures par jour, seul leur nombre est dit. */
export function describeRule(s: RuleSummary, t: TFunction, lang: string, maxTimes = 6): string {
  const wd = (d: number) => weekdayName(d, lang);
  const md = (v: string) => (v === "L" ? t("visualizer.schedules.desc.last") : v.startsWith("L-") ? t("visualizer.schedules.desc.lastMinus", { n: v.slice(2) }) : v);
  const weekdays = (values: number[]) => {
    const workweek = values.length === 5 && [1, 2, 3, 4, 5].every((d) => values.includes(d));
    return workweek ? `${wd(1)}–${wd(5)}` : values.map(wd).join(", ");
  };
  const days = (d: RuleSummary["days"]) => {
    switch (d.kind) {
      case "everyDay":
        return t("visualizer.schedules.desc.everyDay");
      case "weekdays":
        return weekdays(d.values);
      case "monthDays":
        return t("visualizer.schedules.desc.monthDays", { days: d.values.map(md).join(", ") });
      case "dates":
        return d.values.map((v) => v.replace(/^--/, "")).join(", ");
      case "monthDaysOrWeekdays":
        return t("visualizer.schedules.desc.either", { a: t("visualizer.schedules.desc.monthDays", { days: d.monthDays.map(md).join(", ") }), b: weekdays(d.weekdays) });
    }
  };
  const time = (r: RuleSummary["time"]) => {
    if (r.kind === "everyMinutes")
      return r.fromHour === 0 && r.toHour === 23 ? t("visualizer.schedules.every", { count: r.step }) : t("visualizer.schedules.desc.everyMinutesBetween", { count: r.step, from: hhmm(r.fromHour * 60), to: hhmm(r.toHour * 60 + 59) });
    if (r.kind === "everyHours") return t("visualizer.schedules.desc.everyHours", { count: r.step, minute: String(r.minute).padStart(2, "0") });
    return r.times.length > maxTimes ? t("visualizer.schedules.desc.manyTimes", { count: r.times.length }) : r.times.join(", ");
  };
  const months = s.months ? ` · ${t("visualizer.schedules.desc.months", { months: s.months.map((m) => monthName(m, lang)).join(", ") })}` : "";
  return `${days(s.days)}${months} · ${time(s.time)}`;
}
