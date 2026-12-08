# IGA Onboarding Toolkit — Spécification

> Document de cadrage et de trace contextuelle.
> Objet : outiller l'embarquement d'applications au sein d'une plateforme IGA (SailPoint, Saviynt, Usercube, Memority) lors des ateliers de cadrage avec le client.
> Statut : v0.4 — brouillon de travail. Mise à jour : 2026-08-26.

---

## 1. Objet & contexte

Lors de l'intégration d'une solution d'Identity Governance & Administration (IGA), les consultants doivent **embarquer les applications** du client : les interconnecter à la plateforme et gérer le cycle de vie des comptes rattachés aux identités (réconciliation, provisioning, JML). En amont, cet embarquement passe par des **ateliers de cadrage** avec le client. À l'issue de ces ateliers, on connaît les prérequis d'interface (application connectée ou non, droits portés par un annuaire, ports et flux à ouvrir, compte de service, etc.).

Le **IGA Onboarding Toolkit** vise à outiller et homogénéiser cet exercice. Il se compose de trois volets, restitués dans l'outil sous forme de trois onglets :

1. **Démarche** — le pourquoi de l'embarquement, les gains, les principes, et le cycle d'embarquement étape par étape.
2. **Atelier** — le référentiel des questions à poser et la logique de branchement (l'arbre de décision), jouable en séance, qui pré-remplit la fiche.
3. **Fiche récapitulative** — synthèse normée qui vaut **contrat d'interface** (rendue à côté de l'atelier, exportable).

À cela s'ajoute une **brique de configuration** (§8) qui rend l'ensemble paramétrable par l'équipe.

---

## 2. Principes directeurs

