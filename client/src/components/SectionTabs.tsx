import { useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { NavEntry } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/lib/focusRing";
import { useSlidingIndicator } from "@/hooks/useSlidingIndicator";

/**
 * Onglets d'une section regroupée (Solutions, Catalogue d'API, Réglages) : des liens, chaque
 * onglet gardant sa propre adresse. Ce sont donc des liens de navigation (`aria-current`), pas
 * des `role="tab"` : changer d'onglet change de page, l'historique et le retour arrière suivent.
 *
 * Le soulignement de l'onglet actif est un seul trait qui glisse d'un onglet à l'autre ; chaque
 * onglet étant une page, sa position est retenue d'une barre à la suivante (clé = la section).
 */
export function SectionTabs({ entries, label }: { entries: NavEntry[]; label: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const barre = useRef<HTMLElement>(null);
  const trait = useRef<HTMLSpanElement>(null);
  useSlidingIndicator(barre, trait, 'a[aria-current="page"]', pathname, entries[0]?.href);
  return (
    <nav ref={barre} aria-label={label} className="relative mb-6 flex gap-5 border-b">
      <span ref={trait} aria-hidden className="pointer-events-none absolute !top-auto -bottom-px !h-0.5 bg-foreground opacity-0" />
      {entries.map((entry) => {
        const active = pathname === entry.href || pathname.startsWith(`${entry.href}/`);
        return (
          <Link
            key={entry.href}
            to={entry.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 rounded-t-sm border-b-2 px-0.5 pb-2 text-sm font-medium transition-colors",
              FOCUS_RING,
              active ? "border-transparent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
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
