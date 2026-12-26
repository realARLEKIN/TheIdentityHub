# Guide d'utilisation — Identity Hub

Identity Hub réunit dans un seul outil local la configuration de vos plateformes d'identité (IAM/IGA), l'exécution de leurs API et la supervision de vos clients. Ce guide présente chaque menu ; la **visite guidée** en fait le tour en une minute et se relance depuis l'accueil ou depuis cette page.

> Aucun compte, aucun serveur distant : vos données restent sur votre poste, dans le dossier `data/` à côté de l'exécutable.

## Accueil
<!-- guide: id=home; route=/; tour=nav-home -->
Le point de départ, construit autour du client sur lequel vous travaillez.

- **Bandeau** : lancez la supervision ou comparez des environnements en un clic ; le guide d'aide et la visite guidée sont à droite.
- **Panneau client** : choisissez votre client (les récents d'abord), puis voyez ses environnements avec leur dernière vérification : **Vérifier tout** (ou l'icône de pouls sur un environnement) lance un health check, le bouton lecture ouvre la supervision.
- **Reprendre** : vos raccourcis épinglés (modifiables avec « Personnaliser »), suivis des outils de la Toolbox que vous ouvrez le plus souvent.
- **Installation à terminer** : affiché seulement quand un kit de plateforme installé est incomplet, avec un lien vers les packs.
- **Votre espace de travail** : le nombre de clients, solutions, requêtes, tableaux de bord… Chaque chiffre ouvre son menu.

## Clients et environnements
<!-- guide: id=clients; route=/clients; tour=nav-clients -->
Vos clients, leurs environnements (un tenant par plateforme) et leurs identifiants, chiffrés sur le poste.

- **Cartes clients** : chaque carte liste les environnements du client (santé de la dernière vérification) avec deux raccourcis au survol : **lancer la supervision** et, si la solution est rattachée à un visualiseur, **ouvrir le modèle d’identité** — chargé aussitôt (point orange : appels à ajouter au catalogue d’abord).
- **Créer un client** ouvre directement sa fiche ; « Modifier » change son nom, son logo et sa description.
- **Nouvel environnement** : choisissez la solution, la classification (production, recette…), le nom du tenant, puis saisissez les identifiants. Cochez **tenant de démonstration** si la solution le propose (URL en `-demo`).
- **Créer et tester** vérifie l'authentification avant d'enregistrer : rien n'est créé en cas d'échec, et une réussite propose de lancer un contrôle de santé en Supervision.
- **Vérifier tout** teste la connexion de chaque environnement ; le détail s'affiche dans la console.
- **Lancer la supervision**, au bout de chaque ligne active, ouvre la Supervision sur cet environnement et l'exécute aussitôt.
- **Désactiver ou supprimer** un environnement, depuis sa page : décocher « Environnement actif » l'écarte sans rien perdre, **Supprimer** l'efface définitivement avec ses identifiants.
- **Matrices de flux** : cartographiez zones, systèmes et connexions, le diagramme se dessine seul. Les zones peuvent s'imbriquer (un VLAN dans un datacenter), les liens contournent les systèmes et prennent la couleur de leur protocole. Cliquez un système ou une connexion pour la modifier ; tirez d'un système à un autre pour en créer une. Import/export Excel, et « Définir comme modèle » pour réutiliser une architecture.

## Supervision
<!-- guide: id=supervision; route=/supervision; tour=nav-supervision -->
Choisissez un client et un environnement, lancez : tous les tableaux de bord de sa solution s'exécutent d'un coup.

