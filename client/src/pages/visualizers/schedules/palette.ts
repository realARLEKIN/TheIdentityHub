/** Couleurs des catégories de planifications (bloc d'agenda, pastille de légende). */
export const PALETTE = [
  { block: "border-sky-500 bg-sky-50 text-sky-950 dark:bg-sky-950/70 dark:text-sky-50", dot: "bg-sky-500" },
  { block: "border-violet-500 bg-violet-50 text-violet-950 dark:bg-violet-950/70 dark:text-violet-50", dot: "bg-violet-500" },
  { block: "border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950/70 dark:text-amber-50", dot: "bg-amber-500" },
  { block: "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/70 dark:text-emerald-50", dot: "bg-emerald-500" },
  { block: "border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/70 dark:text-rose-50", dot: "bg-rose-500" },
  { block: "border-teal-500 bg-teal-50 text-teal-950 dark:bg-teal-950/70 dark:text-teal-50", dot: "bg-teal-500" },
];

const pad = (n: number) => String(n).padStart(2, "0");
/** Minutes depuis minuit → « HH:MM » (24:00 pour la fin de journée). */
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

const utcDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
/** « lun. 7 déc. » — date murale (sans fuseau), formatée en UTC pour ne pas glisser d'un jour. */
export const dayLabel = (iso: string, lang: string) => new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(utcDate(iso));
export const dateLabel = (iso: string, lang: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => new Intl.DateTimeFormat(lang, { ...opts, timeZone: "UTC" }).format(utcDate(iso));
/** Nom court d'un jour de semaine (0 = dimanche) ou d'un mois (1-12). */
export const weekdayName = (d: number, lang: string) => new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + d)));
export const monthName = (m: number, lang: string) => new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, m - 1, 1)));

export function formatDuration(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${String(min % 60).padStart(2, "0")}` : `${h} h`;
}

/** Mêmes couleurs pour l'export Excel (« RRGGBB ») : fond, trait de catégorie, texte. */
export const XLSX_PALETTE = [
  { fill: "E0F2FE", line: "0EA5E9", text: "0C4A6E" },
  { fill: "EDE9FE", line: "8B5CF6", text: "4C1D95" },
  { fill: "FEF3C7", line: "F59E0B", text: "78350F" },
  { fill: "D1FAE5", line: "10B981", text: "064E3B" },
  { fill: "FFE4E6", line: "F43F5E", text: "881337" },
  { fill: "CCFBF1", line: "14B8A6", text: "134E4A" },
];
