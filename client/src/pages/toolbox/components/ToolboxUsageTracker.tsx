import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useRecordToolboxUsage } from "@/hooks/useToolboxPreferences";

/**
 * Enregistre un accès (compteur d'usage, cf. `lib/toolbox/preferences.ts`) chaque fois qu'une route
 * Toolbox est montée — un seul point de câblage (`App.tsx`) plutôt qu'un `useEffect` dupliqué dans
 * chaque page d'outil, pour qu'un futur outil n'ait qu'à s'envelopper pareil, sans rien à retenir
 * dans la page elle-même.
 */
export function ToolboxUsageTracker({ children }: { children: ReactNode }) {
  const location = useLocation();
  useRecordToolboxUsage(location.pathname);
  return <>{children}</>;
}
