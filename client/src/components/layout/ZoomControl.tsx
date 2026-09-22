import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { appliquerZoom, enPourcentage, lireZoom, palierSuivant, ZOOM_DEFAUT } from "@/lib/zoom";

/**
 * Zoom de l'interface, dans le pied de la barre latérale avec le thème et la langue : trois
 * préférences d'affichage de même nature.
 *
 * Les raccourcis (`Ctrl + molette`, `Ctrl +`, `Ctrl -`, `Ctrl 0`) suffisent à l'usage courant ;
 * ce contrôle existe parce qu'un raccourci ne s'annonce pas de lui-même — et parce qu'il faut
 * pouvoir revenir à 100 % sans se souvenir de la combinaison.
 */
export function ZoomControl() {
  const { t } = useTranslation();
  // Lu après le montage : le script inline de `index.html` a déjà posé la valeur sur la racine,
  // mais `localStorage` n'est pas lisible pendant le rendu serveur-comme-client de React.
  const [facteur, setFacteur] = useState(ZOOM_DEFAUT);

  useEffect(() => {
    setFacteur(lireZoom());
  }, []);

  /**
   * Raccourcis clavier et molette, posés une fois pour toute l'application.
   *
   * `passive: false` est indispensable sur la molette : sans lui, le navigateur refuse
   * l'annulation et applique SON zoom par-dessus le nôtre — l'interface se retrouverait
   * agrandie deux fois.
   */
  useEffect(() => {
    const regler = (valeur: number) => setFacteur(appliquerZoom(valeur));

    const surMolette = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      regler(palierSuivant(lireZoom(), e.deltaY < 0 ? 1 : -1));
    };

    const surTouche = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      // `+` partage sa touche avec `=` selon les dispositions ; on accepte les deux, plus le
      // pavé numérique.
      if (e.key === "+" || e.key === "=" || e.key === "Add") {
        e.preventDefault();
        regler(palierSuivant(lireZoom(), 1));
      } else if (e.key === "-" || e.key === "Subtract") {
        e.preventDefault();
        regler(palierSuivant(lireZoom(), -1));
      } else if (e.key === "0") {
        e.preventDefault();
        regler(ZOOM_DEFAUT);
      }
    };

    window.addEventListener("wheel", surMolette, { passive: false });
    window.addEventListener("keydown", surTouche);
    return () => {
      window.removeEventListener("wheel", surMolette);
      window.removeEventListener("keydown", surTouche);
    };
  }, []);

  const regler = (valeur: number) => setFacteur(appliquerZoom(valeur));
  const pourcent = enPourcentage(facteur);

  return (
    <SidebarMenuButton
      // Pas un bouton cliquable : la ligne porte trois actions distinctes. `render` avec un
      // <div> évite d'imbriquer des boutons, ce qu'un <button> parent rendrait invalide.
      render={<div />}
      tooltip={t("zoom.label", { percent: pourcent })}
      className="cursor-default justify-between gap-1 hover:bg-transparent active:bg-transparent"
    >
      <Search className="shrink-0" />
      <span className="min-w-0 flex-1 truncate group-data-[collapsible=icon]:hidden">
        {t("zoom.label", { percent: pourcent })}
      </span>
      <span className="flex shrink-0 items-center gap-0.5 group-data-[collapsible=icon]:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label={t("zoom.out")}
          onClick={() => regler(palierSuivant(facteur, -1))}
        >
          <Minus />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label={t("zoom.in")}
          onClick={() => regler(palierSuivant(facteur, 1))}
        >
          <Plus />
        </Button>
        {/* N'apparaît qu'en cas de besoin : à 100 %, « réinitialiser » n'a rien à faire. */}
        {facteur !== ZOOM_DEFAUT && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-xs"
            onClick={() => regler(ZOOM_DEFAUT)}
          >
            {t("zoom.reset")}
          </Button>
        )}
      </span>
    </SidebarMenuButton>
  );
}
