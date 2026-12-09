import { useEffect, useState, type ComponentProps } from "react";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** Durée de la confirmation « Enregistré » sur le bouton. */
const DUREE_CONFIRMATION_MS = 1500;

/**
 * Bouton d'enregistrement d'un éditeur qui reste ouvert après l'enregistrement : quand `saved`
 * passe à vrai (mutation réussie), le libellé devient « ✓ Enregistré » un court instant, là où
 * l'œil se trouve — le toast, lui, s'affiche loin du geste. Un échec ne coche rien.
 */
export function SaveButton({ saved, children, ...props }: ComponentProps<typeof Button> & { saved: boolean }) {
  const { t } = useTranslation();
  const [vu, setVu] = useState(saved);
  const [confirme, setConfirme] = useState(false);
  // Ajustement pendant le rendu : seule la transition « pas enregistré → enregistré » confirme.
  if (vu !== saved) {
    setVu(saved);
    if (saved) setConfirme(true);
  }
  useEffect(() => {
    if (!confirme) return;
    const minuteur = window.setTimeout(() => setConfirme(false), DUREE_CONFIRMATION_MS);
    return () => window.clearTimeout(minuteur);
  }, [confirme]);

  return (
    <Button {...props}>
      {confirme ? (
        <span key="ok" className="inline-flex items-center gap-1.5 duration-(--motion-base) ease-standard animate-in fade-in-0 zoom-in-90">
          <Check aria-hidden />
          {t("common.saved")}
        </span>
      ) : (
        children
      )}
    </Button>
  );
}
