import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

/**
 * Garde d'accès placé devant TOUTES les routes (API, fichiers, SPA).
 *
 * L'application n'a pas de login : c'est ce garde qui l'empêche d'être pilotée par un tiers.
 *
 * 1. **En-tête Host sur liste blanche** — parade au « DNS rebinding » : une page web piégée
 *    peut faire résoudre SON nom de domaine vers 127.0.0.1 et lire alors l'API locale comme si
 *    elle en était l'origine. Son en-tête Host reste ce nom de domaine : on le refuse.
 * 2. **Origine vérifiée sur les requêtes d'écriture** — parade au CSRF : un formulaire ou un
 *    upload multipart émis depuis un autre site ne déclenche pas de pré-vérification CORS et
 *    s'exécuterait sinon (constaté : un SVG déposé depuis `https://evil.example` était accepté).
 * 3. **Jeton d'accès** (`ACCESS_TOKEN`) quand le serveur est volontairement exposé au réseau
 *    (Docker). Transmis une fois par `?access_token=`, il est alors posé en cookie HttpOnly
 *    `SameSite=Strict` ; un client d'API peut aussi l'envoyer en `Authorization: Bearer`.
 */

const HOTES_BOUCLE_LOCALE = new Set(["localhost", "127.0.0.1", "::1"]);
const METHODES_SURES = new Set(["GET", "HEAD", "OPTIONS"]);
const COOKIE_ACCES = "ih_access";

const hotesAutorises = new Set(
  (env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
);

/** Nom d'hôte d'un en-tête Host ou d'une origine, sans port ni crochets IPv6. */
function nomHote(value: string): string {
  const hote = value.trim().toLowerCase();
  if (hote.startsWith("[")) return hote.slice(1, hote.indexOf("]"));
  return hote.split(":")[0];
}

/**
 * Origine acceptée pour une écriture : celle du serveur lui-même, ou un nom d'hôte de confiance
 * (boucle locale, `ALLOWED_HOSTS`).
 *
 * Le port peut légitimement différer : en développement, la page est servie par Vite sur 5173 et
 * son mandataire réécrit l'en-tête `Host` en `localhost:3000` — comparer les deux à l'identique
 * refuserait toute écriture. La page d'un attaquant, elle, porte SON domaine en `Origin` : il
 * n'est ni égal au `Host` ni dans la liste de confiance.
 *
 * « null » (iframe isolée, fichier local) et toute valeur illisible sont rejetées : `new URL`
 * échoue ou ne donne pas un hôte de confiance.
 */
function origineAutorisee(origin: string, host: string | undefined): boolean {
  let origine: URL;
  try {
    origine = new URL(origin);
  } catch {
    return false;
  }
  if (host && origine.host.toLowerCase() === host.toLowerCase()) return true;
  const name = nomHote(origine.host);
  return HOTES_BOUCLE_LOCALE.has(name) || hotesAutorises.has(name);
}

function hoteAutorise(host: string | undefined): boolean {
  if (!host) return false;
  const name = nomHote(host);
  if (HOTES_BOUCLE_LOCALE.has(name) || hotesAutorises.has(name)) return true;
  // Serveur exposé AVEC jeton et sans liste explicite : tout nom d'hôte est accepté. Le jeton
  // suffit alors contre le rebinding — le cookie est lié au nom d'hôte légitime et un domaine
  // piégé ne l'a pas.
  return Boolean(env.ACCESS_TOKEN) && hotesAutorises.size === 0;
}

/** Comparaison en temps constant, sur des empreintes de même longueur. */
function jetonValide(candidat: string | undefined): boolean {
  if (!env.ACCESS_TOKEN || !candidat) return false;
  const attendu = crypto.createHash("sha256").update(env.ACCESS_TOKEN).digest();
  const recu = crypto.createHash("sha256").update(candidat).digest();
  return crypto.timingSafeEqual(attendu, recu);
}

function lireCookie(req: Request, name: string): string | undefined {
  for (const morceau of (req.headers.cookie ?? "").split(";")) {
    const [key, ...value] = morceau.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return undefined;
}

function refuser(req: Request, res: Response, status: number, message: string) {
  if (req.path.startsWith("/api/")) return res.status(status).json({ error: message });
  return res.status(status).type("text/plain").send(message);
}

export function requestGuard(req: Request, res: Response, next: NextFunction) {
  if (!hoteAutorise(req.headers.host)) {
    return refuser(req, res, 403, "Hôte non autorisé");
  }

  if (!METHODES_SURES.has(req.method)) {
    const origin = req.headers.origin;
    // Une requête sans Origin ne vient pas d'une page web tierce (client d'API, outil local).
    if (origin !== undefined && !origineAutorisee(origin, req.headers.host)) {
      return refuser(req, res, 403, "Origine de la requête non autorisée");
    }
    if (req.headers["sec-fetch-site"] === "cross-site") {
      return refuser(req, res, 403, "Origine de la requête non autorisée");
    }
  }

  if (env.ACCESS_TOKEN) {
    const jetonUrl = typeof req.query.access_token === "string" ? req.query.access_token : undefined;
    if (jetonUrl !== undefined && jetonValide(jetonUrl)) {
      res.setHeader(
        "Set-Cookie",
        `${COOKIE_ACCES}=${encodeURIComponent(jetonUrl)}; HttpOnly; SameSite=Strict; Path=/${req.secure ? "; Secure" : ""}`
      );
      // Retire le jeton de l'URL (historique, marque-pages, journaux).
      const url = new URL(req.originalUrl, "http://hote.invalide");
      url.searchParams.delete("access_token");
      return res.redirect(303, url.pathname + url.search);
    }

    const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!jetonValide(bearer) && !jetonValide(lireCookie(req, COOKIE_ACCES))) {
      return refuser(req, res, 401, "Jeton d'accès requis (ouvrir l'application avec ?access_token=…)");
    }
  }

  next();
}
