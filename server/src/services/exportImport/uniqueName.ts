/** Ajoute un suffixe "(import)" / "(import 2)" ... jusqu'à trouver un nom libre. */
export async function makeUniqueName(base: string, exists: (name: string) => Promise<boolean>): Promise<string> {
  let candidate = `${base} (import)`;
  let n = 2;
  while (await exists(candidate)) {
    candidate = `${base} (import ${n})`;
    n++;
  }
  return candidate;
}
