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
  'authMethods': {
    Lang.fr: '{n} méthode(s) d’authentification',
    Lang.en: '{n} authentication method(s)',
  },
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