- **Le fond avant le contenant.** Le vrai actif réutilisable n'est pas l'outil mais le **référentiel structuré** : la taxonomie des questions, la logique décisionnelle, le schéma de la fiche. Le format reste interchangeable.
- **Trois volets, trois natures.** La démarche est un contenu de référence *stable*. L'atelier est le cœur *interactif*. La fiche est un *livrable de sortie* normé, versionné, validé humainement.
- **Réutilisation de l'existant d'abord.** Avant de spécifier une nouvelle interface, vérifier si un **connecteur ou un compte de service existant** peut être réutilisé/étendu (premier levier d'économie).
- **Branchement souple, pas verrou.** L'outil *recommande* les questions pertinentes selon les réponses ; le consultant garde la main, saute ou parque une question. Un atelier n'est jamais linéaire.
- **Assumer l'incomplétude.** Une part importante des réponses est « à confirmer ». La fiche intègre une section **Hypothèses & points ouverts** de premier plan.
- **Configurable par l'équipe.** Le référentiel (questions, cheminement, options, conséquences) est éditable sans développement, et exportable pour réintégration dans le SI / l'application interne (§7).
- **Cohérence avec l'outil hôte.** Le toolkit a vocation à être **intégré dans l'application interne existante**. Il doit donc adopter la **charte graphique et visuelle de cet outil** (design system, tokens de couleur, typographie, composants) plutôt qu'introduire une palette parallèle qui fragmenterait l'expérience globale (§9).

---

## 3. Décisions de cadrage

| Sujet | Décision | Portée |
|---|---|---|
| Niveau d'ambition v1 | **Hybride ciblé** : référentiel + arbre interactif pré-remplissant une fiche exportable + modèle de fiche | Interactivité concentrée là où elle compte |
| Périmètre produit | **Générique d'abord** : tronc commun agnostique | Spécialisation par produit ultérieure |
| Usage cible | **En direct face client** pendant l'atelier | Fluidité, navigation libre, synthèse temps réel, parcage |
| Section « Hypothèses & points ouverts » | **Confirmée**, de premier plan | — |
| **Brique de configuration** | **Ajoutée** : questions, cheminement, options et conséquences éditables par l'équipe (§8) | Piloté par un fichier de configuration JSON |
| Onglet **Démarche** | **Ajouté** : pourquoi, gains, principes, étapes a→f (§4) | — |
| **Génération spécifique par produit** | **Reportée** (à traiter ultérieurement) | Après tests réels |

**Trajectoire.** Socle (référentiel + schéma de fiche + configuration) → prototype jouable → test sur 1-2 embarquements réels → décision d'industrialisation / spécialisation produit.

---

## 4. Volet 1 — La démarche d'embarquement

> **Clarification (challenge).** On distingue désormais deux échelles de temps à ne pas confondre :
> - le **cycle d'embarquement** (ci-dessous, étapes a→f) : le déroulé *projet*, de la qualification à l'hypercare ;
> - la **trame de l'atelier** (§5) : l'ordre des *blocs de questions* posés pendant l'atelier de qualification (étape a).
> L'atelier de qualification (a) est donc *une* étape du cycle ; c'est celle qu'outille l'onglet Atelier.

### 4.1 Pourquoi embarquer une application dans l'IGA

Centraliser et maîtriser le cycle de vie des comptes rattachés aux identités, plutôt que le laisser éclaté et géré à la main application par application. On y gagne en **maîtrise du risque d'accès**, en **automatisation** (JML), en **traçabilité** et en **conformité**.

### 4.2 Gains associés (renforcés si l'application est connectable)

- **Provisioning / déprovisioning automatique** : les comptes sont créés, modifiés et surtout **désactivés à temps** (départs), réduisant les comptes orphelins.
- **Réconciliation continue** : détection des écarts entre l'état réel de l'application et l'état attendu.
- **Moindre privilège** appliqué et vérifiable : on n'attribue que les accès nécessaires, et on peut le prouver.
- **Revue périodique des accès** (certification) : campagnes de recertification par les propriétaires, obligation récurrente rendue tenable.
- **Self-service des demandes d'accès** avec workflow d'approbation, et **règles d'attribution automatiques** pour les accès de base.
- **Conformité & audit** : piste d'audit centralisée, réponse facilitée aux exigences réglementaires.

Point de vigilance : si l'application n'est **pas connectable**, une partie de ces gains (provisioning automatique, réconciliation continue) n'est pas atteignable ; on vise alors un mode semi-automatique (demande + geste manuel outillé, ou fichier).

### 4.3 Principes structurants

- **Moindre privilège** : n'attribuer que le strict nécessaire ; privilégier des rôles/paquets d'accès plutôt que des permissions au cas par cas.
- **Revue périodique des accès** : toute application embarquée entre dans le périmètre des campagnes de recertification.
- **Traçabilité & séparation des tâches** : qui a demandé, approuvé, provisionné ; séparation des rôles sensibles.

### 4.4 Le cycle d'embarquement — étapes a→f

- **a. Atelier de qualification technico-fonctionnelle** de l'application (c'est l'onglet Atelier : nature, droits, connectivité, comptes de service, échanges, JML, gouvernance).
- **b. Démarrage de l'intégration** : fourniture des prérequis (par le client) et définition du **modèle de permissions** — pour les demandes d'accès et les **règles d'attribution automatiques**.
- **c. Intégration en environnement de développement** : réalisation des **tests usine**.
- **d. Phase de recette** : recette fonctionnelle et **ajustements**.
- **e. Préparation au déploiement** : mise en production, **ouverture de service**.
- **f. Hypercare** post go-live : accompagnement rapproché et stabilisation.

---

## 5. Volet 2 — Référentiel de questions & arbre de décision

Présenté par blocs (= la trame de l'atelier de qualification, étape a). Pour chaque bloc : **questions clés** puis **logique de branchement / conséquences**. Cette logique alimente les *prérequis client* et les *ateliers à planifier* de la fiche.

### 5.1 Axe pivot : le mode de gestion actuel des droits

C'est l'aiguillage principal, posé tôt car il commande le mode d'interconnexion.

Questions clés :
- Comment sont créés/attribués aujourd'hui les comptes et les droits dans cette application ?
- Si la gestion est manuelle (via demande), **que fait concrètement le propriétaire de la tâche ensuite** ? (groupe AD ? création en base ? saisie d'un formulaire applicatif ?)

| Réponse « qui/comment » | Mode d'interconnexion cible |
|---|---|
| Ajout de groupe dans l'annuaire (AD/Entra/LDAP) | Connecteur **annuaire** |
| Action directe en base | Connecteur **base de données** |
| Appel d'API / webservice | Connecteur **API/webservice** (REST/SOAP) |
| Traitement via ticket / service desk | Connecteur **Ticketing** |
| Aucun moyen d'interconnexion | **Extraction / import de fichier** (S3, répertoire, import manuel) |

### 5.2 Nature de l'application

- SaaS ou on-premise ? Connectable (API, DB, LDAP, SCIM, fichier) ou non ?
- Éditeur du marché ? **Connecteur standard** existant ? **API** exposées ?

Branchement :
- **Non connectable** → mode manuel / semi-automatique → fichier (cf. 5.1).
- **SaaS** → a priori pas d'ouverture de flux entrante ; chercher d'abord un connecteur standard, sinon interroger les API.
  > **Challenge.** « SaaS = pas de flux » n'est vrai que si le point d'accès IGA est joignable publiquement. Réserves : IGA on-premise devant sortir vers le SaaS (egress) ; et **allow-listing de l'IP d'égress** de l'IGA côté SaaS. À vérifier.
- **API existantes** → le client fournit **documentation + point de contact**. **Sinon**, rapprochement éditeur pour développer/mettre à disposition des API.

### 5.3 Gestion & modèle des droits

- Droits portés par un **annuaire** (AD/LDAP) ou en propre ?
- Modèle **RBAC / rôles applicatifs** ? Granularité (comptes, groupes, rôles, permissions fines) ?
- **Attribution des permissions : manuelle, automatique (par règles) ou mixte ?** *(nouveau)*
- **Un modèle de rôles / règles d'affectation est-il déjà défini ?** *(nouveau)*

> **Conséquence (nouveau).** Dès qu'une part d'attribution **automatique** est visée (ou un modèle RBAC) **sans modèle de rôles déjà défini**, il faut **planifier un atelier de modélisation** : co-construire avec le client le *rôle model* et les **règles d'affectation automatiques**, qui serviront aux demandes d'accès et au provisioning. Cet atelier devient un prérequis de l'étape b du cycle. Le mode manuel n'échappe pas au sujet : il faut alors documenter le geste réalisé et les paquets de droits demandables.

### 5.4 Sources & réconciliation

- Application **autoritative** sur certaines données ? Fréquence, **format d'export**, **clé de corrélation** identité ↔ compte.

### 5.5 Connectivité & prérequis techniques

> Le type de connecteur **découle** des blocs amont ; ce bloc en **détaille les prérequis**, par mode résolu.

**a) Annuaire (AD / Entra / LDAP)** — Le connecteur est-il déjà en place ? *Oui* → **extension des permissions du compte de service existant**. *Non* → interface complète (port, éventuel composant de provisioning, compte de service, certificat machine). Prérequis client : droits de gestion des groupes AD pour le compte de service ; **liste des groupes AD cibles + Distinguished Names**.

**b) On-premise** — Ouverture de flux IGA ↔ SI client (VPN, appliance, SaviyntConnect, VPC Peering…). Client fournit : IP cible, protocole (API : HTTPS/443), compte de service, certificats, **preuve de connectivité point à point**.

**c) Webservices** — Compte de service + API. SOAP → **WSDL** ; REST → **endpoints** d'autorisation (+ méthode : Basic / OAuth2 / JWT), de lecture et d'écriture.

