import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { NavGroup } from "@/lib/navigation";

function estActif(courant: string, cible: string) {
  return courant === cible || courant.startsWith(`${cible}/`);
}

/**
 * Entrée de navigation PARENTE : un libellé qui se déplie sur ses entrées filles.
 *
 * Deux comportements selon l'état de la barre latérale, parce qu'un sous-menu ne peut pas
 * s'afficher dans une colonne d'icônes : dépliée, le parent ouvre et ferme sa liste ; réduite
 * aux icônes, il MÈNE à sa première fille — sans quoi le clic ne ferait rien du tout.
 */
export function NavGroupItem({ groupe }: { groupe: NavGroup }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { state } = useSidebar();
  const reduite = state === "collapsed";

  const contientLaPageCourante = groupe.children.some((e) => estActif(location.pathname, e.href));
  const [ouvert, setOuvert] = useState(contientLaPageCourante);

  // Arriver sur une page fille par un autre chemin (recherche globale, lien direct) doit
  // ouvrir le parent : sinon la barre latérale n'indique plus où l'on se trouve.
  useEffect(() => {
    if (contientLaPageCourante) setOuvert(true);
  }, [contientLaPageCourante]);

  return (
    <>
      <SidebarMenuItem>
        <SidebarMenuButton
          // Réduite, l'entrée devient un lien vers la première fille ; dépliée, elle reste un
          // bouton qui ne navigue pas (le parent n'a pas de page à lui).
          render={reduite ? <Link to={groupe.children[0].href} /> : <button type="button" />}
          onClick={reduite ? undefined : () => setOuvert((o) => !o)}
          isActive={contientLaPageCourante}
          tooltip={t(groupe.labelKey)}
          data-tour={groupe.tour}
          aria-expanded={reduite ? undefined : ouvert}
        >
          <groupe.icon />
          <span>{t(groupe.labelKey)}</span>
          <ChevronRight
            className={cn(
              "ml-auto transition-transform group-data-[collapsible=icon]:hidden",
              ouvert && "rotate-90"
            )}
          />
        </SidebarMenuButton>
      </SidebarMenuItem>

      {ouvert && (
        <SidebarMenuSub>
          {groupe.children.map((entree) => (
            <SidebarMenuSubItem key={entree.href}>
              <SidebarMenuSubButton
                render={<Link to={entree.href} />}
                isActive={estActif(location.pathname, entree.href)}
                data-tour={entree.tour}
              >
                <entree.icon />
                <span>{t(entree.labelKey)}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      )}
    </>
  );
}
