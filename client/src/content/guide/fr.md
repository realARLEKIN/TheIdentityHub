# Guide d'utilisation — Identity Hub

Identity Hub réunit dans un seul outil local la configuration de vos plateformes d'identité (IAM/IGA), l'exécution de leurs API et la supervision de vos clients. Ce guide présente chaque menu ; la **visite guidée** en fait le tour en une minute et se relance depuis l'accueil ou depuis cette page.

> Aucun compte, aucun serveur distant : vos données restent sur votre poste, dans le dossier `data/` à côté de l'exécutable.

## Accueil
<!-- guide: id=home; route=/; tour=nav-home -->
Le point de départ : un résumé chiffré de vos objets, vos raccourcis et la visite guidée.

- **En un coup d'œil** : le nombre de clients, environnements, requêtes, tableaux de bord… Chaque carte ouvre son menu.
- **Raccourcis** : épinglez les menus et outils que vous utilisez le plus avec « Personnaliser ».
- **Outils les plus utilisés** : les outils de la Toolbox que vous ouvrez le plus souvent.

## Clients et environnements
<!-- guide: id=clients; route=/clients; tour=nav-clients -->
Vos clients, leurs environnements (un tenant par plateforme) et leurs identifiants, chiffrés sur le poste.

- **Créer un client** ouvre directement sa fiche ; « Modifier » change son nom, son logo et sa description.
- **Nouvel environnement** : choisissez la solution, la classification (production, recette…), le nom du tenant, puis saisissez les identifiants. Cochez **tenant de démonstration** si la solution le propose (URL en `-demo`).
- **Créer et tester** vérifie l'authentification avant d'enregistrer : rien n'est créé en cas d'échec, et une réussite propose de lancer un contrôle de santé en Supervision.
- **Vérifier tout** teste la connexion de chaque environnement ; le détail s'affiche dans la console.
- **Matrices de flux** : cartographiez zones, systèmes et connexions, le diagramme se dessine seul. Import/export Excel, et « Définir comme modèle » pour réutiliser une architecture.

## Supervision
<!-- guide: id=supervision; route=/supervision; tour=nav-supervision -->
Choisissez un client et un environnement, lancez : tous les tableaux de bord de sa solution s'exécutent d'un coup.

- Les widgets sont rangés par famille : chiffres, graphiques, tableaux.
- Un **niveau de conformité** colore une tuile en vert, orange ou rouge selon ses seuils.
- Cliquez sur une tuile pour voir le détail ligne à ligne.
- Chaque source n'est appelée qu'une fois, même si plusieurs widgets l'utilisent.

## Procédures
<!-- guide: id=procedures; route=/procedures; tour=nav-procedures -->
Vos procédures opératoires en Markdown, rangées par solution et par tags, imprimables en PDF.

- Trois modes : éditer, côte à côte, aperçu.
- Les tags déjà employés se proposent pendant la saisie.
- « Imprimer » produit un document complet : choisissez « Microsoft Print to PDF ».
- « Dupliquer » crée une variante à partir d'une procédure existante.

## Runner CSV
<!-- guide: id=csv-runner; route=/csv-runner; tour=nav-csv-runner -->
Rejouez une chaîne d'appels pour chaque ligne d'un fichier CSV : créer des centaines de comptes, retirer une liste d'accès, rattacher des identités à des rôles.

- **Votre fichier ne quitte pas la page** : il est lu dans le navigateur, et seules les lignes retenues partent au lancement. Elles sont relâchées à la fin du traitement.
- **Les en-têtes sont vérifiés avant tout appel** : si un paramètre obligatoire n'est alimenté par rien, l'écran le nomme et le lancement reste bloqué.
- **Aperçu** : chaque ligne résolue en appel réel, sans rien envoyer. À utiliser avant tout lot.
- **Exécution pilote** (les N premières lignes) et **coupe-circuit** (arrêt après X échecs consécutifs) pour limiter la casse.
- La **barre latérale** suit le lot en direct et liste chaque ligne en échec avec son motif ; le CSV des échecs se redépose tel quel une fois la cause corrigée.
- Les flux eux-mêmes se conçoivent dans **Administration → Flux CSV**.

## Toolbox
<!-- guide: id=toolbox; route=/toolbox; tour=nav-toolbox -->
Des outils autonomes pour vos données : formater, convertir en CSV, tester un chemin JSON, dédoublonner, comparer deux environnements.

- **Formatter JSON / XML** : mise en forme, validation, correction automatique du JSON.
- **JSON / XML → CSV** : aplatit objets et tableaux, compatible Excel.
- **Testeur JSONPath** : évalue vos expressions en direct.
- **Qualité de données** : regroupe les valeurs proches (fautes, casse) pour les corriger.
- **Comparateur** : compare la sortie d'une capability entre deux environnements.
- Vos données ne quittent pas le poste ; une étoile épingle vos outils favoris.

## Recherche globale
<!-- guide: id=search; tour=header-search -->
Trouvez un client, une solution, un environnement, une requête, une procédure ou un outil depuis n'importe quel écran.

Tapez quelques lettres : les résultats qui commencent par votre saisie remontent en premier. Naviguez au clavier et validez avec Entrée.

## Console d'activité
<!-- guide: id=console; tour=console -->
Le journal de ce que fait l'application : contrôles de santé, exécutions d'API, détections de champs.

Dépliez-la en bas de l'écran. Un badge signale les erreurs non lues. Identifiants et jetons n'y apparaissent jamais.

