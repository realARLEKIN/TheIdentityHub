# Plan d'implémentation — Import d'une collection Postman dans le catalogue d'API

> **État (2026-10-06) : lots A à E livrés.** Décisions D1 à D7 prises selon leur recommandation
> (voir le journal des décisions de la spec). Lot E : étape facultative après l'import, contrat
> proposé depuis les exemples de réponse (détection dans le navigateur, sans appel au tenant).
> Vérifié sur les collections Saviynt Delhi GA (296 requêtes) et SailPoint ISC (938 requêtes), qui
> ont ajouté : éléments désactivés = filtres facultatifs, pagination offset/limit pré-remplie,
> `Content-Type` spécifique conservé — cf. section Import Postman de la spec.

> Document d'instructions destiné à Claude Code. À exécuter **lot par lot, dans l'ordre**.
> Chaque lot est livrable et vérifiable seul. Ne pas démarrer un lot tant que le précédent n'est pas
> validé en navigateur. Les **décisions de la section 7** sont à trancher avec l'utilisateur AVANT
> le lot qu'elles concernent — chacune porte une recommandation, pas une réponse.

---

## 0. Objectif et principes non négociables

**Objectif.** Permettre à un utilisateur qui travaille aujourd'hui dans Postman de **basculer sur
Identity Hub sans ressaisir ses appels** : il dépose sa collection, choisit les dossiers et requêtes
à reprendre, et les retrouve dans le catalogue d'API de la Solution, rangés comme dans Postman.

**Prérequis.** Une collection Postman est un **arbre** de dossiers et sous-dossiers ; le catalogue
d'API ne connaît aujourd'hui qu'**un seul niveau** de dossiers. Le lot A ajoute les sous-dossiers
(avec leur glisser-déposer). Il a de la valeur seul, indépendamment de l'import.

Lire `spec-projet-gouvernance-identites.md` (sections Catalogue d'appels API et Import / Export)
avant toute chose. Les principes suivants ne se réinterprètent pas :

1. **Le garde-fou de sécurité des gabarits s'applique tel quel.** Chaque requête importée passe par
   le MÊME chemin de validation qu'une requête saisie à la main (`requestDefinitionSchema` +
   `assertTemplatesAreSafe`, `server/src/services/apiCatalog/validation.ts`). Aucun chemin de
   création parallèle, aucune exception « parce que ça vient de Postman ».
2. **Aucun secret n'est importé.** Une collection Postman transporte couramment des jetons : en-têtes
   `Authorization`, blocs `auth`, valeurs de variables. Dans Identity Hub, l'authentification est
   portée par la **méthode d'authentification de la Solution** et injectée par le moteur ; rien de
   tout cela n'a à entrer dans le catalogue. Ces éléments sont **écartés et signalés**, jamais
   convertis.
3. **Le fichier est lu dans le navigateur** (même principe que les opérations en masse) : il n'est
   jamais téléversé. Seules les définitions **déjà converties et sélectionnées** partent au serveur,
   qui les **revalide intégralement** — il ne fait jamais confiance au client.
4. **Fidélité avant complétude.** Ce qui ne se convertit pas exactement est **montré comme tel**
   (requête « partielle » avec ses motifs, ou « non importable »), jamais transformé en silence.
   Une requête importée qui ne fait pas ce que faisait l'original est pire qu'une requête absente.
5. Toute chaîne d'interface existe dans `client/src/i18n/locales/fr.json` **et** `en.json`.
6. **Vérifier les types avec `npx tsc -b`** côté client (jamais `tsc --noEmit`, qui ne contrôle rien
   sur ce projet — tsconfig de solution, `files: []`).

---

## 1. État des lieux (constaté dans le code le 2026-10-07)

Ces faits contraignent directement la conception — les relire avant chaque lot.

