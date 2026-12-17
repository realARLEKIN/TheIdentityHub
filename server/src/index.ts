import { createApp } from "./app";
import { env } from "./config/env";
import { runMigrations } from "./lib/migrate";

const BOUCLE_LOCALE = new Set(["127.0.0.1", "localhost", "::1"]);

// L'application n'a pas de login : exposée au réseau sans jeton, n'importe qui pouvant joindre
// le port exécuterait des appels d'API avec les credentials enregistrés. On refuse de démarrer.
if (!BOUCLE_LOCALE.has(env.HOST) && !env.ACCESS_TOKEN) {
  console.error(
    `Refusing to start: HOST=${env.HOST} exposes the server to the network without ACCESS_TOKEN.\n` +
      `Set ACCESS_TOKEN (at least 32 characters), or keep HOST=127.0.0.1.`
  );
  process.exit(1);
}

async function start() {
  // Migrations en attente appliquées au démarrage, comme le fait l'exécutable : après un pull,
  // `npm run dev` suffit, sans `prisma migrate deploy` à lancer à la main. Sans effet si la base
  // est déjà à jour (même table `_prisma_migrations` que le CLI Prisma).
  try {
    const applied = await runMigrations();
    if (applied.length) console.log(`Migrations applied: ${applied.join(", ")}`);
  } catch (err) {
    console.error("Database migrations failed:", err);
    process.exit(1);
  }

  const app = createApp();
  app.listen(env.PORT, env.HOST, () => {
    console.log(`Identity Hub server listening on http://${env.HOST}:${env.PORT}`);
    if (env.ACCESS_TOKEN) console.log("Access protected by a token: open the application with ?access_token=<token>");
  });
}

void start();
