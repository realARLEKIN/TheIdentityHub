import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Garde-fou contre la perte d'une saisie en cours dans une fenêtre modale.
 *
 * Depuis qu'un clic à côté referme les modales, un écart de souris pendant la saisie
 * suffirait à tout effacer sans un mot — les identifiants d'un environnement compris.
 *
 * La règle appliquée distingue l'accident de l'intention :
 *  - **fermetures accidentelles** (clic extérieur, touche Échap) : on demande confirmation,
 *    mais seulement si quelque chose a effectivement été saisi ;
 *  - **fermetures explicites** (bouton « Annuler », croix) : on ferme sans rien demander,
 *    c'est précisément ce que l'utilisateur vient de réclamer.
 *
 * Base UI rend la distinction possible en donnant la RAISON de la fermeture à
 * `onOpenChange`, et en laissant annuler cet événement précis via `details.cancel()`.
 */
/*
 * Les valeurs sont en tiret-bas, pas en casse chameau : Base UI NOMME ses raisons
 * `outsidePress`/`escapeKey` (identifiants TypeScript) mais leur donne pour VALEUR
 * `'outside-press'`/`'escape-key'`. Le typage explicite ci-dessous n'est pas décoratif :
 * il fait échouer la compilation en cas de faute de frappe. Sans lui — un simple
 * `string[]` — la comparaison ne trouvait jamais rien et le garde-fou restait muet.
 */
const RAISONS_ACCIDENTELLES: DialogPrimitive.Root.ChangeEventReason[] = [
  "outside-press",
  "escape-key",
];

export function useUnsavedChangesGuard({
  isDirty,
  onOpenChange,
}: {
  /** Vrai dès que le formulaire contient une saisie qui serait perdue. */
  isDirty: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleOpenChange(open: boolean, details?: DialogPrimitive.Root.ChangeEventDetails) {
    const accidentelle = !!details && RAISONS_ACCIDENTELLES.includes(details.reason);
    if (!open && isDirty && accidentelle) {
      details.cancel();
      setConfirmOpen(true);
      return;
    }
    onOpenChange(open);
  }

  return {
    /** À brancher sur `onOpenChange` de la modale à protéger. */
    handleOpenChange,
    /** À rendre à côté de la modale protégée. */
    guardProps: {
      open: confirmOpen,
      onKeepEditing: () => setConfirmOpen(false),
      onDiscard: () => {
        setConfirmOpen(false);
        onOpenChange(false);
      },
    },
  };
}

export function UnsavedChangesDialog({
  open,
  onKeepEditing,
  onDiscard,
}: {
  open: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onKeepEditing()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("common.unsavedChanges.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("common.unsavedChanges.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onKeepEditing}>
            {t("common.unsavedChanges.keepEditing")}
          </AlertDialogCancel>
          {/* Action destructrice : elle jette la saisie, elle en porte la couleur. */}
          <AlertDialogAction variant="destructive" onClick={onDiscard}>
            {t("common.unsavedChanges.discard")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
