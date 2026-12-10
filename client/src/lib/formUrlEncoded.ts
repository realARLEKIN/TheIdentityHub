/**
 * Conversion entre un corps `application/x-www-form-urlencoded` et des paires clé/valeur.
 *
 * Raison d'être : saisi dans un textarea libre, un corps form-urlencoded est fragile —
 * un saut de ligne, une indentation ou un espace autour du `=` devient de la DONNÉE
 * (`scope=read\n` transmet la valeur `"read\n"`), contrairement au JSON où le parseur
 * ignore ces caractères. L'éditeur travaille donc en paires, comme Postman, et cette
 * sérialisation produit un corps toujours canonique.
 *
 * Subtilité centrale : le texte littéral doit être url-encodé, mais les jetons `{param}`
 * doivent traverser INTACTS — c'est le serveur qui les substitue puis encode la valeur
 * réelle (`resolveStrictTemplate` en mode "form"). Encoder un `{` produirait `%7Bparam%7D`,
 * que plus aucune substitution ne reconnaîtrait.
 */

export type FormPair = { key: string; value: string };

/**
 * Jeton de template, identique à celui reconnu côté serveur.
 *
 * Deux expressions volontairement distinctes : `.test()` sur une regex `/g` est *stateful*
 * (elle avance `lastIndex`), donc des appels successifs renverraient des résultats faux.
 * La version globale ne sert qu'au `split`, la version simple qu'aux tests.
 */
const PLACEHOLDER_SPLIT = /(\{[a-zA-Z0-9_.]+\})/g;
const IS_PLACEHOLDER = /^\{[a-zA-Z0-9_.]+\}$/;

function encodeSegment(segment: string): string {
  return segment
    .split(PLACEHOLDER_SPLIT)
    .map((part) => (IS_PLACEHOLDER.test(part) ? part : encodeURIComponent(part)))
    .join("");
}

function decodeSegment(segment: string): string {
  return segment
    .split(PLACEHOLDER_SPLIT)
    .map((part) => {
      if (IS_PLACEHOLDER.test(part)) return part;
      try {
        // `+` vaut espace dans un corps form-urlencoded.
        return decodeURIComponent(part.replace(/\+/g, " "));
      } catch {
        // Séquence %xx invalide : on rend le texte tel quel plutôt que de perdre la saisie.
        return part;
      }
    })
    .join("");
}

/**
 * Sérialise des paires en corps canonique. Les paires sans clé sont ignorées : une ligne
 * vide en cours de saisie ne doit pas produire un `=&` parasite dans la requête.
 */
export function buildFormTemplate(pairs: FormPair[]): string {
  return pairs
    .filter((p) => p.key.trim() !== "")
    .map((p) => `${encodeSegment(p.key.trim())}=${encodeSegment(p.value)}`)
    .join("&");
}

/**
 * Relit un corps existant en paires. Tolérant par construction : ce qui a été saisi
 * auparavant dans le textarea libre (sauts de ligne, espaces) doit rester récupérable
 * et modifiable, pas être rejeté.
 */
export function parseFormTemplate(template: string): FormPair[] {
  if (!template.trim()) return [];
  return template
    .split("&")
    .map((chunk) => {
      const idx = chunk.indexOf("=");
      const rawKey = idx === -1 ? chunk : chunk.slice(0, idx);
      const rawValue = idx === -1 ? "" : chunk.slice(idx + 1);
      return { key: decodeSegment(rawKey).trim(), value: decodeSegment(rawValue).trim() };
    })
    .filter((p) => p.key !== "");
}
