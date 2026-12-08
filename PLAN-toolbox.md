# Plan d'implémentation — Menu "Toolbox" (manipulation de données et de fichiers)

> Document d'instructions destiné à Claude Code. À exécuter lot par lot, dans l'ordre.
> Chaque lot est livrable et vérifiable indépendamment.

---

## 0. Contexte et principes non négociables

Lire `spec-projet-gouvernance-identites.md` avant toute chose pour les conventions générales du projet (stack, i18n, style shadcn/ui, layout flexbox). La Toolbox est un **domaine fonctionnel indépendant** : aucune de ses données n'est liée aux Clients / Solutions / Environnements / Credentials existants.

1. **Traitement 100% côté client (navigateur), aucun nouvel endpoint backend.** Les fichiers/textes manipulés dans la Toolbox (JSON, XML, CSV) ne transitent jamais par le serveur Express. C'est cohérent avec la philosophie « outil local mono-utilisateur » déjà actée dans la spec (ex. recherche côté client), et ça évite tout aller-retour réseau pour des données qui peuvent être des extraits sensibles de bases IAM. **C'est une décision d'architecture significative — à confirmer explicitement avant le lot A si ce n'est pas déjà fait.**
2. **Aucune persistance.** Rien de la Toolbox n'est écrit en base SQLite ni sur disque serveur. Tout vit en mémoire navigateur pour la session en cours (onglet ouvert). Fermer l'onglet perd le travail en cours — comportement assumé, à mentionner dans l'UI si pertinent.
3. **Entrée uniforme** : chaque outil accepte soit le collage direct de texte, soit l'upload d'un fichier, via un composant commun.
4. **Sortie uniforme** : chaque résultat est copiable (presse-papiers) et téléchargeable (fichier), via un composant commun.
5. **Aucun blocage de l'UI** sur les traitements coûteux (parsing XML volumineux, comparaisons Levenshtein) : passage par Web Worker avec retour de progression.
6. Toute chaîne d'UI ajoutée doit exister dans `client/src/i18n/locales/fr.json` **et** `en.json`. Jamais de texte en dur.
7. Minimiser les nouvelles dépendances (le bundle client est déjà signalé comme non code-splitté dans la spec) : une dépendance par besoin réel, jamais par confort. Le calcul de Levenshtein s'implémente directement (algorithme simple, ~20 lignes), pas de package pour ça.

### Nouvelles dépendances client à ajouter

| Package | Usage | Pourquoi celui-là |
|---|---|---|
| `fast-xml-parser` | Parse ET reconstruction XML (formatter + convertisseur CSV) | Léger, une seule lib pour les deux usages, gère attributs/commentaires |
| `jsonpath-plus` | Testeur de chemin JSONPath standard | Implémentation JSONPath complète et maintenue (filtres, wildcards) |
| `papaparse` (+ `@types/papaparse` en dev) | Parsing et génération CSV | Détection de délimiteur, robustesse sur CSV réels, streaming |

Aucune dépendance pour Levenshtein — implémentation interne testée unitairement (cf. Lot E).

### Point d'architecture à trancher explicitement : deux langages de chemin cohabitent

