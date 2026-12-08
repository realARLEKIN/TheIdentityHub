import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";

const THEMES = ["light", "dark", "system"] as const;
type Theme = (typeof THEMES)[number];

const ICONS: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/**
 * Sélecteur de thème, jumeau de `LanguageSwitcher` (même gabarit de menu, même place dans
 * le pied de la barre latérale) : ce sont deux préférences d'affichage de même nature.
 *
 * Trois états et non un simple interrupteur : « système » doit rester distinct de « clair »,
 * sinon un poste réglé en sombre ne peut plus suivre l'OS une fois le choix figé.
 */
export function ThemeSwitcher() {
  const { t } = useTranslation();
  const { theme, resolvedTheme, setTheme } = useTheme();
  // `theme` vient de localStorage, indisponible au premier rendu : afficher tout de suite
  // une icône « clair » puis basculer produirait un scintillement dans la barre latérale.
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);

  const choix = (THEMES as readonly string[]).includes(theme ?? "") ? (theme as Theme) : "system";
  // L'icône reflète ce qui est AFFICHÉ (sombre/clair), pas le réglage : en mode « système »
  // c'est le rendu effectif qui renseigne l'utilisateur.
  const Icone = monte ? ICONS[resolvedTheme === "dark" ? "dark" : "light"] : Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuButton tooltip={t("theme.label")} />}>
        <Icone />
        <span>{monte ? t(`theme.${choix}`) : t("theme.label")}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-40">
        <DropdownMenuRadioGroup value={choix} onValueChange={(value) => setTheme(value)}>
          {THEMES.map((mode) => {
            const ModeIcone = ICONS[mode];
            return (
              <DropdownMenuRadioItem key={mode} value={mode}>
                <ModeIcone className="mr-2 size-4" />
                {t(`theme.${mode}`)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