**d) Base de données** — Flux vers la base ; URL, port, nom, **type de SGBD** (driver à importer), certificat, compte de service.

**e) Ticketing / Service Desk** — Exemple de ticket + informations à renseigner.

**f) Fichier** — Bucket S3 / dépôt sur répertoire / import manuel.

### 5.6 Compte de service — existe-t-il ? Privilèges, rotation du secret, coffre-fort, propriétaire.

### 5.7 Cycle de vie (JML) — Déclencheurs arrivée / mobilité / départ ; délais ; workflow ; comptes **orphelins / non corrélés** ; **statut** des comptes (utile hors AD/manuel) ; **date de dernière connexion** → politique de **dormance** (désactivation après X semaines).

### 5.8 Provisioning — Sens (lecture / réconciliation / provisioning complet) ; synchrone / lot / fichier ; **opérations** (create/update/enable/disable/delete).

### 5.9 Gouvernance — Propriétaire applicatif, **campagnes de revue**, criticité / classification.

---

## 6. Volet 3 — Fiche récapitulative / Contrat d'interface

Champs normés pré-remplis par l'atelier ; document contractuel validé humainement.

Sections : **Identité & gouvernance** · **Mode d'intégration** (connecté/non, mode résolu, connecteur/compte réutilisé) · **Architecture & flux** (source, cible, IP, port, sens, chiffrement, composants, preuve de connectivité) · **Compte de service & secrets** · **Données & échanges** (réconciliation, clé de corrélation, sens et opérations de provisioning) · **Cycle de vie (JML)** · **Prérequis à la charge du client** *(check-list actionnable — sortie principale)* · **Ateliers à planifier** *(dont l'atelier de modélisation des rôles/règles)* · **Hypothèses & points ouverts** *(confirmée, de premier plan)* · **Validation** (rédacteur, date, version, signature client).

