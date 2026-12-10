import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type SortDirection = "asc" | "desc";
export type SortState<K extends string> = { key: K; sens: SortDirection };

/**
 * Tri d'un tableau, à l'usage des listes de l'application.
 *
 * Le tri est **local et non persistant** : c'est un confort de lecture, pas un état
 * métier. Cohérent avec le reste de l'outil, où rien de l'exécution n'est persisté.
 */
export function useTableSort<T, K extends string>(
  lignes: T[],
  /** Valeur à comparer pour chaque colonne triable. */
  values: Record<K, (ligne: T) => unknown>,
  initial?: SortState<K>
) {
  const [sort, setSort] = useState<SortState<K> | null>(initial ?? null);

  // Les accesseurs sont presque toujours déclarés en ligne : les mettre en dépendance
  // de useMemo relancerait le tri à chaque rendu. La référence suit sans déclencher.
  const refValeurs = useRef(values);
  refValeurs.current = values;

  const lignesTriees = useMemo(() => {
    if (!sort) return lignes;
    const value = refValeurs.current[sort.key];
    if (!value) return lignes;

    return [...lignes].sort((x, y) => {
      const a = value(x);
      const b = value(y);
      // Les cases vides restent en bas dans les DEUX sens : une valeur absente n'est
      // pas « petite », elle est absente — la remonter en tête n'aiderait personne.
      const aVide = a == null || a === "";
      const bVide = b == null || b === "";
      if (aVide || bVide) return aVide && bVide ? 0 : aVide ? 1 : -1;
      return sort.sens === "asc" ? comparer(a, b) : -comparer(a, b);
    });
  }, [lignes, sort]);

  /** Premier clic : croissant. Clics suivants : inversion. */
  function trier(key: K) {
    setSort((prec) => (prec?.key === key ? { key, sens: prec.sens === "asc" ? "desc" : "asc" } : { key, sens: "asc" }));
  }

  return { lignes: lignesTriees, sort, trier };
}

function comparer(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  // `numeric` trie « env 2 » avant « env 10 » ; `sensitivity: base` ignore casse et
  // accents, pour que « Éditeur » se range avec « Editeur » et non en fin de liste.
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * En-tête de colonne cliquable. `aria-sort` porte l'état pour les lecteurs d'écran,
 * l'icône le porte visuellement.
 */
export function SortableTableHead<K extends string>({
  sortKey: key,
  sort,
  onSort,
  align = "left",
  className,
  children,
}: {
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  /** À aligner sur la colonne : les nombres se lisent à droite. */
  align?: "left" | "right";
  className?: string;
  children: React.ReactNode;
}) {
  const active = sort?.key === key;
  const Icone = !active ? ChevronsUpDown : sort.sens === "asc" ? ArrowUp : ArrowDown;

  return (
    <TableHead
      className={cn("p-0", className)}
      aria-sort={active ? (sort.sens === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(key)}
        className={cn(
          "flex h-10 w-full items-center gap-1 px-2 font-medium hover:text-foreground/80",
          align === "right" ? "justify-end" : "text-left"
        )}
      >
        {children}
        <Icone className={cn("size-3.5 shrink-0", active ? "opacity-70" : "opacity-30")} />
      </button>
    </TableHead>
  );
}