| Sujet | Constat | Conséquence |
|---|---|---|
| Dossiers | `ApiRequestFolder` : `solutionId`, `nom`, `ordre`. **Un seul niveau**, `@@unique([solutionId, nom])`. | Lot A : `parentId`, et l'unicité devient **par dossier parent**. |
| Noms de requêtes | `ApiRequest` : `@@unique([solutionId, nom])`. | Une collection Postman a très souvent le même nom de requête dans deux dossiers (`Get user` sous `v1` et `v2`). → Décision **D2**. |
| Suppression d'un dossier | `folderId` en `onDelete: SetNull` : ses requêtes remontent à la racine. | Avec des sous-dossiers, le comportement doit être redéfini. → Décision **D3**. |
| Syntaxe des gabarits | `{cle}`, accolade simple. Clé de paramètre : `^[a-zA-Z0-9_]+$` (`requestParamSchema`). Contexte `{env.tenant}`, `{env.classification}`, `{env.clientNom}`, `{env.solutionNom}`. | `{{var}}` de Postman doit être **converti** en `{var}`. Une variable `{{api.version}}` ou `{{user-id}}` doit voir sa clé **assainie**. |
| `{{…}}` déjà réservé | `{{base64(a:b)}}` est une syntaxe des **méthodes d'authentification** (`services/template.ts`). Et la regex `\{([a-zA-Z0-9_]+)\}` reconnaîtrait `{var}` À L'INTÉRIEUR de `{{var}}`, laissant une accolade de chaque côté. | La conversion `{{var}}` → `{var}` n'est **pas optionnelle** : un `{{var}}` laissé tel quel produirait une URL corrompue sans erreur. |
| Base d'URL | Elle vient de la **Solution** (`formatUrlApi`, résolue avec le tenant de l'environnement). `pathTemplate` est **relatif**. | L'importeur doit **retirer le préfixe** des URL Postman (`{{baseUrl}}`, `https://acme.api…`). |
| Méthodes | `API_METHODS = GET, HEAD, POST, PUT, PATCH, DELETE`. | `OPTIONS` et autres → « non importable ». |
| Corps | `BODY_TYPES = none, json, form_urlencoded`. Le moteur pose **lui-même** le `Content-Type` pour `json` et `form_urlencoded` (`executor.service.ts`). | `raw` texte/XML, `formdata`, `file`, `graphql` → « partiel ». En-tête `Content-Type` Postman **écarté** quand le moteur le pose. |
| Corps `form_urlencoded` | Canonisé côté serveur (`formUrlEncoded.ts`), édité en paires ; module client jumeau `client/src/lib/formUrlEncoded.ts`. | **Réutiliser** ce module pour convertir un corps `urlencoded` Postman — ne pas réécrire un format. |
| Glisser-déposer | Brique `client/src/components/Sortable.tsx` (`SortableRow`, `SortableZone`, `applyDropToGroups`) : un groupe = un conteneur. Les requêtes changent déjà de dossier ; les dossiers se réordonnent **à plat** (`reorderFoldersSchema` : `{id}` seul). | Lot A : un dossier est à la fois une **ligne** de son parent et une **zone** de dépôt pour ses enfants. |
| Package | Format **v13**. Dossiers et requêtes appariés à l'import par **(solution, nom)** (`apiCatalog.ie.ts`). | Lot A : apparier les dossiers par **chemin complet**, monter en **v14**. |

---

## 2. Lot A — Prérequis : dossiers et sous-dossiers dans le catalogue

### A.1 Modèle et migration

```prisma
model ApiRequestFolder {
  id         String             @id @default(cuid())
  solutionId String             @map("solution_id")
  solution   Solution           @relation(fields: [solutionId], references: [id], onDelete: Cascade)
  parentId   String?            @map("parent_id")
  parent     ApiRequestFolder?  @relation("FolderParent", fields: [parentId], references: [id], onDelete: SetNull)
  enfants    ApiRequestFolder[] @relation("FolderParent")
  nom        String
  ordre      Int                @default(0)
  // …
  @@unique([solutionId, parentId, nom])
  @@index([parentId])
}
```

**Piège SQLite à traiter dans la migration, pas à découvrir après :** dans un index unique, SQLite
considère deux `NULL` comme **distincts**. `@@unique([solutionId, parentId, nom])` laisserait donc
passer deux dossiers RACINE de même nom. La migration (`migration.sql`, rejouée instruction par
instruction par `server/src/lib/migrate.ts`) crée en plus un **index unique partiel** :

```sql
ALTER TABLE "api_request_folders" ADD COLUMN "parent_id" TEXT REFERENCES "api_request_folders" ("id") ON DELETE SET NULL;
DROP INDEX "api_request_folders_solution_id_nom_key";
CREATE UNIQUE INDEX "api_request_folders_solution_id_parent_id_nom_key" ON "api_request_folders"("solution_id", "parent_id", "nom");
CREATE UNIQUE INDEX "api_request_folders_racine_nom_key" ON "api_request_folders"("solution_id", "nom") WHERE "parent_id" IS NULL;
CREATE INDEX "api_request_folders_parent_id_idx" ON "api_request_folders"("parent_id");
```