- Les widgets sont rangés par famille : chiffres, graphiques, tableaux.
- Un **niveau de conformité** colore une tuile en vert, orange ou rouge selon ses seuils.
- Cliquez sur une tuile pour voir le détail ligne à ligne.
- Chaque source n'est appelée qu'une fois, même si plusieurs widgets l'utilisent.
- **La dernière supervision est conservée** : passez par un autre menu et revenez, les résultats sont toujours là, sans rien relancer. L'heure d'exécution s'affiche au-dessus. Ils sont effacés en quittant l'application, et jamais écrits sur le disque.
- **Pas encore de tableau de bord** pour la solution de l'environnement : la page le dit avant toute exécution et propose d'**installer le pack de la solution** (tableaux de bord prêts à l'emploi) ou de définir un tableau de bord.
- L'icône **d'actualisation** d'une tuile relance uniquement sa source : tous les widgets qui l'utilisent se mettent à jour, le reste ne bouge pas. Pratique pour suivre un changement sans tout réexécuter.

## Spécifications
<!-- guide: id=specifications; route=/specifications; tour=nav-specifications -->
Rédigez la spécification d'une intégration à partir de ses données clés, puis envoyez le document au client.

- **Lire un tenant existant** pour reconstituer la spécification d'un client qui utilise déjà SailPoint ISC ou Saviynt EIC, ou **remplir étape par étape** à partir d'un modèle standard.
- **Architecture** est dessinée à partir de la matrice de flux du client. Modifiez un système ou un flux ici ou dans la matrice : ce sont les mêmes données. Un cluster d'appliances virtuelles est une zone : listez ses appliances et leurs adresses, leurs flux communs tiennent en une ligne.
- **Contrats d'interface** décrit chaque système connecté dans les mêmes parties (huit pour SailPoint ISC, onze pour Saviynt), de ses paramètres et requêtes HTTP à ses profils d'accès. **Lire depuis le tenant** en remplit un par source. Les secrets sont seulement comptés, et une valeur qui ressemble à un mot de passe ou à une clé est masquée et devient une question. Relisez un contrat avant de l'envoyer.
- **Accès à l'IGA** dit comment les personnes se connectent à la plateforme, quelles valeurs les deux équipes s'échangent pour la connexion unique, les règles de connexion et les rôles de la plateforme. **Lire depuis le tenant** donne le nombre de personnes par rôle, jamais leurs noms. Cliquez sur une ligne pour la modifier.
- **Identité visuelle** montre, marque par marque, le logo, les couleurs, le nom et les messages que les personnes voient, en mode clair et sombre. Cliquez sur une ligne pour la modifier ou ajouter un fichier de logo.
- **Certifications** montre, campagne par campagne, qui revoit quels accès, quand, et ce qui suit un refus. **Rapports** liste les rapports envoyés par email, ceux pris au besoin, et la durée de conservation des événements. Cliquez sur une ligne pour la modifier.
- **Modèle d'identité** indique d'où vient chaque attribut, pour chaque type d'identité, et liste les états de cycle de vie.
- **Cycle de vie** dessine ce qui se passe quand une personne arrive, change de poste, est modifiée ou part. Ajoutez des étapes par clic ou glisser-déposer, cliquez sur l'une d'elles pour la modifier, et donnez son propre flux à un type d'identité quand il diffère. **Lire depuis le tenant** remplit les événements depuis une configuration existante et ne remplace que ce que vous cochez. Seul ce que contient le tenant est repris : les états avec les dates ou valeurs qui y mènent, les comptes, les rôles et les workflows, même désactivés. Ce que le tenant ne dit pas reste une question.
- **Processus métier** décrit ce que les personnes lancent elles-mêmes : changement de nom, prolongation de contrat, demande d’accès… Lus sur un tenant, ce sont les workflows lancés par un launcher, un formulaire ou un autre système, et les réglages de la demande d’accès. Les processus habituels qu’il n’a pas sont marqués *Absent du tenant* : décrivez-les, ou retirez-les.
- **Notifications** dit qui est prévenu, de quoi et quand : les emails envoyés par les workflows, et les messages standard modifiés, coupés ou mis en copie. Les autres sont comptées en une phrase ; ouvrez la liste pour en décrire une. Les mots entre crochets sont remplis à chaque envoi.
- **Planifications de fond** liste ce qui s'exécute tout seul, et quand : agrégations, workflows, recherches et campagnes. **Lire depuis le tenant** la remplit, planifications désactivées comprises. Celles que vous avez ajoutées restent.
- Cliquez sur un état pour noter ce qui reste inconnu et qui peut répondre. Les points ouverts sont repris à la fin du document.
- **Document** affiche le résultat et le télécharge en fichier Word.

## Procédures
<!-- guide: id=procedures; route=/procedures; tour=nav-procedures -->
Vos procédures opératoires en Markdown, rangées par solution et par tags, imprimables en PDF.

- Trois modes : éditer, côte à côte, aperçu.
- Les tags déjà employés se proposent pendant la saisie.
- « Imprimer » produit un document complet : choisissez « Microsoft Print to PDF ».
- « Dupliquer » crée une variante à partir d'une procédure existante.

## Opérations en masse
<!-- guide: id=bulk; route=/bulk-operations; tour=nav-bulk -->
Rejouez une chaîne d'appels pour chaque ligne d'un fichier CSV : créer des centaines de comptes, retirer une liste d'accès, ouvrir des tickets. Un seul menu, deux onglets : **Exécution** et **Scénarios**.

- **Exécution** : choisissez le client — seuls les scénarios que ses environnements savent servir sont proposés. Le tenant est retenu tout seul quand il n'y en a qu'un. L'écran montre alors les étapes qui vont partir, puis vous demande le fichier.
- **Sans fichier** : un scénario qui ne lit aucune colonne — par exemple une première étape qui liste elle-même les comptes à traiter — se lance directement et s'exécute une fois. La section du fichier est alors marquée « (facultatif) ». L'aperçu et les garde-fous, qui travaillent ligne par ligne, demandent un fichier.
- **Votre fichier ne quitte pas la page** : il est lu dans le navigateur, et seules les lignes retenues partent au lancement. Elles sont relâchées à la fin du traitement.
- **Les en-têtes sont vérifiés avant tout appel** : un paramètre obligatoire que rien n'alimente bloque le lancement, et l'écran le nomme.
- **Aperçu** : chaque ligne résolue en appel réel, sans rien envoyer. À utiliser avant tout lot.
- **Garde-fous** (repliés) : exécution pilote sur les N premières lignes, et coupe-circuit après X échecs consécutifs.
- La **barre latérale** suit le lot en direct et liste chaque ligne en échec avec son motif ; le CSV des échecs se redépose tel quel une fois la cause corrigée.
- **Fichiers à téléverser** : quand une étape attend un fichier, joignez-les au lancement. Une colonne du CSV les désigne par leur nom (un fichier par ligne), ou une valeur fixe (le même pour toutes). Un nom cité mais non joint bloque le lancement.
- **Scénarios** : la chaîne d'étapes, en glisser-déposer. Une étape cible une requête, une séquence ou une **capability**, de **n'importe quelle solution** — un même scénario peut lire chez l'une et écrire chez l'autre. Donnez un alias à une valeur de la réponse (`teamId`) pour qu'une étape suivante la réutilise.

## Toolbox
<!-- guide: id=toolbox; route=/toolbox; tour=nav-toolbox -->
Des outils autonomes pour vos données : formater, convertir en CSV, tester un chemin JSON, dédoublonner, comparer deux contenus.

- **Formatter JSON / XML** : mise en forme, validation, correction automatique du JSON.
- **JSON / XML → CSV** : aplatit objets et tableaux, compatible Excel.
- **Testeur JSONPath** : évalue vos expressions en direct.
- **Qualité de données** : regroupe les valeurs proches (fautes, casse) pour les corriger.
- **Comparateur** : compare deux contenus — collés, importés ou récupérés par un appel API — clé par clé pour du JSON, ou **ligne à ligne côte à côte**. Le ligne à ligne aligne les deux versions, hachure ce qui n'existe que d'un côté et surligne seulement les caractères modifiés. **Ignorer la mise en forme** (actif par défaut) fait abstraction de l'indentation et des espaces d'un JSON, sans jamais masquer une vraie différence ; **Différences uniquement** replie les lignes identiques, dépliables d'un clic.
- Vos données ne quittent pas le poste ; une étoile épingle vos outils favoris.

## Client actif
<!-- guide: id=activeClient; tour=active-client -->
Choisissez une fois, en haut de l'écran, le client sur lequel vous travaillez : l'accueil, la supervision, les opérations en masse et les visualiseurs n'affichent alors que ses environnements.

- Changer de client efface l'environnement choisi sur un écran : rien ne part par erreur vers le tenant d'un autre client.
- Ouvrir un client (sa carte, ou la recherche) en fait le client actif ; ses trois plus récents remontent en tête de liste.
- **Tous les clients** lève le filtre. Le comparateur d'environnements reste ouvert à tous les clients par **Autre client…**, et propose les paires du client actif sur une même solution.

## Recherche globale
<!-- guide: id=search; tour=header-search -->
Trouvez un client, un environnement, un écran, une solution, une requête, une procédure ou un outil depuis n'importe quel écran : `Ctrl K` (ou `/`), ou un clic sur la zone de recherche.

- Les résultats sont **groupés** (Clients, Environnements, Écrans, Actions, puis les contenus de configuration) ; ceux qui commencent par votre saisie remontent en premier.
- Un environnement se lit *Solution · classe*, avec le tenant, le client et le dernier état de santé en dessous.
- **Agir sans ouvrir** : le résultat en surbrillance affiche ses actions — *Lancer la supervision* et *Vérifier* sur un environnement, *Rendre actif* sur un client. `Tab` les parcourt, `Entrée` exécute celle choisie (ou ouvre le résultat).
- Zone vide, la palette liste vos éléments **récents** et les actions, comme vérifier tous les environnements du client actif.

## Console d'activité
<!-- guide: id=console; tour=console -->
Le journal de ce que fait l'application : contrôles de santé, exécutions d'API, détections de champs.

Dépliez-la en bas de l'écran. Un badge signale les erreurs non lues. Identifiants et jetons n'y apparaissent jamais.

## Méthodes d'authentification
<!-- guide: id=authMethods; route=/admin/auth-methods -->
Décrivez une fois comment une plateforme s'authentifie, puis réutilisez cette méthode pour plusieurs solutions.

Un onglet du menu **Solutions**.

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

- **Choisissez la solution** en haut à droite : le sélecteur cherche parmi toutes les solutions et indique le nombre de requêtes de chacune.
- **Catalogue vide** : si la solution a un kit de plateforme (SailPoint ISC, Saviynt), la page propose de **l'installer** — elle liste les fonctionnalités qu'il débloque et montre ses dossiers dans l'arbre. Sans kit, parcourez les packs ; vous pouvez aussi importer une collection Postman ou partir d'une requête vierge.
- **Nouveau** (à côté du filtre) crée une requête ou un dossier, ou importe une collection Postman.

- **Requêtes** : méthode, chemin, paramètres, corps, pagination et **extraction** (les champs à garder, y compris `liste[].champ` dans une liste d'objets).
- **Séquences** : enchaînez une liste puis une requête par élément (liste → détail).
- **Capability** : liez une requête à un contrat de sortie ; « + » la crée sans quitter l'écran.
- **Dossiers et sous-dossiers** : rangez requêtes et dossiers au glisser-déposer, à n'importe quel niveau. Déposer au milieu d'un dossier le range dedans ; un dossier ne peut pas aller dans l'un de ses sous-dossiers. Supprimer un dossier ne supprime rien d'autre : son contenu remonte d'un niveau.
- **Importer une collection Postman** (v2.0 / v2.1) : déposez le `.json`, cochez les dossiers et requêtes à reprendre, ils arrivent rangés comme dans Postman. Le fichier n'est pas téléversé ; aucun jeton, en-tête d'authentification ni valeur de variable n'est repris (la solution fournit l'authentification) ; chaque `{{variable}}` devient un paramètre à renseigner à l'exécution. Un paramètre ou en-tête **désactivé** dans Postman devient un **filtre facultatif** (non envoyé s'il reste vide) ; un couple `offset` / `limit` pré-remplit la **pagination**. Un corps **form-data** devient un corps *Form-data (multipart)* ; un champ fichier devient un paramètre **Fichier**, à choisir au moment d'exécuter. Avant d'importer, un **encadré jaune** liste ce qui ne sera pas repris à l'identique et pourquoi ; « Ne montrer qu'elles » filtre l'arbre sur ces requêtes.
- **Après l'import**, rattachez les requêtes à des capabilities : les exemples de réponse de la collection proposent un contrat (noms et types de champs, détectés dans le navigateur). Une valeur sensible écrite en clair (mot de passe, jeton) devient un paramètre, jamais importée.
- **Téléverser un fichier** : déclarez un paramètre de type *Fichier* et mettez-le seul en valeur d'un champ du corps *Form-data* (`document` = `{doc}`). Le fichier se choisit à l'exécution ; il n'est jamais enregistré.
- Duplication, confirmation avant les appels sensibles.

