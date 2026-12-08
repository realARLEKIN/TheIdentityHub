/** Logique pure de la découverte de champs (sans base ni configuration : testable seule). */

export type TypeChamp = "string" | "number" | "boolean" | "object" | "array";
export type ChampDetecte = { cle: string; type: TypeChamp; presentInAll: boolean };
export type ChampContrat = { cle: string; label?: string; type: TypeChamp; required: boolean };

export type ResultatDecouverte = {
  implementeurId: string;
  implementeurType: "request" | "sequence";
  implementeurNom: string;
  environnement: string;
  rootPathUsed: string;
  sampledItems: number;
  /** Renvoyés par l'API mais absents du contrat. */
  nouveaux: ChampDetecte[];
  /** Au contrat mais absents de l'échantillon (renommés, supprimés, ou simplement vides). */
  absents: string[];
  /** Champs ajoutés au contrat depuis la carte. */
  ajoutes?: string[];
};

/**
 * Écart entre le contrat et ce que l'API renvoie réellement (insensible à la casse). Un champ du
 * contrat est lu à son chemin de mapping quand la requête en a un (\`displayName\` ← \`name\`) ;
 * un mapping sur l'élément entier (\`.\`, ex. \`raw\`) n'est jamais « absent ».
 */
export function comparerChamps(
  contrat: { cle: string }[],
  detectes: ChampDetecte[],
  mapping: Record<string, string> = {}
): { nouveaux: ChampDetecte[]; absents: string[] } {
  const chemin = (cle: string) => (mapping[cle]?.trim() || cle).replace(/^\$?\.(?=.)/, "");
  const entier = (cle: string) => ["", ".", "$"].includes(mapping[cle]?.trim() ?? "x");
  const couverts = new Set(contrat.flatMap((f) => [f.cle.toLowerCase(), chemin(f.cle).toLowerCase()]));
  const renvoyes = new Set(detectes.map((f) => f.cle.toLowerCase()));
  return {
    nouveaux: detectes.filter((f) => !couverts.has(f.cle.toLowerCase())),
    absents: contrat.filter((f) => !entier(f.cle) && !renvoyes.has(chemin(f.cle).toLowerCase())).map((f) => f.cle),
  };
}

/** Résumé rejoué à l'assistant dans l'historique : noms et types seulement. */
export function resumeDecouverte(d: ResultatDecouverte): string {
  const nouveaux = d.nouveaux.length ? d.nouveaux.map((f) => `${f.cle} (${f.type}${f.presentInAll ? ", toujours présent" : ""})`).join(", ") : "aucun";
  return (
    `découverte via « ${d.implementeurNom} » sur ${d.environnement} : ${d.sampledItems} élément(s) échantillonné(s), racine \`${d.rootPathUsed || "(corps)"}\` ; ` +
    `nouveaux champs : ${nouveaux}` +
    (d.absents.length ? ` ; au contrat mais absents de l'échantillon : ${d.absents.join(", ")}` : "") +
    (d.ajoutes?.length ? ` ; ajoutés au contrat par l'utilisateur : ${d.ajoutes.join(", ")}` : "")
  );
}
