import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { NavEntry } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/lib/focusRing";

/**
 * Onglets d'une section regroupée (Solutions, Catalogue d'API, Réglages) : des liens, chaque
 * onglet gardant sa propre adresse. Ce sont donc des liens de navigation (`aria-current`), pas
 * des `role="tab"` : changer d'onglet change de page, l'historique et le retour arrière suivent.
 */
export function SectionTabs({ entries, label }: { entries: NavEntry[]; label: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <nav aria-label={label} className="mb-6 flex gap-5 border-b">
      {entries.map((entry) => {
        const actif = pathname === entry.href || pathname.startsWith(`${entry.href}/`);
        return (
          <Link
            key={entry.href}
            to={entry.href}
            aria-current={actif ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 rounded-t-sm border-b-2 px-0.5 pb-2 text-sm font-medium transition-colors",
              FOCUS_RING,
              actif ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <entry.icon aria-hidden className="size-4" />
            {t(entry.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
