import { Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CircleMinus, CirclePlus, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  charSegments,
  foldRows,
  summarizeSideBySide,
  type DiffLineRef,
  type DiffSegment,
  type SideBySideRow,
} from "@/lib/toolbox/textDiff";

/** Lignes de contexte gardées autour de chaque différence quand les lignes identiques sont repliées. */
const CONTEXTE = 3;

/*
 * Case vide face à une ligne qui n'existe que de l'autre côté. Hachurée plutôt que blanche : un
 * vide uni se confond avec une ligne vide du fichier. La couleur dérive du texte du thème, la
 * case reste donc discrète en clair comme en sombre.
 */
const HACHURE =
  "[background-image:repeating-linear-gradient(-45deg,color-mix(in_oklab,var(--foreground)_6%,transparent)_0_6px,transparent_6px_12px)]";

type Cote = "gauche" | "droite";

function Cellule({
  ligne,
  segments,
  ton,
  cote,
}: {
  ligne?: DiffLineRef;
  segments?: DiffSegment[];
  ton: "neutre" | "retire" | "ajoute";
  cote: Cote;
}) {
  const bordure = cote === "droite" && "border-l";
  if (!ligne) return <div className={cn("min-h-[1.6em]", bordure, HACHURE)} />;
  return (
    <div
      className={cn(
        "flex min-w-0",
        bordure,
        ton === "retire" && "bg-red-500/10",
        ton === "ajoute" && "bg-emerald-500/10"
      )}
    >
      <span
        className={cn(
          "w-12 shrink-0 pr-3 text-right text-muted-foreground tabular-nums select-none",
          ton === "neutre" && "opacity-70"
        )}
      >
        {ligne.num}
      </span>
      <span className="min-w-0 flex-1 px-3 break-all whitespace-pre-wrap">
        {segments
          ? segments.map((s, i) =>
              s.changed ? (
                <mark
                  key={i}
                  className={cn(
                    "rounded-[2px] text-inherit",
                    ton === "retire" ? "bg-red-500/35" : "bg-emerald-500/35"
                  )}
                >
                  {s.text}
                </mark>
              ) : (
                <Fragment key={i}>{s.text}</Fragment>
              )
            )
          : ligne.text}
      </span>
    </div>
  );
}

function Ligne({ row }: { row: SideBySideRow }) {
  // Le surlignage au caractère n'est calculé que pour les lignes modifiées, et une seule fois.
  const segments = useMemo(
    () => (row.type === "modified" ? charSegments(row.left.text, row.right.text) : null),
    [row]
  );
  switch (row.type) {
    case "equal":
      return (
        <>
          <Cellule ligne={row.left} ton="neutre" cote="gauche" />
          <Cellule ligne={row.right} ton="neutre" cote="droite" />
        </>
      );
    case "modified":
      return (
        <>
          <Cellule ligne={row.left} segments={segments!.left} ton="retire" cote="gauche" />
          <Cellule ligne={row.right} segments={segments!.right} ton="ajoute" cote="droite" />
        </>
      );
    case "removed":
      return (
        <>
          <Cellule ligne={row.left} ton="retire" cote="gauche" />
          <Cellule ton="neutre" cote="droite" />
        </>
      );
    case "added":
      return (
        <>
          <Cellule ton="neutre" cote="gauche" />
          <Cellule ligne={row.right} ton="ajoute" cote="droite" />
        </>
      );
  }
}

/**
 * Diff ligne à ligne CÔTE À CÔTE, sur le modèle de DiffChecker.
 *
 * Les deux volets vivent dans UNE seule grille à deux colonnes, rangée par rangée : ils défilent
 * ensemble et, quand une ligne longue passe à la ligne d'un côté, la rangée grandit des deux —
 * deux listes séparées se désaligneraient à la première ligne repliée.
 */
export function SideBySideDiff({
  rows,
  onlyDiffs,
  leftText,
  rightText,
}: {
  rows: SideBySideRow[];
  /** Replie les longues séries de lignes identiques (contexte gardé autour des différences). */
  onlyDiffs: boolean;
  /** Textes effectivement comparés (normalisés le cas échéant), pour « Copier tout ». */
  leftText: string;
  rightText: string;
}) {
  const { t } = useTranslation();
  const [deplies, setDeplies] = useState<ReadonlySet<number>>(() => new Set());

  // Un nouveau diff (autre source, autre option) n'a plus les mêmes plis : on repart replié.
  useEffect(() => {
    setDeplies(new Set());
  }, [rows]);

  const resume = useMemo(() => summarizeSideBySide(rows), [rows]);
  const items = useMemo(
    () => (onlyDiffs ? foldRows(rows, CONTEXTE, deplies) : rows.map((row) => ({ kind: "row" as const, row }))),
    [rows, onlyDiffs, deplies]
  );
  const lignesGauche = rows.reduce((n, r) => (r.type !== "added" ? n + 1 : n), 0);
  const lignesDroite = rows.reduce((n, r) => (r.type !== "removed" ? n + 1 : n), 0);

  async function copier(texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      toast.success(t("toolbox.compare.diff.copied"));
    } catch {
      toast.error(t("toolbox.compare.diff.copyFailed"));
    }
  }

  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{t("toolbox.compare.diff.emptyResult")}</p>;
  }
  const aucuneDifference = resume.removed === 0 && resume.added === 0;

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="grid grid-cols-2 border-b text-sm">
        {(
          [
            {
              cote: "gauche",
              Icone: CircleMinus,
              titre: t("toolbox.compare.diff.removedCount", { count: resume.removed }),
              lignes: lignesGauche,
              texte: leftText,
              couleur: "text-red-700 dark:text-red-400",
            },
            {
              cote: "droite",
              Icone: CirclePlus,
              titre: t("toolbox.compare.diff.addedCount", { count: resume.added }),
              lignes: lignesDroite,
              texte: rightText,
              couleur: "text-emerald-700 dark:text-emerald-400",
            },
          ] as const
        ).map(({ cote, Icone, titre, lignes, texte, couleur }) => (
          <div key={cote} className={cn("flex min-w-0 flex-wrap items-center gap-3 px-3 py-2", cote === "droite" && "border-l")}>
            <span className={cn("flex items-center gap-1.5 font-medium", couleur)}>
              <Icone className="size-4" aria-hidden />
              {titre}
            </span>
            <span className="ml-auto text-muted-foreground tabular-nums">
              {t("toolbox.compare.diff.lineCount", { count: lignes })}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => void copier(texte)}>
              <Copy /> {t("toolbox.compare.diff.copyAll")}
            </Button>
          </div>
        ))}
      </div>

      {onlyDiffs && aucuneDifference ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("toolbox.compare.diff.noDiffs")}</p>
      ) : (
        <div className="grid grid-cols-2 font-mono text-xs leading-[1.6]">
          {items.map((item, index) =>
            item.kind === "fold" ? (
              <button
                key={`pli-${item.start}`}
                type="button"
                onClick={() => setDeplies((s) => new Set(s).add(item.start))}
                className="col-span-2 border-y bg-muted/40 px-3 py-1 text-left font-sans text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {t("toolbox.compare.diff.fold", { count: item.count })}
              </button>
            ) : (
              <Ligne key={index} row={item.row} />
            )
          )}
        </div>
      )}
    </div>
  );
}
