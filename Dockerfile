#syntax=docker/dockerfile:1

########################
# 1. Build frontend (React + Vite)
########################
FROM node:20-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

########################
# 2. Install backend deps (full, for build) + generate Prisma client
########################
FROM node:20-slim AS server-deps
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
COPY server/prisma ./prisma
RUN npm ci
RUN npx prisma generate

########################
# 3. Compile backend TypeScript
########################
FROM server-deps AS server-build
WORKDIR /app/server
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

########################
# 4. Production-only backend deps
#
# `prisma` (le CLI, ~40 Mo) est une devDependency : il n'est donc PAS installé ici.
# Le client généré est repris de l'étape `server-deps`, qui dispose du CLI — le
# dossier `node_modules/.prisma/client` est tout ce dont le runtime a besoin.
########################
FROM node:20-slim AS server-prod-deps
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
COPY server/prisma ./prisma
RUN npm ci --omit=dev
# `--omit=dev` ne suffit PAS à écarter le CLI : `@prisma/client` le déclare en peer
# OPTIONNELLE, ce qui le rattache à un chemin de production et le préserve de l'élagage
# (vérifié : 27 Mo restants après `npm ci --omit=dev`). Rien ne l'appelle au runtime —
# les migrations passent par le runner maison — on le retire donc explicitement.
RUN rm -rf node_modules/prisma
COPY --from=server-deps /app/server/node_modules/.prisma ./node_modules/.prisma

########################
# 5. Final runtime image
########################
FROM node:20-slim AS final
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# HOST=0.0.0.0 : le conteneur doit être joignable depuis l'hôte. Le serveur refuse alors de
# démarrer sans ACCESS_TOKEN (fourni à `docker run -e ACCESS_TOKEN=…`), faute de login applicatif.
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATABASE_URL="file:/data/app.db" \
    UPLOAD_DIR="/data/uploads" \
    MIGRATIONS_DIR="/app/prisma/migrations"

WORKDIR /app
COPY --from=server-prod-deps /app/server/node_modules ./node_modules
COPY --from=server-prod-deps /app/server/prisma ./prisma
COPY --from=server-build /app/server/dist ./dist
COPY server/package.json ./package.json
COPY --from=client-build /app/client/dist ./public

RUN mkdir -p /data/uploads

VOLUME ["/data"]
EXPOSE 3000

# Migrations appliquées par le runner maison (`server/src/lib/migrate.ts`), le même que
# celui de l'exe portable — une seule voie de migration pour les deux modes de livraison,
# et pas besoin du CLI Prisma dans l'image. Il écrit `_prisma_migrations` au format exact
# de Prisma, donc une base créée ici reste lisible par `prisma migrate status`.
CMD ["sh", "-c", "node -e \"require('./dist/lib/migrate').runMigrations().then(a=>console.log('Migrations appliquées :',a.length))\" && node dist/index.js"]