## Méthodes d'authentification
<!-- guide: id=authMethods; route=/admin/auth-methods -->
Décrivez une fois comment une plateforme s'authentifie, puis réutilisez cette méthode pour plusieurs solutions.

- **Échange de jeton** (façon OAuth2 ou login JSON) : requête, extraction du jeton et en-tête injecté, entièrement paramétrables.
- **Basic** : identifiant et mot de passe.
- **Personnalisé** : en-têtes libres (clé d'API…).

Les champs marqués secrets ne sont jamais réaffichés en clair.

## Solutions
<!-- guide: id=solutions; route=/admin/solutions -->
Une solution est un type de plateforme (SailPoint ISC, Saviynt…) : ses URL et sa méthode d'authentification.

Les URL sont des modèles : `{tenant}` est remplacé par le tenant de l'environnement, et `{demo}` par `-demo` pour un tenant de démonstration.

## Catalogue d'API
<!-- guide: id=apiCatalog; route=/admin/api-catalog; tour=nav-api-catalog -->
Votre bibliothèque de requêtes et de séquences, exécutables sur n'importe quel environnement de la solution.

- **Requêtes** : méthode, chemin, paramètres, corps, pagination et **extraction** (les champs à garder, y compris `liste[].champ` dans une liste d'objets).
- **Séquences** : enchaînez une liste puis une requête par élément (liste → détail).
- **Capability** : liez une requête à un contrat de sortie ; « + » la crée sans quitter l'écran.
- Classement par glisser-déposer, duplication, confirmation avant les appels sensibles.

## Capabilities
<!-- guide: id=capabilities; route=/admin/api-capabilities -->
Un contrat de sortie nommé (par exemple `sources.list`) que tableaux de bord et outils consomment, quelle que soit la plateforme.

- **Détecter les champs** exécute une requête et propose les champs trouvés : noms et types seulement, jamais les valeurs.
- Une liste d'objets est décrite élément par élément : `conditions[].attribute`.

## Flux CSV
<!-- guide: id=csv-flows; route=/admin/csv-flows; tour=nav-csv-flows -->
La chaîne d'appels que le Runner CSV rejouera pour chaque ligne d'un fichier, rattachée à une solution.

- **Une étape** cible une requête, une séquence ou une **capability** — cette dernière rend le flux portable d'une plateforme à l'autre.
- **Entrées** : chaque paramètre est alimenté par une colonne du fichier, la sortie d'une étape précédente, ou une valeur fixe. Le nom de la colonne est celui de votre fichier, pas celui du paramètre.
- **Sorties** : donnez un alias à une valeur de la réponse (`teamId`) pour qu'une étape suivante la réutilise, sur la même ligne.
- **En cas d'erreur** : arrêter la ligne (par défaut) ou poursuivre les étapes suivantes.
- Glissez les étapes pour les réordonner ; la **vue d'ensemble** montre l'enchaînement et ce qui circule d'une étape à l'autre.

## Tableaux de bord
<!-- guide: id=dashboards; route=/admin/dashboards; tour=nav-dashboards -->
Composez des widgets (tuile, jauge, camembert, barres, tableau), puis assemblez-les en tableaux de bord par solution.

- **Critères** : filtrez les lignes avant le calcul (`equals`, `contains`, supérieur à…). Un **critère sur une liste** teste les champs d'un même élément.
- **Critères de date** : `today - 30d`, `now - 12h`, `today - 1mo`. Le bouton « ? » détaille les conventions.
- **Correspondances** : traduisez `1` / `0` en « OK » / « En échec » avec une couleur.
- **Conformité** : un sens (plus bas = mieux, ou l'inverse) et deux seuils.
- Aperçu sur un environnement de référence avant la diffusion en Supervision.

## Modèles de matrice
<!-- guide: id=matrixTemplates; route=/admin/flow-matrix-templates -->
Des architectures types réutilisables pour démarrer la matrice de flux d'un client.

Créez-les ici, ou depuis une matrice existante avec « Définir comme modèle ». Appliquer un modèle remplace le contenu de la matrice.

## Import / Export
<!-- guide: id=importExport; route=/admin/import-export; tour=nav-import-export -->
Partagez vos configurations sous forme de package JSON — jamais les identifiants.

- **Export** : ajoutez des objets au panier (type, filtre, case d'en-tête pour tout sélectionner) ; leurs dépendances suivent automatiquement.
- **Import** : un aperçu signale les conflits ; pour chacun, choisissez d'ignorer, de remplacer ou de dupliquer.

## Branding et exécution
<!-- guide: id=branding; route=/admin/branding -->
Adaptez l'apparence (couleur, contraste, logo) et le comportement (confirmation avant exécution).

- **Branding** : cinq couleurs proposées ou la vôtre, trois niveaux de contraste, logo.
- **Exécution** : les méthodes HTTP qui demandent une confirmation avant l'appel.
- Le thème clair / sombre et la langue se règlent en bas de la barre latérale.

## Dupliquer un objet
<!-- guide: id=duplicate -->
Le bouton « Dupliquer » crée une copie prête à modifier : widget, tableau de bord, requête, séquence, capability, procédure, modèle de matrice.

La copie reprend la version **enregistrée** : enregistrez d'abord vos modifications. Une requête ou une séquence copiée n'implémente aucune capability, et un widget copié n'est ajouté à aucun tableau de bord.

## Guide d'aide
<!-- guide: id=guide; route=/guide; tour=nav-guide -->
Ce guide, toujours accessible en bas de la barre latérale, et la visite guidée à relancer quand vous le souhaitez.
