/**
 * Produit, avec le code TypeScript RÉEL du serveur, les références que les tests Dart doivent
 * reproduire (job CI « core ») :
 *   - une base SQLite créée par les migrations Prisma, avec un jeu de données ;
 *   - des credentials chiffrés par `services/crypto.ts` ;
 *   - les résultats attendus des fonctions de `services/template.ts`.
 *
 * Lancé depuis la racine : `server/node_modules/.bin/tsx flutter_app/tool/generate_fixtures.mts`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sortie = path.join(racine, "flutter_app/test/fixtures/generated");
fs.rmSync(sortie, { recursive: true, force: true });
fs.mkdirSync(sortie, { recursive: true });

const MASTER_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const cheminBase = path.join(sortie, "fixture.db");
// Comme un vrai dossier de données : la clé est posée à côté de la base (l'application Dart
// la cherche là pour déchiffrer et masquer les credentials).
fs.writeFileSync(path.join(sortie, "master.key"), MASTER_KEY);

// À définir AVANT d'importer le serveur : config/env.ts et lib/prisma.ts les lisent au chargement.
process.env.MASTER_KEY = MASTER_KEY;
process.env.DATABASE_URL = "file:" + cheminBase.split(path.sep).join("/");
process.env.MIGRATIONS_DIR = path.join(racine, "server/prisma/migrations");
process.env.UPLOAD_DIR = path.join(sortie, "uploads");

// Modules CommonJS du serveur chargés depuis un module ESM : exports sous `default`.
const charger = async (relatif: string) => {
  const m: any = await import(pathToFileURL(path.join(racine, relatif)).href);
  return m.default ?? m;
};

const { runMigrations } = await charger("server/src/lib/migrate.ts");
const { prisma } = await charger("server/src/lib/prisma.ts");
const { encryptValues } = await charger("server/src/services/crypto.ts");
const template = await charger("server/src/services/template.ts");

const appliquees: string[] = await runMigrations();
console.log(`Migrations appliquées : ${appliquees.length}`);

// --- Jeu de données -----------------------------------------------------------------------
const definition = {
  champs: [
    { cle: "client_id", label: "Client ID", secret: false },
    { cle: "client_secret", label: "Client secret", secret: true },
  ],
  mode: "token_request",
  token_request: {
    method: "POST",
    path: "/oauth/token",
    headers: [],
    body_type: "form_urlencoded",
    body_template: "grant_type=client_credentials&client_id={client_id}&client_secret={client_secret}",
  },
  token_extraction: { token_path: "access_token", expires_in_path: "expires_in" },
  injection: { header: "Authorization", value_template: "Bearer {access_token}" },
};
const authMethod = await prisma.authMethod.create({
  data: { nom: "OAuth (fixture)", definition: JSON.stringify(definition) },
});
const solution = await prisma.solution.create({
  data: {
    nom: "Solution fixture",
    formatUrlTenant: "https://{tenant}.example{demo}.com",
    formatUrlApi: "https://{tenant}.api.example{demo}.com",
    authMethodId: authMethod.id,
  },
});
const client = await prisma.client.create({ data: { nom: "Client Node" } });
const nodeCredentials = { client_id: "node-id", client_secret: "node-sécret-€" };
const env = await prisma.environnement.create({
  data: {
    clientId: client.id,
    solutionId: solution.id,
    classification: "production",
    nomTenant: "acme",
    actif: true,
    demoTenant: false,
    credential: { create: { valeurs: encryptValues(nodeCredentials) } },
  },
});
const inactif = await prisma.environnement.create({
  data: {
    clientId: client.id,
    solutionId: solution.id,
    classification: "archive",
    nomTenant: "ancien",
    actif: false,
    credential: { create: { valeurs: encryptValues(nodeCredentials) } },
  },
});
const sansCredential = await prisma.environnement.create({
  data: { clientId: client.id, solutionId: solution.id, classification: "dev", nomTenant: "sans" },
});

// --- Chiffrement ----------------------------------------------------------------------------
const jeux: Record<string, string>[] = [
  { client_id: "abc", client_secret: "s3cr3t" },
  { user: "élodie", pass: "mot de passe € 😀" },
  { vide: "", guillemets: 'a"b\\c\nd\te' },
  { long: "x".repeat(3000) },
  Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`champ_${i}`, `valeur ${i}`])),
];
const crypto = jeux.map((values) => ({ values, payload: encryptValues(values) }));

// --- Templates --------------------------------------------------------------------------------
const cas: [string, string, Record<string, string>][] = [
  ["resolveTemplate", "Bearer {access_token}", { access_token: "abc.def" }],
  ["resolveTemplate", "Basic {{base64(user:pass)}}", { user: "alice", pass: "p@ss:wörd" }],
  ["resolveTemplate", "{{base64( user : pass )}}", { user: "a", pass: "b" }],
  ["resolveTemplate", "{format_url_api}/oauth/{inconnue}", { format_url_api: "https://x.example" }],
  ["resolveTemplate", "https://{tenant}.api.identitynow{demo}.com", template.envUrlContext({ nomTenant: "acme", demoTenant: true })],
  ["resolveTemplate", "https://{tenant}.api.identitynow{demo}.com", template.envUrlContext({ nomTenant: "acme", demoTenant: false })],
  ["resolveJsonTemplate", '{"id":"{client_id}","s":"{secret}","n":"{absent}"}', { client_id: 'a"b', secret: "l1\nl2\t\\ r\r" }],
  ["resolveFormUrlEncodedTemplate", "grant_type=client_credentials&client_id={id}&client_secret={s}", { id: "a b&c", s: "é!~*'()?/=+#%" }],
];
const templates = cas.map(([fn, tpl, context]) => ({ fn, template: tpl, context, expected: template[fn](tpl, context) }));

fs.writeFileSync(
  path.join(sortie, "vectors.json"),
  JSON.stringify(
    {
      masterKey: MASTER_KEY,
      crypto,
      templates,
      seed: {
        solutionId: solution.id,
        clientId: client.id,
        envId: env.id,
        inactiveEnvId: inactif.id,
        noCredEnvId: sansCredential.id,
        nodeCredentials,
      },
    },
    null,
    2
  )
);
await prisma.$disconnect();
console.log(`Références écrites dans ${sortie} : ${crypto.length} chiffrés, ${templates.length} templates.`);
