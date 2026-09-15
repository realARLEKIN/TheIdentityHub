import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Activity, Check, CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Environnement, HealthResult } from "@/lib/types";

/**
 * Confirmation affichée après « Créer et tester ».
 *
 * Elle enchaîne sur la suite naturelle du travail plutôt que de laisser l'utilisateur devant
 * une fiche client : le bouton de supervision ouvre l'écran avec le client et l'environnement
 * DÉJÀ choisis et l'exécution lancée — le nouvel environnement se prouve donc de bout en bout
 * sans une seule re-saisie.
 *
 * Deux issues possibles y arrivent : authentification confirmée (`ok`), ou identifiants
 * acceptés sans sonde à interroger (`unverified`). La seconde ne peut pas se présenter comme
 * un succès franc — elle n'a rien vérifié — d'où un titre et une icône distincts.
 */
export function EnvironnementCreatedDialog({
  clientId,
  environnement,
  result,
  open,
  onOpenChange,
}: {
  clientId: string;
  environnement: Environnement | null;
  /** null : créé sans test (« Créer quand même »). */
  result: HealthResult | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const verifie = result?.status === "ok";

  function ouvrirSupervision() {
    if (!environnement) return;
    onOpenChange(false);
    // `autorun` déclenche l'exécution à l'arrivée : c'est la promesse faite par le bouton,
    // qui annonce une vérification, pas un simple écran pré-rempli.
    navigate(`/supervision?clientId=${clientId}&environnementId=${environnement.id}&autorun=1`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          {/* Pastille ronde, verte quand l'authentification a réellement abouti. */}
          <div
            className={
              verifie
                ? "flex size-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                : "flex size-11 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
            }
          >
            {verifie ? <Check className="size-6" /> : <CircleHelp className="size-6" />}
          </div>
          <DialogTitle>
            {verifie ? t("environnementForm.created.title") : t("environnementForm.created.titleUnverified")}
          </DialogTitle>
          <DialogDescription>
            {verifie
              ? t("environnementForm.created.description", {
                  solution: environnement?.solution?.nom ?? "",
                  tenant: environnement?.nomTenant ?? "",
                })
              : t("environnementForm.created.descriptionUnverified")}
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">{t("environnementForm.created.supervisionHint")}</p>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("environnementForm.created.later")}
          </Button>
          <Button type="button" onClick={ouvrirSupervision}>
            <Activity /> {t("environnementForm.created.runSupervision")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
