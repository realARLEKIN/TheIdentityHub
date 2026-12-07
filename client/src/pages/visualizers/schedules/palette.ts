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
