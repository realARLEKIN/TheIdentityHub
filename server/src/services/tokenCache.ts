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

export function setCachedToken(environnementId: string, accessToken: string, expiresInSeconds: number): void {
  cache.set(environnementId, { accessToken, expiresAt: Date.now() + expiresInSeconds * 1000 });
}
