import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { cn } from "@/lib/utils";

/**
 * Table de résultats à colonnes **découvertes à l'exécution** : sortie extraite d'une
 * requête, lignes d'une séquence, widget « tableau » d'un dashboard.
 *
 * Composant à part entière, et pas un fragment de JSX : le tri est un hook, il ne peut
 * donc pas vivre après les retours anticipés des vues qui l'affichent.
 *
 * `table-fixed` : les colonnes se partagent la largeur disponible plutôt que de prendre
 * leur largeur intrinsèque — sans quoi une seule valeur longue imposerait une barre de
 * défilement horizontale à toute la page. La valeur entière reste dans l'infobulle.
 */
export function DynamicRowsTable({
  colonnes,
  lignes: donnees,
  formatCell,
  colonneTete,
  classeLigne,
}: {
  colonnes: string[];
  lignes: Record<string, unknown>[];
  formatCell: (valeur: unknown) => string;
  /** Colonne de tête optionnelle, devant les colonnes de données (ex. le statut d'une ligne). */
  colonneTete?: {
    entete: string;
    valeur: (ligne: Record<string, unknown>) => unknown;
    rendu: (ligne: Record<string, unknown>) => ReactNode;
    className?: string;
  };
  classeLigne?: (ligne: Record<string, unknown>) => string | undefined;
}) {
  // Les colonnes n'étant connues qu'au rendu, les accesseurs sont construits à la volée.
  const valeurs: Record<string, (l: Record<string, unknown>) => unknown> = Object.fromEntries(
    colonnes.map((col) => [col, (l: Record<string, unknown>) => l[col]])
  );
  if (colonneTete) valeurs.__tete = colonneTete.valeur;

  const { lignes, sort, trier } = useTableSort(donnees, valeurs);

  return (
    <div className="rounded-md border">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            {colonneTete && (
              <SortableTableHead cle="__tete" sort={sort} onSort={trier} className={colonneTete.className}>
                {colonneTete.entete}
              </SortableTableHead>
            )}
            {colonnes.map((col) => (
              <SortableTableHead key={col} cle={col} sort={sort} onSort={trier} className="truncate">
                <span className="truncate" title={col}>
                  {col}
                </span>
              </SortableTableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lignes.map((ligne, i) => (
            <TableRow key={i} className={cn(classeLigne?.(ligne))}>
              {colonneTete && <TableCell>{colonneTete.rendu(ligne)}</TableCell>}
              {colonnes.map((col) => {
                const valeur = formatCell(ligne[col]);
                return (
                  <TableCell key={col} className="truncate font-mono text-xs" title={valeur}>
                    {valeur}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
