/**
 * Canonisation d'un corps `application/x-www-form-urlencoded`.
 *
 * Pourquoi côté serveur : dans ce format, un saut de ligne ou un espace autour du `=`
 * n'est pas de la mise en forme mais de la DONNÉE (`scope=read\n` transmet la valeur
 * `"read\n"`), contrairement au JSON dont le parseur les ignore. L'éditeur saisit donc
 * en paires clé/valeur, mais un corps peut aussi arriver par un package importé ou un
 * appel direct à l'API : le serveur canonise à chaque écriture pour que la source
 * n'ait aucune importance.
 *
 * Contrainte centrale : les jetons `{param}` doivent traverser INTACTS — c'est
 * `resolveStrictTemplate` (mode "form") qui les substitue puis encode la valeur réelle.
 * Encoder un `{` produirait `%7Bparam%7D`, que plus aucune substitution ne reconnaîtrait.
 *
 * NOTE : logique volontairement dupliquée avec `client/src/lib/formUrlEncoded.ts`, les deux
 * paquets n'ayant pas de module partagé. Le serveur fait autorité ; la version client ne
 * sert qu'au confort d'édition (relecture en paires et aperçu). Toute correction ici doit
 * être reportée là-bas — les tests de bout en bout comparent les deux.
 */

/**
 * Deux expressions distinctes à dessein : `.test()` sur une regex `/g` est *stateful*
 * (elle avance `lastIndex`), donc des appels successifs renverraient des résultats faux.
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
        // Séquence %xx invalide : on conserve le texte tel quel plutôt que de perdre la donnée.
        return part;
      }
    })
    .join("");
}

/**
 * Réécrit un corps form-urlencoded sous forme canonique. Idempotent : appliquer la
 * fonction à son propre résultat ne change rien, ce qui la rend sûre à chaque écriture.
 */
export function canonicalizeFormBody(template: string): string {
  if (!template.trim()) return "";
  return template
    .split("&")
    .map((chunk) => {
      const idx = chunk.indexOf("=");
      const rawKey = idx === -1 ? chunk : chunk.slice(0, idx);
      const rawValue = idx === -1 ? "" : chunk.slice(idx + 1);
      return { cle: decodeSegment(rawKey).trim(), valeur: decodeSegment(rawValue).trim() };
    })
    .filter((p) => p.cle !== "")
    .map((p) => `${encodeSegment(p.cle)}=${encodeSegment(p.valeur)}`)
    .join("&");
}

/**
 * Corps à persister pour une définition de requête, quelle que soit sa provenance
 * (UI, import de package, appel API direct). Seuls les corps en paires (`form_urlencoded`,
 * `multipart`) sont réécrits :
 * un corps JSON appartient à l'utilisateur, sa mise en forme est significative pour lui.
 */
export function normalizeRequestBody(bodyType: string, bodyTemplate: string | null | undefined): string | null {
  if (bodyType === "none") return null;
  if (bodyTemplate == null) return null;
  if (bodyType !== "form_urlencoded" && bodyType !== "multipart") return bodyTemplate;
  return canonicalizeFormBody(bodyTemplate);
}

/**
 * Paires (décodées) d'un corps canonique — lecture du format partagé par `multipart` : les
 * jetons `{param}` traversent intacts, la substitution se fait ensuite champ par champ.
 */
export function parseFormBody(template: string): { cle: string; valeur: string }[] {
  if (!template.trim()) return [];
  return template
    .split("&")
    .map((chunk) => {
      const idx = chunk.indexOf("=");
      return {
        cle: decodeSegment(idx === -1 ? chunk : chunk.slice(0, idx)),
        valeur: decodeSegment(idx === -1 ? "" : chunk.slice(idx + 1)),
      };
    })
    .filter((p) => p.cle !== "");
}
