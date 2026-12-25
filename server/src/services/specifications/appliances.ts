type Connection = { id: string; sourceId: string; destinationId: string; protocol: string; port: string };
export type ApplianceFlow = { outbound: boolean; systemId: string; protocol: string; port: string; /** Flux d'origine : la nouvelle appliance en reprend l'état. */ from: string };

/** Flux que TOUTES les appliances d'un cluster ont en commun : ceux qu'une nouvelle doit avoir aussi. */
export function sharedFlows(connections: Connection[], members: string[]): ApplianceFlow[] {
  const of = (id: string) =>
    connections.flatMap((c): ApplianceFlow[] => {
      if (c.sourceId !== id && c.destinationId !== id) return [];
      const outbound = c.sourceId === id;
      return [{ outbound, systemId: outbound ? c.destinationId : c.sourceId, protocol: c.protocol, port: c.port, from: c.id }];
    });
  const key = (f: ApplianceFlow) => JSON.stringify([f.outbound, f.systemId, f.protocol, f.port]);
  const [first, ...others] = members.map(of);
  const keys = others.map((list) => new Set(list.map(key)));
  // Un flux entre deux appliances du cluster n'est pas un flux du cluster.
  return (first ?? []).filter((f) => !members.includes(f.systemId) && keys.every((k) => k.has(key(f))));
}
