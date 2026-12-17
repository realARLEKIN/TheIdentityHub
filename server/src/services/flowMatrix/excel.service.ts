import writeXlsxFile from "write-excel-file/node";
import { readSheet, SheetNotFoundError } from "read-excel-file/node";
import { badRequest } from "../../lib/httpError";
import { appliquerContenu, contenuDepuisMatrice, type MatrixContenu } from "./content.service";

/**
 * Export/import Excel du CONTENU d'une matrice de flux.
 *
 * Le classeur est produit et relu à partir du document « par noms » (`MatrixContenu`), pas de
 * la base : c'est ce qui permet au MÊME format de servir une matrice de client et un modèle
 * d'architecture, qui n'ont en commun que ce document. Les deux portes d'entrée ne diffèrent
 * plus que par ce qu'elles font du résultat — écrire dans une matrice, ou remplacer le contenu
 * d'un modèle.
 *
 * `exceljs` a été remplacé par le couple `write-excel-file` / `read-excel-file` : il tirait
 * 70 paquets transitifs (dayjs, jszip, pako, bluebird, archiver, unzipper, fast-csv…) pour
 * 12,5 Mo embarqués dans l'exe, alors qu'on n'écrit ici que trois feuilles de texte avec une
 * ligne d'en-tête en gras. Le format de fichier ne change pas : les classeurs produits par
 * l'ancienne version restent lisibles (vérifié sur un fichier de référence).
 */

const SHEET_ZONES = "Zones";
const SHEET_SYSTEMES = "Systems";
const SHEET_CONNEXIONS = "Connections";
// Noms des feuilles des classeurs exportés avant le passage à l'anglais : toujours acceptés à l'import.
const LEGACY_SHEETS: Record<string, string> = { [SHEET_SYSTEMES]: "Systèmes", [SHEET_CONNEXIONS]: "Connexions" };

/** Cellule d'en-tête : `write-excel-file` porte le style sur la cellule, pas sur la ligne. */
function header(label: string) {
  return { value: label, fontWeight: "bold" as const };
}

function cell(value: string) {
  return { value, type: String };
}

