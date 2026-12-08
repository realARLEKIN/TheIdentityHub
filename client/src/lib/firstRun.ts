/**
 * État du premier lancement, propre au poste (localStorage) comme la langue et le thème.
 *
 * Deux étapes successives :
 *   1. écran de bienvenue (langue + thème) — `identityhub.welcome.v1` ;
 *   2. proposition de visite guidée sur l'accueil — `identityhub.tour.v1`.
 *
 * Toute lecture impossible (stockage bloqué) vaut « déjà fait » : mieux vaut ne pas
 * proposer l'accueil que le réafficher à chaque écran.
 */
const CLE_BIENVENUE = "identityhub.welcome.v1";
const CLE_VISITE = "identityhub.tour.v1";

function lire(cle: string): string | null | undefined {
  try {
    return localStorage.getItem(cle);
  } catch {
    return undefined;
  }
}

function ecrire(cle: string, valeur: string) {
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // Préférence non persistée : sans conséquence au-delà d'une nouvelle proposition.
  }
}

export function bienvenueFaite(): boolean {
  const bienvenue = lire(CLE_BIENVENUE);
  if (bienvenue === undefined) return true;
  // Un poste qui a déjà vu la visite guidée utilisait l'application avant l'écran de
  // bienvenue : sa langue et son thème sont déjà choisis, on ne l'y renvoie pas.
  return bienvenue === "done" || lire(CLE_VISITE) != null;
}

export function marquerBienvenueFaite() {
  ecrire(CLE_BIENVENUE, "done");
}

export function visiteDejaProposee(): boolean {
  const visite = lire(CLE_VISITE);
  return visite === undefined || visite === "done";
}

export function marquerVisiteProposee() {
  ecrire(CLE_VISITE, "done");
}
