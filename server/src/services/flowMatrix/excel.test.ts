import { test } from "node:test";
import assert from "node:assert/strict";
import writeXlsxFile from "write-excel-file/node";
import { readSheet } from "read-excel-file/node";
import { buildXlsxFromContenu, contenuDepuisXlsx } from "./excel.service";

const CONTENU = {
  zones: [{ name: "DMZ", color: "#ff0000", parent: null }],
  systems: [
    { name: "AD", description: "Directory", ip: "10.0.0.1", domain: "corp", zone: "DMZ" },
    { name: "IDN", description: "", ip: "", domain: "", zone: "DMZ" },
  ],
  connections: [{ source: "IDN", destination: "AD", protocol: "LDAPS", port: "636" }],
};

test("Excel export: English sheet names, read back unchanged", async () => {
  const buffer = await buildXlsxFromContenu(CONTENU as never);
  for (const name of ["Zones", "Systems", "Connections"]) assert.ok((await readSheet(buffer, name)).length > 1, name);
  const lu = await contenuDepuisXlsx(buffer);
  assert.equal(lu.systems[0].domain, "corp");
  assert.equal(lu.connections[0].protocol, "LDAPS");
});

test("Excel import still reads workbooks exported with the French sheet names", async () => {
  const s = (v: string) => ({ value: v, type: String });
  const buffer = await writeXlsxFile([
    { sheet: "Zones", data: [[s("Nom"), s("Couleur"), s("Parent")], [s("DMZ"), s("#ff0000"), s("")]] },
    { sheet: "Systèmes", data: [[s("Nom"), s("Description"), s("IP"), s("Domaine"), s("Zone")], [s("AD"), s(""), s(""), s("corp"), s("DMZ")], [s("IDN"), s(""), s(""), s(""), s("DMZ")]] },
    { sheet: "Connexions", data: [[s("Source"), s("Destination"), s("Protocole"), s("Port")], [s("IDN"), s("AD"), s("LDAPS"), s("636")]] },
  ]).toBuffer();
  const lu = await contenuDepuisXlsx(buffer);
  assert.equal(lu.systems[0].name, "AD");
  assert.equal(lu.connections[0].port, "636");
});