/** Classeur à partir du document par noms — le contenu y est déjà sous sa forme portable. */
export async function buildXlsxFromContenu(content: MatrixContenu): Promise<Buffer> {
  const zonesData = [
    [header("Name"), header("Color"), header("Parent")],
    ...content.zones.map((z) => [cell(z.name), cell(z.color), cell(z.parent ?? "")]),
  ];

  const systemesData = [
    [header("Name"), header("Description"), header("IP"), header("Domain"), header("Zone")],
    ...content.systems.map((s) => [
      cell(s.name),
      cell(s.description ?? ""),
      cell(s.ip ?? ""),
      cell(s.domain ?? ""),
      cell(s.zone ?? ""),
    ]),
  ];

  const connexionsData = [
    [header("Source"), header("Destination"), header("Protocol"), header("Port")],
    ...content.connections.map((c) => [
      cell(c.source),
      cell(c.destination),
      cell(c.protocol),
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
    try {
      return (await readSheet(buffer, name)) as unknown[][];
    } catch (err) {
      if (!(err instanceof SheetNotFoundError) || !LEGACY_SHEETS[name]) throw err;
      return (await readSheet(buffer, LEGACY_SHEETS[name])) as unknown[][];
    }
  } catch (err) {
    if (err instanceof SheetNotFoundError) {
      throw badRequest(
        `Fichier invalide : feuilles "${SHEET_ZONES}", "${SHEET_SYSTEMES}" et "${SHEET_CONNEXIONS}" attendues`
      );
    }
    throw badRequest("Fichier Excel invalide ou corrompu");
  }
}

export type FlowMatrixImportResult = { zones: number; systems: number; connections: number };

/** Classeur -> document par noms, intégralement validé. N'écrit RIEN : l'appelant décide. */
export async function contenuDepuisXlsx(buffer: Buffer): Promise<MatrixContenu> {
  const zonesSheet = await readSheetOrThrow(buffer, SHEET_ZONES);
  const systemesSheet = await readSheetOrThrow(buffer, SHEET_SYSTEMES);
  const connexionsSheet = await readSheetOrThrow(buffer, SHEET_CONNEXIONS);

  const zoneRows = readRows(zonesSheet, ["name", "color", "parent"]);
  const systemeRows = readRows(systemesSheet, ["name", "description", "ip", "domain", "zone"]);
  const connexionRows = readRows(connexionsSheet, ["source", "destination", "protocol", "port"]);

  const zoneNames = new Set<string>();
  for (const row of zoneRows) {
    if (!row.name) throw badRequest(`Feuille "${SHEET_ZONES}" : une ligne n'a pas de nom`);
    if (zoneNames.has(row.name)) throw badRequest(`Feuille "${SHEET_ZONES}" : nom en double "${row.name}"`);
    zoneNames.add(row.name);
    if (row.color && !/^#[0-9a-fA-F]{6}$/.test(row.color)) {
      throw badRequest(`Feuille "${SHEET_ZONES}" : couleur invalide pour "${row.name}" (format #rrggbb attendu)`);
    }
  }

  // Hiérarchie : parent connu, et aucune boucle — mêmes règles que pour un modèle, avec des
  // messages qui nomment la feuille fautive.
  const parentParNom = new Map(zoneRows.map((r) => [r.name, r.parent || ""]));
  for (const row of zoneRows) {
    if (!row.parent) continue;
    if (!zoneNames.has(row.parent)) {
      throw badRequest(`Feuille "${SHEET_ZONES}" : la zone "${row.name}" référence une zone parente inconnue "${row.parent}"`);
    }
    let courant = row.parent;
    for (let pas = 0; courant && pas <= zoneRows.length; pas += 1) {
      if (courant === row.name) {
        throw badRequest(`Feuille "${SHEET_ZONES}" : boucle de zones autour de "${row.name}"`);
      }
      courant = parentParNom.get(courant) || "";
    }
  }

  const systemeNames = new Set<string>();
  for (const row of systemeRows) {
    if (!row.name) throw badRequest(`Feuille "${SHEET_SYSTEMES}" : une ligne n'a pas de nom`);
    if (systemeNames.has(row.name)) throw badRequest(`Feuille "${SHEET_SYSTEMES}" : nom en double "${row.name}"`);
    systemeNames.add(row.name);
    if (row.zone && !zoneNames.has(row.zone)) {
      throw badRequest(`Feuille "${SHEET_SYSTEMES}" : le système "${row.name}" référence une zone inconnue "${row.zone}"`);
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
    if (!row.protocol) throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : protocole manquant (${row.source} -> ${row.destination})`);
    if (!row.port) throw badRequest(`Feuille "${SHEET_CONNEXIONS}" : port manquant (${row.source} -> ${row.destination})`);
  }

  // Les contrôles ci-dessus restent ici et non dans le schéma partagé : leurs messages nomment
  // la FEUILLE fautive, ce qui n'aurait aucun sens pour un contenu venu d'ailleurs.
  return {
    zones: zoneRows.map((row) => ({ name: row.name, color: row.color || "#64748b", parent: row.parent || null })),
    systems: systemeRows.map((row) => ({
      name: row.name,
      description: row.description || null,
      ip: row.ip || null,
      domain: row.domain || null,
      zone: row.zone || null,
    })),
    connections: connexionRows.map((row) => ({
      source: row.source,
      destination: row.destination,
      protocol: row.protocol,
      port: row.port,
    })),
  };
}

/* Les deux usages concrets. L'écriture passe par le seul écrivain (`appliquerContenu`) :
   remplacement intégral, même ordre, même transaction que l'application d'un modèle. */

export async function buildFlowMatrixXlsx(matrixId: string): Promise<Buffer> {
  return buildXlsxFromContenu(await contenuDepuisMatrice(matrixId));
}

export async function importFlowMatrixFromBuffer(matrixId: string, buffer: Buffer): Promise<FlowMatrixImportResult> {
  return appliquerContenu(matrixId, await contenuDepuisXlsx(buffer));
}
