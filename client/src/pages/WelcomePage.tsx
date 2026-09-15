import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { ArrowRight, Check, Info, Monitor, Moon, Sun } from "lucide-react";
import { AppLogo } from "@/components/AppLogo";
import { FlagIcon, type FlagCode } from "@/components/FlagIcon";
import { Button } from "@/components/ui/button";
import { bienvenueFaite, marquerBienvenueFaite } from "@/lib/firstRun";
import { cn } from "@/lib/utils";

// Chaque langue s'affiche dans SA langue : c'est le seul libellé lisible par quelqu'un qui
// ne comprend pas encore la langue affichée par défaut.
const LANGUES: { code: FlagCode; nom: string }[] = [
  { code: "fr", nom: "Français" },
  { code: "en", nom: "English" },
];

const THEMES = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
] as const;

/** Tuile de choix : bouton radio visuel, sélection signalée par une coche en plus de la bordure. */
function Choix({
  actif,
  onClick,
  children,
}: {
  actif: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={actif}
      onClick={onClick}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-2 rounded-lg border bg-card px-3 py-4 text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50",
        actif && "border-primary ring-1 ring-primary"
      )}
    >
      {actif && (
        <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-3" />
        </span>
      )}
      {children}
    </button>
  );
}

/**
 * Écran de bienvenue du premier lancement : logo, langue, thème. Hors de la coquille de
 * l'application (pas de barre latérale) : rien d'autre ne doit détourner de ces deux choix.
 *
 * Les choix s'appliquent immédiatement, l'écran se traduit et change de thème sous les yeux
 * de l'utilisateur. « Continuer » mène à l'accueil, qui propose alors la visite guidée.
 */
export function WelcomePage() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [dejaFaite] = useState(bienvenueFaite);
  // `theme` n'est connu qu'après montage (localStorage) : éviter une coche qui saute.
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);

  if (dejaFaite) return <Navigate to="/" replace />;

  const langue = i18n.resolvedLanguage?.startsWith("fr") ? "fr" : "en";
  const themeChoisi = monte ? (theme ?? "system") : null;

  function continuer() {
    // Le thème « système » par défaut n'est écrit par next-themes qu'au premier choix :
    // on le fige pour que le poste garde exactement ce qui était coché.
    setTheme(themeChoisi ?? "system");
    i18n.changeLanguage(langue);
    marquerBienvenueFaite();
    navigate("/", { replace: true });
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-lg space-y-8 duration-300 animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
        <div className="flex flex-col items-center gap-3 text-center">
          <AppLogo className="size-24 rounded-2xl shadow-lg" brandable={false} />
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{t("welcome.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("welcome.subtitle")}</p>
          </div>
        </div>

        <section className="space-y-2" aria-labelledby="bienvenue-langue">
          <h2 id="bienvenue-langue" className="text-sm font-medium">
            {t("welcome.language")}
          </h2>
          <div role="radiogroup" aria-labelledby="bienvenue-langue" className="flex gap-3">
            {LANGUES.map((l) => (
              <Choix key={l.code} actif={langue === l.code} onClick={() => i18n.changeLanguage(l.code)}>
                <FlagIcon code={l.code} className="h-5 w-auto rounded-sm" />
                {l.nom}
              </Choix>
            ))}
          </div>
        </section>

        <section className="space-y-2" aria-labelledby="bienvenue-theme">
          <h2 id="bienvenue-theme" className="text-sm font-medium">
            {t("welcome.theme")}
          </h2>
          <div role="radiogroup" aria-labelledby="bienvenue-theme" className="flex gap-3">
            {THEMES.map(({ value, icon: Icone }) => (
              <Choix key={value} actif={themeChoisi === value} onClick={() => setTheme(value)}>
                <Icone className="size-5" />
                {t(`theme.${value}`)}
              </Choix>
            ))}
          </div>
        </section>

        <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <Info className="mt-px size-4 shrink-0" />
          {t("welcome.changeLater")}
        </p>

        <Button type="button" size="lg" className="w-full" onClick={continuer} autoFocus>
          {t("welcome.continue")} <ArrowRight />
        </Button>
      </div>
    </div>
  );
}
