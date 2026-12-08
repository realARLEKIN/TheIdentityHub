import { Fragment, useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useBreadcrumbItems } from "@/contexts/breadcrumb-context";

/** Titre de l'onglet d'origine (index.html), repris comme suffixe. */
const BASE_TITLE = typeof document !== "undefined" ? document.title : "Identity Hub";

export function AppBreadcrumbs() {
  const items = useBreadcrumbItems();
  const { t } = useTranslation();

  /*
   * Titre de l'onglet tiré du fil d'Ariane, que chaque page renseigne déjà : « ACME · Clients —
   * Identity Hub ». Sur un poste avec plusieurs onglets ou dans l'historique, les pages se
   * distinguent enfin (WCAG 2.4.2).
   */
  const trail = items.map((i) => i.label).filter(Boolean);
  const title = trail.length ? `${[...trail].reverse().join(" · ")} — ${BASE_TITLE}` : `${t("nav.home")} — ${BASE_TITLE}`;
  useEffect(() => {
    document.title = title;
  }, [title]);

  if (items.length === 0) return null;

  return (
    <Breadcrumb>
      <BreadcrumbList>
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            // Fragment (et non <span>) : un <ol> ne doit contenir que des <li>.
            <Fragment key={`${item.label}-${index}`}>
              <BreadcrumbItem>
                {isLast || !item.href ? (
                  <BreadcrumbPage>{item.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink render={<Link to={item.href} />}>{item.label}</BreadcrumbLink>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
