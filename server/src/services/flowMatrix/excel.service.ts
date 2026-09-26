import writeXlsxFile from "write-excel-file/node";
import { readSheet, SheetNotFoundError } from "read-excel-file/node";
import { prisma } from "../../lib/prisma";
import { badRequest } from "../../lib/httpError";
import { appliquerContenu } from "./content.service";

/**
 * Export/import Excel de la matrice de flux.
 *
 * `exceljs` a été remplacé par le couple `write-excel-file` / `read-excel-file` : il tirait
 * 70 paquets transitifs (dayjs, jszip, pako, bluebird, archiver, unzipper, fast-csv…) pour
 * 12,5 Mo embarqués dans l'exe, alors qu'on n'écrit ici que trois feuilles de texte avec une
 * ligne d'en-tête en gras. Le format de fichier ne change pas : les classeurs produits par
 * l'ancienne version restent lisibles (vérifié sur un fichier de référence).
 */

const SHEET_ZONES = "Zones";
const SHEET_SYSTEMES = "Systèmes";
const SHEET_CONNEXIONS = "Connexions";

/** Cellule d'en-tête : `write-excel-file` porte le style sur la cellule, pas sur la ligne. */
function header(label: string) {
  return { value: label, fontWeight: "bold" as const };
}

function cell(value: string) {
  return { value, type: String };
}