Vérifier le nom réel de l'ancien index dans la migration qui l'a créé avant de l'écrire. L'index
partiel n'est pas exprimable dans `schema.prisma` : le documenter en commentaire au-dessus du modèle.
Les dossiers existants deviennent tous des racines (`parent_id` NULL) — aucune donnée à reprendre.
**Tester la migration sur une copie de la base réelle de l'utilisateur** (comme pour les matrices
de flux) avant de la livrer.

### A.2 Règles côté serveur (`server/src/routes/apiCatalog.route.ts`)

- **Création** `POST /folders` : `{ solutionId, nom, parentId? }`. Le parent doit exister et
  appartenir à la **même** Solution.
- **Modification** `PATCH /folders/:id` : `{ nom?, parentId? }`.
- **Garde-fou anti-boucle**, même principe que les zones imbriquées des matrices de flux
  (`refuserCycle` dans `zones.route.ts`) : refuser qu'un dossier devienne son propre parent ou celui
  d'un de ses descendants, par une remontée **bornée** de la chaîne des parents.
- **Suppression** : voir **D3**. Quelle que soit l'option, la faire **dans une transaction**, et le
  dire dans la boîte de confirmation (« 2 sous-dossiers et 7 requêtes remonteront dans *v1* »).
- **Réordonnancement** `POST /folders/reorder` : `items: { id, parentId }[]` — un dépôt peut
  déplacer ET réordonner dans le même geste, exactement comme `reorderRequestsSchema` le fait déjà
  avec `folderId`. Rendre `parentId` **obligatoire** dans ce schéma (le client est mis à jour dans le
  même lot) : un défaut à `null` renverrait silencieusement à la racine tout dossier oublié.
- Un message d'erreur de doublon **lisible** (« un dossier *Users* existe déjà dans *v2* ») plutôt
  que l'erreur brute de contrainte unique.

### A.3 Écran (`client/src/pages/admin/api-catalog/CatalogTree.tsx`)

- Rendu **récursif**, indentation par niveau, dossiers **dépliables** (l'état déplié par Solution
  peut aller en `localStorage` : c'est une préférence d'interface, pas une donnée).
- Action **« Nouveau sous-dossier »** dans le menu d'un dossier, à côté de Renommer / Supprimer.
- **Glisser-déposer** avec la brique `Sortable` existante — ne pas en écrire une seconde :
  - un dossier est une `SortableRow` dans le groupe de son parent (réordonnancement entre frères),
    ET une `SortableZone` pour ses enfants (déposer DANS le dossier) ;
  - déposer à la racine reste possible (zone de racine) ;
  - **refuser visuellement** le dépôt d'un dossier sur lui-même ou sur l'un de ses descendants —
    l'écran ne doit jamais proposer un geste que le serveur refuserait ;
  - les requêtes gardent leur comportement actuel, désormais vers n'importe quel niveau.
