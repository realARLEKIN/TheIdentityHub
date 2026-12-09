import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { Minus, Monitor, Moon, Plus, Sun } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { useSettings } from "@/hooks/useSettings";
import { FlagIcon } from "@/components/FlagIcon";
import { APP_THEMES, THEME_PRESETS, setAppTheme, useAppTheme, type AppTheme } from "@/lib/appTheme";
import { appliquerZoom, enPourcentage, lireZoom, palierSuivant, ZOOM_DEFAUT } from "@/lib/zoom";

const THEMES = ["light", "dark", "system"] as const;
type Theme = (typeof THEMES)[number];
const ICONS: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** Aperçu de chaque style : ses deux teintes de dégradé (Minuit suit la couleur principale). */
const swatch = (id: AppTheme, brand: string) =>
  id === "midnight" ? `linear-gradient(135deg, ${brand}, oklch(from ${brand} l c calc(h + 45)))` : SWATCH[id];
const SWATCH: Record<Exclude<AppTheme, "midnight">, string> = {
  aurora: "linear-gradient(135deg, #14b8a6, #8b5cf6)",
  terminal: "linear-gradient(135deg, #052e16, #22c55e)",
  synthwave: "linear-gradient(135deg, #d946ef, #22d3ee)",
};

/**
 * Zoom de l'interface : valeur courante et raccourcis (`Ctrl + molette`, `Ctrl +`, `Ctrl -`,
 * `Ctrl 0`), posés une fois pour toute l'application.
 */
function useZoom() {
  // Lu après le montage : le script inline de `index.html` a déjà posé la valeur sur la racine.
  const [facteur, setFacteur] = useState(ZOOM_DEFAUT);
  useEffect(() => setFacteur(lireZoom()), []);

  useEffect(() => {
    const regler = (valeur: number) => setFacteur(appliquerZoom(valeur));
    const surMolette = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      regler(palierSuivant(lireZoom(), e.deltaY < 0 ? 1 : -1));
    };
    const surTouche = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      // `+` partage sa touche avec `=` selon les dispositions ; on accepte les deux, plus le pavé numérique.
      if (e.key === "+" || e.key === "=" || e.key === "Add") {
        e.preventDefault();
        regler(palierSuivant(lireZoom(), 1));
      } else if (e.key === "-" || e.key === "Subtract") {
        e.preventDefault();
        regler(palierSuivant(lireZoom(), -1));
      } else if (e.key === "0") {
        e.preventDefault();
        regler(ZOOM_DEFAUT);
      }
    };
    // `passive: false` est indispensable : sans lui, le navigateur refuse l'annulation et
    // applique SON zoom par-dessus le nôtre.
    window.addEventListener("wheel", surMolette, { passive: false });
    window.addEventListener("keydown", surTouche);
    return () => {
      window.removeEventListener("wheel", surMolette);
      window.removeEventListener("keydown", surTouche);
    };
  }, []);

  return { facteur, regler: (valeur: number) => setFacteur(appliquerZoom(valeur)) };
}

/**
 * Préférences d'affichage (thème, langue, zoom) réunies dans un seul menu en pied de barre
 * latérale : trois réglages de même nature qui occupaient trois lignes de navigation.
 *
 * Thème à trois états et non un interrupteur : « système » doit rester distinct de « clair »,
 * sinon un poste réglé en sombre ne peut plus suivre l'OS une fois le choix figé.
 */
export function DisplayMenu() {
  const { t, i18n } = useTranslation();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { facteur, regler } = useZoom();
  const style = useAppTheme();
  // Minuit montre la couleur du Branding, pas la couleur principale du style actif.
  const brand = useSettings().data?.primaryColor ?? "#2563eb";
  // `theme` vient de localStorage, indisponible au premier rendu : évite un scintillement d'icône.
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);

  const choix = (THEMES as readonly string[]).includes(theme ?? "") ? (theme as Theme) : "system";
  // L'icône reflète ce qui est AFFICHÉ (sombre/clair), pas le réglage.
  const Icone = monte ? ICONS[resolvedTheme === "dark" ? "dark" : "light"] : Monitor;
  const langue = i18n.resolvedLanguage?.startsWith("fr") ? "fr" : "en";
  const pourcent = enPourcentage(facteur);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuButton tooltip={t("nav.display")} />}>
        <Icone />
        <span className="flex-1">{t("nav.display")}</span>
        <span className="text-xs text-sidebar-foreground/60 uppercase">
          {langue}
          {facteur !== ZOOM_DEFAUT && ` · ${t("zoom.percent", { percent: pourcent })}`}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("theme.label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={choix} onValueChange={(value) => setTheme(value)}>
            {THEMES.map((mode) => {
              const ModeIcone = ICONS[mode];
              return (
                <DropdownMenuRadioItem key={mode} value={mode} closeOnClick={false}>
                  <ModeIcone />
                  {t(`theme.${mode}`)}
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("appTheme.label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={style}
            onValueChange={(value: AppTheme) => {
              setAppTheme(value);
              // Terminal et Synthwave sont pensés pour le sombre : on y bascule, l'utilisateur peut revenir.
              if (THEME_PRESETS[value].dark) setTheme("dark");
            }}
          >
            {APP_THEMES.map((id) => (
              <DropdownMenuRadioItem key={id} value={id} closeOnClick={false}>
                <span aria-hidden className="size-4 rounded-full ring-1 ring-foreground/10" style={{ backgroundImage: swatch(id, brand) }} />
                {t(`appTheme.${id}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("language.label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={langue} onValueChange={(value) => i18n.changeLanguage(value)}>
            {(["fr", "en"] as const).map((code) => (
              <DropdownMenuRadioItem key={code} value={code} closeOnClick={false}>
                <FlagIcon code={code} />
                {t(`language.${code}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("zoom.label")}</DropdownMenuLabel>
          <div className="flex gap-1">
            <DropdownMenuItem closeOnClick={false} className="flex-1 justify-center" aria-label={t("zoom.out")} onClick={() => regler(palierSuivant(facteur, -1))}>
              <Minus />
            </DropdownMenuItem>
            {/* Le zoom courant, seul pourcentage du menu ; un clic revient à 100 %. */}
            <DropdownMenuItem
              closeOnClick={false}
              className="flex-1 justify-center tabular-nums"
              title={facteur === ZOOM_DEFAUT ? undefined : t("zoom.reset")}
              aria-label={`${t("zoom.label")} ${t("zoom.percent", { percent: pourcent })}${facteur === ZOOM_DEFAUT ? "" : ` — ${t("zoom.reset")}`}`}
              disabled={facteur === ZOOM_DEFAUT}
              onClick={() => regler(ZOOM_DEFAUT)}
            >
              {t("zoom.percent", { percent: pourcent })}
            </DropdownMenuItem>
            <DropdownMenuItem closeOnClick={false} className="flex-1 justify-center" aria-label={t("zoom.in")} onClick={() => regler(palierSuivant(facteur, 1))}>
              <Plus />
            </DropdownMenuItem>
          </div>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
