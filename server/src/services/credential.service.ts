import { badRequest } from "../lib/httpError";
import { AuthDefinition } from "../schemas/authDefinition.schema";
import { decryptValues, encryptValues, maskSecret } from "./crypto";

/** Valide que toutes les clés attendues par la Solution sont fournies, puis chiffre. */
export function validateAndEncryptCredentials(
  authDefinition: AuthDefinition,
  values: Record<string, string>
): string {
  const manquants = authDefinition.champs
    .map((c) => c.cle)
    .filter((cle) => !values[cle] || values[cle].trim() === "");

  if (manquants.length > 0) {
    throw badRequest(`Champs de credentials manquants : ${manquants.join(", ")}`);
  }

  const valeurs: Record<string, string> = {};
  for (const champ of authDefinition.champs) {
    valeurs[champ.cle] = values[champ.cle];
  }

  return encryptValues(valeurs);
}

/** Déchiffre puis masque les champs marqués `secret: true`, pour affichage frontend. */
export function decryptAndMaskCredentials(
  authDefinition: AuthDefinition,
  encrypted: string
): Record<string, string> {
  const valeurs = decryptValues(encrypted);
  const masked: Record<string, string> = {};

  for (const champ of authDefinition.champs) {
    const valeur = valeurs[champ.cle] ?? "";
    masked[champ.cle] = champ.secret ? maskSecret(valeur) : valeur;
  }

  return masked;
}

/** Déchiffre en clair, réservé à un usage interne (reverse proxy) — jamais renvoyé au frontend. */
export function decryptCredentials(encrypted: string): Record<string, string> {
  return decryptValues(encrypted);
}
