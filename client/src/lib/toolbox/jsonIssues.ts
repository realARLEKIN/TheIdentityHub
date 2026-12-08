import { jsonrepair } from "jsonrepair";
import type { FormatResult } from "./jsonFormat";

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

const MAX_ISSUES = 20;

/**
 * `JSON.parse` s'arrête à la première erreur de syntaxe — pour donner une vue d'ensemble avant
 * correction, on scanne tout le document avec des motifs heuristiques ciblant les fautes les plus
 * fréquentes (virgule finale, guillemets simples, clé non quotée, guillemets doublés). Heuristique
 * et non exhaustif par nature (pas un vrai parseur tolérant aux erreurs) — un complément au message
 * d'erreur natif de `JSON.parse`, pas un remplacement.
 */
const ISSUE_PATTERNS: { re: RegExp; message: string }[] = [
  { re: /,(\s*[}\]])/g, message: "Virgule finale (trailing comma) avant une accolade/crochet fermant." },
  { re: /(?:^|[{,]\s*)'((?:[^'\\]|\\.)*)'\s*:/g, message: "Clé entre guillemets simples — JSON exige des guillemets doubles." },
  { re: /:\s*'((?:[^'\\]|\\.)*)'/g, message: "Valeur entre guillemets simples — JSON exige des guillemets doubles." },
  { re: /(?:^|[{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, message: "Clé non quotée — JSON exige des clés entre guillemets doubles." },
  { re: /""([^"]*)""/g, message: "Guillemets doublés (\"\"…\"\") — probable faute de frappe." },
];

export type JsonIssue = { line: number; column: number; message: string };

export function detectJsonIssues(source: string): JsonIssue[] {
  const issues: JsonIssue[] = [];
  for (const { re, message } of ISSUE_PATTERNS) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null && issues.length < MAX_ISSUES) {
      const { line, column } = positionToLineColumn(source, match.index);
      issues.push({ line, column, message });
      if (match[0].length === 0) re.lastIndex++;
    }
  }
  return issues
    .sort((a, b) => a.line - b.line || a.column - b.column)
    .slice(0, MAX_ISSUES);
}

/**
 * `jsonrepair` répare très bien les virgules manquantes/finales, les guillemets simples ou
 * manquants, les commentaires, les clés non quotées, les commas/deux-points superflus, etc. —
 * mais il ne DEVINE PAS un délimiteur d'ouverture (`{`/`[`) totalement absent : dès que le tout
 * premier caractère structurel n'est pas celui attendu (un deux-points en tête, une accolade/un
 * crochet fermant sans ouvrant correspondant), il échoue net avec « Unexpected character ». C'est
 * exactement le cas rapporté (accolades/crochets supprimés) : `jsonrepair` seul n'a rien à quoi
 * accrocher sa réparation.
 *
 * On comble ce trou avec un pré-passage dédié : un scan à un seul parcours, qui ignore le contenu
 * des chaînes (guillemets simples ou doubles, échappement `\` respecté) et suit une PILE des
 * ouvrants `{`/`[` rencontrés. Deux signaux, cumulables :
 *  - une fermeture `}`/`]` qui ne correspond à rien en haut de pile (pile vide ou type différent)
 *    révèle un ouvrant manquant PLUS TÔT dans le document — on le note, dans l'ordre de
 *    découverte ;
 *  - un `:` rencontré alors qu'on est déjà revenu au niveau racine (pile vide) trahit un objet
 *    entier dont l'accolade englobante a disparu (`"a": 1, "b": 2` n'est valide qu'à l'intérieur
 *    d'un `{...}` — jamais tel quel).
 *
 * Les ouvrants ainsi déduits sont préfixés au document, dans l'ordre INVERSE de leur découverte
 * (le dernier trou détecté est le plus englobant, donc le premier caractère du préfixe final) —
 * un objet `{"x": 1}` dont il manque `[` ET `{` reconstitue exactement `[{...` et pas `{[...`.
 * Une fermeture manquante en fin de document reste ensuite du ressort de `jsonrepair`, qui la gère
 * déjà très bien tout seul (vérifié : il ajoute la bonne accolade/le bon crochet). Sur un document
 * déjà valide ou dont seule la fermeture manque, ce pré-passage ne détecte rien et ne change rien
 * — aucune régression sur ce que `jsonrepair` couvrait déjà.
 *
 * Reste heuristique par nature (comme `detectJsonIssues`) : une apostrophe au milieu d'un texte
 * non quoté (ex. « it's ») peut fausser le suivi de chaîne, et une suppression de délimiteur en
 * plein milieu d'un document (pas à ses extrémités) reste par nature ambiguë — aucun outil ne peut
 * deviner à coup sûr où le replacer.
 */
function computeMissingOpenerPrefix(source: string): string {
  const stack: ("{" | "[")[] = [];
  const discovered: ("{" | "[")[] = [];
  let topLevelColonSeen = false;
  let inString = false;
  let stringQuote = "";
  let escaped = false;

  for (const ch of source) {
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === stringQuote) {
        inString = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringQuote = ch;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}") {
      if (stack.length > 0 && stack[stack.length - 1] === "{") stack.pop();
      else discovered.push("{");
    } else if (ch === "]") {
      if (stack.length > 0 && stack[stack.length - 1] === "[") stack.pop();
      else discovered.push("[");
    } else if (ch === ":" && stack.length === 0) {
      topLevelColonSeen = true;
    }
  }

  if (discovered.length > 0) return discovered.reverse().join("");
  // Racine faite de paires clé/valeur sans accolade englobante : `jsonrepair` échoue tel quel
  // (le deux-points en tête n'a de sens qu'à l'intérieur d'un objet), mais lui fournir l'accolade
  // manquante suffit — il se charge ensuite de tout le reste (virgules, guillemets, fermeture).
  if (topLevelColonSeen && source.trimStart()[0] !== "{") return "{";
  return "";
}

/**
 * Correction automatique : le pré-passage ci-dessus reconstitue les délimiteurs d'ouverture
 * manquants, puis `jsonrepair` prend le relais pour tout le reste (virgules manquantes/finales,
 * guillemets simples ou manquants, commentaires, valeurs non quotées, fermetures manquantes…),
 * suivi d'un reformatage standard. Le document corrigé DOIT être revérifié par l'utilisateur —
 * une réparation heuristique peut légitimement deviner autre chose que l'intention d'origine
 * (ex. où insérer une virgule manquante, ou où repositionner un délimiteur supprimé en plein
 * milieu du document).
 */
export function autoFixJson(source: string, options: { indent: string }): FormatResult {
  const prefix = computeMissingOpenerPrefix(source);
  let repaired: string;
  try {
    repaired = jsonrepair(prefix + source);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  try {
    const parsed = JSON.parse(repaired);
    return { ok: true, value: JSON.stringify(parsed, null, options.indent) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
