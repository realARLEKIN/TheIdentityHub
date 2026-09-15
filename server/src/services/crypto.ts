import crypto from "node:crypto";
import { env } from "../config/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

const masterKey = Buffer.from(env.MASTER_KEY, "hex");

/** Chiffre un objet { champ: valeur } en un blob opaque "iv.authTag.ciphertext" (base64). */
export function encryptValues(values: Record<string, string>): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, masterKey, iv);
  const plaintext = Buffer.from(JSON.stringify(values), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(".");
}

/** Déchiffre un blob produit par encryptValues() et retourne l'objet { champ: valeur } d'origine. */
export function decryptValues(payload: string): Record<string, string> {
  const [ivB64, authTagB64, ciphertextB64] = payload.split(".");
  if (!ivB64 || !authTagB64 || !ciphertextB64) {
    throw new Error("Format de credential chiffré invalide");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, masterKey, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ]);

  return JSON.parse(plaintext.toString("utf8"));
}

/** Masque une valeur secrète pour affichage frontend (ex: "••••1234"). */
export function maskSecret(value: string): string {
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}
