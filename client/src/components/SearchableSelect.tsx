import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type SearchableSelectOption = {
  value: string;
  label: string;
  /** Rendu personnalisé dans la liste (pastille de couleur, logo…) ; le filtre porte toujours sur label. */
  render?: React.ReactNode;
  /** Précision discrète à droite du libellé (un compteur…), dans la liste comme dans le champ. */
  hint?: string;
};

/** Insensible à la casse et aux accents ("prod" matche "Pré-Production"). */
function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Select data-driven avec recherche "contient" intégrée au menu.
 * Remplace le Select à children libres partout où l'utilisateur choisit dans une liste
 * de données (zones, systèmes, solutions…) — la recherche accélère l'accès dès que la
 * liste dépasse quelques éléments, et le menu s'ouvre systématiquement vers le bas.
 */
export function SearchableSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  /** Nom accessible quand aucun <label> n'est associé au déclencheur. */
  "aria-label"?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return options;
    return options.filter((o) => normalize(o.label).includes(q));
  }, [options, query]);

  return (
    <Select
      value={value}
      onValueChange={(v) => onValueChange((v as string) ?? "")}
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={className} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder}>
          {(v: string) => {
            const o = byValue.get(v);
            if (!o) return placeholder;
            return o.hint ? (
              <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                <span className="truncate">{o.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>
              </span>
            ) : (
              o.label
            );
          }}
        </SelectValue>
      </SelectTrigger>
      {/*
       * Par défaut, le popup du Select est forcé à la largeur du déclencheur
       * (`w-(--anchor-width)`) — qui lui-même épouse la largeur de la VALEUR SÉLECTIONNÉE
       * (`w-fit` sur le trigger). Un déclencheur rétréci sur une valeur courte ("alias")
       * tronquait donc les options plus longues ("attributes.thirdassignment") dans le menu,
       * qui ne peut pas être plus large que lui (`overflow-x-hidden`). On élargit le popup au
       * contenu (`w-max`), sans jamais descendre sous la largeur du déclencheur (`min-w-(--anchor-width)`).
       */}
      <SelectContent className="w-max min-w-(--anchor-width) max-w-[32rem]">
        <div className="sticky top-0 z-10 border-b bg-popover p-1">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("common.typeToFilter")}
              className="h-7 w-full rounded-md bg-transparent pr-2 pl-7 text-sm outline-none placeholder:text-muted-foreground"
              // Le popup Base UI capte les frappes pour son typeahead interne et les flèches
              // pour la navigation : on garde flèches/Entrée/Échap (navigation au clavier),
              // on retient tout le reste pour que la saisie aille dans ce champ.
              onKeyDown={(e) => {
                if (!["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key)) {
                  e.stopPropagation();
                }
              }}
            />
          </div>
        </div>
        {filtered.length === 0 && (
          <p className="px-2 py-2 text-xs text-muted-foreground">{t("common.noFilterResult")}</p>
        )}
        {filtered.map((o) => (
          <SelectItem key={o.value} value={o.value} className={cn(o.render && "gap-2")}>
            {o.render ?? o.label}
            {o.hint && <span className="ml-auto pl-3 text-xs text-muted-foreground">{o.hint}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
