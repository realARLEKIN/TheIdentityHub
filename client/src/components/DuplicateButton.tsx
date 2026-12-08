import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyPlus } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Bouton « Dupliquer », partagé par tous les éditeurs.
 *
 * La copie est faite côté serveur à partir de la version ENREGISTRÉE. Tant que l'éditeur porte
 * des modifications, le bouton est donc désactivé et dit pourquoi : dupliquer à ce moment-là
 * produirait une copie qui ne ressemble pas à ce qui est affiché.
 *
 * L'explication est portée par un conteneur, pas par le bouton : un bouton désactivé ne reçoit
 * plus le survol, son infobulle ne s'afficherait jamais.
 */
export function DuplicateButton({
  onDuplicate,
  dirty = false,
  size = "icon-sm",
}: {
  onDuplicate: () => Promise<void>;
  dirty?: boolean;
  size?: "icon" | "icon-sm" | "icon-xs";
}) {
  const { t } = useTranslation();
  const [enCours, setEnCours] = useState(false);
  const libelle = dirty ? t("common.saveBeforeDuplicate") : t("common.duplicate");

  return (
    <span title={libelle} className="inline-flex">
      <Button
        type="button"
        variant="ghost"
        size={size}
        aria-label={libelle}
        disabled={dirty || enCours}
        onClick={async () => {
          setEnCours(true);
          try {
            await onDuplicate();
          } finally {
            setEnCours(false);
          }
        }}
      >
        <CopyPlus />
      </Button>
    </span>
  );
}
