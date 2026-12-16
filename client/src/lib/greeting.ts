import { useEffect, useState } from "react";

export type DayPart = "morning" | "afternoon" | "evening" | "night";

/** Tranche horaire de la salutation, d'après l'heure locale du navigateur (pas celle du serveur). */
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

/** Tranche courante, recalculée chaque minute et au retour sur l'onglet : une page laissée ouverte suit l'heure. */
export function useDayPart(): DayPart {
  const [part, setPart] = useState(() => dayPart(new Date().getHours()));
  useEffect(() => {
    const update = () => setPart(dayPart(new Date().getHours()));
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return part;
}
