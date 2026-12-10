/**
 * Nom d'une copie : « Nom (copie) », puis « Nom (copie 2) », « Nom (copie 3) »…
 *
 * Le suffixe est fourni par l'écran, dans la langue de l'utilisateur : le serveur ne la connaît
 * pas, et un nom est une donnée qu'on relit ensuite tel quel.
 *
 * Dupliquer une copie repart du nom de BASE : « Nom (copie) » dupliqué donne « Nom (copie 2) »,
 * jamais « Nom (copie) (copie) » qui s'allongerait à chaque itération.
 */
export async function nomDeCopie(
  name: string,
  suffix: string,
  existe: (candidat: string) => Promise<boolean>
): Promise<string> {
  const echappe = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const base = name.replace(new RegExp(`\\s\\(${echappe}(?:\\s\\d+)?\\)$`), "");
  let candidat = `${base} (${suffix})`;
  for (let n = 2; await existe(candidat); n++) candidat = `${base} (${suffix} ${n})`;
  return candidat;
}

/**
 * Clé de copie d'une capability : `sources.list` → `sources.list-copy`, puis `-copy-2`…
 *
 * Une clé est un IDENTIFIANT : les widgets la consomment et le schéma la contraint
 * (minuscules, chiffres, séparateurs `. _ -`). Le suffixe y est donc réduit en ASCII
 * minuscule — « copie », « copy » passent tels quels, un suffixe accentué est débarrassé de
 * ses accents. Une copie de copie repart de la clé de base, comme pour les noms.
 */
export async function cleDeCopie(
  key: string,
  suffix: string,
  existe: (candidat: string) => Promise<boolean>
): Promise<string> {
  const slug =
    suffix
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "copy";
  const base = key.replace(new RegExp(`-${slug}(?:-\\d+)?$`), "");
  let candidat = `${base}-${slug}`;
  for (let n = 2; await existe(candidat); n++) candidat = `${base}-${slug}-${n}`;
  return candidat;
}
