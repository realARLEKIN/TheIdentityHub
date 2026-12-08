/**
 * Client actif : choisi une fois dans la barre du haut, partagé par tous les écrans et gardé
 * entre deux visites (localStorage). Chaîne vide = « Tous les clients ».
 * Les fonctions pures (récents, paires du comparateur) sont testées dans activeClient.test.ts.
 */

const KEY = "activeClient";
const RECENTS_KEY = "activeClient.recents";
export const MAX_RECENTS = 3;

/** Les plus récents d'abord, sans doublon, bornés à MAX_RECENTS. */
export function pushRecent(recents: readonly string[], id: string): string[] {
  if (!id) return [...recents];
  return [id, ...recents.filter((r) => r !== id)].slice(0, MAX_RECENTS);
}

type PairEnv = { id: string; solutionId: string; classification: string };

/**
 * Paires à proposer au comparateur pour les environnements d'un client : seulement des
 * environnements d'une même Solution (le comparateur ne compare rien d'autre), dans l'ordre reçu.
 */
export function suggestPairs<E extends PairEnv>(envs: readonly E[]): [E, E][] {
  const pairs: [E, E][] = [];
  envs.forEach((a, i) => {
    for (const b of envs.slice(i + 1)) if (a.solutionId === b.solutionId) pairs.push([a, b]);
  });
  return pairs;
}

// --- Magasin partagé (useSyncExternalStore) ---

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
}

function readRecents(): string[] {
  try {
    const v = JSON.parse(read(RECENTS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

let state = { clientId: read(KEY) ?? "", recents: readRecents() };
const listeners = new Set<() => void>();

export const activeClientStore = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(clientId: string) {
    if (clientId === state.clientId) return;
    state = { clientId, recents: pushRecent(state.recents, clientId) };
    write(KEY, clientId);
    write(RECENTS_KEY, JSON.stringify(state.recents));
    listeners.forEach((fn) => fn());
  },
};
