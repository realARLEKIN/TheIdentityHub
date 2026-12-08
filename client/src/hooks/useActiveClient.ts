import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { activeClientStore } from "@/lib/activeClient";
import { useClients } from "@/hooks/useClients";
import { useEnvironnements } from "@/hooks/useEnvironnements";

/**
 * Client actif partagé par tous les écrans. Un identifiant qui ne correspond plus à aucun
 * client (client supprimé) vaut « Tous les clients ».
 */
export function useActiveClient() {
  const { clientId: stored, recents } = useSyncExternalStore(activeClientStore.subscribe, activeClientStore.get);
  const { data: clients } = useClients();
  const client = clients?.find((c) => c.id === stored) ?? null;
  const clientId = clients && !client ? "" : stored;
  return { clientId, client, recents, clients, setClientId: activeClientStore.set };
}

/**
 * Filtre une liste d'environnements (identifiés par `id`) sur ceux du client actif, à l'aide de
 * la liste complète qui porte `clientId`. `undefined` tant que les listes chargent.
 */
export function useEnvironmentsOfActiveClient<E extends { id: string }>(envs: E[] | undefined): E[] | undefined {
  const { clientId } = useActiveClient();
  const { data: tous } = useEnvironnements();
  return useMemo(() => {
    if (!envs) return undefined;
    if (!clientId) return envs;
    if (!tous) return undefined;
    const ids = new Set(tous.filter((e) => e.clientId === clientId).map((e) => e.id));
    return envs.filter((e) => ids.has(e.id));
  }, [envs, clientId, tous]);
}

/**
 * Garde un environnement choisi cohérent avec le client actif :
 * - le client actif CHANGE → l'environnement d'un autre client est oublié (`clear`) ;
 * - l'environnement change (lien profond, raccourci) → son client devient le client actif.
 * « Tous les clients » n'oublie rien.
 */
export function useEnvironmentFollowsClient(environnementId: string, clear: () => void) {
  const { clientId, setClientId } = useActiveClient();
  const { data: tous } = useEnvironnements();
  const clientPrecedent = useRef(clientId);
  useEffect(() => {
    const clientChange = clientPrecedent.current !== clientId;
    clientPrecedent.current = clientId;
    const proprietaire = tous?.find((e) => e.id === environnementId)?.clientId;
    if (!environnementId || !proprietaire || !clientId || proprietaire === clientId) return;
    if (clientChange) clear();
    else setClientId(proprietaire);
  }, [clientId, environnementId, tous]); // eslint-disable-line react-hooks/exhaustive-deps
}
