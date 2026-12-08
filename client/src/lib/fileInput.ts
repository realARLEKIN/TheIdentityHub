import type { FileInput } from "./types";

/**
 * Fichier fourni à une exécution (paramètre `file`) : lu dans le navigateur, encodé en base64,
 * envoyé avec l'appel, jamais stocké. Plafonds miroirs de ceux du serveur
 * (`FILE_INPUT_MAX_BYTES`, `FILE_INPUTS_MAX_TOTAL_BYTES` dans `apiCatalog.schema.ts`).
 */
export const FILE_INPUT_MAX_BYTES = 25 * 1024 * 1024;
export const FILE_INPUTS_MAX_TOTAL_BYTES = 50 * 1024 * 1024;

export function isFileInput(value: unknown): value is FileInput {
  return typeof value === "object" && value !== null && typeof (value as FileInput).base64 === "string";
}

/** Taille réelle (octets) d'un fichier encodé. */
export function fileInputSize(file: FileInput): number {
  return Math.floor((file.base64.length * 3) / 4);
}

/** Taille lisible, unités dans la langue de l'interface (octet en français, byte sinon). */
export function formatBytes(bytes: number, language = "fr"): string {
  const [b, kb, mb] = language.startsWith("fr") ? ["o", "Ko", "Mo"] : ["B", "KB", "MB"];
  if (bytes < 1024) return `${bytes} ${b}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ${kb}`;
  return `${(bytes / 1024 / 1024).toFixed(1)} ${mb}`;
}

export function readFileAsInput(file: File): Promise<FileInput> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Lecture impossible"));
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve({ name: file.name, type: file.type || undefined, base64: url.slice(url.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  });
}