- Un dossier replié qui reçoit un dépôt s'ouvre (sinon l'élément « disparaît » à l'œil).
- Compteur de requêtes sur un dossier : **récursif** (ce qu'il contient au total), en le disant.

### A.4 Package v14

- Export : chaque dossier porte `parentRef` (ref locale au fichier, `null` à la racine).
- Import : apparier un dossier par son **chemin complet** dans la Solution (`v1 / Users`), et non
  plus par son seul nom — deux dossiers `Users` sous `v1` et `v2` ne sont pas le même dossier.
  Créer les niveaux manquants.
- Les packages **v1 à v13** restent importables : leurs dossiers n'ont pas de parent, ils sont lus
  comme des racines — c'est exactement leur sens d'origine.
- Montée de version **obligatoire** : un exe antérieur importerait un package v14 en **aplatissant**
  l'arbre sans le dire. Ajouter 14 à `SUPPORTED_PACKAGE_VERSIONS`.

### A.5 Vérification du lot A

- Tests de bout en bout (script `tsx` sur base temporaire, sur le modèle de `e2e-zones.mts`) :
  création sur 3 niveaux ; boucle directe et indirecte refusées ; deux sous-dossiers de même nom
  sous des parents différents **acceptés** ; deux **racines** de même nom **refusées** (le piège
  `NULL`) ; suppression conforme à D3 ; aller-retour package v14 qui préserve l'arbre ; import d'un
  package v13 → tout à la racine.
- En navigateur : glisser un dossier dans un autre, le ressortir à la racine, tenter de le déposer
  dans son propre enfant (refusé), déplacer une requête au 3ᵉ niveau.
- Spec, guide d'aide (FR + EN) et mémoire mis à jour.

---

## 3. Lot B — Lecture d'une collection Postman (module pur, côté client)

Module pur, sans dépendance, dans `client/src/lib/apiCatalog/postman.ts`. Il ne fait **aucun appel
réseau** et ne touche à aucun état React : il prend le JSON, rend un arbre converti. C'est lui qui
porte toute la logique — il se teste seul, avant tout écran.

### B.1 Fichiers acceptés

- **Collection Postman v2.0 et v2.1** (`info.schema` contient `collection/v2.0.0` ou `v2.1.0`).
- **Refusés avec un message qui dit quoi faire** :
  - collection **v1** (racine avec `requests` / `folders`, sans `item`) → « Format Postman v1 :
    réexportez la collection depuis Postman au format v2.1 » ;
  - **fichier d'environnement** ou de globales (racine avec `values`, sans `item`) → « Ce fichier est
    un environnement Postman, pas une collection » ;
  - JSON invalide → l'erreur, avec la position quand le moteur la donne ;
  - collection sans aucune requête.
- Retirer un BOM UTF-8 éventuel. Plafond de taille (proposer **10 Mo**) contrôlé avant lecture.

### B.2 Arbre

- Un `item` qui contient `item` est un **dossier** (récursif, profondeur quelconque) ; un `item` qui
  contient `request` est une **requête**. **L'ordre de la collection est préservé.**
- Nom : `item.name`. Description : `request.description` (chaîne **ou** objet `{ content, type }`)
  → `ApiRequest.description`. La description d'un **dossier** : voir **D6**.

### B.3 URL → chemin, paramètres de requête, paramètres déclarés

- `request.url` est une **chaîne** ou un **objet** `{ raw, host[], path[], query[], variable[] }`.
  Partir de `url.raw` quand il existe ; sinon reconstruire depuis `host` / `path` / `query`.
- **Préfixe de base à retirer** : le chemin d'une requête du catalogue est relatif à la base de la
  Solution. Détecter le préfixe le plus fréquent de la collection — une **première variable**
  (`{{baseUrl}}`, `{{url}}`) ou un **schéma + hôte** (`https://acme.api.identitynow.com`) — et le
  proposer dans la modale, **modifiable** (champ « Préfixe retiré des URL »). Le comparer à
  `formatUrlApi` de la Solution pour signaler une incohérence manifeste (autre domaine).
  Une requête dont l'URL ne commence pas par le préfixe retenu → « partielle » (« URL hors de la
  base de la Solution »).
- **Variables `{{var}}`** — dans le chemin, les valeurs de paramètres de requête, les en-têtes et le
  corps — → `{cle}`, et un **paramètre déclaré** par variable distincte : `{ cle, label: <nom
  Postman d'origine>, type: "string", required: true }`.
- **Assainissement des clés** : remplacer tout caractère hors `[a-zA-Z0-9_]` par `_`
  (`{{user-id}}` → `user_id`, `{{api.version}}` → `api_version`) ; dédoublonner en cas de collision
  (`user_id`, `user_id_2`). Le libellé garde le nom Postman : c'est lui que l'utilisateur reconnaît.
- **Variables de chemin Postman** `:userId` (`/users/:userId`, décrites dans `url.variable[]`) →
  `{userId}` + paramètre déclaré, en reprenant la **description** de la variable comme libellé quand
  elle existe.