---

## 7. Brique de configuration *(nouveau — §ajouté à la demande)*

Objectif : **donner la main à l'équipe** pour configurer l'embarquement applicatif sans développement — les **questions**, le **cheminement** (branchement), les **options** et les **conséquences** (prérequis / ateliers déclenchés).

### 7.1 Modèle piloté par configuration

L'outil ne code plus le référentiel « en dur » : il lit un objet de **configuration JSON** unique qui décrit tout. Éditer la configuration reconfigure l'atelier, l'arbre et les conséquences.

Structure de la configuration :

- **`blocks`** — les blocs de l'atelier : `id`, numéro, phase, titre, indicateur *pivot*, description.
- **`questions`** — pour chaque question : `id`, bloc de rattachement, libellé, aide, **type** (`single` / `multi` / `yesno` / `text`), **options** (valeur → libellé), **branchement** `showIf` (n'afficher que si telle question vaut telle(s) valeur(s)), indicateur `derive` (la réponse résout le *mode d'interconnexion*).
- **`modes`** — la table des modes d'interconnexion (clé → libellé), pour l'étiquette affichée dans la fiche.
- **`rules`** — les **conséquences** : chaque règle porte un texte (prérequis ou atelier) et une liste de **conditions** (`question = valeurs`) combinées en ET ; la règle se déclenche quand toutes ses conditions sont satisfaites, et son texte s'ajoute à la check-list de la fiche.
- **`demarche`** — le contenu de l'onglet Démarche (pourquoi, gains, principes, étapes a→f), lui aussi éditable.

### 7.2 Ce qui est éditable, et comment

Dans l'onglet **Configuration** : ajouter / modifier / supprimer des **blocs** et des **questions** ; définir les **options** ; poser le **cheminement** (question conditionnée par une réponse) ; écrire les **règles de conséquence** (conditions → prérequis/atelier). Un mode **JSON brut** sert d'échappatoire et de format d'échange.

### 7.3 Portabilité

La configuration s'**exporte / s'importe en JSON**, indépendamment des réponses d'un atelier. C'est le format pivot destiné à être **réintégré dans l'application interne en cours de développement** : la page HTML autonome sert de référence exécutable du modèle, et le JSON en est le contrat de données.

---

## 8. Points de vigilance (synthèse des challenges)

