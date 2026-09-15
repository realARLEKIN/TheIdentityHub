import { useTranslation } from "react-i18next";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { FlagIcon } from "@/components/FlagIcon";

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const current = i18n.resolvedLanguage?.startsWith("fr") ? "fr" : "en";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuButton tooltip={t("language.label")} />}>
        <FlagIcon code={current} />
        <span>{current === "fr" ? t("language.fr") : t("language.en")}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-40">
        <DropdownMenuRadioGroup value={current} onValueChange={(value) => i18n.changeLanguage(value)}>
          <DropdownMenuRadioItem value="fr">
            <FlagIcon code="fr" className="mr-2" />
            {t("language.fr")}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="en">
            <FlagIcon code="en" className="mr-2" />
            {t("language.en")}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
