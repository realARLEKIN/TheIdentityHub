import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  // Interface d'écoute du serveur autonome (`index.ts`). Boucle locale par défaut : l'application
  // n'a pas de login, l'exposer au réseau exige un ACCESS_TOKEN (vérifié au démarrage).
  HOST: z.string().min(1).default("127.0.0.1"),
  // Jeton d'accès, obligatoire dès que HOST n'est pas une adresse de boucle locale.
  ACCESS_TOKEN: z
    .string()
    .min(32, "ACCESS_TOKEN must be at least 32 characters long")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  // Noms d'hôte acceptés en plus de la boucle locale, séparés par des virgules (ex. hub.interne).
  ALLOWED_HOSTS: z.string().optional(),
  MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "MASTER_KEY must be a 32-byte hex key (64 characters)"),
  UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
  PROXY_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