- **Variables dynamiques Postman** (`{{$guid}}`, `{{$timestamp}}`, `{{$randomInt}}`…) : aucun
  équivalent dans Identity Hub. Les convertir en paramètre à fournir (`guid`, `timestamp`) et
  marquer la requête **partielle** (« variable générée par Postman : à fournir à l'exécution »).
- Paramètres de requête **désactivés** (`disabled: true`) : Postman ne les envoie pas → **non
  repris**, et compté dans le compte rendu.
- **Valeurs des variables** de collection : voir **D4**.

### B.4 En-têtes

- Repris : les en-têtes actifs, valeur convertie (`{{var}}` → `{cle}`).
- **Écartés et signalés** :
  - en-têtes d'authentification : `Authorization`, `Proxy-Authorization`, `Cookie`, et tout nom
    correspondant à `api[-_]?key`, `x-api-key`, `token`, `secret` (insensible à la casse) — le
    moteur injecte l'authentification de la Solution ;
  - `Content-Type` quand le corps est `json` ou `form_urlencoded` — le moteur le pose déjà ;
  - en-têtes désactivés (`disabled: true`).

### B.5 Corps

| Postman `body.mode` | Identity Hub | Statut |
|---|---|---|
| (aucun) | `none` | importable |
| `raw` + langage `json` | `json`, gabarit converti | importable |
| `urlencoded` (paires) | `form_urlencoded`, via `client/src/lib/formUrlEncoded.ts` | importable |
| `raw` texte, XML, HTML, JavaScript | aucun type équivalent | **partiel** : importée sans corps |
| `formdata`, `file`, `binary`, `graphql` | aucun type équivalent | **partiel** : importée sans corps |

Un gabarit JSON comme `{"id": {{userId}}}` (variable hors guillemets, pour un nombre) n'est pas du
JSON valide **avant** substitution — c'est normal, le corps est un gabarit. Vérifier que l'éditeur
du catalogue l'accepte tel quel ; s'il le refuse, c'est l'éditeur à assouplir, pas l'import à
contourner.

### B.6 Méthode

- Méthode hors `API_METHODS` (`OPTIONS`, `TRACE`, méthode personnalisée) → **non importable**, avec
  le motif.

### B.7 Ce qui n'est PAS importé — et le compte rendu doit le dire

- **Authentification** (`auth` de collection, de dossier ou de requête) : remplacée par la méthode
  d'authentification de la Solution. Afficher une seule mention en tête du compte rendu.
- **Scripts** (`event` : pre-request, test) : nombre de requêtes concernées.
- **Exemples de réponses** enregistrés (`response[]`) — voir lot E.
- **Valeurs** des variables de collection et environnements Postman (D4).
- `protocolProfileBehavior` et réglages de requête.

### B.8 Sortie du module

```ts
type PostmanImportNode =
  | { kind: "folder"; key: string; nom: string; description?: string; enfants: PostmanImportNode[] }
  | {
      kind: "request";
      key: string;
      nom: string;
      status: "importable" | "partial" | "unsupported";
      reasons: I18nMessage[];               // vides si "importable"
      definition?: ApiRequestDefinitionDraft; // absente si "unsupported"
    };

parsePostmanCollection(json: unknown, options: { basePrefix: string | null }):
  | { ok: true; collectionNom: string; tree: PostmanImportNode[]; detectedPrefixes: string[]; notices: I18nMessage[] }
  | { ok: false; error: I18nMessage };
```

`key` est stable (chemin dans la collection) : c'est lui qui porte la sélection dans la modale.

### B.9 Vérification du lot B

Script `tsx` sur la **fixture de la section 10**, plus des cas dédiés. Au minimum :

- arbre sur 3 niveaux, ordre préservé ;
- `{{var}}` dans les 4 emplacements (chemin, requête, en-tête, corps) → `{cle}` + paramètre
  déclaré, **un seul** paramètre par variable même utilisée deux fois ;
- assainissement `{{user-id}}` / `{{api.version}}` et collision de clés ;
- `:userId` + description de `url.variable` ;
- `{{$guid}}` → partielle ;
- en-tête `Authorization` écarté ; `Content-Type` écarté pour un corps JSON, **conservé** sans corps ;
- paramètre de requête et en-tête désactivés non repris ;
- corps XML → partielle sans corps ; `formdata` → partielle ; `urlencoded` → `form_urlencoded` ;
- `OPTIONS` → non importable ;
- v1 refusée ; fichier d'environnement refusé ; JSON invalide ; BOM ; collection vide ;
- description en chaîne ET en objet ; noms avec accents et caractères spéciaux ;
- **toute définition produite passe `assertTemplatesAreSafe`** — le module ne doit jamais produire
  un gabarit qui référence une clé non déclarée.

---

## 4. Lot C — Bouton et modale d'import

### C.1 Point d'entrée

- Dans le **catalogue d'API**, un bouton **« Importer une collection Postman »** / **« Import a
  Postman collection »**, **visible uniquement quand une Solution est sélectionnée** (l'import
  s'adresse toujours à UNE Solution).

### C.2 Dépôt du fichier

- Zone de dépôt classique : **glisser-déposer** OU **clic pour parcourir** le poste.
- **Seuls les `.json`** : `accept=".json,application/json"` côté sélecteur, ET contrôle de
  l'extension au dépôt (un glisser-déposer ignore `accept`). Un autre fichier → message clair, la
  zone reste prête.
- État visuel au survol pendant le glisser ; zone **atteignable au clavier** (c'est un bouton) ;
  un seul fichier à la fois.
- Lecture et conversion **dans le navigateur** (module du lot B).

### C.3 Sélection

- **Résumé** en tête : « 12 dossiers · 84 requêtes · 6 partielles · 1 non importable », et la
  mention unique sur l'authentification non reprise (B.7).
- Champ **« Préfixe retiré des URL »** prérempli (B.3), modifiable ; le modifier reconvertit
  l'arbre en direct.
- **Arbre à cases à cocher à trois états** : cocher un dossier coche tout son contenu ; un dossier
  partiellement sélectionné est **indéterminé**. Par défaut, tout ce qui est importable est coché.
- Une requête **partielle** porte un badge, ses motifs en info-bulle ; une requête **non
  importable** est inactive avec son motif (visible, pas masquée : l'utilisateur doit savoir
  qu'elle existe et pourquoi elle ne vient pas).
- **Destination** : la racine du catalogue de la Solution, ou un dossier existant. Option
  **« Regrouper sous un dossier *<nom de la collection>* »** — voir **D5**.
- **Conflits annoncés avant d'importer**, pas découverts après : un nom de requête déjà pris
  (selon **D2**) affiche le nom qu'elle recevra ; un dossier de même chemin existant est
  **réutilisé** (fusion) et marqué comme tel.
- Pied : **« Importer N requêtes »**, inactif à 0.
- Une collection de plusieurs centaines de requêtes doit rester fluide : mesurer sur une
  collection réelle (proposer 500 requêtes) avant de décider s'il faut virtualiser la liste.

---

## 5. Lot D — Création côté serveur

- `POST /api/api-catalog/import/postman` :

  ```ts
  {
    solutionId: string;
    destinationFolderId: string | null;
    folders: { tempId: string; parentTempId: string | null; nom: string }[];
    requests: { folderTempId: string | null; definition: ApiRequestDefinition }[];
  }
  ```

  Le serveur reçoit les définitions **déjà converties** — il ne lit jamais le format Postman. La
  conversion vit à un seul endroit (le module du lot B), et le serveur garde le seul rôle qu'on ne
  peut pas déléguer au client : **valider**.
- **Chaque** définition repasse par `requestDefinitionSchema` + `assertTemplatesAreSafe` (principe 1).
  Une seule invalide → **rien** n'est créé, et la réponse nomme la requête fautive.
- **Tout ou rien**, dans une transaction : un import à moitié fait laisserait un catalogue dans un
  état que personne n'a choisi.
- Les conflits de noms sont **résolus côté serveur** selon D2 (l'aperçu du lot C n'est qu'une
  annonce : entre l'aperçu et l'import, le catalogue a pu changer).
- Réponse : nombre de dossiers et de requêtes créés, dossiers réutilisés, renommages effectués.
- Côté écran : toast de réussite, ligne dans la **console d'activité**, catalogue rafraîchi et
  dossier d'arrivée **déplié et sélectionné**.
- Vérification : test de bout en bout sur la fixture (aller jusqu'à **exécuter** une requête
  importée contre un faux tenant, et constater que l'URL, les paramètres et le corps sont ceux de
  la collection) ; une définition piégée (`{client_secret}` non déclaré) envoyée directement à la
  route → 400 et **rien** de créé.

---

## 6. Lot E (ultérieur) — Rattachement aux capabilities

Hors du premier périmètre — voir **D1**. À noter pour la suite :

- après import, proposer de rattacher chaque requête à une **capability** (création en ligne
  existante, `project_capability_inline_creation`) ;
- les **exemples de réponses** enregistrés dans Postman pourraient **préremplir le contrat** d'une
  capability par la détection de champs (`detect-fields`) **sans appeler le tenant** — à évaluer.

---

## 7. Décisions à trancher avec l'utilisateur

| # | Question | Options | Recommandation |
|---|---|---|---|
| **D1** | « Importer des API capabilities » : que crée l'import ? | (a) des **requêtes** du catalogue, rangées comme dans Postman ; (b) des requêtes **et** des capabilities. | **(a)**. Une collection Postman contient des appels, pas des contrats : en déduire des capabilities serait inventer leur contrat. Le rattachement vient au lot E. |
| **D2** | Deux requêtes de même nom dans deux dossiers (`Get user` sous `v1` et `v2`) — le nom est unique **par Solution**. | (a) garder l'unicité, **renommer** à l'import en qualifiant par le dossier : `Get user (v2)` ; (b) relâcher l'unicité au niveau du dossier. | **(a)**. Le nom d'une requête apparaît seul dans de nombreux sélecteurs (séquences, opérations en masse, capabilities, recherche globale) : deux `Get user` y seraient indiscernables. Le renommage est annoncé avant l'import. |
| **D3** | Supprimer un dossier qui contient des sous-dossiers. | (a) son contenu **remonte d'un niveau**, dans le parent du dossier supprimé ; (b) tout remonte à la racine ; (c) suppression en cascade. | **(a)**. On retire un niveau de rangement, rien d'autre ; c'est ce que fait déjà la suppression aujourd'hui, à un niveau. (c) détruirait des requêtes par un geste de rangement. |
| **D4** | Reprendre les **valeurs** des variables Postman comme valeurs par défaut des paramètres ? | (a) jamais ; (b) seulement celles qui ne ressemblent pas à un secret. | **(a)**. Une valeur de variable est souvent un jeton ; aucune heuristique ne garantit de les reconnaître toutes. Le paramètre est créé, sa valeur se saisit à l'exécution. |
| **D5** | Ranger l'import sous un dossier portant le nom de la collection ? | Oui par défaut / non. | **Oui par défaut**, décochable : un import se repère, se déplace ou se supprime d'un bloc, et ne se mélange pas à l'existant. |
| **D6** | Description d'un dossier Postman. | (a) ignorée et signalée ; (b) ajouter une colonne `description` aux dossiers. | **(a)** pour la v1 : rien dans l'écran n'affiche aujourd'hui une description de dossier. |
| **D7** | Profondeur maximale de l'arbre de dossiers. | Aucune limite ; ou un plafond. | **Aucune limite fonctionnelle**, mais toutes les remontées d'arbre sont **bornées** (même garde-fou que les zones imbriquées). |

---

## 8. Hors périmètre (à documenter comme tel)

- Import des **environnements** Postman (fichiers de variables), et donc de leurs valeurs.
- Import de l'**authentification** Postman sous forme de méthode d'authentification.
- **Scripts** pre-request et de test (pas d'équivalent ; ils ne sont pas exécutés).
- Collections **v1** (réexport en v2.1 demandé), **OpenAPI / Swagger**, **Insomnia**, **HAR**.
- Export **vers** Postman, et synchronisation continue avec une collection.
- Corps `formdata`, fichier, binaire, GraphQL.

---

## 9. Critères d'acceptation

1. Un catalogue peut contenir des dossiers sur plusieurs niveaux, réorganisés au glisser-déposer
   (requêtes comme dossiers), sans jamais pouvoir créer de boucle.
2. Le bouton « Importer une collection Postman » n'apparaît qu'avec une Solution sélectionnée.
3. Seul un `.json` est accepté, par glisser-déposer comme par clic.
4. L'arbre de la collection s'affiche avec dossiers, sous-dossiers, noms et descriptions ; chaque
   dossier et chaque requête se sélectionne.
5. Une requête importée conserve sa **méthode**, son **chemin** (relatif à la base de la Solution),
   ses **paramètres de requête**, ses **en-têtes** non sensibles, son **corps** JSON ou
   `urlencoded`, et chaque `{{variable}}` devient un paramètre déclaré `{cle}` qu'on renseigne à
   l'exécution.
6. Aucun jeton, mot de passe ni en-tête d'authentification de la collection ne se retrouve dans le
   catalogue.
7. Tout ce qui n'a pas pu être repris est **dit**, requête par requête.
8. Une requête importée, exécutée sur un environnement, envoie le même appel que dans Postman.
9. Un package v14 préserve l'arbre de dossiers ; un package v13 s'importe toujours.

---

## 10. Fixture de référence

À enregistrer telle quelle pour les tests du lot B (elle couvre l'essentiel des cas de B.9).

```json
{
  "info": {
    "name": "SailPoint ISC — démo",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "auth": { "type": "bearer", "bearer": [{ "key": "token", "value": "{{accessToken}}", "type": "string" }] },
  "variable": [
    { "key": "baseUrl", "value": "https://acme.api.identitynow.com" },
    { "key": "accessToken", "value": "eyJhbGciOi...secret" }
  ],
  "item": [
    {
      "name": "v3",
      "description": "API v3",
      "item": [
        {
          "name": "Accounts",
          "item": [
            {
              "name": "List accounts",
              "request": {
                "method": "GET",
                "description": "Liste paginée des comptes.",
                "header": [
                  { "key": "Authorization", "value": "Bearer {{accessToken}}" },
                  { "key": "X-Trace", "value": "{{trace-id}}", "disabled": true }
                ],
                "url": {
                  "raw": "{{baseUrl}}/v3/accounts?limit={{pageSize}}&filters={{api.filter}}&debug=true",
                  "host": ["{{baseUrl}}"],
                  "path": ["v3", "accounts"],
                  "query": [
                    { "key": "limit", "value": "{{pageSize}}" },
                    { "key": "filters", "value": "{{api.filter}}" },
                    { "key": "debug", "value": "true", "disabled": true }
                  ]
                }
              }
            },
            {
              "name": "Get user",
              "request": {
                "method": "GET",
                "description": { "content": "Un compte par son identifiant.", "type": "text/plain" },
                "url": {
                  "raw": "{{baseUrl}}/v3/accounts/:accountId",
                  "host": ["{{baseUrl}}"],
                  "path": ["v3", "accounts", ":accountId"],
                  "variable": [{ "key": "accountId", "value": "2c91808…", "description": "Identifiant du compte" }]
                }
              }
            }
          ]
        },
        {
          "name": "Workflows",
          "item": [
            {
              "name": "Create workflow",
              "request": {
                "method": "POST",
                "header": [{ "key": "Content-Type", "value": "application/json" }],
                "body": {
                  "mode": "raw",
                  "raw": "{\n  \"name\": \"{{workflowName}}\",\n  \"owner\": { \"id\": \"{{ownerId}}\" },\n  \"requestId\": \"{{$guid}}\"\n}",
                  "options": { "raw": { "language": "json" } }
                },
                "url": "{{baseUrl}}/v3/workflows"
              }
            }
          ]
        }
      ]
    },
    {
      "name": "v2",
      "item": [
        {
          "name": "Get user",
          "request": { "method": "GET", "url": "{{baseUrl}}/v2/identities/{{user-id}}" }
        },
        {
          "name": "Token (form)",
          "request": {
            "method": "POST",
            "body": {
              "mode": "urlencoded",
              "urlencoded": [
                { "key": "grant_type", "value": "client_credentials" },
                { "key": "scope", "value": "{{scope}}" }
              ]
            },
            "url": "{{baseUrl}}/oauth/token"
          }
        },
        {
          "name": "Import (XML)",
          "request": {
            "method": "PUT",
            "body": { "mode": "raw", "raw": "<root><id>{{id}}</id></root>", "options": { "raw": { "language": "xml" } } },
            "url": "{{baseUrl}}/v2/import"
          }
        },
        {
          "name": "Preflight",
          "request": { "method": "OPTIONS", "url": "{{baseUrl}}/v2/identities" }
        }
      ]
    }
  ]
}
```

**Résultat attendu** (préfixe retenu : `{{baseUrl}}`) :

| Requête | Statut | Points vérifiés |
|---|---|---|
| `v3 / Accounts / List accounts` | importable | chemin `/v3/accounts` ; requête `limit={pageSize}`, `filters={api_filter}` ; `debug` **non** repris (désactivé) ; `Authorization` **écarté** ; `X-Trace` **non** repris (désactivé) ; paramètres `pageSize`, `api_filter` (libellé `api.filter`). |
| `v3 / Accounts / Get user` | importable | chemin `/v3/accounts/{accountId}` ; paramètre `accountId`, libellé « Identifiant du compte » ; description depuis l'objet `{content}`. |
| `v3 / Workflows / Create workflow` | **partielle** | corps `json` converti ; `Content-Type` écarté (le moteur le pose) ; `{{$guid}}` → paramètre `guid` + motif « variable générée par Postman ». |
| `v2 / Get user` | importable | **renommée** `Get user (v2)` selon D2 ; chemin `/v2/identities/{user_id}`. |
| `v2 / Token (form)` | importable | corps `form_urlencoded` ; paramètre `scope`. |
| `v2 / Import (XML)` | **partielle** | importée **sans corps**, motif « corps XML non pris en charge ». |
| `v2 / Preflight` | **non importable** | méthode `OPTIONS`. |

En tête du compte rendu : « L'authentification de la collection (Bearer) n'est pas reprise : les
requêtes utiliseront la méthode d'authentification de la Solution. » La valeur de `accessToken`
n'apparaît **nulle part** dans le catalogue après import.
