import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "MASTER_KEY doit être une clé hex de 32 octets (64 caractères)"),
  UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
  PROXY_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Configuration invalide :", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
