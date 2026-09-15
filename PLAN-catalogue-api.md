# Plan d'implémentation — Catalogue d'appels API ("mini Postman" intégré)

> Document d'instructions destiné à Claude Code. À exécuter lot par lot, dans l'ordre.
> Chaque lot est livrable et vérifiable indépendamment. Ne pas démarrer un lot tant que le précédent n'est pas validé en navigateur.

---

## 0. Contexte et principes non négociables

Lire `spec-projet-gouvernance-identites.md` avant toute chose. Les décisions suivantes ont été tranchées et ne doivent pas être réinterprétées :

1. **Une requête appartient à la Solution, jamais à l'Environnement.** L'Environnement n'est qu'un contexte d'exécution injecté au runtime. C'est ce qui permet d'exécuter la même requête sur deux tenants pour comparaison.
2. **Aucun credential n'est accessible depuis un template de requête.** Le contexte de résolution expose `inputs` et `env` (tenant, classification, nom du client) — jamais les champs du `Credential`. L'authentification reste injectée par le moteur existant (`proxyAuth.service.ts`). Un `body_template` contenant `{client_secret}` doit être rejeté à la validation. **C'est un garde-fou de sécurité, pas une préférence de style.**
3. **Le catalogue est secret-free par construction** → il entre dans le package d'import/export existant.
4. **Les features consomment une `capability`, jamais un id de requête.**
5. **Aucune persistance de l'historique d'exécution.** Dernier statut en mémoire, journalisation dans la console d'activité existante. Cohérent avec la décision sur le cache de tokens.
6. **Périmètre v1 : requêtes unitaires uniquement.** Pas de séquences/chaînage — architecturer pour les accueillir, ne pas les implémenter.
7. Toute chaîne d'UI ajoutée doit exister dans `client/src/i18n/locales/fr.json` **et** `en.json`. Jamais de texte en dur.

---

## Lot 1 — Modèle de données et migration

Fichier : `server/prisma/schema.prisma`

### Nouveaux modèles

```prisma
model ApiCapability {
  id          String @id @default(cuid())
  cle         String @unique   // "sources.list", "sources.get", "accounts.count"
  label       String
  description String?
  kind        String           // "collection" | "item" | "scalar"
  contract    String           // JSON sérialisé : champs attendus en sortie
  builtin     Boolean @default(false)  // capabilities système, non supprimables
  requests    ApiRequest[]
}

model ApiRequestFolder {
  id         String  @id @default(cuid())
  solutionId String
  solution   Solution @relation(fields: [solutionId], references: [id], onDelete: Cascade)
  nom        String
  ordre      Int      @default(0)
  requests   ApiRequest[]
  @@unique([solutionId, nom])
}

model ApiRequest {
  id           String  @id @default(cuid())
  solutionId   String
  solution     Solution @relation(fields: [solutionId], references: [id], onDelete: Cascade)
  folderId     String?
  folder       ApiRequestFolder? @relation(fields: [folderId], references: [id], onDelete: SetNull)
  capabilityId String?
  capability   ApiCapability? @relation(fields: [capabilityId], references: [id], onDelete: SetNull)

  nom          String
  description  String?
  method       String            // GET | HEAD | POST | PUT | PATCH | DELETE
  pathTemplate String            // "/v3/sources/{sourceId}"
  headers      String            // JSON: [{ nom, valueTemplate }]
  queryParams  String            // JSON: [{ cle, valueTemplate }]
  bodyType     String  @default("none")   // none | json | form_urlencoded
  bodyTemplate String?
  params       String            // JSON: [{ cle, label, type, required, defaut }]
  pagination   String            // JSON: { mode, ... }
  extraction   String            // JSON: { rootPath, mapping: {...} }
  mutating     Boolean @default(false)    // dérivé de method, surchargeable
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  @@unique([solutionId, nom])
}
```

Ajouter les relations inverses sur `Solution` (`apiRequests`, `apiRequestFolders`).

**Note SQLite** : conserver la convention existante du projet — tout objet complexe sérialisé en `String`, jamais de type `Json` natif.

### Seed des capabilities builtin

Créer `server/src/services/apiCatalog/capabilities.seed.ts`, exécuté au démarrage (upsert idempotent) :

| clé | kind | contrat de sortie |
|---|---|---|
| `health.probe` | scalar | `{ ok: boolean }` |
| `sources.list` | collection | `[{ id, name, status?, type? }]` |
| `sources.get` | item | `{ id, name, status?, type?, raw }` |

Ces trois-là suffisent pour la v1 et couvrent les deux cas d'usage cibles. Le référentiel est extensible via l'UI d'administration.

