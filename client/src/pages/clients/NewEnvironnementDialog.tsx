import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UnsavedChangesDialog, useUnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { EnvironnementForm } from "./EnvironnementForm";
import { EnvironnementCreatedDialog } from "./EnvironnementCreatedDialog";
import type { Environnement, HealthResult } from "@/lib/types";

/**
 * Création d'un environnement en fenêtre modale, depuis la fiche client.
 *
 * Piloté de l'extérieur (`open`/`onOpenChange`) plutôt que par son propre déclencheur :
 * deux entrées y mènent — le bouton « Nouvel environnement » et la proposition affichée
 * quand le client n'en a encore aucun.
 *
 * Le formulaire n'est monté que pendant l'ouverture : une saisie abandonnée — y compris
 * des identifiants — ne se retrouve donc pas telle quelle à l'ouverture suivante.
 */
export function NewEnvironnementDialog({
  clientId,
  open,
  onOpenChange,
}: {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();

  // C'est le formulaire enfant qui sait s'il a été renseigné : il le remonte ici, où vit
  // l'état d'ouverture de la modale. Ce garde-fou compte double sur ce formulaire-ci —
  // il peut contenir des identifiants, qu'on ne retape pas volontiers deux fois.
  const [dirty, setDirty] = useState(false);
  const [cree, setCree] = useState<{ environnement: Environnement; result: HealthResult | null } | null>(null);
  const { handleOpenChange, guardProps } = useUnsavedChangesGuard({
    isDirty: dirty,
    // Remis à zéro à la fermeture : le formulaire étant démonté, il ne signalera plus rien
    // de lui-même, et l'indicateur resterait à « renseigné » jusqu'au montage suivant.
    onOpenChange: (next) => {
      if (!next) setDirty(false);
      onOpenChange(next);
    },
  });

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <UnsavedChangesDialog {...guardProps} />
      {/* Plus large que la modale par défaut (sm:max-w-sm) : le formulaire pose deux
          colonnes de champs, et les identifiants s'y ajoutent selon la solution. */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("environnementForm.titleNew")}</DialogTitle>
          <DialogDescription>{t("environnementForm.dialogDescription")}</DialogDescription>
        </DialogHeader>
        {open && (
          <EnvironnementForm
            clientId={clientId}
            onDirtyChange={setDirty}
            onCreated={(environnement, result) => {
              // Le formulaire se referme et cède la place à la confirmation : deux modales
              // superposées cacheraient justement le message qu'on vient afficher.
              setDirty(false);
              onOpenChange(false);
              setCree({ environnement, result });
            }}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>

    {/* En DEHORS de la modale du formulaire : imbriquée dedans, la confirmation dépendrait
        du cycle de vie d'une modale qu'on vient précisément de refermer. */}
    <EnvironnementCreatedDialog
      clientId={clientId}
      environnement={cree?.environnement ?? null}
      result={cree?.result ?? null}
      open={cree !== null}
      onOpenChange={(next) => !next && setCree(null)}
    />
    </>
  );
}
