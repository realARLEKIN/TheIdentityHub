import { createApp } from "./app";
import { env } from "./config/env";

const BOUCLE_LOCALE = new Set(["127.0.0.1", "localhost", "::1"]);

// L'application n'a pas de login : exposée au réseau sans jeton, n'importe qui pouvant joindre
// le port exécuterait des appels d'API avec les credentials enregistrés. On refuse de démarrer.
if (!BOUCLE_LOCALE.has(env.HOST) && !env.ACCESS_TOKEN) {
  console.error(
    `Refus de démarrer : HOST=${env.HOST} expose le serveur au réseau sans ACCESS_TOKEN.\n` +
      `Définissez ACCESS_TOKEN (32 caractères min.), ou laissez HOST=127.0.0.1.`
  );
  process.exit(1);
}

const app = createApp();

app.listen(env.PORT, env.HOST, () => {
  console.log(`Identity Hub server listening on http://${env.HOST}:${env.PORT}`);
  if (env.ACCESS_TOKEN) console.log("Accès protégé par jeton : ouvrir l'application avec ?access_token=<jeton>");
});
