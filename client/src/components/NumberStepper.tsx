import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bornerEntier } from "@/lib/settingsForm";

/**
 * Champ numérique compact : − / valeur / +. La saisie libre reste possible ; elle n'est
 * validée (bornée) qu'à la perte de focus, pour ne pas corriger un nombre en cours de frappe.
 */
export function NumberStepper({
  id,
  value,
  onChange,
  min,
  max,
  label,
  className,
}: {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  /** Nom accessible du champ (le libellé visible de la ligne, en général). */
  label: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [texte, setTexte] = useState(String(value));
  useEffect(() => setTexte(String(value)), [value]);

  const valider = () => {
    const next = bornerEntier(texte, min, max, value);
    setTexte(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <div className={cn("inline-flex h-8 items-center rounded-md border bg-background", className)}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="rounded-r-none"
        aria-label={t("stepper.decrease", { label })}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus />
      </Button>
      <input
        id={id}
        inputMode="numeric"
        aria-label={label}
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        onBlur={valider}
        onKeyDown={(e) => e.key === "Enter" && valider()}
        className="h-full w-16 border-x bg-transparent text-center font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="rounded-l-none"
        aria-label={t("stepper.increase", { label })}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus />
      </Button>
    </div>
  );
}
