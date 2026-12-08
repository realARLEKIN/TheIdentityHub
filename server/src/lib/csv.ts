/**
 * Écriture CSV (RFC 4180) pour les téléchargements : résultat d'un run, lignes en échec.
 *
 * La lecture, elle, se fait dans le navigateur : le fichier déposé par l'utilisateur ne
 * transite jamais par le serveur.
 */

/** Caractères qui feraient d'une cellule une FORMULE à l'ouverture dans un tableur. */
const DEBUTS_DANGEREUX = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Neutralise l'injection de formule : une valeur venue d'une API (ou du fichier d'origine)
 * ne doit pas s'exécuter parce qu'on la rouvre dans Excel. Préfixée d'une apostrophe, elle
 * reste lisible et redevient du texte.
 */
function neutraliser(valeur: string): string {
  return DEBUTS_DANGEREUX.some((d) => valeur.startsWith(d)) ? `'${valeur}` : valeur;
}

function cellule(valeur: unknown): string {
  const texte = valeur === null || valeur === undefined ? "" : String(valeur);
  const sur = neutraliser(texte);
  return /[",;\n\r]/.test(sur) ? `"${sur.replace(/"/g, '""')}"` : sur;
}

/**
 * Construit un CSV à partir de lignes et d'une liste ordonnée de colonnes.
 * Séparateur `,` et BOM UTF-8 : Excel ouvre alors correctement les accents.
 */
export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const lignes = [columns.map(cellule).join(",")];
  for (const row of rows) {
    lignes.push(columns.map((c) => cellule(row[c])).join(","));
  }
  return "﻿" + lignes.join("\r\n") + "\r\n";
}
