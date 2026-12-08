import { useTranslation } from "react-i18next";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { resoudreReference } from "@/lib/dateCriteria";
import { DATE_FORMATS, type DateFormat } from "@/lib/types";

/** Un exemple par unité de décalage — dans l'ordre, du plus court au plus long. */
const UNITES = [
  { cle: "min", exemple: "now - 30min" },
  { cle: "h", exemple: "now - 12h" },
  { cle: "d", exemple: "today - 30d" },
  { cle: "w", exemple: "today - 2w" },
  { cle: "mo", exemple: "today - 1mo" },
  { cle: "y", exemple: "today - 1y" },
] as const;

/** Une valeur de la donnée lisible dans chaque format — ce sont des données, jamais traduites. */
const EXEMPLES_FORMAT: Record<DateFormat, string> = {
  auto: "2026-09-15T08:30:00Z",
  dmy: "15/09/2026",
  mdy: "09/15/2026",
  ymd: "2026/09/15",
  unix_s: "1757930000",
  unix_ms: "1757930000000",
};

/**
 * Aide des formules de date : chaque convention illustrée par UN exemple, avec la date qu'il
 * produit aujourd'hui.
 *
 * Les résultats sont calculés par le module même qui sert l'aperçu (et, côté serveur, le
 * filtre) : l'aide ne peut donc pas promettre une date que le widget ne retiendrait pas. Le
 * contenu n'est monté qu'à l'ouverture, les dates sont donc celles du moment où on la consulte.
 */
export function DateFormulaHelp() {
  const { t, i18n } = useTranslation();

  function resultat(expression: string): string {
    const reference = resoudreReference(expression, "auto", new Date());
    if (!reference) return "";
    const date = new Intl.DateTimeFormat(
      i18n.language,
      reference.precision === "jour" ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" }
    ).format(new Date(reference.instant));
    return t("dashboards.dateHelp.result", { date });
  }

  const ligne = (code: string, sens: string) => (
    <div key={code} className="contents">
      <code className="font-mono text-xs whitespace-nowrap">{code}</code>
      <span className="text-xs text-muted-foreground">{sens}</span>
      <span className="text-xs whitespace-nowrap tabular-nums">{resultat(code)}</span>
    </div>
  );

  const unMoisAvant = resoudreReference("today - 1mo", "auto", new Date());

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("dashboards.dateHelp.button")}
            title={t("dashboards.dateHelp.button")}
          />
        }
      >
        <CircleHelp />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[28rem] space-y-3">
        <PopoverTitle>{t("dashboards.dateHelp.title")}</PopoverTitle>

        <section className="space-y-1.5">
          <h4 className="text-xs font-medium">{t("dashboards.dateHelp.startTitle")}</h4>
          <div className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3 gap-y-1">
            {ligne("today", t("dashboards.dateHelp.today"))}
            {ligne("now", t("dashboards.dateHelp.now"))}
            {ligne("2026-01-31", t("dashboards.dateHelp.literal"))}
          </div>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-xs font-medium">{t("dashboards.dateHelp.offsetsTitle")}</h4>
          <p className="text-xs text-muted-foreground">{t("dashboards.dateHelp.offsetsHint")}</p>
          <div className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3 gap-y-1">
            {UNITES.map(({ cle, exemple }) => ligne(exemple, `${cle} — ${t(`dashboards.dateHelp.units.${cle}`)}`))}
            {ligne("today - 1mo + 2d", t("dashboards.dateHelp.combinedTitle"))}
          </div>
        </section>

        {/* L'exemple détaillé : la question qu'on se pose vraiment devant « today - 1mo ». */}
        <section className="space-y-1 rounded-md bg-muted/60 p-2">
          <h4 className="font-mono text-xs font-medium">{t("dashboards.dateHelp.exampleTitle")}</h4>
          <p className="text-xs text-muted-foreground">
            {t("dashboards.dateHelp.exampleText", {
              date: unMoisAvant
                ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "full" }).format(new Date(unMoisAvant.instant))
                : "",
            })}
          </p>
        </section>

        <section className="space-y-1.5">
          <h4 className="text-xs font-medium">{t("dashboards.dateHelp.formatsTitle")}</h4>
          <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1">
            {DATE_FORMATS.map((format) => (
              <div key={format} className="contents">
                <span className="text-xs text-muted-foreground">{t(`dashboards.dateFormats.${format}`)}</span>
                <code className="font-mono text-xs">{EXEMPLES_FORMAT[format]}</code>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("dashboards.dateHelp.formatsHint")}</p>
          <p className="text-xs text-muted-foreground">{t("dashboards.dateHelp.ambiguous")}</p>
        </section>
      </PopoverContent>
    </Popover>
  );
}
