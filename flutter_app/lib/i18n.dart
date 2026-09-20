/// Libellés FR / EN de l'essai Flutter.
///
/// Volontairement sans `flutter_localizations` : l'essai ne traduit que ses propres libellés,
/// et une locale Material « fr » sans ses délégués ferait échouer MaterialApp.
enum Lang { fr, en }

const Map<String, Map<Lang, String>> _strings = {
  'home': {Lang.fr: 'Accueil', Lang.en: 'Home'},
  'clients': {Lang.fr: 'Clients', Lang.en: 'Clients'},
  'glance': {Lang.fr: 'En un coup d’œil', Lang.en: 'At a glance'},
  'readOnly': {
    Lang.fr: 'Base ouverte en lecture seule',
    Lang.en: 'Database opened read-only',
  },
  'openDb': {Lang.fr: 'Ouvrir une base…', Lang.en: 'Open a database…'},
  'noDbTitle': {Lang.fr: 'Aucune base trouvée', Lang.en: 'No database found'},
  'noDbHint': {
    Lang.fr:
        'Créez un dossier userdata/ à côté de l’application et copiez-y app.db et master.key depuis le dossier data/ de l’application actuelle — ou ouvrez directement son fichier app.db.',
    Lang.en:
        'Create a userdata/ folder next to the app and copy app.db and master.key into it from the current application’s data/ folder — or open its app.db file directly.',
  },
  'openError': {
    Lang.fr: 'Impossible d’ouvrir cette base',
    Lang.en: 'Unable to open this database',
  },
  'environments': {Lang.fr: 'Environnements', Lang.en: 'Environments'},
  'activeCount': {Lang.fr: '{n} actif(s)', Lang.en: '{n} active'},
  'solutions': {Lang.fr: 'Solutions', Lang.en: 'Solutions'},
  'authMethodsCount': {
    Lang.fr: '{n} méthode(s) d’authentification',
    Lang.en: '{n} authentication method(s)',
  },
  // --- Administration : solutions & méthodes d'authentification ---
  'administration': {Lang.fr: 'Administration', Lang.en: 'Administration'},
  'saved': {Lang.fr: 'Enregistré', Lang.en: 'Saved'},
  'remove': {Lang.fr: 'Retirer', Lang.en: 'Remove'},
  'mode': {Lang.fr: 'Mode', Lang.en: 'Mode'},
  'fields': {Lang.fr: 'Champs', Lang.en: 'Fields'},
  'solutionsDescription': {
    Lang.fr: 'Solutions IAM/IGA disponibles pour créer des environnements.',
    Lang.en: 'IAM/IGA solutions available to create environments.',
  },
  'noSolutions': {Lang.fr: 'Aucune solution pour l’instant.', Lang.en: 'No solutions yet.'},
  'newSolution': {Lang.fr: 'Nouvelle solution', Lang.en: 'New solution'},
  'editSolution': {Lang.fr: 'Modifier la solution', Lang.en: 'Edit solution'},
  'authMethodLabel': {Lang.fr: 'Méthode d’authentification', Lang.en: 'Authentication method'},
  'authMethodPlaceholder': {Lang.fr: 'Choisir une méthode', Lang.en: 'Choose a method'},
  'tenantUrlLabel': {Lang.fr: 'Format URL tenant', Lang.en: 'Tenant URL format'},
  'apiUrlLabel': {Lang.fr: 'Format URL API', Lang.en: 'API URL format'},
  'urlPlaceholdersHint': {
    Lang.fr:
        'Marqueurs disponibles : {tenant} (nom du tenant) et {demo}, remplacé par « -demo » pour les environnements cochés « tenant de démonstration ».',
    Lang.en:
        'Available placeholders: {tenant} (tenant name) and {demo}, replaced by "-demo" for environments flagged as demo tenants.',
  },
  'deleteSolutionTitle': {Lang.fr: 'Supprimer la solution « {name} » ?', Lang.en: 'Delete solution "{name}"?'},
  'deleteSolutionDescription': {
    Lang.fr: 'La solution sera définitivement supprimée.',
    Lang.en: 'The solution will be permanently deleted.',
  },
  'authMethods': {Lang.fr: 'Méthodes d’authentification', Lang.en: 'Authentication methods'},
  'authMethodsDescription': {
    Lang.fr: 'Catalogue réutilisable de méthodes d’authentification, sélectionnées par les Solutions.',
    Lang.en: 'Reusable catalog of authentication methods, selected by Solutions.',
  },
  'noAuthMethods': {
    Lang.fr: 'Aucune méthode d’authentification pour l’instant.',
    Lang.en: 'No authentication methods yet.',
  },
  'newAuthMethod': {Lang.fr: 'Nouvelle méthode', Lang.en: 'New method'},
  'editAuthMethod': {Lang.fr: 'Modifier la méthode', Lang.en: 'Edit method'},
  'authMethodNamePlaceholder': {
    Lang.fr: 'OAuth2 Client Credentials standard',
    Lang.en: 'Standard OAuth2 Client Credentials',
  },
  'modeLabel': {Lang.fr: 'Mode d’injection', Lang.en: 'Injection mode'},
  'mode_token_request': {Lang.fr: 'Requête + extraction de token', Lang.en: 'Token request + extraction'},
  'mode_basic': {Lang.fr: 'Basic Auth', Lang.en: 'Basic Auth'},
  'mode_custom': {Lang.fr: 'Custom (headers libres)', Lang.en: 'Custom (free-form headers)'},
  'fieldsTitle': {Lang.fr: 'Champs de credentials', Lang.en: 'Credential fields'},
  'addField': {Lang.fr: 'Ajouter un champ', Lang.en: 'Add a field'},
  'fieldKeyLabel': {Lang.fr: 'Clé', Lang.en: 'Key'},
  'fieldLabelLabel': {Lang.fr: 'Libellé', Lang.en: 'Label'},
  'secretLabel': {Lang.fr: 'Secret', Lang.en: 'Secret'},
  'requestTitle': {Lang.fr: 'Requête d’authentification', Lang.en: 'Authentication request'},
  'methodLabel': {Lang.fr: 'Méthode', Lang.en: 'Method'},
  'pathLabel': {
    Lang.fr: 'Chemin (relatif à l’URL API de la Solution)',
    Lang.en: 'Path (relative to the Solution’s API URL)',
  },
  'additionalHeadersLabel': {Lang.fr: 'Headers additionnels', Lang.en: 'Additional headers'},
  'addHeader': {Lang.fr: 'Ajouter un header', Lang.en: 'Add a header'},
  'headerLabel': {Lang.fr: 'Header', Lang.en: 'Header'},
  'valueTemplateLabel': {Lang.fr: 'Template de valeur', Lang.en: 'Value template'},
  'bodyTypeLabel': {Lang.fr: 'Type de body', Lang.en: 'Body type'},
  'bodyType_none': {Lang.fr: 'Aucun', Lang.en: 'None'},
  'bodyType_json': {Lang.fr: 'JSON brut', Lang.en: 'Raw JSON'},
  'bodyType_form_urlencoded': {Lang.fr: 'Form URL-encoded', Lang.en: 'Form URL-encoded'},
  'bodyContentLabel': {Lang.fr: 'Corps de la requête', Lang.en: 'Request body'},
  'extractionTitle': {Lang.fr: 'Extraction du token', Lang.en: 'Token extraction'},
  'tokenPathLabel': {Lang.fr: 'Chemin du token dans la réponse', Lang.en: 'Token path in the response'},
  'expiresPathLabel': {Lang.fr: 'Chemin de l’expiration (optionnel)', Lang.en: 'Expiration path (optional)'},
  'defaultTtlLabel': {Lang.fr: 'TTL par défaut (s)', Lang.en: 'Default TTL (s)'},
  'injectionTitle': {Lang.fr: 'Injection', Lang.en: 'Injection'},
  'healthCheckTitle': {Lang.fr: 'Endpoint de test (optionnel)', Lang.en: 'Test endpoint (optional)'},
  'healthCheckEnable': {Lang.fr: 'Activer un endpoint de test', Lang.en: 'Enable a test endpoint'},
  'healthCheckHint': {
    Lang.fr:
        'Appelé lors du health check pour confirmer qu’un appel API réel fonctionne, au-delà de l’authentification.',
    Lang.en: 'Called during the health check to confirm a real API call works, beyond authentication.',
  },
  'expectedStatusLabel': {Lang.fr: 'Statut attendu', Lang.en: 'Expected status'},
  'deleteAuthMethodTitle': {Lang.fr: 'Supprimer la méthode « {name} » ?', Lang.en: 'Delete method "{name}"?'},
  'deleteAuthMethodDescription': {
    Lang.fr: 'La méthode d’authentification sera définitivement supprimée.',
    Lang.en: 'The authentication method will be permanently deleted.',
  },
  'depSolutions': {Lang.fr: '{n} solution(s)', Lang.en: '{n} solution(s)'},
  'err_atLeastOneField': {Lang.fr: 'Au moins un champ est requis', Lang.en: 'At least one field is required'},
  'err_duplicateKeys': {Lang.fr: 'Les clés doivent être uniques', Lang.en: 'Keys must be unique'},
  'err_atLeastOneHeader': {Lang.fr: 'Au moins un header est requis', Lang.en: 'At least one header is required'},
  'err_positiveInteger': {Lang.fr: 'Entier positif attendu', Lang.en: 'Positive integer expected'},
  'err_httpStatus': {Lang.fr: 'Statut HTTP entre 100 et 599', Lang.en: 'HTTP status between 100 and 599'},
  'err_invalid': {Lang.fr: 'Valeur invalide', Lang.en: 'Invalid value'},
  // --- Catalogue d'API : capabilities ---
  'capabilitiesDescription': {
    Lang.fr: 'Contrats de sortie nommés, consommés par les tableaux de bord et les outils.',
    Lang.en: 'Named output contracts, consumed by dashboards and tools.',
  },
  'noCapabilities': {Lang.fr: 'Aucune capability pour l’instant.', Lang.en: 'No capabilities yet.'},
  'newCapability': {Lang.fr: 'Nouvelle capability', Lang.en: 'New capability'},
  'editCapability': {Lang.fr: 'Modifier la capability', Lang.en: 'Edit capability'},
  'keyLabel': {Lang.fr: 'Clé', Lang.en: 'Key'},
  'labelLabel': {Lang.fr: 'Libellé', Lang.en: 'Label'},
  'typeLabel': {Lang.fr: 'Type', Lang.en: 'Type'},
  'requiredLabel': {Lang.fr: 'Obligatoire', Lang.en: 'Required'},
  'kindLabel': {Lang.fr: 'Nature', Lang.en: 'Kind'},
  'kind_collection': {Lang.fr: 'Collection (lignes)', Lang.en: 'Collection (rows)'},
  'kind_item': {Lang.fr: 'Élément unique', Lang.en: 'Single item'},
  'kind_scalar': {Lang.fr: 'Valeur simple', Lang.en: 'Single value'},
  'contractTitle': {Lang.fr: 'Contrat de sortie', Lang.en: 'Output contract'},
  'contractHint': {
    Lang.fr: 'Les champs que produisent les requêtes qui implémentent cette capability.',
    Lang.en: 'The fields produced by the requests implementing this capability.',
  },
  'addContractField': {Lang.fr: 'Ajouter un champ', Lang.en: 'Add a field'},
  'implementations': {Lang.fr: 'Implémentations', Lang.en: 'Implementations'},
  'deleteCapabilityTitle': {Lang.fr: 'Supprimer la capability « {name} » ?', Lang.en: 'Delete capability "{name}"?'},
  'deleteCapabilityDescription': {
    Lang.fr: 'La capability sera définitivement supprimée.',
    Lang.en: 'The capability will be permanently deleted.',
  },
  'depRequests': {Lang.fr: '{n} requête(s)', Lang.en: '{n} request(s)'},
  'depSequences': {Lang.fr: '{n} séquence(s)', Lang.en: '{n} sequence(s)'},
  'err_invalidKey': {
    Lang.fr: 'Clé invalide (minuscules, chiffres, séparés par . _ ou -)',
    Lang.en: 'Invalid key (lowercase, digits, separated by . _ or -)',
  },
  'err_duplicateKey': {Lang.fr: 'Cette clé existe déjà', Lang.en: 'This key already exists'},
  'apiCatalog': {Lang.fr: 'Catalogue d’API', Lang.en: 'API catalog'},
  'sequences': {Lang.fr: '{n} séquence(s)', Lang.en: '{n} sequence(s)'},
  'capabilities': {Lang.fr: 'Capabilities API', Lang.en: 'API capabilities'},
  'dashboards': {Lang.fr: 'Tableaux de bord', Lang.en: 'Dashboards'},
  'widgets': {Lang.fr: '{n} widget(s)', Lang.en: '{n} widget(s)'},
  'procedures': {Lang.fr: 'Procédures', Lang.en: 'Procedures'},
  'matrixTemplates': {Lang.fr: 'Modèles de matrice', Lang.en: 'Matrix templates'},
  'flowMatrices': {Lang.fr: 'Matrices de flux', Lang.en: 'Flow matrices'},
  'customerMatrices': {Lang.fr: '{n} matrice(s) client', Lang.en: '{n} customer matrice(s)'},
  'envCount': {Lang.fr: '{n} environnement(s)', Lang.en: '{n} environment(s)'},
  'noClients': {Lang.fr: 'Aucun client', Lang.en: 'No customers'},
  'selectClient': {
    Lang.fr: 'Sélectionnez un client',
    Lang.en: 'Select a customer',
  },
  'noEnvironments': {
    Lang.fr: 'Aucun environnement',
    Lang.en: 'No environments',
  },
  'noMatrices': {Lang.fr: 'Aucune matrice', Lang.en: 'No matrices'},
  'solution': {Lang.fr: 'Solution', Lang.en: 'Solution'},
  'classification': {Lang.fr: 'Classification', Lang.en: 'Classification'},
  'tenant': {Lang.fr: 'Tenant', Lang.en: 'Tenant'},
  'status': {Lang.fr: 'Statut', Lang.en: 'Status'},
  'active': {Lang.fr: 'Actif', Lang.en: 'Active'},
  'inactive': {Lang.fr: 'Inactif', Lang.en: 'Inactive'},
  'demo': {Lang.fr: 'démo', Lang.en: 'demo'},
  'credentials': {Lang.fr: 'Credentials', Lang.en: 'Credentials'},
  'credOk': {Lang.fr: 'Lisibles', Lang.en: 'Readable'},
  'credNone': {Lang.fr: 'Aucun', Lang.en: 'None'},
  'credMissingKey': {Lang.fr: 'master.key absente', Lang.en: 'master.key missing'},
  'credUnreadable': {Lang.fr: 'Illisibles (clé différente)', Lang.en: 'Unreadable (different key)'},
  'theme': {Lang.fr: 'Thème', Lang.en: 'Theme'},
  // --- Clients & environnements (libellés repris de l'application web) ---
  'required': {Lang.fr: 'Obligatoire', Lang.en: 'Required'},
  'cancel': {Lang.fr: 'Annuler', Lang.en: 'Cancel'},
  'create': {Lang.fr: 'Créer', Lang.en: 'Create'},
  'save': {Lang.fr: 'Enregistrer', Lang.en: 'Save'},
  'edit': {Lang.fr: 'Modifier', Lang.en: 'Edit'},
  'delete': {Lang.fr: 'Supprimer', Lang.en: 'Delete'},
  'deleteEverything': {Lang.fr: 'Tout supprimer', Lang.en: 'Delete everything'},
  'saveFailed': {Lang.fr: 'Échec de l’enregistrement', Lang.en: 'Save failed'},
  'deleteFailed': {Lang.fr: 'Échec de la suppression', Lang.en: 'Deletion failed'},
  'newClient': {Lang.fr: 'Nouveau client', Lang.en: 'New client'},
  'editClient': {Lang.fr: 'Modifier le client', Lang.en: 'Edit client'},
  'newClientDescription': {
    Lang.fr: 'Renseignez les informations du client.',
    Lang.en: 'Enter the client’s information.',
  },
  'editClientDescription': {
    Lang.fr: 'Nom et description de ce client.',
    Lang.en: 'Name and description of this customer.',
  },
  'clientCreated': {Lang.fr: 'Client créé', Lang.en: 'Client created'},
  'clientUpdated': {Lang.fr: 'Client mis à jour', Lang.en: 'Client updated'},
  'clientDeleted': {Lang.fr: 'Client supprimé', Lang.en: 'Client deleted'},
  'deleteClientTitle': {Lang.fr: 'Supprimer le client « {name} » ?', Lang.en: 'Delete customer "{name}"?'},
  'deleteClientDescription': {
    Lang.fr: 'Le client sera définitivement supprimé.',
    Lang.en: 'The customer will be permanently deleted.',
  },
  'deleteBlocked': {
    Lang.fr:
        'D’autres objets dépendent de celui-ci. Les supprimer aussi est irréversible — les credentials associés seront définitivement perdus.',
    Lang.en:
        'Other objects depend on this one. Deleting them too is irreversible — associated credentials will be permanently lost.',
  },
  'cascadeLabel': {
    Lang.fr: 'Je comprends, supprimer aussi les objets listés',
    Lang.en: 'I understand, also delete the listed objects',
  },
  'depEnvironments': {
    Lang.fr: '{n} environnement(s) (et leurs credentials)',
    Lang.en: '{n} environment(s) (and their credentials)',
  },
  'depFlowMatrices': {Lang.fr: '{n} matrice(s) de flux', Lang.en: '{n} flow matrice(s)'},
  'newEnvironment': {Lang.fr: 'Nouvel environnement', Lang.en: 'New environment'},
  'editEnvironment': {Lang.fr: 'Modifier l’environnement', Lang.en: 'Edit environment'},
  'newEnvironmentDescription': {
    Lang.fr: 'Rattachez une solution à ce client et renseignez ses accès.',
    Lang.en: 'Attach a solution to this customer and fill in its access details.',
  },
  'editEnvironmentDescription': {
    Lang.fr: 'Laissez un champ secret vide pour conserver sa valeur actuelle.',
    Lang.en: 'Leave a secret field blank to keep its current value.',
  },
  'solutionPlaceholder': {Lang.fr: 'Choisir une solution', Lang.en: 'Choose a solution'},
  'classificationPlaceholder': {Lang.fr: 'Développement, Production…', Lang.en: 'Development, Production…'},
  'tenantLabel': {Lang.fr: 'Nom du tenant', Lang.en: 'Tenant name'},
  'demoTenantLabel': {Lang.fr: 'Tenant de démonstration', Lang.en: 'Demo tenant'},
  'demoTenantHint': {
    Lang.fr: 'Remplace {demo} par « -demo » dans les URL de la solution, pour tous les appels de cet environnement.',
    Lang.en: 'Replaces {demo} with "-demo" in the solution URLs, for every call made by this environment.',
  },
  'activeLabel': {Lang.fr: 'Environnement actif', Lang.en: 'Environment active'},
  'keepValue': {Lang.fr: 'Laisser vide pour conserver ({masked})', Lang.en: 'Leave blank to keep ({masked})'},
  'keyMissingCannotSave': {
    Lang.fr: 'master.key est absente à côté de la base : les credentials ne peuvent pas être chiffrés.',
    Lang.en: 'master.key is missing next to the database: credentials cannot be encrypted.',
  },
  'envCreated': {Lang.fr: 'Environnement créé', Lang.en: 'Environment created'},
  'envUpdated': {Lang.fr: 'Environnement mis à jour', Lang.en: 'Environment updated'},
  'unsavedTitle': {Lang.fr: 'Abandonner les modifications ?', Lang.en: 'Discard changes?'},
  'unsavedDescription': {
    Lang.fr: 'Cette saisie n’a pas été enregistrée. Elle sera perdue si vous fermez maintenant.',
    Lang.en: 'This entry has not been saved. It will be lost if you close now.',
  },
  'keepEditing': {Lang.fr: 'Continuer la saisie', Lang.en: 'Keep editing'},
  'discard': {Lang.fr: 'Abandonner', Lang.en: 'Discard'},
  'themeLight': {Lang.fr: 'Clair', Lang.en: 'Light'},
  'themeDark': {Lang.fr: 'Sombre', Lang.en: 'Dark'},
  'themeSystem': {Lang.fr: 'Système', Lang.en: 'System'},
  'languageName': {Lang.fr: 'Français', Lang.en: 'English'},
  'toggleSidebar': {Lang.fr: 'Afficher / masquer la barre latérale', Lang.en: 'Toggle sidebar'},
  'searchedIn': {Lang.fr: 'Emplacements recherchés', Lang.en: 'Locations searched'},
  'name': {Lang.fr: 'Nom', Lang.en: 'Name'},
  'description': {Lang.fr: 'Description', Lang.en: 'Description'},
  'homeDescription': {
    Lang.fr: 'Vos objets en un coup d’œil.',
    Lang.en: 'Your objects at a glance.',
  },
  'clientsDescription': {
    Lang.fr: 'Vos clients et leurs environnements.',
    Lang.en: 'Your customers and their environments.',
  },
  'clientDetailDescription': {
    Lang.fr: 'Fiche client et environnements associés.',
    Lang.en: 'Client record and associated environments.',
  },
  'envActiveCount': {Lang.fr: '{n} environnement(s) · {a} actif(s)', Lang.en: '{n} environment(s) · {a} active'},
  'descClients': {
    Lang.fr:
        'Vos clients, leurs environnements (un tenant par plateforme) et leurs identifiants, chiffrés sur le poste.',
    Lang.en:
        'Your customers, their environments (one tenant per platform) and their credentials, encrypted on your computer.',
  },
  'descSolutions': {
    Lang.fr: 'Une solution est un type de plateforme (SailPoint ISC, Saviynt…) : ses URL et sa méthode d’authentification.',
    Lang.en: 'A solution is a type of platform (SailPoint ISC, Saviynt…): its URLs and its authentication method.',
  },
  'descApiCatalog': {
    Lang.fr: 'Votre bibliothèque de requêtes et de séquences, exécutables sur n’importe quel environnement de la solution.',
    Lang.en: 'Your library of requests and sequences, runnable on any environment of the solution.',
  },
  'descCapabilities': {
    Lang.fr:
        'Un contrat de sortie nommé (par exemple sources.list) que tableaux de bord et outils consomment, quelle que soit la plateforme.',
    Lang.en:
        'A named output contract (for example sources.list) that dashboards and tools consume, whatever the platform.',
  },
  'descDashboards': {
    Lang.fr:
        'Composez des widgets (tuile, jauge, camembert, barres, tableau), puis assemblez-les en tableaux de bord par solution.',
    Lang.en: 'Build widgets (tile, gauge, pie, bars, table), then assemble them into dashboards per solution.',
  },
  'descProcedures': {
    Lang.fr: 'Vos procédures opératoires en Markdown, rangées par solution et par tags, imprimables en PDF.',
    Lang.en: 'Your operating procedures in Markdown, organised by solution and tags, printable to PDF.',
  },
  'descMatrixTemplates': {
    Lang.fr: 'Des architectures types réutilisables pour démarrer la matrice de flux d’un client.',
    Lang.en: 'Reusable reference architectures to start a customer’s flow matrix.',
  },
  'language': {Lang.fr: 'Langue', Lang.en: 'Language'},
};

/// Libellé traduit ; `{n}` est remplacé par [n] quand il est fourni.
String tr(Lang lang, String key, {int? n}) {
  final texte = _strings[key]?[lang] ?? key;
  return n == null ? texte : texte.replaceAll('{n}', '$n');
}

/// Vrai si chaque libellé existe dans toutes les langues (vérifié par les tests).
bool translationsComplete() =>
    _strings.values.every((m) => Lang.values.every((l) => (m[l] ?? '').isNotEmpty));