- **« SaaS = pas de flux »** : nuance selon la localisation de l'IGA et l'allow-listing d'IP côté SaaS.
- **Mode de gestion actuel des droits = axe pivot** : à poser tôt.
- **Réutilisation avant création** : tester l'existence d'un connecteur / compte de service réutilisable avant de spécifier une interface complète.
- **Cycle projet ≠ trame d'atelier** : les étapes a→f (projet) ne sont pas les blocs de questions (atelier de qualification) ; l'atelier n'est que l'étape a.
- **Attribution automatique = atelier de modélisation** : viser des règles d'affectation sans rôle model défini crée une dépendance amont (étape b) à ne pas sous-estimer.
- **Générique d'abord** : composants nommés (IIQ/ISC, SaviyntConnect…) = exemples produit, traités comme points de variation.

---

## 9. Design de l'application

Le rendu est un livrable à part entière : l'outil est manipulé **en direct devant le client**, il doit donc inspirer le sérieux d'un instrument technique, rester lisible et fluide, et éviter l'esthétique « générée par IA » (cartes toutes arrondies et ombrées, tout au même poids visuel, décor gratuit).

> **Priorité — intégration dans l'outil hôte.** Cette brique n'est pas une application isolée : elle s'inclut dans l'application interne déjà en place. La règle qui prime sur tout ce qui suit est donc de **respecter la charte graphique et visuelle de l'outil hôte** — ses tokens de couleur, sa typographie, ses composants et ses règles d'espacement. Les choix ci-dessous (palette pétrole/ardoise, IBM Plex, etc.) décrivent la **version standalone de référence** ; à l'intégration, ils sont **subordonnés à la charte hôte** et servent uniquement de repli/documentation. On **mappe** les rôles (fond, surface, accent, sémantique d'état) sur les tokens de l'application plutôt que d'introduire une palette parallèle qui réduirait la cohérence de l'ensemble. Voir §9.7.

### 9.1 Parti pris « standalone »

- **Un seul fichier HTML autonome**, sans backend ni build : ouvrable par double-clic, **fonctionnel hors-ligne** (essentiel en clientèle où le réseau est restreint). Seules les polices sont chargées en ligne, avec repli sur la pile système si indisponibles.
- **Aucune donnée envoyée** : tout reste dans le navigateur. La configuration et l'état d'un atelier sont conservés localement (localStorage) et **exportables / importables en JSON**.
- **Portable** : la logique est pilotée par l'objet `CONFIG` (§7), pensé comme contrat de données réintégrable dans l'application interne.

### 9.2 Identité visuelle *(version standalone — subordonnée à la charte hôte, cf. 9.7)*

