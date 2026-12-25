import { useTranslation } from "react-i18next";
import { describeRule } from "@/lib/scheduleText";
import type { PlannedItem } from "@/lib/schedules";

/** Lecture humaine d'une planification, dans la langue de l'interface. */
export function useDescribe() {
  const { t, i18n } = useTranslation();
  return (item: PlannedItem): string => (item.summary ? describeRule(item.summary, t, i18n.language) : t("visualizer.schedules.unreadable", { reason: item.error ?? "" }));
}
