/** Résultat d'un formatage : soit le texte produit, soit une erreur localisée. */
export type FormatResult = { ok: true; value: string } | { ok: false; message: string };

/** Convertit une position brute (index dans la chaîne) en ligne/colonne 1-based. */
function positionToLineColumn(source: string, position: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < position && i < source.length; i++) {
    if (source[i] === "\n") {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: position - lastNewline };
}

/** Trie récursivement les clés d'un objet (préserve tableaux et valeurs primitives). */
function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function formatJson(source: string, options: { indent: string; sortKeys: boolean; minify: boolean }): FormatResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (err) {
    // Le message natif du moteur JS contient généralement "... at position N" — on le convertit
    // en ligne/colonne, plus lisible. Si le moteur ne l'expose pas dans ce format, on retombe
    // sur le message brut plutôt que d'inventer une position fausse.
    const message = err instanceof Error ? err.message : String(err);
    const match = message.match(/position (\d+)/);
    if (match) {
      const { line, column } = positionToLineColumn(source, Number(match[1]));
      return { ok: false, message: `Ligne ${line}, colonne ${column} : ${message}` };
    }
    return { ok: false, message };
  }

  const toStringify = options.sortKeys ? sortKeysDeep(parsed) : parsed;
  const value = options.minify ? JSON.stringify(toStringify) : JSON.stringify(toStringify, null, options.indent);
  return { ok: true, value };
}
