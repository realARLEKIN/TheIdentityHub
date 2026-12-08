import { useTranslation } from "react-i18next";
import type { PlannedItem, RuleSummary } from "@/lib/schedules";
import { hhmm, monthName, weekdayName } from "./palette";

/** Lecture humaine d'une planification : « lun.–ven. · 06:00 », « Tous les jours · toutes les 10 min »… */
export function useDescribe() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const wd = (d: number) => weekdayName(d, lang);
  const md = (v: string) => (v === "L" ? t("visualizer.schedules.desc.last") : v.startsWith("L-") ? t("visualizer.schedules.desc.lastMinus", { n: v.slice(2) }) : v);
  const weekdays = (values: number[]) => {
    const workweek = values.length === 5 && [1, 2, 3, 4, 5].every((d) => values.includes(d));
    return workweek ? `${wd(1)}–${wd(5)}` : values.map(wd).join(", ");
  };
  const days = (s: RuleSummary["days"]) => {
    switch (s.kind) {
      case "everyDay":
        return t("visualizer.schedules.desc.everyDay");
      case "weekdays":
        return weekdays(s.values);
      case "monthDays":
        return t("visualizer.schedules.desc.monthDays", { days: s.values.map(md).join(", ") });
      case "dates":
        return s.values.map((v) => v.replace(/^--/, "")).join(", ");
      case "monthDaysOrWeekdays":
        return t("visualizer.schedules.desc.either", { a: t("visualizer.schedules.desc.monthDays", { days: s.monthDays.map(md).join(", ") }), b: weekdays(s.weekdays) });
    }
  };
  const time = (s: RuleSummary["time"]) => {
    if (s.kind === "everyMinutes")
      return s.fromHour === 0 && s.toHour === 23 ? t("visualizer.schedules.every", { count: s.step }) : t("visualizer.schedules.desc.everyMinutesBetween", { count: s.step, from: hhmm(s.fromHour * 60), to: hhmm(s.toHour * 60 + 59) });
    if (s.kind === "everyHours") return t("visualizer.schedules.desc.everyHours", { count: s.step, minute: String(s.minute).padStart(2, "0") });
    return s.times.length > 6 ? t("visualizer.schedules.desc.manyTimes", { count: s.times.length }) : s.times.join(", ");
  };
  return (item: PlannedItem): string => {
    if (!item.summary) return t("visualizer.schedules.unreadable", { reason: item.error ?? "" });
    const s = item.summary;
    const months = s.months ? ` · ${t("visualizer.schedules.desc.months", { months: s.months.map((m) => monthName(m, lang)).join(", ") })}` : "";
    return `${days(s.days)}${months} · ${time(s.time)}`;
  };
}
