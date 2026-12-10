import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { ArrowRight, Check, Info, Loader2, Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { installPlatformKit, type KitKey } from "@/lib/api";
import { AppLogo } from "@/components/AppLogo";
import { FlagIcon, type FlagCode } from "@/components/FlagIcon";
import { Button } from "@/components/ui/button";
import { bienvenueFaite, marquerBienvenueFaite } from "@/lib/firstRun";
import { cn } from "@/lib/utils";

// Chaque langue s'affiche dans SA langue : c'est le seul libellé lisible par quelqu'un qui
// ne comprend pas encore la langue affichée par défaut.
const LANGUES: { code: FlagCode; name: string }[] = [
  { code: "fr", name: "Français" },
  { code: "en", name: "English" },
];

// Noms de plateformes : propres, non traduits (la liste complète des kits vit sur le serveur).
const KITS_WELCOME: { key: KitKey; name: string }[] = [
  { key: "isc", name: "SailPoint ISC" },
  { key: "saviynt", name: "Saviynt EIC" },
];

const THEMES = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
] as const;

/** Tuile de choix : bouton radio visuel, sélection signalée par une coche en plus de la bordure. */
function Choix({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-2 rounded-lg border bg-card px-3 py-4 text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50",
        active && "border-primary ring-1 ring-primary"
      )}
    >
      {active && (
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
  // Plateformes à préparer d'emblée (kits) : facultatif, rien n'est coché par défaut.
  const [plateformes, setPlateformes] = useState<Set<KitKey>>(new Set());
  const [prepare, setPrepare] = useState(false);
  const basculer = (k: KitKey) =>
    setPlateformes((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  if (dejaFaite) return <Navigate to="/" replace />;

  const language = i18n.resolvedLanguage?.startsWith("fr") ? "fr" : "en";
  const themeChoisi = monte ? (theme ?? "system") : null;

  async function continuer() {
    // Le thème « système » par défaut n'est écrit par next-themes qu'au premier choix :
    // on le fige pour que le poste garde exactement ce qui était coché.
    setTheme(themeChoisi ?? "system");
    i18n.changeLanguage(language);
    if (plateformes.size) {
      setPrepare(true);
      for (const k of plateformes) {
        try {
          const r = await installPlatformKit(k);
          toast.success(t("welcome.platformReady", { name: r.solution.name }));
        } catch {
          // L'accueil propose les kits de nouveau : un échec ici ne bloque pas le premier lancement.
          toast.error(t("welcome.platformFailed", { name: KITS_WELCOME.find((x) => x.key === k)?.name }));
        }
      }
    }
    marquerBienvenueFaite();
    navigate("/", { replace: true });
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-lg space-y-8 duration-(--motion-slow) ease-standard animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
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
              <Choix key={l.code} active={language === l.code} onClick={() => i18n.changeLanguage(l.code)}>
                <FlagIcon code={l.code} className="h-5 w-auto rounded-sm" />
                {l.name}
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
              <Choix key={value} active={themeChoisi === value} onClick={() => setTheme(value)}>
                <Icone className="size-5" />
                {t(`theme.${value}`)}
              </Choix>
            ))}
          </div>
        </section>

        <section className="space-y-2" aria-labelledby="bienvenue-plateformes">
          <h2 id="bienvenue-plateformes" className="text-sm font-medium">
            {t("welcome.platforms")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("welcome.platformsHint")}</p>
          <div className="flex gap-3">
            {KITS_WELCOME.map((k) => (
              <button
                key={k.key}
                type="button"
                role="checkbox"
                aria-checked={plateformes.has(k.key)}
                onClick={() => basculer(k.key)}
                className={cn(
                  "relative flex flex-1 items-center justify-center rounded-lg border bg-card px-3 py-3 text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50",
                  plateformes.has(k.key) && "border-primary ring-1 ring-primary"
                )}
              >
                {plateformes.has(k.key) && (
                  <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3" />
                  </span>
                )}
                {k.name}
              </button>
            ))}
          </div>
        </section>

        <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <Info className="mt-px size-4 shrink-0" />
          {t("welcome.changeLater")}
        </p>

        <Button type="button" size="lg" className="w-full" onClick={continuer} disabled={prepare} autoFocus>
          {prepare ? (
            <>
              <Loader2 className="animate-spin" /> {t("welcome.preparing")}
            </>
          ) : (
            <>
              {t("welcome.continue")} <ArrowRight />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
