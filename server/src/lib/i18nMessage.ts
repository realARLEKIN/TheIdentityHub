/**
 * Message destiné à l'affichage côté client, transporté sous forme de CLÉ + PARAMÈTRES
 * plutôt que de texte déjà formaté.
 *
 * Le serveur ne connaît pas la langue de l'utilisateur (l'i18n est 100 % côté client,
 * cf. décision d'architecture) : émettre du français en dur rendait la console
 * intraduisible. Les paramètres ne transportent que des données non sensibles
 * (méthode, URL déjà masquée, statut HTTP, durée) — la garantie « aucun secret dans
 * la réponse » est donc inchangée.
 */
export type I18nMessage = {
  /** Clé i18n résolue côté client, ex: "console.step.tokenRequest". */
  key: string;
  params?: Record<string, string | number>;
};

export function msg(key: string, params?: Record<string, string | number>): I18nMessage {
  return params ? { key, params } : { key };
}
