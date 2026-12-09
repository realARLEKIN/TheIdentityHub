import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { cn } from "@/lib/utils";

/** Nombre d'attributs rendus d'un coup ; la suite se charge en faisant défiler. */
const PAS = 50;

/** Insensible à la casse et aux accents, comme `SearchableSelect`. */
function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Champ de chemin d'attribut : saisie LIBRE, avec la liste des attributs connus en suggestion.
 *
 * Remplace le `<datalist>` natif, dont la liste est dessinée par le navigateur : impossible à
 * habiller comme les autres listes déroulantes, toujours complète (des centaines d'attributs
 * d'un coup) et libre de déborder sous le bas de la fenêtre.
 *
 * - Même habillage que `SearchableSelect`, mais la police reste à chasse fixe : un chemin
 *   (`attributes.statuskey`) doit se distinguer d'un libellé d'un coup d'œil.
 * - La saisie reste libre : un chemin absent du contrat (imbriqué, hors contrat) est accepté.
 * - Rendu PROGRESSIF : `PAS` attributs, puis la suite en approchant du bas de la liste — au
 *   défilement comme au clavier. Le filtre, lui, porte toujours sur la liste entière.
 * - Le popup est borné à la hauteur réellement disponible (`--available-height`) et bascule
 *   au-dessus du champ quand la place manque en dessous.
 */
export function PathCombobox({
  id,
  value,
  onValueChange,
  options,
  placeholder,
  className,
  size = "default",
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  className?: string;
  size?: "default" | "sm";
}) {
  const { t } = useTranslation();
  const [limite, setLimite] = useState(PAS);

  // Une valeur déjà égale à un attribut ne filtre pas : rouvrir le champ doit permettre d'en
  // choisir un autre, pas n'afficher que celui qui est déjà saisi.
  const correspondances = useMemo(() => {
    const requete = normalize(value.trim());
    if (!requete || options.includes(value)) return options;
    return options.filter((o) => normalize(o).includes(requete));
  }, [options, value]);

  const affichees = useMemo(() => correspondances.slice(0, limite), [correspondances, limite]);

  function chargerSuite() {
    setLimite((l) => (l < correspondances.length ? l + PAS : l));
  }

  return (
    <Autocomplete.Root
      items={options}
      filteredItems={affichees}
      filter={null}
      value={value}
      openOnInputClick
      onValueChange={(v) => {
        onValueChange(v);
        setLimite(PAS);
      }}
      onOpenChange={(ouvert) => {
        if (ouvert) setLimite(PAS);
      }}
      onItemHighlighted={(item) => {
        // Au clavier, arriver sur les derniers attributs chargés charge la suite : la flèche
        // bas ne bute donc jamais sur le 50e.
        if (typeof item === "string" && affichees.indexOf(item) >= affichees.length - 5) chargerSuite();
      }}
    >
      <Autocomplete.Input
        id={id}
        placeholder={placeholder}
        className={cn(
          "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 font-mono transition-colors outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30",
          size === "sm" ? "h-7 text-xs" : "h-8 text-base md:text-sm",
          className
        )}
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="isolate z-50 outline-none" sideOffset={4} align="start">
          <Autocomplete.Popup className="relative isolate z-50 flex max-h-[min(20rem,var(--available-height))] w-max max-w-[32rem] min-w-(--anchor-width) origin-(--transform-origin) flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-(--motion-fast) ease-standard data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <Autocomplete.Empty className="px-2 py-2 text-xs text-muted-foreground empty:hidden">
              {t("common.noFilterResult")}
            </Autocomplete.Empty>
            <Autocomplete.List
              className="min-h-0 flex-1 overflow-y-auto p-1 empty:p-0"
              onScroll={(e) => {
                const liste = e.currentTarget;
                if (liste.scrollTop + liste.clientHeight >= liste.scrollHeight - 48) chargerSuite();
              }}
            >
              {(item: string) => (
                <Autocomplete.Item
                  key={item}
                  value={item}
                  className="relative flex w-full cursor-default items-center rounded-md px-1.5 py-1 font-mono text-sm whitespace-nowrap outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {item}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
            {/* Sans ce pied, une liste tronquée à 50 laisserait croire qu'il n'y a rien d'autre. */}
            {correspondances.length > affichees.length && (
              <div className="shrink-0 border-t px-2 py-1 text-xs text-muted-foreground tabular-nums">
                {t("common.showingOf", { shown: affichees.length, total: correspondances.length })}
              </div>
            )}
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
