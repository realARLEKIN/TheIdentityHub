import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Compass } from "lucide-react";
import { useGuide } from "@/hooks/useGuide";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { marquerVisiteProposee, visiteDejaProposee } from "@/lib/firstRun";
import { QuickTour } from "./QuickTour";

type TourContextValue = { start: () => void };

const TourContext = createContext<TourContextValue | null>(null);

/**
 * Visite guidée : ses étapes sont les sections du guide qui portent une cible `tour=`, dans
 * l'ordre du guide.
 *
 * Au premier lancement, une fenêtre la PROPOSE sur l'accueil (juste après l'écran de
 * bienvenue) plutôt que de la lancer d'office : l'utilisateur qui connaît déjà l'outil ne se
 * la voit pas imposer. Accepter ou refuser clôt la proposition ; la visite reste relançable
 * depuis l'accueil et le guide.
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const guide = useGuide();
  const { pathname } = useLocation();
  const etapes = useMemo(() => guide.sections.filter((s) => s.tourTarget), [guide]);
  const [ouverte, setOuverte] = useState(false);
  const [proposition, setProposition] = useState(false);

  const start = useCallback(() => {
    setProposition(false);
    marquerVisiteProposee();
    setOuverte(true);
  }, []);

  const plusTard = useCallback(() => {
    setProposition(false);
    marquerVisiteProposee();
  }, []);

  useEffect(() => {
    // Seulement sur l'accueil : une URL profonde ouverte directement ne doit pas être
    // recouverte par la proposition.
    if (pathname !== "/" || visiteDejaProposee()) return;
    // Laisse l'accueil se poser (animation d'entrée) avant d'ouvrir la fenêtre.
    const minuterie = window.setTimeout(() => setProposition(true), 500);
    return () => window.clearTimeout(minuterie);
  }, [pathname]);

  const valeur = useMemo(() => ({ start }), [start]);

  return (
    <TourContext.Provider value={valeur}>
      {children}

      <Dialog open={proposition} onOpenChange={(open) => !open && plusTard()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Compass className="size-5" />
            </div>
            <DialogTitle>{t("tour.offerTitle")}</DialogTitle>
            <DialogDescription>{t("tour.offerDescription", { count: etapes.length })}</DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">{t("tour.offerLater")}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={plusTard}>
              {t("tour.offerDecline")}
            </Button>
            <Button type="button" onClick={start} autoFocus>
              <Compass /> {t("tour.offerAccept")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {ouverte && etapes.length > 0 && <QuickTour etapes={etapes} onClose={() => setOuverte(false)} />}
    </TourContext.Provider>
  );
}

export function useTour(): TourContextValue {
  const contexte = useContext(TourContext);
  if (!contexte) throw new Error("useTour doit être utilisé sous TourProvider");
  return contexte;
}
