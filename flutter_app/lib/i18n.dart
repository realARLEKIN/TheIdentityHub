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
        'Placez l’application à côté du dossier data/ de l’application actuelle, ou ouvrez son fichier app.db.',
    Lang.en:
        'Put the app next to the data/ folder of the current application, or open its app.db file.',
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
  'theme': {Lang.fr: 'Thème', Lang.en: 'Theme'},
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
