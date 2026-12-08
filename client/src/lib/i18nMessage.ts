import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "./api";
import type { I18nMessage } from "./types";

/**
 * Rend un message émis par le serveur (clé i18n + paramètres).
 *
 * Le serveur ne connaît pas la langue de l'utilisateur : il envoie une clé et des
 * paramètres non sensibles (méthode, URL déjà masquée, statut HTTP), la traduction
 * se fait ici. Si la clé est inconnue, i18next renvoie la clé elle-même — visible
 * mais non bloquant.
 */
export function useI18nMessage() {
  const { t } = useTranslation();
  return (message: I18nMessage | undefined): string => {
    if (!message) return "";
    return t(message.key, message.params ?? {});
  };
}

/**
 * Résout le message d'une erreur d'appel API. Le serveur ne connaît pas la langue de
 * l'utilisateur : quand une erreur porte une clé i18n (cf. `ApiError.i18n`), on la traduit
 * ici plutôt que d'afficher `err.message`, qui est toujours en français (fallback brut côté
 * serveur). Les erreurs sans clé i18n retombent sur ce message brut (mieux qu'un message
 * générique) ; toute autre erreur retombe sur `fallbackKey`.
 */
export function useApiErrorMessage() {
  const { t } = useTranslation();
  // Stable tant que la langue ne change pas : utilisable dans les dépendances d'un useCallback.
  return useCallback(
    (err: unknown, fallbackKey: string): string => {
      if (err instanceof ApiError) {
        if (err.i18n) return t(err.i18n.key, err.i18n.params ?? {});
        return err.message;
      }
      return t(fallbackKey);
    },
    [t]
  );
}
