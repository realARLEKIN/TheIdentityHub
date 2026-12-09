import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GuideSection } from "@/lib/guide";

const LARGEUR_CARTE = 340;
const MARGE = 12;
const HALO = 6;

/**
 * Visite guidée : un halo sur l'élément réel de l'interface, et une carte d'explication à côté.
 *
 * Le halo est un rectangle transparent dont l'ombre (`0 0 0 9999px`) assombrit tout le reste :
 * l'élément désigné reste parfaitement lisible, sans avoir à le cloner ni à le déplacer.
 *
 * Cible introuvable ou invisible (barre latérale repliée en tiroir sur petit écran) : la carte
 * se centre sur un fond assombri plutôt que de pointer le vide.
 */
export function QuickTour({ etapes, onClose }: { etapes: GuideSection[]; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const suivantRef = useRef<HTMLButtonElement>(null);
  const etape = etapes[index];
  const derniere = index === etapes.length - 1;

  useLayoutEffect(() => {
    const cible = document.querySelector<HTMLElement>(`[data-tour="${etape.tourTarget}"]`);
    // Cible dans une section repliée de la barre latérale (Configuration) : on la déplie d'abord.
    const section = cible?.closest("details");
    if (section) section.open = true;
    cible?.scrollIntoView({ block: "nearest" });

    const mesurer = () => {
      const r = cible?.getBoundingClientRect();
      setRect(r && r.width > 0 && r.height > 0 ? r : null);
    };
    mesurer();
    window.addEventListener("resize", mesurer);
    // Capture : le défilement a lieu dans la barre latérale ou le <main>, pas dans la fenêtre.
    window.addEventListener("scroll", mesurer, true);
    return () => {
      window.removeEventListener("resize", mesurer);
      window.removeEventListener("scroll", mesurer, true);
    };
  }, [etape.tourTarget]);

  useEffect(() => {
    suivantRef.current?.focus();
  }, [index]);

  const suivant = useCallback(() => {
    if (derniere) onClose();
    else setIndex((i) => i + 1);
  }, [derniere, onClose]);

  const precedent = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    function clavier(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") suivant();
      else if (e.key === "ArrowLeft") precedent();
    }
    window.addEventListener("keydown", clavier);
    return () => window.removeEventListener("keydown", clavier);
  }, [onClose, suivant, precedent]);

  const borne = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

  // À droite de la cible (les menus sont à gauche), sinon dessous, sinon dessus.
  let position: CSSProperties;
  if (!rect) {
    position = { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  } else if (rect.right + MARGE + LARGEUR_CARTE <= window.innerWidth - MARGE) {
    position = { left: rect.right + MARGE, top: borne(rect.top - 8, MARGE, window.innerHeight - 240) };
  } else if (rect.bottom + MARGE + 240 <= window.innerHeight) {
    position = { left: borne(rect.left, MARGE, window.innerWidth - LARGEUR_CARTE - MARGE), top: rect.bottom + MARGE };
  } else {
    position = {
      left: borne(rect.left, MARGE, window.innerWidth - LARGEUR_CARTE - MARGE),
      bottom: window.innerHeight - rect.top + MARGE,
    };
  }

  return createPortal(
    <div className="fixed inset-0 z-[60]" role="presentation">
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-lg ring-2 ring-primary transition-[left,top,width,height] duration-(--motion-base) ease-standard"
          style={{
            left: rect.left - HALO,
            top: rect.top - HALO,
            width: rect.width + HALO * 2,
            height: rect.height + HALO * 2,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
          }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-black/55" />
      )}

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="visite-titre"
        className="fixed space-y-3 rounded-lg bg-popover p-4 text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        style={{ width: LARGEUR_CARTE, maxWidth: "calc(100vw - 2rem)", ...position }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {t("tour.step", { current: index + 1, total: etapes.length })}
            </p>
            <h2 id="visite-titre" className="font-semibold">
              {etape.title}
            </h2>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("tour.skip")}>
            <X />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground">{etape.summary}</p>

        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0"
            onClick={() => {
              onClose();
              navigate(`/guide#${etape.id}`);
            }}
          >
            <BookOpen /> {t("tour.readMore")}
          </Button>
          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={precedent}>
                {t("tour.previous")}
              </Button>
            )}
            <Button ref={suivantRef} type="button" size="sm" onClick={suivant}>
              {derniere ? t("tour.finish") : t("tour.next")}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
