import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Comparaison insensible à la casse ET aux accents, comme le filtre de `SearchableSelect`. */
function normaliser(valeur: string) {
  return valeur
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase();
}

/**
 * Saisie de tags libres, avec autocomplétion sur le vocabulaire déjà employé.
 *
 * Pas d'entité `Tag` à administrer : un tag naît de sa première utilisation. L'autocomplétion
 * est ce qui empêche le vocabulaire de se disperser en variantes (« réseau », « Reseau »…)
 * sans imposer d'étape de création préalable.
 */
export function TagInput({
  tags,
  onChange,
  suggestions = [],
  placeholder,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
}) {
  const { t } = useTranslation();
  const [saisie, setSaisie] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const dejaPris = useMemo(() => new Set(tags.map(normaliser)), [tags]);

  const proposees = useMemo(() => {
    const q = normaliser(saisie.trim());
    return suggestions
      .filter((s) => !dejaPris.has(normaliser(s)))
      .filter((s) => (q ? normaliser(s).includes(q) : true))
      .slice(0, 8);
  }, [suggestions, saisie, dejaPris]);

  function ajouter(tag: string) {
    const propre = tag.trim().replace(/\s+/g, " ");
    // Le doublon est refusé silencieusement : rien de fautif à signaler, le tag est déjà là.
    if (!propre || dejaPris.has(normaliser(propre))) {
      setSaisie("");
      return;
    }
    onChange([...tags, propre]);
    setSaisie("");
  }

  function retirer(index: number) {
    onChange(tags.filter((_, i) => i !== index));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Entrée et virgule valident : la virgule est le séparateur qu'on tape naturellement.
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      ajouter(saisie);
    } else if (e.key === "Backspace" && !saisie && tags.length > 0) {
      // Retour arrière sur un champ vide retire le dernier tag — geste attendu ici.
      retirer(tags.length - 1);
    } else if (e.key === "Escape") {
      setOuvert(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag, i) => (
          <Badge key={`${tag}-${i}`} variant="secondary" className="gap-1 pr-1">
            {tag}
            <button
              type="button"
              onClick={() => retirer(i)}
              className="rounded-sm opacity-60 hover:opacity-100"
              aria-label={t("procedures.removeTag", { tag })}
            >
              <X className="size-3" />
            </button>
          </Badge>
        ))}
        {tags.length === 0 && <span className="text-xs text-muted-foreground">{t("procedures.noTag")}</span>}
      </div>

      <div className="relative">
        <Input
          ref={inputRef}
          value={saisie}
          placeholder={placeholder ?? t("procedures.tagPlaceholder")}
          onChange={(e) => {
            setSaisie(e.target.value);
            setOuvert(true);
          }}
          onFocus={() => setOuvert(true)}
          // `blur` différé : sans ce délai, le clic sur une suggestion serait annulé par la
          // fermeture avant que l'événement n'atteigne le bouton.
          onBlur={() => setTimeout(() => setOuvert(false), 120)}
          onKeyDown={onKeyDown}
        />

        {ouvert && proposees.length > 0 && (
          <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
            {proposees.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  ajouter(s);
                  inputRef.current?.focus();
                }}
                className={cn("block w-full px-3 py-1.5 text-left text-sm hover:bg-accent")}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