- **Traitement « instrument technique »** : sobre, précis, professionnel, sans grand hero ni fioritures.
- **Palette pétrole / ardoise** : neutres choisis avec un léger biais chromatique (pas de gris par défaut), un **accent unique** (pétrole/teal), et des **couleurs sémantiques distinctes de l'accent** pour encoder l'état — répondu / à confirmer (ambre) / manquant, prérequis vs atelier.
- **Choix anti-template** : cartes de questions **allégées en filets fins** plutôt qu'en ombres marquées, réservant l'élévation à la fiche (le document). Hiérarchie typographique affirmée. Rayons et espacements resserrés pour un ressenti plus « outil » que « landing page ».
- **La structure encode le sens** : numérotation des blocs, marqueur *pivot* sur le bloc déterminant (léger filet d'accent), frise réellement séquentielle pour le cycle a→f (l'ordre y porte de l'information).

### 9.3 Typographie *(version standalone — cf. 9.7)*

- **IBM Plex Sans** pour l'interface et les titres ; **IBM Plex Mono** pour les données techniques (identifiants de questions, ports, DN, endpoints), les étiquettes en petites capitales espacées et les valeurs de la fiche. Échelle de type définie et tenue ; repli système déclaré.

### 9.4 Information design & ergonomie

- **Outil qu'on opère, pas un document qu'on lit** : la **synthèse (fiche) est placée à côté du détail** et se construit en temps réel.
- **État encodé par la forme** : pastilles de complétude par bloc sur le rail (vide / partiel / complet / à confirmer), question parquée virée à l'ambre, badges de comptage.
- **Navigation libre et non-linéaire** ; le rail permet de sauter d'un bloc à l'autre.
- **Mise à jour en place, sans re-render global** : sélectionner une réponse ne reconstruit pas la page — les questions conditionnelles **apparaissent / disparaissent** là où il faut, ce qui supprime le « saut » visuel et préserve le focus et le défilement.
- **Affordances de saisie** : halo de focus (`focus-within`) sur la question active, états de focus clavier visibles.

### 9.5 Animations — fluides et restreintes

- **Une seule courbe d'accélération partagée** (`ease-out` maison) pour la cohérence.
- Mouvements utiles uniquement : **apparition/disparition douce des questions conditionnelles**, transition d'onglet, **barre de progression** animée, micro-interactions discrètes au survol et au clic (léger enfoncement des options).
- **Pas de sur-animation** : l'excès de mouvement est l'un des marqueurs d'un rendu généré par IA — on privilégie la fluidité à la profusion.
- **`prefers-reduced-motion` respecté** : toutes les transitions et animations sont désactivées pour les utilisateurs concernés.

### 9.6 Thème & accessibilité

- **Thème clair / sombre** géré au niveau des tokens de couleur, avec les trois états (système, clair forcé, sombre forcé).
- Contrastes tenus dans les deux thèmes, focus clavier visibles, cibles cliquables confortables.

### 9.7 Intégration dans l'outil hôte & cohérence visuelle

L'intégration prime sur l'identité standalone. À la reprise dans l'application interne :

- **Adopter la charte de l'hôte, pas une palette à part.** Réutiliser le design system existant (tokens, échelle typographique, composants, rayons, espacements). Aucune couleur ni police « maison » du prototype ne doit survivre à l'intégration si l'outil hôte en fournit l'équivalent.
- **Mapper les rôles, pas les valeurs.** Le prototype expose des rôles clairs à raccorder aux tokens de l'hôte : fond / surface / surface secondaire, bordures, texte principal / atténué, **accent unique**, et **sémantique d'état** (répondu, à confirmer/ambre, manquant ; prérequis vs atelier). On branche ces rôles sur les variables de l'application ; c'est facilité par le fait que le prototype est déjà écrit en **variables CSS** (`--bg`, `--surface`, `--accent`, `--warn`…) : il suffit de les alimenter avec les tokens hôtes.
- **Conserver les invariants fonctionnels, pas le pixel.** Ce qui doit être préservé, ce sont les principes d'ergonomie (§9.4) et le comportement (mise à jour en place, cheminement conditionnel, parcage, sémantique d'état), pas l'apparence exacte du standalone.
- **Cohérence globale.** Le but est que l'utilisateur ne perçoive pas une « application dans l'application » : mêmes en-têtes, mêmes boutons, mêmes états, même densité que le reste de l'outil.
- **Typographie & icônes** alignées sur celles de l'hôte ; IBM Plex n'est qu'un repli si l'application n'impose pas de police.

En résumé : la version standalone est la **référence de comportement et de structure** ; son habillage est **remplacé** par la charte de l'outil hôte à l'intégration.

---

## 10. Prochaines étapes

1. Éprouver le référentiel et les règles sur 1-2 embarquements réels via l'outil.
2. Amender questions / cheminement / conséquences directement dans l'onglet Configuration.
3. Réintégrer la configuration JSON dans l'application interne.
4. **Habiller l'intégration aux tokens de la charte graphique de l'outil hôte** (§9.7) — remplacer la palette standalone.
5. Décider ultérieurement de la **génération spécifique par produit** (SailPoint / Saviynt / Usercube / Memority).
