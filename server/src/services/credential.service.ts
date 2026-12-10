import { badRequest } from "../lib/httpError";
import { AuthDefinition } from "../schemas/authDefinition.schema";
import { decryptValues, encryptValues, maskSecret } from "./crypto";

/** Valide que toutes les clés attendues par la Solution sont fournies, puis chiffre. */
export function validateAndEncryptCredentials(
  authDefinition: AuthDefinition,
  values: Record<string, string>
): string {
  const manquants = authDefinition.fields
    .map((c) => c.key)
    .filter((key) => !values[key] || values[key].trim() === "");

  if (manquants.length > 0) {
    throw badRequest(`Champs de credentials manquants : ${manquants.join(", ")}`);
  }

  const retenues: Record<string, string> = {};
  for (const field of authDefinition.fields) {
    retenues[field.key] = values[field.key];
  }

  return encryptValues(retenues);
}

/** Déchiffre puis masque les champs marqués `secret: true`, pour affichage frontend. */
export function decryptAndMaskCredentials(
  authDefinition: AuthDefinition,
  encrypted: string
): Record<string, string> {
  const values = decryptValues(encrypted);
  const masked: Record<string, string> = {};

  for (const field of authDefinition.fields) {
    const value = values[field.key] ?? "";
    masked[field.key] = field.secret ? maskSecret(value) : value;
  }

  return masked;
}

/** Déchiffre en clair, réservé à un usage interne (reverse proxy) — jamais renvoyé au frontend. */
export function decryptCredentials(encrypted: string): Record<string, string> {
  return decryptValues(encrypted);
}