### Vérification du lot
`npx prisma migrate dev` passe, `npx prisma migrate status` est propre, les capabilities builtin apparaissent en base après un démarrage à froid.

---

## Lot 2 — Moteur d'exécution (refactor + runner)

### 2.1 Extraire le noyau d'exécution

Le proxy (`proxy.route.ts`), le healthcheck (`healthCheck.service.ts`) et le futur runner résolvent tous les trois la même chose : URL cible + en-têtes d'auth + appel HTTP. **Extraire cette logique commune** dans `server/src/services/apiCatalog/executor.service.ts` :

```ts
executeApiRequest({
  environnementId: string,
  request: ApiRequestDefinition,   // depuis la base OU construite à la volée (mode brouillon)
  inputs: Record<string, unknown>,
}): Promise<ExecutionResult>
```

`ExecutionResult` contient : `status`, `durationMs`, `rawBody`, `extracted` (sortie mappée), `steps[]` **sanitisés** (méthode + URL avec credentials masqués + code HTTP + durée). Réutiliser strictement la sanitisation déjà en place pour le healthcheck — la garantie « aucun secret dans la réponse » doit rester vérifiable par scan.

Ne pas casser les comportements existants du proxy et du healthcheck pendant ce refactor. C'est une extraction, pas une réécriture.

### 2.2 Résolution des templates

Étendre `server/src/services/template.ts` avec un contexte de résolution explicite :

```ts
{ inputs: {...}, env: { tenant, classification, clientNom, solutionNom } }
```

**Toute référence à une clé inconnue de ce contexte échoue explicitement** (pas de substitution silencieuse par une chaîne vide). Conserver l'échappement contextuel existant (JSON / form-urlencoded).

### 2.3 Validation de sécurité des définitions

Créer `server/src/services/apiCatalog/validation.ts` :

- Rejeter toute définition dont un template référence une clé absente de `params` et hors de `env.*` — cela bloque mécaniquement l'accès aux champs de credentials.
- `mutating` calculé automatiquement : `true` pour POST/PUT/PATCH/DELETE, `false` pour GET/HEAD. Surchargeable à la baisse uniquement (un POST de recherche peut être déclaré non mutant ; un GET ne peut pas être déclaré mutant).

### 2.4 Pagination

Modes à supporter dans l'executor :

- `none`
- `offset_limit` : paramètres configurables (`offset`/`limit` par défaut), boucle jusqu'à réponse vide ou plafond de sécurité (**1000 éléments, en dur**), signalé dans le résultat si le plafond est atteint.
- `next_link` : chemin pointillé vers l'URL de page suivante dans la réponse.

Réutiliser `server/src/lib/objectPath.ts` pour tous les chemins pointillés.

### 2.5 Extraction

`{ rootPath, mapping }` : `rootPath` localise le tableau ou l'objet dans la réponse, `mapping` associe chaque champ du contrat de capability à un chemin pointillé de l'élément source. Si une requête porte une capability, **vérifier à l'enregistrement** que le mapping couvre tous les champs obligatoires du contrat. Sans cette vérification, la capability ne garantit rien et l'abstraction ne sert à rien.

### Vérification du lot
Tests manuels : le proxy et le healthcheck existants fonctionnent à l'identique après refactor. Un template référençant `{client_secret}` est rejeté à la validation.

---

## Lot 3 — API REST du catalogue

Nouveau routeur `server/src/routes/apiCatalog.route.ts`, monté sur `/api/api-catalog`, dans `app.ts`.

```
GET    /api/api-catalog/capabilities
POST   /api/api-catalog/capabilities            (création de capability personnalisée)
PUT    /api/api-catalog/capabilities/:id
DELETE /api/api-catalog/capabilities/:id        (409 si builtin ou si des requêtes la référencent)

GET    /api/api-catalog/requests?solutionId=
POST   /api/api-catalog/requests
GET    /api/api-catalog/requests/:id
PUT    /api/api-catalog/requests/:id
DELETE /api/api-catalog/requests/:id

POST   /api/api-catalog/folders  /  PUT  /  DELETE

POST   /api/api-catalog/run
       body: { requestId | requestDraft, environnementId, inputs, confirmMutating? }
       → 428 Precondition Required si mutating && !confirmMutating
```

**Le 428 est le pivot de la sécurité côté serveur.** Le frontend affiche une confirmation, mais la garantie doit être serveur : une requête mutante n'est jamais exécutée sans `confirmMutating: true` explicite. Le message d'erreur renvoie la méthode, l'URL cible résolue et la classification de l'environnement visé.

