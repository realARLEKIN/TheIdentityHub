import { cheminArrondi, collecterRoutes, computeLayout, milieuDuTrace, NEUTRAL_COLOR, SYSTEME_HEIGHT, SYSTEME_WIDTH, type ElkNode } from "@/pages/clients/flow-matrix/layout";
import { groupFlows } from "./clusters";
import type { SpecMatrix } from "./document";
import { xml } from "./flowSvg";
import type { SpecCluster } from "./types";

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Schéma de la matrice en SVG autonome : la même mise en page que l'éditeur, sans React Flow, pour
 * pouvoir entrer dans un document. Couleurs fixes : une page se lit sur fond blanc.
 */
export async function flowDiagramSvg(matrix: SpecMatrix, clusters: SpecCluster[]): Promise<{ svg: string; width: number; height: number }> {
  const { zones, systems } = matrix;
  // Un flux commun à toutes les appliances d'un cluster : une flèche, depuis le cadre du cluster.
  const groups = groupFlows(matrix, clusters);
  const connections = groups.map((g) => g.connections[0]);
  const fromZone = new Map(groups.flatMap((g) => (g.cluster ? [[g.id, `zone-${g.cluster.zone.id}`] as const] : [])));
  const layout = await computeLayout(zones, systems, connections, (c) => fromZone.get(c.id) ?? `sys-${c.sourceId}`);
  const routes = collecterRoutes(layout);
  const width = Math.ceil(layout.width ?? 0) + 16;
  const height = Math.ceil(layout.height ?? 0) + 16;
  const boxes: string[] = [];
  const draw = (node: ElkNode, ox: number, oy: number, inherited: string) => {
    for (const child of node.children ?? []) {
      const x = ox + (child.x ?? 0);
      const y = oy + (child.y ?? 0);
      const zone = zones.find((z) => `zone-${z.id}` === child.id);
      if (zone) {
        boxes.push(`<rect x="${x}" y="${y}" width="${child.width}" height="${child.height}" rx="10" fill="${xml(zone.color)}" fill-opacity="0.07" stroke="${xml(zone.color)}" stroke-dasharray="5 4"/><text x="${x + 12}" y="${y + 21}" font-size="12" font-weight="600">${xml(cut(zone.name, Math.floor((child.width ?? 0) / 7)))}</text>`);
        draw(child, x, y, zone.color);
        continue;
      }
      const s = systems.find((v) => `sys-${v.id}` === child.id);
      if (!s) continue;
      const address = [s.domain, s.ip].filter(Boolean).join(", ");
      boxes.push(
        `<rect x="${x}" y="${y}" width="${SYSTEME_WIDTH}" height="${SYSTEME_HEIGHT}" rx="8" fill="#ffffff" stroke="${xml(inherited)}" stroke-width="1.5"/>` +
          `<text x="${x + SYSTEME_WIDTH / 2}" y="${y + (address ? 28 : 37)}" text-anchor="middle" font-size="13" font-weight="600">${xml(cut(s.name, 25))}</text>` +
          (address ? `<text x="${x + SYSTEME_WIDTH / 2}" y="${y + 46}" text-anchor="middle" font-size="11" fill="#475569">${xml(cut(address, 32))}</text>` : "")
      );
    }
  };
  draw(layout, 0, 0, NEUTRAL_COLOR);
  const lines = connections.map((c) => {
    const route = routes.get(`edge-${c.id}`);
    if (!route) return "";
    const label = c.port === "?" ? "?" : `${c.protocol} ${c.port}`;
    const at = route.label ?? milieuDuTrace(route.points);
    const w = label.length * 6.6 + 8;
    return `<path d="${cheminArrondi(route.points)}" fill="none" stroke="#475569" stroke-width="1.5" marker-end="url(#arrow)"/><rect x="${at.x - w / 2}" y="${at.y - 9}" width="${w}" height="18" rx="4" fill="#ffffff"/><text x="${at.x}" y="${at.y + 4}" text-anchor="middle" font-size="11">${xml(label)}</text>`;
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="-8 -8 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif" fill="#0f172a">` +
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#475569"/></marker></defs>` +
    `${boxes.join("")}${lines.join("")}</svg>`;
  return { svg, width, height };
}

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
