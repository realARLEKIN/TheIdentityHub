/**
 * Relit avec le code Node RÉEL ce que les tests Dart ont produit (job CI « core ») :
 *   - les credentials chiffrés par Dart doivent se déchiffrer avec `services/crypto.ts` ;
 *   - le client, l'environnement et le credential créés par Dart doivent être lus par Prisma
 *     sans erreur de type (dates, booléens) et avec les bonnes valeurs.
 *
 * Échoue (code 1) si l'un des fichiers manque : cela signifierait que les tests Dart ont été
 * ignorés au lieu d'être exécutés.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dossier = path.join(racine, "flutter_app/test/fixtures/generated");
const vecteurs = JSON.parse(fs.readFileSync(path.join(dossier, "vectors.json"), "utf8"));

process.env.MASTER_KEY = vecteurs.masterKey;
process.env.DATABASE_URL = "file:" + path.join(dossier, "fixture.db").split(path.sep).join("/");
process.env.UPLOAD_DIR = path.join(dossier, "uploads");

const charger = async (relatif: string) => {
  const m: any = await import(pathToFileURL(path.join(racine, relatif)).href);
  return m.default ?? m;
};
const { prisma } = await charger("server/src/lib/prisma.ts");
const { decryptValues } = await charger("server/src/services/crypto.ts");

let echecs = 0;
async function verifier(libelle: string, action: () => unknown | Promise<unknown>) {
  try {
    await action();
    console.log(`  ✓ ${libelle}`);
  } catch (e) {
    echecs++;
    console.log(`  ✗ ${libelle}\n      ${(e as Error).message}`);
  }
}

console.log("Chiffrés produits par Dart, déchiffrés par Node :");
const chiffres = JSON.parse(fs.readFileSync(path.join(dossier, "dart_ciphertexts.json"), "utf8"));
await verifier(`${chiffres.length} jeux déchiffrés à l'identique`, () => {
  assert.ok(chiffres.length > 0);
  for (const c of chiffres) assert.deepEqual(decryptValues(c.payload), c.values);
});

console.log("Lignes écrites par Dart, relues par Prisma :");
const ecrit = JSON.parse(fs.readFileSync(path.join(dossier, "dart_writes.json"), "utf8"));
const env = await prisma.environnement.findUnique({
  where: { id: ecrit.envId },
  include: { client: true, credential: true, solution: true },
});
await verifier("l'environnement existe, rattaché au client et à la solution", () => {
  assert.ok(env);
  assert.equal(env.clientId, ecrit.clientId);
  assert.equal(env.client.nom, "Dart client");
  assert.equal(env.client.description, "écrit par Dart");
  assert.equal(env.solutionId, vecteurs.seed.solutionId);
});
await verifier("booléens lus comme tels (actif, demoTenant)", () => {
  assert.equal(env.actif, true);
  assert.equal(env.demoTenant, true);
});
await verifier("dates lues comme des Date valides, à l'heure du test", () => {
  for (const d of [env.createdAt, env.updatedAt, env.client.createdAt, env.credential.dateMaj]) {
    assert.ok(d instanceof Date && !Number.isNaN(d.getTime()));
    assert.ok(Math.abs(Date.now() - d.getTime()) < 24 * 3600 * 1000);
  }
});
await verifier("identifiants au format cuid", () => {
  for (const id of [env.id, env.clientId, env.credential.id]) assert.match(id, /^c[a-z0-9]{24}$/);
});
await verifier("credential chiffré par Dart, déchiffré par Node", () => {
  assert.deepEqual(decryptValues(env.credential.valeurs), ecrit.credentials);
});

await prisma.$disconnect();
if (echecs > 0) {
  console.log(`\n${echecs} vérification(s) en échec.`);
  process.exit(1);
}
console.log("\nToutes les vérifications croisées Dart ↔ Node sont passées.");
