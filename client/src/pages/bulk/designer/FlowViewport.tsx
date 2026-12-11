import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Maximize, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 2;
const PAS = 1.2;
const MARGE = 16;

/**
 * Cadre défilant d'un schéma, avec zoom avant / arrière et recadrage en bas à gauche (comme les
 * matrices de flux).
 *
 * Le zoom passe par la propriété CSS `zoom` sur le seul schéma : contrairement à `transform`,
 * elle redimensionne aussi la zone de défilement. Les menus restent dans un portail, hors de
 * la zone zoomée, et s'accrochent aux coordonnées réelles de leur bouton.
 */
export function FlowViewport({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useTranslation();
  const cadre = useRef<HTMLDivElement>(null);
  const contenu = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  /** Tout le schéma dans le cadre, sans jamais grossir au-delà de 100 %. */
  function recadrer() {
    const c = cadre.current;
    const s = contenu.current?.firstElementChild as HTMLElement | null;
    if (!c || !s) return;
    // offsetWidth/Height : taille propre du schéma, avant zoom.
    const z = Math.min(1, (c.clientWidth - MARGE) / s.offsetWidth, (c.clientHeight - MARGE) / s.offsetHeight);
    setZoom(Math.max(ZOOM_MIN, z));
  }

  const regler = (z: number) => setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)));

  return (
    <div className={cn("relative", className)}>
      <div
        ref={cadre}
        className="h-full overflow-auto bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:16px_16px] p-2"
      >
        <div ref={contenu} style={{ zoom }}>
          {children}
        </div>
      </div>
      <div className="absolute bottom-3 left-3 flex flex-col overflow-hidden rounded-md border bg-card shadow-sm">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-none"
          aria-label={t("bulk.flow.zoomIn")}
          title={t("bulk.flow.zoomIn")}
          disabled={zoom >= ZOOM_MAX}
          onClick={() => regler(zoom * PAS)}
        >
          <Plus />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-none border-t"
          aria-label={t("bulk.flow.zoomOut")}
          title={t("bulk.flow.zoomOut")}
          disabled={zoom <= ZOOM_MIN}
          onClick={() => regler(zoom / PAS)}
        >
          <Minus />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-none border-t"
          aria-label={t("bulk.flow.fitView")}
          title={t("bulk.flow.fitView")}
          onClick={recadrer}
        >
          <Maximize />
        </Button>
      </div>
    </div>
  );
}