Validation zod sur tous les payloads, cohérente avec les routes existantes.

### Vérification du lot
Appels curl : création d'une requête, exécution GET sur un environnement réel, tentative d'exécution DELETE sans `confirmMutating` → 428.

---

## Lot 4 — UI Administration

### 4.1 Écran catalogue — `/admin/api-catalog`

`client/src/pages/admin/ApiCatalogPage.tsx`

Layout deux panneaux, dans l'esprit du `FlowMatrixPage` existant (panneau latéral + zone principale, hauteur dynamique en flexbox, pas de hauteur fixe en pixels) :

- **Gauche** : arborescence Solution → Dossier → Requête. Badge de méthode coloré (GET vert, POST bleu, DELETE rouge), pastille de capability quand la requête en porte une. Recherche « contient » en tête.
- **Droite** : éditeur de la requête sélectionnée, en onglets (`components/ui/tabs.tsx` déjà présent) :
  - **Général** : nom, description, dossier, méthode, `pathTemplate` (avec aperçu de l'URL résolue), capability
  - **Params** : déclaration des paramètres d'entrée (clé, label, type, requis, défaut)
  - **Headers / Query**
  - **Body** : type + template, éditeur monospace
  - **Pagination**
  - **Extraction** : `rootPath` + mapping. Quand une capability est sélectionnée, afficher les champs du contrat comme lignes pré-remplies à mapper, avec indicateur visuel des champs obligatoires non couverts.

### 4.2 Panneau Runner

Sous l'éditeur, repliable :

- Sélecteur d'Environnement (`SearchableSelect` existant), limité aux environnements de la Solution parente
- Formulaire des `params` déclarés, généré dynamiquement (même approche que le formulaire de credentials existant)
- Bouton **Exécuter**
- Résultat en deux onglets : **Extrait** (sortie mappée, en tableau) et **Brut** (JSON), plus statut HTTP + durée

**Confirmation des requêtes mutantes** : `AlertDialog` (composant déjà présent) déclenché sur réponse 428, affichant méthode + URL résolue + nom et classification de l'environnement cible. Sur un environnement de classification `production`, exiger en plus la saisie du nom du tenant pour confirmer — même logique de friction que la case de consentement des suppressions en cascade.

### 4.3 Écran capabilities — `/admin/api-capabilities`

Table simple (cohérente avec les listes Solutions / Méthodes d'authentification) : clé, label, kind, nombre de requêtes qui l'implémentent. Les capabilities `builtin` sont éditables en label/description uniquement, non supprimables.

### 4.4 Intégrations transverses

- Entrées de sidebar sous Administration + fils d'Ariane
- `client/src/hooks/useApiCatalog.ts` (TanStack Query, aligné sur les hooks existants)
- Types dans `client/src/lib/types.ts`
- Journalisation des exécutions dans le `ConsoleProvider` existant — il était explicitement conçu pour ça
- Ajouter la recherche de requêtes API à la **recherche globale** du header
- Traductions FR + EN complètes

### Vérification du lot
Créer de bout en bout, dans l'UI, les deux requêtes de référence sur une Solution Sailpoint ISC : `GET /v3/sources` (capability `sources.list`, pagination `offset_limit`) et `GET /v3/sources/{sourceId}` (capability `sources.get`). Les exécuter contre un environnement réel.

---

## Lot 5 — Premiers consommateurs de capabilities

**C'est le lot qui valide l'architecture.** Si ces deux features nécessitent de connaître un id de requête, l'abstraction a échoué et il faut revenir en arrière.

### 5.1 Résolveur de capabilities

`server/src/services/apiCatalog/capabilityResolver.service.ts` :

```ts
resolveCapability(solutionId, capabilityKey): ApiRequest | null
runCapability(environnementId, capabilityKey, inputs): Promise<ExecutionResult>
```

Une Solution sans implémentation d'une capability donnée n'est jamais une erreur — c'est un état « non couvert » que les features doivent afficher explicitement.

### 5.2 Widget dashboard « Santé des sources »

Sur la Vue d'ensemble : pour chaque Environnement actif dont la Solution implémente `sources.list`, exécuter, agréger, afficher `n sources / m en erreur`. Les environnements non couverts sont listés à part, sans bruit d'erreur.

`POST /api/api-catalog/capabilities/sources.list/run-all?clientId=` — même forme que le healthcheck global existant.

### 5.3 Comparateur d'environnements

Nouvel écran `/clients/:clientId/compare` :

- Choix de deux Environnements de la **même Solution** (contrainte dure, sinon les sorties ne sont pas comparables)
- Choix d'une capability parmi celles implémentées par la Solution
- Exécution en parallèle, diff sur la sortie **extraite** (jamais sur le JSON brut) : présent des deux côtés / seulement à gauche / seulement à droite / différent
- Vue tableau à trois colonnes, filtrable sur « différences uniquement »

Le diff porte sur la sortie extraite précisément parce que le contrat de capability garantit une forme stable — c'est là que l'investissement du Lot 1 se rentabilise.

### 5.4 Migration du healthcheck

Faire de la sonde optionnelle de l'`AuthMethod` un cas particulier de requête portant la capability `health.probe`.

**Seul lot du plan qui touche des données existantes en base.** Procéder dans cet ordre, sans raccourci :

1. **Ne rien supprimer.** Le champ `health_check` de `AuthMethod.definition` reste en place et reste lu en repli. C'est une dépréciation, pas une suppression. Le retrait du champ fera l'objet d'un lot ultérieur, une fois la migration éprouvée.
2. **Migration idempotente au démarrage** (pas un script one-shot à lancer manuellement — l'app est distribuée en portable, personne ne lancera de commande) : pour chaque `AuthMethod` portant un `health_check`, créer sur **chacune** de ses Solutions une `ApiRequest` nommée `Health probe`, capability `health.probe`, à partir de `{ path, method, expected_status }`. Ne rien créer si une requête `health.probe` existe déjà sur la Solution. Relancer le démarrage deux fois de suite ne doit produire aucun doublon.
3. **Ordre de résolution du healthcheck** : requête `health.probe` de la Solution si elle existe → sinon `health_check` de l'`AuthMethod` → sinon statut `unverified`. Les quatre statuts existants (`ok` / `auth_failed` / `unreachable` / `unverified` / `error`) et la sanitisation des steps sont conservés à l'identique.
4. **Cas limites à traiter explicitement** : AuthMethod sans aucune Solution rattachée (ne rien créer), plusieurs Solutions partageant la même AuthMethod (une requête par Solution, elles divergeront ensuite indépendamment), `health_check` malformé en base (ignorer et journaliser, ne jamais faire échouer le démarrage de l'application sur une migration de confort).
5. **Vérification obligatoire** : sur une base existante contenant au moins un `health_check` configuré, le bouton « Vérifier tout » doit produire exactement le même résultat qu'avant migration. Si le comportement diverge, corriger avant de poursuivre.

---

## Lot 6 — Import / Export et documentation

### 6.1 Extension du package JSON

`server/src/services/exportImport/` : ajouter `ApiCapability`, `ApiRequestFolder`, `ApiRequest` au périmètre exportable.

- Cascade de dépendances : cocher une Solution inclut ses dossiers et requêtes, qui entraînent leurs capabilities
- Matching à l'import : capability par `cle`, requête par `solutionId + nom`
- Mêmes options de conflit qu'existantes (ignorer / remplacer / dupliquer)
- **Vérifier explicitement qu'aucune valeur de credential ne peut transiter** — les requêtes ne contiennent que des templates, mais ajouter un test de non-régression sur ce point

C'est ce qui rend possible un « prépackage Sailpoint ISC » = AuthMethod + Solution + bibliothèque de requêtes prête à l'emploi.

### 6.2 Mise à jour de la spec

Mettre à jour `spec-projet-gouvernance-identites.md` :

- Nouvelle section **« Catalogue d'appels API »** : modèle, capabilities, moteur d'exécution, pagination, extraction
- Nouvelles entrées au **journal des décisions d'architecture** :
  - Requête rattachée à la Solution et non à l'Environnement, et pourquoi
  - Capabilities contractuelles plutôt que référence directe par id
  - Contexte de résolution sans accès aux credentials (garde-fou de sécurité)
  - Pas de persistance des exécutions (cohérence avec le cache de tokens)
  - Séquences reportées en v2
- Compléter **« Points ouverts / non couverts »** : séquences et chaînage, pas de snapshots historisés donc pas de suivi de dérive dans le temps, plafond de pagination en dur

---

## Ordre de livraison recommandé

Lots 1 → 2 → 3 → 4 en séquence stricte. Le lot 5 valide l'architecture et peut révéler un besoin de retour arrière sur les lots 1–3 : ne pas enchaîner sur le lot 6 avant que 5.2 et 5.3 fonctionnent réellement.

Point de contrôle à la fin du lot 5 : **une nouvelle feature a-t-elle pu être écrite sans référencer un seul id de requête ?** Si non, l'abstraction de capability est à revoir avant d'aller plus loin.
