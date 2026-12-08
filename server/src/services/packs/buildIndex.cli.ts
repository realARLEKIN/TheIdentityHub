import fs from "node:fs";
import path from "node:path";
import { buildPackIndex } from "../../schemas/pack.schema";

/**
 * Construit l'index.json d'un registre de packs (dépôt git public) :
 *   npm run packs:index -- <dossier du registre>
 * Lit chaque fichier .json sous <dossier>/packs, le valide comme pack, puis écrit <dossier>/index.json
 * (empreintes sha256 du texte exact de chaque fichier). Échoue sur le premier pack invalide.
 */
const root = path.resolve(process.argv[2] ?? ".");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".json") ? [path.join(dir, e.name)] : []));

const files = walk(path.join(root, "packs")).map((file) => ({ path: path.relative(root, file).split(path.sep).join("/"), text: fs.readFileSync(file, "utf8") }));
const index = buildPackIndex(files);
fs.writeFileSync(path.join(root, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`index.json : ${index.packs.length} pack(s)`);
