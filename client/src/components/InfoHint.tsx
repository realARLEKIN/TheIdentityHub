import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * Explication à la demande : un vrai bouton (clavier, clic) qui ouvre le texte dans une bulle.
 * Remplace les infobulles `title` au survol, invisibles au clavier et au toucher.
 */
export function InfoHint({ text, label, className }: { text: React.ReactNode; label?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger render={<Button type="button" variant="ghost" size="icon-xs" className={className ?? "text-muted-foreground"} aria-label={label ?? t("a11y.moreInfo")} />}>
        <Info />
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm">{text}</PopoverContent>
    </Popover>
  );
}
