import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { useTranslation } from "react-i18next";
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
 * Garde « modifications non enregistrées » d'un formulaire.
 *
 * - Navigation dans l'application (menu, fil d'Ariane, recherche, retour) : bloquée tant que
 *   `dirty`, avec une confirmation « Quitter sans enregistrer ? ».
 * - Fermeture ou rechargement de l'onglet : avertissement natif du navigateur (`beforeunload`).
 *
 * Un formulaire qui enregistre PUIS navigue appelle `skip()` juste avant `navigate()` : sinon
 * son propre état encore « modifié » (le rafraîchissement n'est pas encore passé) le bloquerait.
 * Seul un changement de CHEMIN est bloqué : les paramètres de recherche (onglet, sélection)
 * changent sans quitter le formulaire.
 */
export function useUnsavedChanges(dirty: boolean) {
  const skipRef = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (skipRef.current) {
      skipRef.current = false;
      return false;
    }
    return dirty && currentLocation.pathname !== nextLocation.pathname;
  });

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Si le formulaire redevient propre pendant que la question est posée (enregistrement), on laisse passer.
  useEffect(() => {
    if (blocker.state === "blocked" && !dirty) blocker.proceed();
  }, [blocker, dirty]);

  const skip = useCallback(() => {
    skipRef.current = true;
  }, []);

  const dialog = <UnsavedChangesDialog open={blocker.state === "blocked"} onStay={() => blocker.reset?.()} onLeave={() => blocker.proceed?.()} />;
  return { skip, dialog };
}

function UnsavedChangesDialog({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) {
  const { t } = useTranslation();
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onStay()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("unsaved.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("unsaved.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("unsaved.stay")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onLeave}>
            {t("unsaved.leave")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Variante composant, pour un éditeur qui enregistre sur place (sans naviguer ensuite). */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  return useUnsavedChanges(dirty).dialog;
}

/**
 * « Modifié ? » pour un formulaire fait de plusieurs useState : compare l'état sérialisé courant
 * à une référence prise UNE fois le formulaire prêt (données chargées et recopiées dans l'état).
 *
 * La référence est prise au rendu QUI SUIT `ready` : l'effet de chargement du formulaire pose
 * ses valeurs dans le même cycle que `ready` passe à vrai, et ce n'est qu'au rendu suivant que
 * l'état les contient. `reset()` reprend la référence après un enregistrement.
 */
export function useDirtySnapshot(current: string, ready: boolean) {
  const [armed, setArmed] = useState(false);
  const [baseline, setBaseline] = useState<string | null>(null);
  useEffect(() => {
    if (ready && !armed) setArmed(true);
  }, [ready, armed]);
  useEffect(() => {
    if (armed && baseline === null) setBaseline(current);
  }, [armed, baseline, current]);
  const reset = useCallback(() => setBaseline(current), [current]);
  return { dirty: baseline !== null && current !== baseline, reset };
}
