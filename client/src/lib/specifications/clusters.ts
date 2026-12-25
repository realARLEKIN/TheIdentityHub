import type { Connection, System, Zone } from "@/lib/types";
import type { SpecMatrix } from "./document";
import type { SpecCluster, TenantFacts } from "./types";

/*
 * Un cluster d'appliances est une ZONE de la matrice, reliée par son nom : ses appliances sont les
 * systèmes de cette zone, et ce sont elles qui ouvrent les flux. Les anciennes spécifications le
 * dessinent encore comme un seul système.
 */
export const clusterZone = (m: SpecMatrix, c: SpecCluster): Zone | undefined => m.zones.find((z) => z.name === c.name);
export const appliancesOf = (m: SpecMatrix, c: SpecCluster): System[] => {
  const zone = clusterZone(m, c);
  return zone ? m.systems.filter((s) => s.zoneId === zone.id) : [];
};

/**
 * Ce qu'une relecture apporte aux appliances de la matrice : un nom à celles qui portent encore celui
 * d'ISC, une adresse à celles qui n'en ont pas. Ce qui a été saisi à la main reste.
 */
export function applianceUpdates(m: SpecMatrix, clusters: SpecCluster[], facts: Pick<TenantFacts, "clusters">): { system: System; name: string; address: string }[] {
  const known = facts.clusters.flatMap((c) => c.appliances);
  const taken = new Set(m.systems.map((s) => s.name));
  return clusters.flatMap((c) => appliancesOf(m, c)).flatMap((system) => {
    const read = known.find((a) => a.listedName === system.name) ?? known.find((a) => a.name === system.name);
    let name = "";
    if (read?.name && read.name !== system.name) {
      name = read.name;
      for (let n = 2; taken.has(name); n++) name = `${read.name} (${n})`;
      taken.add(name);
    }
    const address = system.ip || system.domain ? "" : (read?.address ?? "");
    return name || address ? [{ system, name, address }] : [];
  });
}

/** Zone réseau d'un cluster : celle qui contient sa zone. */
export const parentZone = (m: SpecMatrix, z: Zone) => m.zones.find((x) => x.id === z.parentId);

/** Un flux à montrer : une connexion, ou la même pour toutes les appliances d'un cluster. */
export type FlowGroup = { id: string; connections: Connection[]; cluster?: { zone: Zone; appliances: System[] } };

/** Regroupe en une ligne les connexions que toutes les appliances d'un cluster ont vers la même cible. */
export function groupFlows(m: SpecMatrix, clusters: SpecCluster[]): FlowGroup[] {
  const owner = new Map(clusters.flatMap((c) => appliancesOf(m, c).map((s) => [s.id, c] as const)));
  const groups = new Map<string, Connection[]>();
  for (const c of m.connections) {
    const cluster = owner.get(c.sourceId);
    const key = cluster ? JSON.stringify([cluster.id, c.destinationId, c.protocol, c.port]) : c.id;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()].flatMap((connections): FlowGroup[] => {
    const cluster = owner.get(connections[0].sourceId);
    const appliances = cluster ? appliancesOf(m, cluster) : [];
    // Une appliance sans ce flux est un écart : il se montre appliance par appliance.
    if (!cluster || new Set(connections.map((c) => c.sourceId)).size !== appliances.length) return connections.map((c) => ({ id: c.id, connections: [c] }));
    return [{ id: connections[0].id, connections, cluster: { zone: clusterZone(m, cluster)!, appliances } }];
  });
}

/** Appliances notées en texte (« VA-01: 10.0.0.1 », une par ligne), complétées jusqu'au nombre annoncé. */
export function appliancesFromText(c: Pick<SpecCluster, "count" | "addresses">, defaultName: (n: number) => string): { name: string; ip: string }[] {
  const lines = c.addresses.split(/[\n,;]/).map((l) => l.trim()).filter(Boolean);
  return Array.from({ length: Math.max(1, c.count, lines.length) }, (_, i) => {
    const line = lines[i] ?? "";
    const at = line.indexOf(":");
    const name = at > 0 ? line.slice(0, at).trim() : /^[\d.]*$/.test(line) ? "" : line;
    return { name: name || defaultName(i + 1), ip: at > 0 ? line.slice(at + 1).trim() : /^[\d.]+$/.test(line) ? line : "" };
  });
}