export async function buildFlowMatrixXlsx(matrixId: string): Promise<Buffer> {
  const [zones, systemes, connexions] = await Promise.all([
    prisma.zone.findMany({ where: { matrixId }, orderBy: { nom: "asc" } }),
    prisma.systeme.findMany({ where: { matrixId }, include: { zone: true }, orderBy: { nom: "asc" } }),
    prisma.connexion.findMany({
      where: { source: { matrixId } },
      include: { source: true, destination: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  // Le parent est écrit par son NOM : le classeur se relit et se retouche à la main, un
  // identifiant n'y voudrait rien dire.
  const nomZoneParId = new Map(zones.map((z) => [z.id, z.nom]));
  const zonesData = [
    [header("Nom"), header("Couleur"), header("Parent")],
    ...zones.map((z) => [cell(z.nom), cell(z.couleur), cell(z.parentId ? (nomZoneParId.get(z.parentId) ?? "") : "")]),
  ];

  const systemesData = [
    [header("Nom"), header("Description"), header("IP"), header("Domaine"), header("Zone")],
    ...systemes.map((s) => [
      cell(s.nom),
      cell(s.description ?? ""),
      cell(s.ip ?? ""),
      cell(s.domaine ?? ""),
      cell(s.zone?.nom ?? ""),
    ]),
  ];

  const connexionsData = [
    [header("Source"), header("Destination"), header("Protocole"), header("Port")],
    ...connexions.map((c) => [
      cell(c.source.nom),
      cell(c.destination.nom),
      cell(c.protocole),
      cell(c.port),
    ]),
  ];

  return writeXlsxFile(
    [
      { sheet: SHEET_ZONES, columns: [{ width: 30 }, { width: 15 }, { width: 30 }], data: zonesData },
      {
        sheet: SHEET_SYSTEMES,
        columns: [{ width: 30 }, { width: 40 }, { width: 18 }, { width: 30 }, { width: 30 }],
        data: systemesData,
      },
      {
        sheet: SHEET_CONNEXIONS,
        columns: [{ width: 30 }, { width: 30 }, { width: 15 }, { width: 12 }],
        data: connexionsData,
      },
    ]
  ).toBuffer();
}

/**
 * Lit une feuille par son NOM et projette chaque ligne sur les colonnes attendues.
 *
 * Deux différences avec `exceljs`, sources de régressions silencieuses si on les oublie :
 * les lignes sont ici indexées à partir de 0 (et non de 1), et une cellule numérique revient
 * en `number` — un port saisi « 443 » sans guillemets par un client arriverait donc en nombre.
 * D'où la conversion en chaîne, systématique.
 */
function readRows(rows: unknown[][], columns: string[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const values = rows[i] ?? [];
    const obj: Record<string, string> = {};
    columns.forEach((col, index) => {
      const v = values[index];
      obj[col] = v === undefined || v === null ? "" : String(v).trim();
    });
    if (Object.values(obj).some((v) => v !== "")) out.push(obj);
  }
  return out;
}

async function readSheetOrThrow(buffer: Buffer, name: string): Promise<unknown[][]> {
  try {
    return (await readSheet(buffer, name)) as unknown[][];
  } catch (err) {
    if (err instanceof SheetNotFoundError) {
      throw badRequest(
        `Fichier invalide : feuilles "${SHEET_ZONES}", "${SHEET_SYSTEMES}" et "${SHEET_CONNEXIONS}" attendues`
      );
    }
    throw badRequest("Fichier Excel invalide ou corrompu");
  }
}

export type FlowMatrixImportResult = { zones: number; systemes: number; connexions: number };

export async function importFlowMatrixFromBuffer(matrixId: string, buffer: Buffer): Promise<FlowMatrixImportResult> {
  const zonesSheet = await readSheetOrThrow(buffer, SHEET_ZONES);
  const systemesSheet = await readSheetOrThrow(buffer, SHEET_SYSTEMES);
  const connexionsSheet = await readSheetOrThrow(buffer, SHEET_CONNEXIONS);

  const zoneRows = readRows(zonesSheet, ["nom", "couleur", "parent"]);
  const systemeRows = readRows(systemesSheet, ["nom", "description", "ip", "domaine", "zone"]);
  const connexionRows = readRows(connexionsSheet, ["source", "destination", "protocole", "port"]);

  const zoneNames = new Set<string>();
  for (const row of zoneRows) {
    if (!row.nom) throw badRequest(`Feuille "${SHEET_ZONES}" : une ligne n'a pas de nom`);
    if (zoneNames.has(row.nom)) throw badRequest(`Feuille "${SHEET_ZONES}" : nom en double "${row.nom}"`);
    zoneNames.add(row.nom);
    if (row.couleur && !/^#[0-9a-fA-F]{6}$/.test(row.couleur)) {
      throw badRequest(`Feuille "${SHEET_ZONES}" : couleur invalide pour "${row.nom}" (format #rrggbb attendu)`);
    }
  }

  // Hiérarchie : parent connu, et aucune boucle — mêmes règles que pour un modèle, avec des
  // messages qui nomment la feuille fautive.
  const parentParNom = new Map(zoneRows.map((r) => [r.nom, r.parent || ""]));
  for (const row of zoneRows) {
    if (!row.parent) continue;
    if (!zoneNames.has(row.parent)) {
      throw badRequest(`Feuille "${SHEET_ZONES}" : la zone "${row.nom}" référence une zone parente inconnue "${row.parent}"`);
    }
    let courant = row.parent;
    for (let pas = 0; courant && pas <= zoneRows.length; pas += 1) {
      if (courant === row.nom) {
        throw badRequest(`Feuille "${SHEET_ZONES}" : boucle de zones autour de "${row.nom}"`);
      }
      courant = parentParNom.get(courant) || "";
    }
  }

  const systemeNames = new Set<string>();
  for (const row of systemeRows) {
    if (!row.nom) throw badRequest(`Feuille "${SHEET_SYSTEMES}" : une ligne n'a pas de nom`);
    if (systemeNames.has(row.nom)) throw badRequest(`Feuille "${SHEET_SYSTEMES}" : nom en double "${row.nom}"`);
    systemeNames.add(row.nom);
    if (row.zone && !zoneNames.has(row.zone)) {
      throw badRequest(`Feuille "${SHEET_SYSTEMES}" : le système "${row.nom}" référence une zone inconnue "${row.zone}"`);
    }
  }

  for (const row of connexionRows) {
    if (!row.source || !row.destination) {
      throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : une ligne n'a pas de source/destination`);
    }
    if (!systemeNames.has(row.source)) {
      throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : système source inconnu "${row.source}"`);
    }
    if (!systemeNames.has(row.destination)) {
      throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : système destination inconnu "${row.destination}"`);
    }
    if (row.source === row.destination) {
      throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : source et destination identiques ("${row.source}")`);
    }
    if (!row.protocole) throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : protocole manquant (${row.source} -> ${row.destination})`);
    if (!row.port) throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : port manquant (${row.source} -> ${row.destination})`);
  }

  // L'écriture elle-même est partagée avec l'application d'un modèle (`content.service`) :
  // remplacement intégral, même ordre, même transaction. Les contrôles ci-dessus restent ici
  // car leurs messages nomment la FEUILLE fautive, ce qui n'aurait pas de sens ailleurs.
  return appliquerContenu(matrixId, {
    zones: zoneRows.map((row) => ({ nom: row.nom, couleur: row.couleur || "#64748b", parent: row.parent || null })),
    systemes: systemeRows.map((row) => ({
      nom: row.nom,
      description: row.description || null,
      ip: row.ip || null,
      domaine: row.domaine || null,
      zone: row.zone || null,
    })),
    connexions: connexionRows.map((row) => ({
      source: row.source,
      destination: row.destination,
      protocole: row.protocole,
      port: row.port,
    })),
  });
}
