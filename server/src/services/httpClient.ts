export class ProxyTimeoutError extends Error {}

/** Délai écoulé : levé par `fetch`, ou par la lecture du corps (`text()`, `json()`) après coup. */
export function isAbortError(err: unknown): boolean {
  return err instanceof ProxyTimeoutError || (err instanceof Error && err.name === "AbortError");
}

/**
 * Lien de page suivante (`next_link`) : relatif, il se résout contre la page courante ; sur une
 * autre origine que la requête, il est refusé — les en-têtes d'authentification y partiraient.
 */
export function nextLinkUrl(current: string, link: string, requestUrl: string): { url: string } | { otherOrigin: string } {
  const next = new URL(link, current);
  return next.origin === new URL(requestUrl).origin ? { url: next.href } : { otherOrigin: next.origin };
}

const MAX_REDIRECTIONS = 5;
const STATUTS_REDIRECTION = new Set([301, 302, 303, 307, 308]);

/**
 * En-têtes conservés lors d'une redirection vers une AUTRE origine. Tout le reste est retiré.
 *
 * Le `fetch` de Node ne retire, sur redirection inter-origines, que `Authorization` et
 * `Cookie` : un en-tête d'authentification personnalisé (`X-API-Key`, défini par une méthode
 * d'authentification « personnalisé ») partait tel quel vers le site désigné par la
 * redirection — vérifié par un test à deux serveurs. On suit donc les redirections nous-mêmes,
 * en liste blanche plutôt qu'en liste noire : aucun nom d'en-tête secret n'est prévisible.
 */
const EN_TETES_INTER_ORIGINES = new Set(["accept", "accept-language", "user-agent"]);

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  // Un seul délai pour toute la chaîne de redirections ET la lecture du corps par l'appelant :
  // un serveur qui envoie ses en-têtes puis se tait ne doit pas bloquer l'appel indéfiniment.
  // Laissé armé après le retour (sans effet une fois le corps lu) ; `unref` ne retient pas le process.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref();
  try {
    let urlCourante = new URL(url);
    let method = (init.method ?? "GET").toUpperCase();
    let headers = new Headers(init.headers);
    let body = init.body;

    for (let saut = 0; ; saut++) {
      const response = await fetch(urlCourante, { ...init, method, headers, body, redirect: "manual", signal: controller.signal });
      const location = response.headers.get("location");
      if (!STATUTS_REDIRECTION.has(response.status) || !location || saut >= MAX_REDIRECTIONS) return response;

      const suivante = new URL(location, urlCourante);
      // Seuls http et https sont suivis ; toute autre cible est rendue telle quelle à l'appelant.
      if (suivante.protocol !== "http:" && suivante.protocol !== "https:") return response;

      if (suivante.origin !== urlCourante.origin) {
        const conserves = new Headers();
        headers.forEach((value, name) => {
          if (EN_TETES_INTER_ORIGINES.has(name.toLowerCase())) conserves.set(name, value);
        });
        headers = conserves;
      }

      // Sémantique HTTP : 303 (et 301/302 après un POST) repassent en GET sans corps.
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
        method = method === "HEAD" ? "HEAD" : "GET";
        body = undefined;
        headers.delete("content-type");
      }

      await response.body?.cancel();
      urlCourante = suivante;
    }
  } catch (err) {
    clearTimeout(timer);
    if (isAbortError(err)) throw new ProxyTimeoutError(`Timed out after ${timeoutMs}ms`);
    throw err;
  }
}
