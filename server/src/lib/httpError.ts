import type { I18nMessage } from "./i18nMessage";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Facultatif : clé i18n + paramètres pour un rendu traduit côté client (cf. i18nMessage.ts). */
    public i18n?: I18nMessage
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const notFound = (resource: string, i18n?: I18nMessage) => new HttpError(404, `${resource} introuvable`, i18n);
export const badRequest = (message: string, i18n?: I18nMessage) => new HttpError(400, message, i18n);
