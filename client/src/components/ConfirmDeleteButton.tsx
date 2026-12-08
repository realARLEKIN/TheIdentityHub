import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function ConfirmDeleteButton({
  title,
  description,
  onConfirm,
  size = "icon",
  trigger,
}: {
  title: string;
  description: string;
  onConfirm: () => void;
  size?: "icon" | "icon-xs" | "icon-sm";
  /**
   * Bouton déclencheur ; par défaut l'icône corbeille discrète des lignes de liste.
   *
   * Même prop, même nom et même défaut que `DeleteWithDependentsButton` : les deux boutons de
   * suppression de l'application se montent de la même façon, et un en-tête de page qui veut la
   * forme explicite (libellé + couleur destructive) l'obtient ici aussi, sans réécrire la
   * boîte de confirmation.
   */
  trigger?: React.ReactElement;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {/* Icône seule par défaut : le titre du dialogue lui sert de nom accessible. */}
      <AlertDialogTrigger render={trigger ?? <Button type="button" variant="ghost" size={size} aria-label={title} title={title} />}>
        {!trigger && <Trash2 />}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
          >
            {t("common.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