## Capabilities
<!-- guide: id=capabilities; route=/admin/api-capabilities -->
Un contrat de sortie nommé (par exemple `sources.list`) que tableaux de bord et outils consomment, quelle que soit la plateforme.

Un onglet du menu **Catalogue d'API**.

- **Détecter les champs** exécute une requête et propose les champs trouvés : noms et types seulement, jamais les valeurs.
- Une liste d'objets est décrite élément par élément : `conditions[].attribute`.

## Modèle d’identité SailPoint ISC
<!-- guide: id=iscIdentity; route=/visualizers/isc-identity; tour=nav-isc-identity -->
Comment chaque attribut d’identité est calculé, depuis quelles sources, et où il est provisionné — lu directement sur un tenant SailPoint ISC.

- **Rattacher** : dans Configuration › Solutions, choisissez le visualiseur « Modèle d’identité ISC » pour votre solution SailPoint ISC. Ses environnements proposent alors le raccourci depuis les cartes et la fiche du client, et le visualiseur ne liste qu’eux.
- **Préparer** : choisissez l’environnement, puis l’onglet **Appels API**. Le visualiseur lit le tenant uniquement par le catalogue d’API ; **Ajouter les appels manquants** les crée dans la solution (dossier « Identity model (visualizer) »), modifiables ensuite comme toute requête. Les appels que vous aviez déjà sont conservés.
- **Charger le modèle** lit sources, schémas, profils d’identité, attributs d’identité, transforms, politiques de provisioning (tous les usages), synchronisation d’attributs et règles. Le code des règles cloud vient d’un export SP-Config (droit `sp:config:read`). Rien n’est écrit sur le tenant ni sur le poste : le modèle reste en mémoire jusqu’à la fermeture.
- **Flux** : cinq couloirs, de l’attribut de compte source au compte cible. Cliquez un attribut, un transform ou une règle : son lignage reste éclairé, le panneau explique en clair comment il est calculé (par profil d’identité) et où il est provisionné. Filtres : profil d’identité, et une couche par usage (création, mise à jour, activation, désactivation…, synchronisation).
- **Focus** : pendant une sélection, un bandeau en haut du canevas propose **Estomper les autres** (par défaut) ou **Masquer les autres** — seul le lignage reste affiché, recadré à un zoom lisible. Touche `H` pour basculer, `Échap` pour effacer ; le choix est mémorisé.
- **Rechercher** (touche `/`) : noms d’attributs, transforms, règles, et jusqu’au contenu des définitions (« @acme.com »). Les questions « où est provisionné email » ou « comment est calculé department » donnent directement la réponse.
- **Matrice** : une ligne par attribut d’identité, d’où il vient et où il va ; un clic ouvre l’élément dans le flux, **Exporter en CSV** pour vos documents de conception.
- **Contrôles** : attributs jamais alimentés, allers-retours (écrit sur une cible puis relu), attribut absent du schéma de sa source, transform introuvable, règle dont certaines entrées ne peuvent pas être lues.