Le testeur de chemin (Lot D) utilise **JSONPath standard** (`$.a.b[0]`), alors que le moteur d'extraction du catalogue d'appels API (`server/src/lib/objectPath.ts`, section « Catalogue d'appels API » de la spec) utilise un **chemin pointillé simple** (`data.access_token`). Ce sont deux langages différents, non interchangeables. **Un bandeau d'avertissement visible et permanent doit apparaître sur l'écran du testeur de chemin** pour éviter qu'un utilisateur copie une expression JSONPath dans un champ `rootPath`/mapping du catalogue en pensant qu'elle s'y comportera pareil.

---

## Lot A — Fondations transverses

### A.1 Dépendances et structure

```bash
npm --prefix client install fast-xml-parser jsonpath-plus papaparse
npm --prefix client install -D @types/papaparse
```

Arborescence à créer :

```
client/src/pages/toolbox/
  ToolboxIndexPage.tsx          # écran d'accueil, 4 cartes vers les outils
  ToolboxFormatPage.tsx         # Lot B
  ToolboxCsvConvertPage.tsx     # Lot C
  ToolboxJsonPathPage.tsx       # Lot D
  ToolboxDataQualityPage.tsx    # Lot E
  components/
    DataInputPanel.tsx          # commun : coller / uploader, auto-détection
    OutputPanel.tsx             # commun : copier / télécharger
client/src/lib/toolbox/
  xml.ts                        # wrappers fast-xml-parser (parse, build, format)
  jsonFormat.ts                 # beautify/minify JSON natif + erreurs ligne/colonne
  csv.ts                        # wrappers papaparse (parse, unparse, détection délimiteur)
  jsonPath.ts                   # wrapper jsonpath-plus
  flatten.ts                    # aplatissement JSON→lignes (colonnes indexées, cf. Lot C)
  levenshtein.ts                # distance + score de similarité normalisé
  clustering.ts                 # union-find sur score de similarité
  workers/
    levenshteinCluster.worker.ts
```

### A.2 `DataInputPanel.tsx` (commun aux 4 écrans)

Props : `accept: string[]` (extensions), `onChange(content: string, sourceName?: string)`, `formatHint?: "json" | "xml" | "csv" | "auto"`.

- Deux onglets (`components/ui/tabs.tsx` existant) : **Coller** (textarea) / **Importer un fichier** (zone drag & drop + bouton, `<input type="file">`).
- Lecture fichier via `FileReader.readAsText` (encodage UTF-8 par défaut, détection de BOM à retirer si présent).
- Auto-détection légère par contenu quand `formatHint === "auto"` : premier caractère non blanc `<` → XML, `{`/`[` → JSON, sinon CSV probable (virgule/point-virgule sur la première ligne). Affichée comme suggestion, toujours override manuel possible.
- Limite de taille en dur pour la v1 : **20 Mo**, au-delà message explicite invitant à réduire le fichier (pas de streaming disque en v1, cf. points ouverts).

### A.3 `OutputPanel.tsx` (commun)

Props : `content: string`, `filename: string`, `mimeType: string`.

- Bouton **Copier** (`navigator.clipboard.writeText`, confirmation toast via `sonner` déjà utilisé dans le projet).
- Bouton **Télécharger** : `Blob` + lien `<a download>` généré à la volée, révoqué après clic (`URL.revokeObjectURL`).
- Zone d'affichage en `<pre>` monospace scrollable (pas d'éditeur de code complet en v1, pas de dépendance supplémentaire pour ça).

### A.4 Navigation

- Entrée sidebar top-level **Toolbox** (`client/src/components/layout/AppShell.tsx`), icône `Wrench` (lucide-react), au même niveau que Clients/Administration — pas un sous-menu d'Administration, c'est un outil générique indépendant.
- Routes dans `App.tsx` : `/toolbox`, `/toolbox/format`, `/toolbox/csv`, `/toolbox/json-path`, `/toolbox/data-quality`.
- Fils d'Ariane cohérents avec le reste de l'app.
- `ToolboxIndexPage.tsx` : 4 `Card` cliquables (réutiliser le style des tuiles Clients), une par outil, avec description courte.

### Vérification du lot
`npx tsc --noEmit` client passe. Navigation fonctionnelle vers les 4 pages (vides/stub à ce stade). Upload et collage fonctionnent dans `DataInputPanel` isolément (page de test si besoin).

---

## Lot B — Formatter (Beautify) JSON / XML

Écran `/toolbox/format`.

- `DataInputPanel` avec `formatHint="auto"`.
- Sélecteur de format en override (JSON / XML), sélecteur d'indentation (2 / 4 espaces / tabulation), case à cocher **Trier les clés** (JSON uniquement), bascule **Formater / Minifier**.
- Bouton **Formater**.

### JSON (`lib/toolbox/jsonFormat.ts`)

- `JSON.parse` + `JSON.stringify(value, sortKeys ? replacerTrié : undefined, indent)`.
- En cas d'erreur : le message natif V8 contient une position (`Unexpected token } in JSON at position 42`) — convertir cette position en ligne/colonne en comptant les retours à la ligne dans la chaîne source, afficher `Ligne X, colonne Y : <message>`. Si le format du message change selon le moteur JS (ne pas supposer V8 dans tous les cas), prévoir un repli générique affichant le message brut.

### XML (`lib/toolbox/xml.ts`, `fast-xml-parser`)

- Parse avec `preserveOrder: true, ignoreAttributes: false, commentPropName: "#comment"` pour ne perdre ni l'ordre des éléments, ni les attributs, ni les commentaires.
- Reconstruction avec le `XMLBuilder` de la même lib, `format: true`, indentation paramétrable.
- Erreurs de parsing XML : `fast-xml-parser` expose une validation (`XMLValidator.validate`) qui renvoie ligne/colonne — l'utiliser en amont du parse pour un message d'erreur propre plutôt que de laisser une exception de parsing brute remonter.

