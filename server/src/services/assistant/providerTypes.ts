/**
 * Types communs aux fournisseurs de l'assistant (CLI Claude, API OpenAI). Module sans dépendance :
 * importable sans charger la configuration du serveur (tests compris).
 */
export type ClaudeErrorCode = "cli_not_found" | "not_logged_in" | "rate_limited" | "timeout" | "aborted" | "failed";

/** Erreur d'un fournisseur, avec un code que l'interface sait expliquer. */
export class ClaudeCliError extends Error {
  constructor(
    public code: ClaudeErrorCode,
    message: string
  ) {
    super(message);
    this.name = "ClaudeCliError";
  }
}

export type ClaudeTurn = { role: "user" | "assistant"; contenu: string };
