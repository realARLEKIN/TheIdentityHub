type CachedToken = { accessToken: string; expiresAt: number };

const cache = new Map<string, CachedToken>();

const SAFETY_MARGIN_MS = 30_000;

/** Récupère un token en cache pour cet environnement s'il est encore valide (avec marge de sécurité). */
export function getCachedToken(environnementId: string): string | null {
  const cached = cache.get(environnementId);
  if (cached && cached.expiresAt - SAFETY_MARGIN_MS > Date.now()) {
    return cached.accessToken;
  }
  return null;
}

/** À appeler dès que l'URL ou les credentials d'un environnement changent, ou qu'il est supprimé. */
export function clearCachedToken(environnementId: string): void {
  cache.delete(environnementId);
}

/**
 * Vide tout le cache : une Solution (URL d'API) ou une méthode d'authentification touche
 * potentiellement tous les environnements qui en dépendent.
 */
export function clearAllCachedTokens(): void {
  cache.clear();
}

export function setCachedToken(environnementId: string, accessToken: string, expiresInSeconds: number): void {
  cache.set(environnementId, { accessToken, expiresAt: Date.now() + expiresInSeconds * 1000 });
}
