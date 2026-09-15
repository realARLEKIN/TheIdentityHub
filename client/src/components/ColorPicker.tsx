import { Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { estCouleurClaire } from "@/lib/branding";
import { Input } from "@/components/ui/input";

/**
 * Sélecteur de couleur.
 *
 * Le champ natif `<input type="color">` s'affiche par défaut comme un carré terne enfermé
 * dans une boîte bordée, avec sa propre marge interne : impossible à accorder au reste de
 * l'interface. On neutralise donc son habillage (`appearance-none`) et on remet en forme ses
 * deux pseudo-éléments internes (`::-webkit-color-swatch-wrapper` et `::-webkit-color-swatch`)
 * pour que la pastille occupe TOUT le contrôle. Le sélecteur natif du système continue de
 * s'ouvrir au clic — on ne réimplémente pas une roue chromatique, on la présente mieux.
 *
 * Ces pseudo-éléments sont ceux de Chromium : c'est le moteur de l'application (Electron) et
 * celui du navigateur de développement. Un moteur qui les ignorerait retomberait simplement
 * sur le rendu natif, jamais sur un contrôle cassé.
 */
const CLASSES_PASTILLE =
  "cursor-pointer appearance-none rounded-lg border-0 bg-transparent p-0 shadow-sm outline-none " +
  "ring-1 ring-black/15 transition-shadow ring-inset hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring " +
  "dark:ring-white/20 " +
  "[&::-webkit-color-swatch]:rounded-lg [&::-webkit-color-swatch]:border-0 " +
  "[&::-webkit-color-swatch-wrapper]:rounded-lg [&::-webkit-color-swatch-wrapper]:p-0";

export function ColorSwatchInput({
  value,
  onChange,
  className,
  id,
  ariaLabel,
}: {
  value: string;
  onChange: (hex: string) => void;
  className?: string;
  id?: string;
  ariaLabel?: string;
}) {
  return (
    <input
      id={id}
      type="color"
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={cn(CLASSES_PASTILLE, "size-9", className)}
    />
  );
}

/**
 * Palette proposée pour la couleur primaire de l'application.
 *
 * Choisies MESURÉES, pas à l'œil. `applyPrimaryColor` pose un texte clair ou sombre sur la
 * couleur selon sa luminance : chacune de ces cinq atteint au moins 4,5:1 avec le texte que
 * l'application choisira réellement pour elle (AA, texte normal). Plusieurs teintes vives
 * pourtant tentantes ont été écartées à ce titre — sarcelle 600 et cyan 600 tombent à 3,5:1,
 * ambre 600 à 3,05:1.
 *
 * Les teintes sont réparties sur le cercle (38, 175, 221, 262, 345) pour qu'aucune paire ne
 * se confonde, et restent saturées. L'ambre est la seule à recevoir un texte sombre : c'est
 * voulu, elle apporte une variante claire là où les quatre autres sont profondes.
 */
export const COULEURS_PRIMAIRES = [
  { hex: "#2563EB", cle: "blue" },
  { hex: "#7C3AED", cle: "violet" },
  { hex: "#0F766E", cle: "teal" },
  { hex: "#F59E0B", cle: "amber" },
  { hex: "#BE123C", cle: "rose" },
] as const;

/** Comparaison de couleurs insensible à la casse : `#2563eb` et `#2563EB` sont la même. */
function memeCouleur(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Vrai si la couleur n'est aucune des propositions — c'est alors une couleur « sur mesure ». */
export function estCouleurPersonnalisee(
  value: string,
  presets: readonly { hex: string }[] = COULEURS_PRIMAIRES
): boolean {
  return !presets.some((p) => memeCouleur(value, p.hex));
}

/** Coche lisible sur la couleur : encre sombre sur une teinte claire, blanche sinon. */
function ClasseCoche({ couleur }: { couleur: string }) {
  return (
    <Check className={cn("size-4", estCouleurClaire(couleur) ? "text-black/80" : "text-white")} aria-hidden />
  );
}

/**
 * Dernière case de la rangée : la couleur « sur mesure ».
 *
 * Deux états dans une seule case, plutôt qu'un bouton texte à côté :
 * - aucune proposition retenue ⇒ la case porte la couleur choisie et sa coche, exactement
 *   comme les propositions : la rangée dit d'un coup d'œil ce qui est actif, y compris quand
 *   c'est une couleur libre ;
 * - une proposition retenue ⇒ la case redevient une simple invitation, contour pointillé et
 *   « + » — la forme reste celle des pastilles pour qu'elle se lise comme une de plus.
 *
 * Le champ natif est posé transparent PAR-DESSUS l'habillage : un `<input type="color">`
 * n'accepte pas d'enfants, on ne peut donc pas y dessiner la coche. Il reste le contrôle
 * réellement cliqué et focalisable — d'où l'anneau de focus porté par l'habillage via `peer`.
 */
export function ColorCustomSwatch({
  value,
  actif,
  onChange,
  className,
  ariaLabel,
}: {
  value: string;
  /** La couleur courante est-elle celle-ci (aucune proposition retenue) ? */
  actif: boolean;
  onChange: (hex: string) => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div className={cn("relative size-9", className)}>
      <input
        type="color"
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0"
      />
      <div
        aria-hidden
        className={cn(
          "flex size-full items-center justify-center rounded-lg transition-shadow",
          "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-hover:shadow-md",
          actif
            ? "shadow-sm ring-1 ring-black/15 ring-inset dark:ring-white/20"
            : "border-2 border-dashed border-input text-muted-foreground"
        )}
        style={actif ? { backgroundColor: value } : undefined}
      >
        {actif ? <ClasseCoche couleur={value} /> : <Plus className="size-4" aria-hidden />}
      </div>
    </div>
  );
}

/**
 * Rangée de couleurs prêtes à l'emploi.
 *
 * La pastille sélectionnée porte une coche, et non seulement un contour : sur une palette de
 * couleurs, un simple anneau se lit mal — il rivalise avec la couleur qu'il entoure.
 */
export function ColorPresets({
  value,
  onChange,
  label,
  presets = COULEURS_PRIMAIRES,
  trailing,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
  presets?: readonly { hex: string; cle: string }[];
  /** Case ajoutée en fin de rangée — la couleur sur mesure, pour qu'elle se lise avec les autres. */
  trailing?: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => {
          const actif = memeCouleur(value, preset.hex);
          return (
            <button
              key={preset.hex}
              type="button"
              onClick={() => onChange(preset.hex)}
              aria-label={preset.hex}
              aria-pressed={actif}
              title={preset.hex}
              className="flex size-9 items-center justify-center rounded-lg shadow-sm ring-1 ring-black/15 transition-shadow ring-inset outline-none hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring dark:ring-white/20"
              style={{ backgroundColor: preset.hex }}
            >
              {/* Coche blanche ou sombre selon la clarté du fond, pour rester lisible sur
                  l'ambre comme sur le violet. */}
              {actif && <ClasseCoche couleur={preset.hex} />}
            </button>
          );
        })}
        {trailing}
      </div>
    </div>
  );
}

/**
 * Pastille + champ hexadécimal, la forme complète utilisée dans les formulaires.
 *
 * Les deux restent synchronisés : la pastille écrit dans le champ, le champ repeint la
 * pastille. Le champ accepte la saisie libre (on tape volontiers un code sans `#`), la
 * pastille native n'affichant que les valeurs qu'elle comprend.
 */
export function ColorField({
  value,
  onChange,
  swatchId,
  hexId,
  hexLabel,
  ariaLabel,
}: {
  value: string;
  onChange: (hex: string) => void;
  swatchId?: string;
  hexId?: string;
  hexLabel?: string;
  ariaLabel?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <ColorSwatchInput id={swatchId} value={value} onChange={onChange} ariaLabel={ariaLabel} />
      <Input
        id={hexId}
        aria-label={hexLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-32 font-mono uppercase"
        spellCheck={false}
      />
    </div>
  );
}
