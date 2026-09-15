import type { ReactNode } from "react";

/**
 * Panneau d'édition : en-tête FIXE, contenu défilant.
 *
 * Le titre de l'objet et ses deux gestes décisifs — enregistrer, supprimer — restent sous les
 * yeux quelle que soit la longueur du formulaire. Sans cela, une fiche un peu fournie fait
 * disparaître le bouton d'enregistrement dès le premier défilement, et l'on ne sait plus ce
 * qu'on est en train de modifier.
 *
 * Le défilement appartient au panneau, pas à la page : le conteneur parent doit donc lui
 * donner une hauteur (`flex-1` d'une colonne, ou `h-full`) et ne pas défiler lui-même —
 * sinon `min-h-0` n'a rien à contraindre et l'en-tête repart avec le contenu.
 *
 * `@container` est posé sur la zone défilante : les grilles internes se règlent sur la
 * largeur RÉELLE du panneau (redimensionnable, à côté d'une liste), pas sur celle de la
 * fenêtre.
 */
export function EditorPanel({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">{header}</div>
      <div className="@container min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </div>
  );
}