## Tableaux de bord
<!-- guide: id=dashboards; route=/admin/dashboards; tour=nav-dashboards -->
Composez des widgets (tuile, jauge, camembert, barres, tableau), puis assemblez-les en tableaux de bord par solution.

- **Critères** : filtrez les lignes avant le calcul (`equals`, `contains`, supérieur à…). Un **critère sur une liste** teste les champs d'un même élément.
- **Critères de date** : `today - 30d`, `now - 12h`, `today - 1mo`. Le bouton « ? » détaille les conventions.
- **Correspondances** : traduisez `1` / `0` en « OK » / « En échec » avec une **sévérité** — Bon, Neutre, Attention, Sérieux ou Critique — qui colore la part ou la tuile. Choisissez un champ ayant une correspondance comme **champ de sévérité** pour teinter aussi les lignes de la vue détaillée.
- **Conformité** : un sens (plus bas = mieux, ou l'inverse) et deux seuils.
- Aperçu sur un environnement de référence avant la diffusion en Supervision.

## Modèles de matrice
<!-- guide: id=matrixTemplates; route=/admin/flow-matrix-templates -->
Des architectures types réutilisables pour démarrer la matrice de flux d'un client.

Créez-les ici, ou depuis une matrice existante avec « Définir comme modèle ». Appliquer un modèle remplace le contenu de la matrice.

Un modèle s'édite comme une matrice : zones imbriquées, clic pour modifier un système ou une connexion, tracé d'une connexion à la souris, import/export Excel.

## Packs
<!-- guide: id=packs; route=/admin/packs -->
Des configurations prêtes à l'emploi, installées en une fois : méthode d'authentification, solution, appels d'API, tableaux de bord, procédures.

Un onglet du menu **Solutions**.

- **Intégrés** : les kits SailPoint ISC et Saviynt EIC.
- **Registre** : des packs publiés dans un dépôt public. Collez l'adresse de son *index.json* ; le serveur télécharge chaque pack, vérifie son empreinte avec l'index et le valide avant de vous le montrer.
- **Installer** ou **Mettre à jour** ouvre l'aperçu de l'import, pack chargé : vous voyez chaque objet et décidez de chaque conflit avant que rien ne soit écrit. La version installée est notée, et une plus récente est signalée.
- Pour publier le vôtre : **Import / Export › Export**, activez **Enregistrer comme pack du marché**, puis ajoutez le fichier au registre. Un pack ne contient jamais de client, d'environnement ni d'identifiants.

## Import / Export
<!-- guide: id=importExport; route=/admin/import-export -->
Partagez vos configurations sous forme de package JSON — jamais les identifiants.

Un onglet du menu **Paramètres**.

- **Export** : ajoutez des objets au panier (type, filtre, case d'en-tête pour tout sélectionner) ; leurs dépendances suivent automatiquement.
- **Import** : un aperçu signale les conflits ; pour chacun, choisissez d'ignorer, de remplacer ou de dupliquer.

## Paramètres
<!-- guide: id=branding; route=/admin/settings; tour=nav-settings -->
L'apparence et le comportement de l'application, l'assistant, et l'import / export des configurations : un menu, trois onglets.

- **Apparence** : cinq couleurs proposées ou la vôtre (elle teinte aussi la barre latérale et le bandeau de l'accueil), trois niveaux de contraste, logo.
- **Exécution** : méthodes HTTP qui demandent une confirmation, plafond d'items récupérés, lignes par page, parallélisme de la supervision et des opérations en masse.
- Une ligne par réglage, avec un **index à gauche** : tapez dans *Trouver un réglage* pour filtrer, cliquez une entrée pour y aller. Le ⓘ à côté d'un réglage l'explique en détail.
- Les modifications attendent dans une **barre d'enregistrement** qui les liste : **Enregistrer** ou **Annuler**. La couleur s'affiche dans un **aperçu**, le contraste s'applique aussitôt et revient en arrière si vous annulez ou quittez. Le logo s'enregistre dès le téléversement.
- **Rétablir les valeurs par défaut** (dernière section) remet la couleur, le contraste, le logo et les réglages d'exécution à leur valeur d'origine ; l'assistant et le registre de packs ne sont pas touchés.
- Le thème clair / sombre, le **style**, la langue et le **zoom** se règlent dans le menu **Affichage**, en bas de la barre latérale. Le style est un choix personnel, propre à ce poste : **Minuit** suit la couleur principale, **Aurore** (sarcelle vers violet, bandeau animé) apporte sa propre couleur. Le zoom s'ajuste aussi au clavier et à la souris : `Ctrl + molette`, `Ctrl +`, `Ctrl -`, et `Ctrl 0` pour revenir à 100 %.

## Dupliquer un objet
<!-- guide: id=duplicate -->
Le bouton « Dupliquer » crée une copie prête à modifier : widget, tableau de bord, requête, séquence, capability, procédure, modèle de matrice, méthode d'authentification, Solution.

La copie reprend la version **enregistrée** : enregistrez d'abord vos modifications. Une requête ou une séquence copiée n'implémente aucune capability, et un widget copié n'est ajouté à aucun tableau de bord.

**Dupliquer une Solution** copie tout ce qui la décrit : URL, logo, catalogue d'API (dossiers, requêtes, séquences), widgets, tableaux de bord et procédures. Choisissez la méthode d'authentification de la copie :
- **utiliser la même** : les deux Solutions la partagent, la modifier les affecte toutes les deux ;
- **la dupliquer** : la copie reçoit sa propre méthode, modifiable sans toucher à l'original.

Les environnements des clients, et leurs credentials, ne sont jamais copiés.

## Guide d'aide
<!-- guide: id=guide; route=/guide; tour=nav-guide -->
Ce guide, toujours accessible en bas de la barre latérale, et la visite guidée à relancer quand vous le souhaitez.