### Sortie
`OutputPanel` avec `filename` dérivé du nom de fichier source (ou `formatte.json`/`formatte.xml` à défaut) et `mimeType` adapté.

### Vérification du lot
JSON valide/invalide (avec caractères multi-octets), XML avec attributs + commentaires + éléments imbriqués, aller-retour minifier→formater ne doit rien perdre.

---

## Lot C — Convertisseur JSON / XML → CSV

Écran `/toolbox/csv` (nom de route court, libellé complet dans l'UI/i18n).

- `DataInputPanel` (JSON ou XML en entrée).
- **Pour JSON** : si la racine n'est pas un tableau, proposer un champ d'expression JSONPath (réutiliser `lib/toolbox/jsonPath.ts` du Lot D — bonne occasion de partager le composant `JsonPathField`) pour désigner le tableau à convertir (ex. `$.data.items`). Si la racine est déjà un tableau, aucune saisie nécessaire.
- **Pour XML** : parser en JS object (`fast-xml-parser`), puis détecter automatiquement le ou les tags répétés au même niveau (candidats = tags apparaissant plus d'une fois sous un même parent) et les proposer dans un `SearchableSelect` comme « nœud ligne » ; saisie manuelle du chemin possible en repli.

### Aplatissement (`lib/toolbox/flatten.ts`)

- Objets imbriqués → notation pointée (`adresse.ville`).
- Tableaux imbriqués → **colonnes indexées** (`items.0.nom`, `items.1.nom`, …) — décision actée. Le nombre de colonnes final est déterminé par la ligne la plus longue.
- En-têtes de colonnes = union de toutes les clés rencontrées sur l'ensemble des lignes (une ligne sans une clé donnée produit une cellule vide, pas une erreur).
- Fonction pure, testée unitairement avec des cas : objet simple, tableau de tableaux, valeurs `null`/`undefined`, types mixtes dans une même colonne.

### Génération CSV (`lib/toolbox/csv.ts`, `papaparse`)

- Options exposées dans l'UI : délimiteur (virgule / point-virgule — **point-virgule par défaut**, plus pertinent pour Excel FR), BOM UTF-8 (case à cocher, **activée par défaut** pour compatibilité Excel), guillemets (auto vs systématique).
- Aperçu tableau des 20 premières lignes (`components/ui/table.tsx` existant) avec indicateur « + N lignes non affichées ».

### Vérification du lot
JSON avec tableaux imbriqués de profondeurs variables, XML avec plusieurs candidats de nœud ligne, CSV résultant ouvert dans un tableur (vérifier les accents avec le BOM activé).

---

## Lot D — Testeur de chemin JSONPath

Écran `/toolbox/json-path`.

- `DataInputPanel` (JSON uniquement).
- **Bandeau d'avertissement permanent** (cf. section 0) : ce testeur utilise JSONPath standard, distinct du chemin pointillé du catalogue d'appels API — une expression validée ici n'est pas directement réutilisable dans un champ d'extraction du catalogue.
- Liste dynamique d'expressions à tester (ajout/suppression de lignes), chaque ligne évaluée en direct (debounce ~200ms) contre le JSON fourni via `jsonpath-plus` (`lib/toolbox/jsonPath.ts`).
- Par ligne : statut (trouvé / aucune correspondance / erreur de syntaxe), nombre de correspondances, valeur(s) trouvée(s) affichée(s) avec troncature + bouton « voir tout », type de chaque valeur.
- Action par ligne : copier l'expression, copier le résultat en JSON.

### Vérification du lot
Expressions simples, wildcards (`$.items[*].nom`), filtres (`$.items[?(@.prix>10)]`), expression syntaxiquement invalide (message d'erreur clair, pas de crash de l'écran), JSON très imbriqué.

---

## Lot E — Qualité de données : dédoublonnage par similarité (Levenshtein)

Écran `/toolbox/data-quality`. Le plus gros lot, à traiter en sous-étapes.

### E.1 Algorithme (`lib/toolbox/levenshtein.ts`, `lib/toolbox/clustering.ts`)

- Distance de Levenshtein classique (programmation dynamique), implémentation interne, testée unitairement (cas limites : chaînes vides, identiques, insertion/suppression/substitution simples, caractères Unicode).
- Score de similarité normalisé : `1 - distance / max(longueur_a, longueur_b)`, borné `[0, 1]`.
- Normalisation **optionnelle** avant comparaison (casse, espaces superflus, ponctuation) — appliquée uniquement pour le calcul du score, **la valeur affichée et substituée reste toujours la forme originale** de chaque variante.
- Clustering par **union-find** : pour chaque paire de valeurs distinctes dont le score dépasse le seuil, les relier ; les composantes connexes forment les clusters.
  **Comportement assumé à documenter dans l'UI (tooltip ou texte d'aide)** : ce n'est pas un clustering par centroïde — une chaîne A~B~C peut regrouper A et C dans le même cluster même si leur score direct est sous le seuil. C'est un compromis délibéré (simplicité, complétude), pas un bug.

### E.2 Garde-fou de performance

- Avant de lancer le calcul : compter les valeurs distinctes de la colonne sélectionnée.
- **Seuil en dur : 3000 valeurs distinctes.** Au-delà, avertissement explicite avec estimation du temps (formule simple, ex. `n² / vitesse_mesurée_indicative`) et confirmation requise avant de lancer.
- Calcul exécuté dans `workers/levenshteinCluster.worker.ts` (jamais sur le thread principal), avec retour de progression (`postMessage` périodique) affiché via une barre de progression.

### E.3 Écran, étape par étape

1. **Import** : `DataInputPanel` (CSV), détection d'en-tête (case à cocher « la première ligne contient les en-têtes », activée par défaut), détection de délimiteur (`papaparse` auto-detect), aperçu des premières lignes avec type déduit par colonne (texte / numérique).
2. **Sélection de la colonne** : une seule à la fois (décision actée) — `SearchableSelect` limité par défaut aux colonnes de type texte, avec option pour forcer une colonne numérique si l'utilisateur y tient.
3. **Paramètres** : curseur de seuil de similarité (défaut 85%), case « ignorer la casse », case « ignorer ponctuation/espaces superflus ».
4. **Lancement** : garde-fou de performance (E.2) puis calcul en Web Worker avec barre de progression.
5. **Tableau d'exploitation des clusters** : une ligne par cluster de 2+ valeurs distinctes (les valeurs isolées masquées par défaut, filtre pour les révéler). Par cluster :
   - liste des variantes avec leur nombre d'occurrences dans le CSV, triées par fréquence décroissante
   - valeur canonique suggérée, pré-sélectionnée = variante la plus fréquente
   - champ éditable pour saisir une valeur canonique différente de toutes les variantes proposées
   - action **Ignorer ce groupe** (aucun remplacement)
   - action **Retirer une variante du cluster** (faux positif détecté) — la variante redevient un cluster isolé, hors de portée du remplacement
6. **Récapitulatif avant application** : nombre de valeurs distinctes qui seront remplacées, nombre de lignes CSV affectées, aperçu diff avant/après sur un échantillon (10-20 lignes touchées).
7. **Application** : bouton « Appliquer les corrections », régénère le CSV en mémoire (colonne analysée réécrite avec les valeurs canoniques, toutes les autres colonnes inchangées).
8. **Enchaînement possible** : reprendre à l'étape 2 sur une autre colonne du même CSV déjà partiellement corrigé (le CSV en mémoire est celui déjà modifié) avant l'export final.
9. **Export final** : `OutputPanel`, CSV corrigé téléchargeable/copiable.

### Vérification du lot
Jeu de données avec variantes connues (ex. noms de sociétés avec casse/ponctuation différente), vérifier : détection des clusters attendus, non-détection de valeurs franchement différentes, correction du seuil qui change bien le regroupement, faux positif retirable, CSV final correct sur les colonnes non touchées, garde-fou de performance déclenché sur un jeu de données à forte cardinalité (généré synthétiquement pour le test).

---

## Lot F — i18n, polish, documentation

- Vérifier exhaustivement que chaque chaîne des 4 écrans + page d'accueil existe dans `fr.json` **et** `en.json` (recenser les clés utilisées par grep, comparer les deux fichiers).
- Ajouter une section **« Toolbox »** à `spec-projet-gouvernance-identites.md` : les 4 outils, l'architecture 100% client, l'avertissement JSONPath vs chemin pointillé, le garde-fou de performance.
- Ajouter aux **Points ouverts / non couverts** : pas de sauvegarde des décisions de dédoublonnage entre sessions, dédoublonnage limité à une colonne à la fois (pas de clé composite), plafond de 20 Mo par fichier en entrée, clustering par composantes connexes (pas par centroïde).

---

## Lot G — Comparateur générique (texte / fichier / API)

> Ajouté après la livraison des lots A à F et l'évolution du catalogue d'appels API (séquences, dashboards, capabilities multi-implémenteurs). Grounding vérifié dans le code réel au moment de la rédaction — cite les fichiers, hooks et types existants tels qu'ils sont, pas tels qu'imaginés. Si le code a encore bougé d'ici l'exécution de ce lot, **relire les fichiers cités avant d'écrire quoi que ce soit** plutôt que de faire confiance aveuglément à ce texte.

### Contexte et relation avec l'existant

Deux comparateurs coexistent désormais, avec des rôles différents et **aucune fusion entre eux** :

- `/clients/:clientId/compare` (`client/src/pages/clients/ComparePage.tsx`, déjà livré) : diagnostic Client-scopé, exige 2 environnements de la **même Solution** et une capability commune. Reste inchangé.
- `/toolbox/compare` (**ce lot**) : outil générique de la Toolbox, sans lien avec un Client. Chaque côté (gauche/droite) se configure **indépendamment** : coller du texte, importer un fichier, ou appeler l'API. Aucune contrainte de solution commune — c'est justement ce qui permet de comparer un objet à un autre dans le même environnement, ou le même objet entre deux environnements différents, ou même un fichier collé contre un appel API. Les deux usages demandés (« même environnement » et « environnements différents ») sont couverts par la **même mécanique** : chaque côté choisit son propre environnement, indépendamment de l'autre.

### Principe : réutiliser, ne pas redupliquer

Le module de diff structuré existe déjà et est **directement réutilisable tel quel** : `client/src/lib/capabilityDiff.ts` (`diffExtracted`, `summarizeDiff`, `stableStringify`). Il gère déjà, de façon générique : appariement par `id` pour deux tableaux, comparaison champ par champ pour deux objets, ligne unique pour deux scalaires. **Ne pas créer un second module de diff JSON** — ce serait dupliquer une logique déjà testée et déjà éprouvée par `ComparePage.tsx`. Seul un diff texte ligne à ligne manque (cf. G.3), pour les cas où le JSON n'est pas exploitable des deux côtés.

De même, réutiliser sans les dupliquer :
- `RunConfirmDialog` (`client/src/pages/admin/api-catalog/RunConfirmDialog.tsx`) — déjà utilisé par `RequestRunner.tsx`, `CapabilityDataSource.tsx` (le composant équivalent existant dans l'outil Qualité de données de la Toolbox) et `ComparePage.tsx`. Troisième/quatrième réutilisation, pas de fork.
- Le motif de résolution de capability avec implémenteurs multiples, déjà implémenté dans `client/src/pages/toolbox/components/CapabilityDataSource.tsx` : `useCapabilities()` → `useCapabilityImplementers(capabilityId)` → sélecteur d'implémenteur affiché **seulement s'il y en a plus d'un** → `useEnvironnements()` (non filtré par client) filtré côté client par le `solutionId` de l'implémenteur choisi. Le nouveau panneau de ce lot (G.2) suit exactement ce même motif, étendu pour couvrir aussi bien les requêtes que les séquences et pour ne pas se limiter aux capabilities de type `collection`.
- `useConsole().push` pour journaliser l'appel réseau réel, au même niveau de détail que `ComparePage.tsx` (une entrée par step + statut final par côté).

### Exception explicite au principe « 100% côté client » (section 0)

La Toolbox est décrite en section 0 comme un domaine à traitement **entièrement côté navigateur, sans nouvel endpoint backend**. La source « Appel API » de ce lot est la **première exception** : elle touche nécessairement le backend, parce que l'injection des credentials d'un Environnement ne peut se faire que côté serveur (même garde-fou que partout ailleurs dans l'application — aucun secret ne doit jamais atteindre le frontend). Les sources **Coller** et **Importer** restent strictement locales, sans aucun appel réseau. **Aucun nouvel endpoint n'est nécessaire** : ce lot réutilise intégralement `/api-catalog/run` et `/api-catalog/sequences/run`, déjà existants et déjà exposés côté client par `runApiRequest` / `runSequence` (`client/src/lib/api.ts`).

### G.0 — Refactor préalable recommandé

`RequestRunner.tsx` (lignes ~220-252) construit en ligne un formulaire de paramètres à partir de `ApiRequestParam[]` (`params.map(...)`, `Input`/`Switch` selon `param.type`). Ce même formulaire est nécessaire dans le nouveau panneau « Appel API » (G.2). Plutôt que de le dupliquer une nouvelle fois, l'extraire en composant partagé :

```
client/src/components/apiCatalog/ApiRequestParamsForm.tsx
  props: { params: ApiRequestParam[]; inputs: Record<string, unknown>; onChange: (cle: string, value: unknown) => void }
```

`RequestRunner.tsx` est mis à jour pour l'utiliser aussi, afin qu'il n'existe plus qu'un seul endroit où ce formulaire est écrit.

### G.1 — Modèle de source par côté (client-only)

```ts
// client/src/lib/toolbox/compareSource.ts
type CompareSourceKind = "paste" | "upload" | "api";

type CompareSideState = {
  kind: CompareSourceKind;
  label: string;                 // "Collé", "extrait.json", "sources.get · PROD (Acme)"…
  loadedAt: string | null;
  raw: string | null;            // texte brut — uniquement pour paste/upload
  comparable: unknown;           // valeur réellement comparée (cf. règle de dérivation ci-dessous)
  format: "json" | "xml" | "csv" | "text" | null;
  meta?: {
    environnementNom: string; classification: string; clientNom: string | null;
    solutionNom: string; requestNom: string; method: string;
  };
};
```

Règle de dérivation de `comparable` :
- **paste / upload** : `JSON.parse(raw)` si ça réussit, sinon `raw` tel quel (texte brut — fait basculer automatiquement le diff en mode texte, cf. G.3).
- **api** : `result.extracted` s'il est défini et non vide, sinon tentative `JSON.parse(result.rawBody)`, sinon `result.rawBody` tel quel.

### G.2 — Panneau « Appel API » (`client/src/pages/toolbox/components/ApiCompareSource.tsx`)

Bascule entre deux modes de sélection, **au choix de l'utilisateur** (décision actée : le principe « les features ne référencent jamais un id de requête » concerne le code applicatif fixe, pas un choix manuel dans un outil ad hoc) :

1. **Mode Capability** :
   `SearchableSelect` sur `useCapabilities()` — **toutes les `kind`** (`collection` / `item` / `scalar`), sans le filtre `kind === "collection"` qu'applique `CapabilityDataSource.tsx` pour son propre usage (dédoublonnage, qui a besoin d'un tableau). Ici, `diffExtracted` sait déjà traiter les trois cas.
   → `useCapabilityImplementers(capabilityId)` → sélecteur d'implémenteur si `length > 1`, résolution silencieuse sinon (identique à `CapabilityDataSource.tsx`).

2. **Mode Requête directe du catalogue** :
   `SearchableSelect` Solution (`useSolutions()`) → `SearchableSelect` combiné sur `useApiRequests(solutionId)` **et** `useApiSequences(solutionId)` (libellé suffixé du type, badge de méthode pour les requêtes via `MethodBadge` existant).

3. **Environnement** : `useEnvironnements()` (non filtré), puis filtré côté client sur le `solutionId` résolu à l'étape précédente — même motif que `CapabilityDataSource.tsx`, généralisé aux deux modes.

4. **Formulaire de paramètres**, si la définition résolue en déclare (via `ApiRequestParamsForm`, cf. G.0) :
   - Requête choisie directement : `.params` déjà présent sur l'objet `ApiRequest`.
   - Requête résolue via une capability (`CapabilityImplementer` est volontairement allégé et ne porte pas `.params`) : appeler `getApiRequest(implementerChoisi.id)` pour l'obtenir.
   - Séquence (directe ou résolue via capability) : retrouver l'étape `role: "source"` dans `ApiSequence.steps`, et utiliser les `.params` de **sa** requête (déjà en cache via `useApiRequests(solutionId)` — chercher par `step.requestId`). **Simplification assumée pour la v1** : les paramètres externes d'une séquence sont ceux non couverts par le step source ; les étapes `iterate` sont alimentées par `inputBindings` depuis la ligne courante, pas par une saisie utilisateur — cf. `server/src/services/apiCatalog/sequenceExecutor.service.ts`.

5. **Badge de méthode affiché AVANT le bouton Charger**, pas seulement dans la boîte de confirmation. Puisque toutes les méthodes sont autorisées ici (décision actée), l'utilisateur doit voir qu'il s'apprête potentiellement à déclencher un appel mutant avant même de cliquer, pas seulement au moment de le confirmer.

6. **Bouton Charger** → `useRunApiRequest()` ou `useRunSequence()` selon le type résolu → 428 géré par `RunConfirmDialog`, **avec un état de confirmation propre à ce côté** (chaque panneau instancie sa propre mutation et son propre état `confirmation` — charger le côté droit ne doit jamais affecter une confirmation en attente côté gauche).

7. Une fois chargé : bandeau de métadonnées toujours visible (environnement, classification, client, solution, nom de la requête/capability/séquence, méthode, horodatage) — **indispensable** ici précisément parce que l'outil est volontairement flexible et peut comparer des choses sans rapport ; sans ce contexte affiché, on perd vite de vue ce qu'on regarde. Bouton « Recharger » pour rejouer la même configuration sans tout ressaisir.

8. Journalisation dans `useConsole()` au même niveau de détail que `ComparePage.tsx`.

### G.3 — Moteur de diff

- **Mode structuré (JSON)** : dès que les deux valeurs `comparable` sont du JSON exploitable (objet, tableau ou scalaire non-string), appeler **directement** `diffExtracted(left.comparable, right.comparable)` de `client/src/lib/capabilityDiff.ts`. Rendu identique à `ComparePage.tsx` (badges de statut, tri, filtre « différences uniquement ») — réutiliser les mêmes composants (`Table`, `SortableTableHead`, `CellValue`).
- **Mode texte (repli)** : dès qu'un des deux côtés reste une chaîne de texte brut (XML, CSV, texte libre, ou JSON invalide). Nouveau module pur, testé unitairement, **sans nouvelle dépendance** (même choix que pour Levenshtein — un LCS de diff ligne à ligne est un algorithme raisonnable à écrire soi-même à cette échelle) :
  ```
  client/src/lib/toolbox/textDiff.ts
  export function diffLines(a: string, b: string): { type: "equal" | "added" | "removed"; text: string }[]
  ```
  Avant de differ, réduire le bruit de formatage : si un côté est détecté XML (même heuristique que `DataInputPanel`), le repasser par le formatter du Lot B (`lib/toolbox/xml.ts`) pour un texte indenté ; sinon texte brut tel quel.
- **Bascule manuelle** structuré ⇄ texte, indépendante de la détection automatique (utile pour voir un diff ligne à ligne même sur du JSON, ou l'inverse).
- Cas limite documenté (pas bloqué) : comparer un côté « collection » à un côté « item » — `diffExtracted` bascule déjà sur son mode tableau dès qu'un seul côté en est un ; ce n'est pas nécessairement une erreur d'usage dans un outil ad hoc, juste un texte d'aide à afficher.

### G.4 — Écran `/toolbox/compare`

`client/src/pages/toolbox/ToolboxComparePage.tsx` : deux panneaux (`CompareSourcePanel.tsx`, un par côté, onglets Coller / Importer / Appel API — réutilise `DataInputPanel` du Lot A pour les deux premiers, `ApiCompareSource.tsx` pour le troisième) côte à côte au-delà du breakpoint `lg`, empilés en dessous (même convention responsive que le reste de l'app) ; diff en pleine largeur en dessous, dans le style de `ComparePage.tsx`.

- Export du rapport de diff via `OutputPanel` (Lot A) : JSON du diff structuré, ou texte du diff ligne à ligne selon le mode actif.
- Ajouter l'entrée dans `client/src/lib/toolbox/tools.ts` (catalogue statique déjà partagé entre `ToolboxIndexPage` et `GlobalSearch` — un seul endroit à modifier) et dans les traductions FR/EN.

### Vérification du lot

- Deux JSON structurellement différents (clé ajoutée, valeur modifiée, tableau réordonné avec `id` stable) → diff structuré correct, filtre « différences uniquement » fonctionnel.
- Un côté JSON, un côté texte brut → bascule automatique en mode texte sans erreur.
- Capability de type `item` nécessitant un paramètre (ex. `sources.get` avec `sourceId`) → le formulaire de paramètre apparaît et fonctionne, y compris quand l'implémenteur résolu est une séquence.
- Deux environnements différents, même requête → comparaison cross-environnement fonctionnelle.
- Même environnement, deux valeurs de paramètre différentes → comparaison intra-environnement fonctionnelle, sans code spécial par rapport au cas précédent.
- Requête mutante choisie en mode « Requête directe » : badge de méthode visible avant le clic, confirmation 428 déclenchée normalement, état de confirmation isolé entre les deux côtés.
- Export du rapport (JSON et texte) téléchargeable et copiable.

---

## Lot H — Suppression du comparateur d'environnements existant

Décision (revirement assumé par rapport à la relation « outils séparés » actée au Lot G) : une fois `/toolbox/compare` livré et vérifié, **le comparateur Client-scopé existant est retiré**, pas conservé en parallèle. Un seul comparateur dans l'application, plus général, plutôt que deux outils qui se recouvrent partiellement.

**Ordre impératif : ce lot ne démarre qu'après que G.4 soit vérifié en navigateur.** Ne jamais supprimer l'existant avant que le remplaçant fonctionne réellement — le risque n'est pas réversible aussi facilement dans l'autre sens.

Inventaire exact des références à retirer (vérifié dans le code au moment de la rédaction — reconfirmer par grep avant de supprimer, au cas où le code ait encore bougé) :

### Frontend
- **Supprimer** `client/src/pages/clients/ComparePage.tsx`.
- **`client/src/App.tsx`** : retirer l'import de `ComparePage` et la route `<Route path="/clients/:clientId/compare" element={<ComparePage />} />`.
- **`client/src/pages/clients/ClientDetailPage.tsx`** (~lignes 165-169) : retirer le bloc conditionnel `{(environnements?.length ?? 0) > 1 && <Button ... render={<Link to={.../compare} />}>…</Button>}`. Retirer ensuite les imports devenus inutilisés (`ArrowLeftRight` notamment) **seulement s'ils ne sont plus utilisés ailleurs dans ce même fichier** — vérifier avant de retirer, ne pas supposer.
- **`client/src/hooks/useApiCatalog.ts`** : retirer `useCompareCapability`.
- **`client/src/lib/api.ts`** : retirer l'export `compareCapability`.
- **`client/src/lib/types.ts`** : retirer les types `CompareResponse` et `CompareSide`. **Ne pas toucher à `CapabilityEnvIdentity`** : ce type est partagé avec `SourcesHealthEntry` (widget « Santé des sources »), toujours utilisé.
- **`client/src/i18n/locales/fr.json`** et **`en.json`** : retirer le bloc `"compare": { ... }` dans les deux fichiers. Le nouvel outil (Lot G) utilise son propre espace de clés (`toolbox.compare.*` ou équivalent, distinct), donc aucun risque de collision ni de clé orpheline à réutiliser.

### Backend
- **`server/src/routes/apiCatalog.route.ts`** : retirer la route `POST /compare` (le bloc `apiCatalogRouter.post("/compare", ...)`, qui appelle `runCapability` deux fois en parallèle) et l'import de `compareCapabilitySchema`. **Ne pas toucher** à `runCapability`, `envIdentity`, `stripRawBody`, `dashboardEnvInclude` : ce sont des helpers partagés, réutilisés par d'autres routes (dashboards, run-all).
- **`server/src/schemas/apiCatalog.schema.ts`** : retirer `compareCapabilitySchema` (vérifier par grep qu'il n'est plus référencé nulle part avant de le retirer — il ne devrait l'être que dans la route qui vient d'être supprimée).

### Vérification du lot
- `npx tsc --noEmit` server et client passent après suppression (aucune référence orpheline).
- Aucune route `/clients/:clientId/compare` n'existe plus ; l'ancien lien depuis la fiche Client a disparu.
- `POST /api/api-catalog/compare` renvoie 404.
- `/toolbox/compare` reste pleinement fonctionnel et couvre bien les deux usages qui justifiaient l'ancien outil (deux environnements de la même Solution sur une capability partagée) — à vérifier explicitement avant de considérer ce lot terminé : rejouer ce scénario précis dans le nouvel outil.

---

## Ordre de livraison recommandé

A → B → C → D → E → F → G → H, strictement. H ne démarre qu'après vérification effective de G en navigateur. Le Lot C réutilise le composant JSONPath du Lot D (`JsonPathField`) : si tu inverses l'ordre C/D pour une raison quelconque, extraire ce sous-composant dès le début plutôt que de dupliquer la logique de saisie/validation d'expression. Le Lot G suppose A à F déjà livrés (composants `DataInputPanel`/`OutputPanel` réutilisés tels quels) ainsi que le catalogue d'appels API et ses consommateurs de capabilities déjà en place.
