/** Logique pure de la découverte de champs (sans base ni configuration : testable seule). */

export type TypeChamp = "string" | "number" | "boolean" | "object" | "array";
export type ChampDetecte = { key: string; type: TypeChamp; presentInAll: boolean };
export type ChampContrat = { key: string; label?: string; type: TypeChamp; required: boolean };

export type ResultatDecouverte = {
  implementerId: string;
  implementerType: "request" | "sequence";
  implementerName: string;
  environment: string;
  rootPathUsed: string;
  sampledItems: number;
  /** Renvoyés par l'API mais absents du contrat. */
  newFields: ChampDetecte[];
  /** Au contrat mais absents de l'échantillon (renommés, supprimés, ou simplement vides). */
  missingFields: string[];
  /** Champs ajoutés au contrat depuis la carte. */
  addedFields?: string[];
};

/**
 * Écart entre le contrat et ce que l'API renvoie réellement (insensible à la casse). Un champ du
 * contrat est lu à son chemin de mapping quand la requête en a un (\`displayName\` ← \`name\`) ;
 * un mapping sur l'élément entier (\`.\`, ex. \`raw\`) n'est jamais « absent ».
 */
export function comparerChamps(
  contrat: { key: string }[],
  detectes: ChampDetecte[],
  mapping: Record<string, string> = {}
): { newFields: ChampDetecte[]; missingFields: string[] } {
  const chemin = (key: string) => (mapping[key]?.trim() || key).replace(/^\$?\.(?=.)/, "");
  const entier = (key: string) => ["", ".", "$"].includes(mapping[key]?.trim() ?? "x");
  const couverts = new Set(contrat.flatMap((f) => [f.key.toLowerCase(), chemin(f.key).toLowerCase()]));
  const renvoyes = new Set(detectes.map((f) => f.key.toLowerCase()));
  return {
    newFields: detectes.filter((f) => !couverts.has(f.key.toLowerCase())),
    missingFields: contrat.filter((f) => !entier(f.key) && !renvoyes.has(chemin(f.key).toLowerCase())).map((f) => f.key),
  };
}

/** Résumé rejoué à l'assistant dans l'historique : noms et types seulement. */
export function resumeDecouverte(d: ResultatDecouverte): string {
  const newFields = d.newFields.length ? d.newFields.map((f) => `${f.key} (${f.type}${f.presentInAll ? ", toujours présent" : ""})`).join(", ") : "aucun";
  return (
    `découverte via « ${d.implementerName} » sur ${d.environment} : ${d.sampledItems} élément(s) échantillonné(s), racine \`${d.rootPathUsed || "(corps)"}\` ; ` +
    `nouveaux champs : ${newFields}` +
    (d.missingFields.length ? ` ; au contrat mais absents de l'échantillon : ${d.missingFields.join(", ")}` : "") +
    (d.addedFields?.length ? ` ; ajoutés au contrat par l'utilisateur : ${d.addedFields.join(", ")}` : "")
  );
}
