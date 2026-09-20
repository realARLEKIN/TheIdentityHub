import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:sqlite3/sqlite3.dart';

import '../core/auth.dart';
import '../core/auth_definition_draft.dart';
import '../core/capability_draft.dart';
import '../core/crypto.dart';
import '../core/ids.dart';
import '../core/template.dart';

/// Décomptes de l'accueil — mêmes objets que `GET /api/home/summary` de l'application web.
class HubCounts {
  const HubCounts({
    required this.clients,
    required this.environnements,
    required this.environnementsActifs,
    required this.solutions,
    required this.authMethods,
    required this.apiRequests,
    required this.apiSequences,
    required this.capabilities,
    required this.dashboards,
    required this.widgets,
    required this.procedures,
    required this.flowMatrices,
    required this.flowMatrixTemplates,
  });

  final int clients;
  final int environnements;
  final int environnementsActifs;
  final int solutions;
  final int authMethods;
  final int apiRequests;
  final int apiSequences;
  final int capabilities;
  final int dashboards;
  final int widgets;
  final int procedures;
  final int flowMatrices;
  final int flowMatrixTemplates;
}

class ClientRow {
  const ClientRow({
    required this.id,
    required this.nom,
    required this.description,
    required this.environnements,
  });

  final String id;
  final String nom;
  final String? description;
  final int environnements;
}

/// État du credential d'un environnement, vu depuis cette application.
enum CredentialStatus {
  /// Déchiffré avec succès (la valeur n'est ni conservée ni affichée).
  ok,

  /// Aucun credential enregistré.
  none,

  /// `master.key` absente à côté de la base : impossible de déchiffrer.
  missingKey,

  /// Déchiffrement refusé (clé qui ne correspond pas, ou donnée altérée).
  unreadable,
}

class EnvironnementRow {
  const EnvironnementRow({
    required this.id,
    required this.solution,
    required this.classification,
    required this.tenant,
    required this.actif,
    required this.demo,
    required this.credential,
  });

  final String id;
  final String solution;
  final String classification;
  final String tenant;
  final bool actif;
  final bool demo;
  final CredentialStatus credential;
}

/// Contexte d'exécution d'un environnement — portage de `loadEnvironnementExecutionContext`.
class ExecutionContext {
  const ExecutionContext({
    required this.environnementId,
    required this.solutionId,
    required this.authDefinition,
    required this.credentials,
    required this.resolvedApiUrl,
    required this.envContext,
  });

  final String environnementId;
  final String solutionId;
  final AuthDefinition authDefinition;

  /// Credentials EN CLAIR : usage interne pour construire les en-têtes, jamais affichés.
  final Map<String, String> credentials;
  final String resolvedApiUrl;

  /// `tenant`, `classification`, `clientNom`, `solutionNom` — le contexte `env.*` du catalogue.
  final Map<String, String> envContext;
}

class ExecutionContextException implements Exception {
  ExecutionContextException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Champ obligatoire vide (nom, classification, tenant…) — [field] est la clé de libellé.
class FieldValidationException implements Exception {
  FieldValidationException(this.field);

  final String field;

  @override
  String toString() => 'Champ obligatoire : $field';
}

/// Objets rattachés à un client, qui empêchent sa suppression sans confirmation explicite.
class ClientDependents {
  const ClientDependents({required this.environnements, required this.flowMatrices});

  final int environnements;
  final int flowMatrices;

  bool get any => environnements > 0 || flowMatrices > 0;
}

/// Suppression refusée : des objets dépendent du client (même règle que le 409 du serveur).
class ClientHasDependentsException implements Exception {
  ClientHasDependentsException(this.dependents);

  final ClientDependents dependents;

  @override
  String toString() => 'Des objets dépendent de ce client';
}

class SolutionRow {
  const SolutionRow({
    required this.id,
    required this.nom,
    required this.formatUrlTenant,
    required this.formatUrlApi,
    required this.authDefinition,
    this.authMethodId = '',
    this.authMethodNom = '',
    this.environnements = 0,
  });

  final String id;
  final String nom;
  final String formatUrlTenant;
  final String formatUrlApi;
  final AuthDefinition authDefinition;
  final String authMethodId;
  final String authMethodNom;
  final int environnements;

  /// La case « tenant de démonstration » n'a de sens que si la solution déclare `{demo}`.
  bool get supportsDemo => formatUrlApi.contains('{demo}') || formatUrlTenant.contains('{demo}');
}

/// Environnement tel qu'affiché dans son formulaire d'édition.
class EnvironnementDetail {
  const EnvironnementDetail({
    required this.id,
    required this.clientId,
    required this.solution,
    required this.classification,
    required this.nomTenant,
    required this.actif,
    required this.demoTenant,
    required this.credentialStatus,
    required this.maskedCredentials,
  });

  final String id;
  final String clientId;
  final SolutionRow solution;
  final String classification;
  final String nomTenant;
  final bool actif;
  final bool demoTenant;
  final CredentialStatus credentialStatus;

  /// Valeurs actuelles, les champs secrets MASQUÉS (« ••••1234 ») ; vide si non lisibles.
  final Map<String, String> maskedCredentials;
}

/// Méthode d'authentification du catalogue, avec le nombre de solutions qui l'utilisent.
class AuthMethodRow {
  const AuthMethodRow({
    required this.id,
    required this.nom,
    required this.definition,
    required this.solutions,
  });

  final String id;
  final String nom;
  final AuthDefinition definition;
  final int solutions;
}

/// Dépendants d'une solution ou d'une méthode d'authentification (la cascade d'une méthode
/// est à deux niveaux : ses solutions, puis les environnements de ces solutions).
class UsageDependents {
  const UsageDependents({
    this.solutions = 0,
    this.environnements = 0,
    this.requests = 0,
    this.sequences = 0,
  });

  final int solutions;
  final int environnements;
  final int requests;
  final int sequences;

  bool get any => solutions > 0 || environnements > 0 || requests > 0 || sequences > 0;
}

/// Capability du catalogue, avec le nombre d'implémentations (requêtes + séquences).
class CapabilityRow {
  const CapabilityRow({
    required this.id,
    required this.cle,
    required this.label,
    required this.description,
    required this.kind,
    required this.fields,
    required this.implementations,
  });

  final String id;
  final String cle;
  final String label;
  final String? description;
  final String kind;
  final List<ContractFieldDraft> fields;
  final int implementations;
}

/// Capability invalide (clé au mauvais format, doublon…), erreurs par champ.
class CapabilityInvalidException implements Exception {
  CapabilityInvalidException(this.errors);

  final Map<String, String> errors;

  @override
  String toString() => 'Capability invalide : ${errors.keys.join(', ')}';
}

class HasDependentsException implements Exception {
  HasDependentsException(this.dependents);

  final UsageDependents dependents;

  @override
  String toString() => 'Des objets dépendent de celui-ci';
}

/// Définition d'authentification invalide : erreurs par champ, comme le refus du schéma Zod.
class AuthDefinitionInvalidException implements Exception {
  AuthDefinitionInvalidException(this.errors);

  final Map<String, String> errors;

  @override
  String toString() => 'Définition invalide : ${errors.keys.join(', ')}';
}

class CredentialValidationException implements Exception {
  CredentialValidationException(this.manquants);

  final List<String> manquants;

  @override
  String toString() => 'Champs de credentials manquants : ${manquants.join(', ')}';
}

/// Accès à la base SQLite de l'application.
///
/// Lit et écrit les tables telles que Prisma les a créées, **au même format** : dates en
/// millisecondes depuis l'époque (entier), booléens en 0/1, identifiants cuid. Une ligne écrite
/// ici est donc relue par le serveur Node / Prisma sans différence (vérifié en CI).
///
/// Ouverte en lecture seule par défaut : l'interface actuelle ne modifie rien, et l'application
/// Electron peut utiliser la même base au même moment.
class HubDatabase {
  HubDatabase._(this.path, this._db, this.cipher, this.writable);

  /// `false` si le fichier n'a pu être ouvert qu'en lecture (dossier protégé, support en
  /// lecture seule) : l'interface désactive alors toute modification.
  final bool writable;

  /// Nom du dossier de données à côté de l'application. Pas `data/` : l'application Windows
  /// de Flutter possède déjà son propre dossier `data/` (moteur, ressources), indispensable.
  static const String userDataFolder = 'userdata';

  final String path;
  final Database _db;

  /// Clé des credentials, lue dans `master.key` à côté de la base ; `null` si absente.
  final CredentialCipher? cipher;

  /// Ouvre [path] et vérifie qu'il s'agit bien d'une base Identity Hub.
  static HubDatabase open(String path, {bool writable = false}) {
    final db = sqlite3.open(path, mode: writable ? OpenMode.readWrite : OpenMode.readOnly);
    try {
      db.select('SELECT 1 FROM clients LIMIT 1');
    } on SqliteException {
      db.dispose();
      throw StateError('Not an Identity Hub database: $path');
    }
    // Prisma active les clés étrangères sur ses connexions : mêmes garanties à l'écriture.
    if (writable) db.execute('PRAGMA foreign_keys = ON');
    final cipher = CredentialCipher.tryLoad(p.join(p.dirname(path), 'master.key'));
    return HubDatabase._(path, db, cipher, writable);
  }

  /// Ouvre en écriture si possible, sinon en lecture seule.
  static HubDatabase openBest(String path) {
    try {
      return open(path, writable: true);
    } on SqliteException {
      return open(path);
    }
  }

  /// Emplacements essayés au démarrage, dans l'ordre.
  ///
  /// `userdata/app.db` à côté de l'application (ou, sur macOS, à côté du paquet `.app`, dont
  /// l'exécutable est à `X.app/Contents/MacOS/x`), puis l'emplacement standard des données
  /// d'une application Mac. `data/app.db` reste lu pour les copies faites pendant l'essai.
  static List<String> candidates() {
    final env = Platform.environment['IDENTITYHUB_DB'];
    final dossierExe = p.dirname(Platform.resolvedExecutable);
    final chemins = <String>[
      if (env != null && env.isNotEmpty) env,
      p.join(dossierExe, userDataFolder, 'app.db'),
    ];
    if (Platform.isMacOS) {
      final dossierDuPaquet = p.dirname(p.dirname(p.dirname(dossierExe)));
      chemins.add(p.join(dossierDuPaquet, userDataFolder, 'app.db'));
      final home = Platform.environment['HOME'];
      if (home != null) {
        chemins.add(p.join(home, 'Library', 'Application Support', 'Identity Hub', userDataFolder, 'app.db'));
      }
    }
    chemins.add(p.join(dossierExe, 'data', 'app.db'));
    return chemins;
  }

  /// Premier emplacement candidat qui existe, sinon `null`.
  static String? locate() {
    for (final chemin in candidates()) {
      if (File(chemin).existsSync()) return chemin;
    }
    return null;
  }

  void close() => _db.dispose();

  // ---------------------------------------------------------------------------
  // Lecture
  // ---------------------------------------------------------------------------

  /// Nombre de lignes ; 0 si la table n'existe pas (base d'une version antérieure).
  int _count(String table, [String where = '']) {
    try {
      final rs = _db.select('SELECT COUNT(*) AS n FROM $table $where');
      return rs.first['n'] as int;
    } on SqliteException {
      return 0;
    }
  }

  /// Prisma stocke un booléen SQLite en entier 0/1 ; on accepte aussi les autres formes.
  static bool _bool(Object? v) => v == 1 || v == true || v == '1' || v == 'true';

  HubCounts counts() => HubCounts(
        clients: _count('clients'),
        environnements: _count('environnements'),
        environnementsActifs: _count('environnements', "WHERE actif IN (1, 'true')"),
        solutions: _count('solutions'),
        authMethods: _count('auth_methods'),
        apiRequests: _count('api_requests'),
        apiSequences: _count('api_sequences'),
        capabilities: _count('api_capabilities'),
        dashboards: _count('dashboards'),
        widgets: _count('dashboard_widgets'),
        procedures: _count('procedures'),
        flowMatrices: _count('flow_matrices'),
        flowMatrixTemplates: _count('flow_matrix_templates'),
      );

  /// Branding de l'application web (table `app_settings`) : couleur primaire et logo.
  ///
  /// Le logo est stocké sous la forme `/uploads/<fichier>` ; le fichier correspondant est
  /// cherché dans le dossier `uploads/` voisin de la base (même disposition que `data/`).
  ({String? primaryColor, String? logoFile}) branding() {
    try {
      final rs = _db.select("SELECT primary_color, logo FROM app_settings WHERE id = 'default'");
      if (rs.isEmpty) return (primaryColor: null, logoFile: null);
      final logo = rs.first['logo'] as String?;
      String? fichier;
      if (logo != null && logo.startsWith('/uploads/')) {
        final candidat = p.join(p.dirname(path), 'uploads', p.basename(logo));
        if (File(candidat).existsSync()) fichier = candidat;
      }
      return (primaryColor: rs.first['primary_color'] as String?, logoFile: fichier);
    } on SqliteException {
      return (primaryColor: null, logoFile: null);
    }
  }

  List<ClientRow> clients() {
    final rs = _db.select('''
      SELECT c.id, c.nom, c.description,
             (SELECT COUNT(*) FROM environnements e WHERE e.client_id = c.id) AS env
      FROM clients c
      ORDER BY c.nom COLLATE NOCASE
    ''');
    return [
      for (final r in rs)
        ClientRow(
          id: r['id'] as String,
          nom: r['nom'] as String,
          description: r['description'] as String?,
          environnements: r['env'] as int,
        ),
    ];
  }

  CredentialStatus _statut(String? valeurs) {
    if (valeurs == null) return CredentialStatus.none;
    final c = cipher;
    if (c == null) return CredentialStatus.missingKey;
    try {
      c.decrypt(valeurs);
      return CredentialStatus.ok;
    } catch (_) {
      return CredentialStatus.unreadable;
    }
  }

  List<EnvironnementRow> environnements(String clientId) {
    final rs = _db.select('''
      SELECT e.id, s.nom AS solution, e.classification, e.nom_tenant, e.actif, e.demo_tenant,
             cr.valeurs
      FROM environnements e
      JOIN solutions s ON s.id = e.solution_id
      LEFT JOIN credentials cr ON cr.environnement_id = e.id
      WHERE e.client_id = ?
      ORDER BY s.nom COLLATE NOCASE, e.classification
    ''', [clientId]);
    return [
      for (final r in rs)
        EnvironnementRow(
          id: r['id'] as String,
          solution: r['solution'] as String,
          classification: r['classification'] as String,
          tenant: r['nom_tenant'] as String,
          actif: _bool(r['actif']),
          demo: _bool(r['demo_tenant']),
          credential: _statut(r['valeurs'] as String?),
        ),
    ];
  }

  List<String> flowMatrices(String clientId) => [
        for (final r in _db.select(
          'SELECT classification FROM flow_matrices WHERE client_id = ? ORDER BY classification',
          [clientId],
        ))
          r['classification'] as String,
      ];

  /// Définition d'authentification de la méthode rattachée à une Solution.
  AuthDefinition authDefinitionForSolution(String solutionId) {
    final rs = _db.select('''
      SELECT a.definition FROM solutions s JOIN auth_methods a ON a.id = s.auth_method_id
      WHERE s.id = ?
    ''', [solutionId]);
    if (rs.isEmpty) throw ExecutionContextException('Solution introuvable');
    return AuthDefinition.fromJson(rs.first['definition'] as String);
  }

  /// Contexte d'exécution d'un environnement, avec les MÊMES refus que le serveur :
  /// introuvable, désactivé, sans credential. Les credentials sont déchiffrés avec [cle].
  ExecutionContext loadExecutionContext(String environnementId, CredentialCipher cle) {
    final rs = _db.select('''
      SELECT e.id, e.solution_id, e.classification, e.nom_tenant, e.actif, e.demo_tenant,
             s.nom AS solution_nom, s.format_url_api, a.definition,
             c.nom AS client_nom, cr.valeurs
      FROM environnements e
      JOIN solutions s ON s.id = e.solution_id
      JOIN auth_methods a ON a.id = s.auth_method_id
      LEFT JOIN clients c ON c.id = e.client_id
      LEFT JOIN credentials cr ON cr.environnement_id = e.id
      WHERE e.id = ?
    ''', [environnementId]);
    if (rs.isEmpty) throw ExecutionContextException('Environnement introuvable');
    final r = rs.first;
    if (!_bool(r['actif'])) throw ExecutionContextException('Environnement désactivé');
    final valeurs = r['valeurs'] as String?;
    if (valeurs == null) {
      throw ExecutionContextException('Aucun credential configuré pour cet environnement');
    }

    final tenant = r['nom_tenant'] as String;
    return ExecutionContext(
      environnementId: r['id'] as String,
      solutionId: r['solution_id'] as String,
      authDefinition: AuthDefinition.fromJson(r['definition'] as String),
      credentials: cle.decrypt(valeurs),
      resolvedApiUrl: resolveTemplate(
        r['format_url_api'] as String,
        envUrlContext(nomTenant: tenant, demoTenant: _bool(r['demo_tenant'])),
      ),
      envContext: {
        'tenant': tenant,
        'classification': r['classification'] as String,
        'clientNom': (r['client_nom'] as String?) ?? '',
        'solutionNom': r['solution_nom'] as String,
      },
    );
  }

  // ---------------------------------------------------------------------------
  // Écriture (format Prisma)
  // ---------------------------------------------------------------------------

  /// Horodatage au format de Prisma sous SQLite : millisecondes depuis l'époque.
  static int _maintenant() => DateTime.now().millisecondsSinceEpoch;

  T _transaction<T>(T Function() action) {
    _db.execute('BEGIN IMMEDIATE');
    try {
      final resultat = action();
      _db.execute('COMMIT');
      return resultat;
    } catch (_) {
      _db.execute('ROLLBACK');
      rethrow;
    }
  }

  /// Texte obligatoire, rogné comme le `z.string().trim().min(1)` du serveur.
  static String _obligatoire(String valeur, String champ) {
    final propre = valeur.trim();
    if (propre.isEmpty) throw FieldValidationException(champ);
    return propre;
  }

  /// Texte facultatif : rogné, et `null` s'il ne reste rien.
  static String? _facultatif(String? valeur) {
    final propre = valeur?.trim() ?? '';
    return propre.isEmpty ? null : propre;
  }

  String createClient({required String nom, String? description}) {
    final id = newCuid();
    final maintenant = _maintenant();
    _db.execute(
      'INSERT INTO clients (id, nom, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [id, _obligatoire(nom, 'name'), _facultatif(description), maintenant, maintenant],
    );
    return id;
  }

  void updateClient(String id, {required String nom, String? description}) {
    _db.execute(
      'UPDATE clients SET nom = ?, description = ?, updated_at = ? WHERE id = ?',
      [_obligatoire(nom, 'name'), _facultatif(description), _maintenant(), id],
    );
  }

  String? clientName(String id) {
    final rs = _db.select('SELECT nom FROM clients WHERE id = ?', [id]);
    return rs.isEmpty ? null : rs.first['nom'] as String;
  }

  ClientDependents clientDependents(String id) {
    int compter(String table) =>
        _db.select('SELECT COUNT(*) AS n FROM $table WHERE client_id = ?', [id]).first['n'] as int;
    return ClientDependents(environnements: compter('environnements'), flowMatrices: compter('flow_matrices'));
  }

  /// Suppression d'un client — même règle que le serveur : s'il a des dépendants, refus
  /// ([ClientHasDependentsException]) tant que [cascade] n'est pas demandé explicitement.
  /// En cascade, les environnements sont supprimés d'abord (clé étrangère RESTRICT) ; leurs
  /// credentials, les matrices, zones, systèmes et connexions suivent par clés étrangères.
  void deleteClient(String id, {bool cascade = false}) {
    final dependants = clientDependents(id);
    if (dependants.any && !cascade) throw ClientHasDependentsException(dependants);
    _transaction(() {
      _db.execute('DELETE FROM environnements WHERE client_id = ?', [id]);
      _db.execute('DELETE FROM clients WHERE id = ?', [id]);
    });
  }

  SolutionRow _solution(Row r) => SolutionRow(
        id: r['id'] as String,
        nom: r['nom'] as String,
        formatUrlTenant: r['format_url_tenant'] as String,
        formatUrlApi: r['format_url_api'] as String,
        authDefinition: AuthDefinition.fromJson(r['definition'] as String),
      );

  List<SolutionRow> solutions() => [
        for (final r in _db.select('''
          SELECT s.id, s.nom, s.format_url_tenant, s.format_url_api, a.definition
          FROM solutions s JOIN auth_methods a ON a.id = s.auth_method_id
          ORDER BY s.nom COLLATE NOCASE
        '''))
          _solution(r),
      ];

  /// Solutions avec leur méthode d'authentification et leur nombre d'environnements,
  /// pour l'écran d'administration.
  List<SolutionRow> solutionsWithUsage() => [
        for (final r in _db.select('''
          SELECT s.id, s.nom, s.format_url_tenant, s.format_url_api, s.auth_method_id,
                 a.nom AS auth_nom, a.definition,
                 (SELECT COUNT(*) FROM environnements e WHERE e.solution_id = s.id) AS envs
          FROM solutions s JOIN auth_methods a ON a.id = s.auth_method_id
          ORDER BY s.nom COLLATE NOCASE
        '''))
          SolutionRow(
            id: r['id'] as String,
            nom: r['nom'] as String,
            formatUrlTenant: r['format_url_tenant'] as String,
            formatUrlApi: r['format_url_api'] as String,
            authDefinition: AuthDefinition.fromJson(r['definition'] as String),
            authMethodId: r['auth_method_id'] as String,
            authMethodNom: r['auth_nom'] as String,
            environnements: r['envs'] as int,
          ),
      ];

  String createSolution({
    required String nom,
    required String formatUrlTenant,
    required String formatUrlApi,
    required String authMethodId,
  }) {
    final id = newCuid();
    final maintenant = _maintenant();
    _db.execute('''
      INSERT INTO solutions (id, nom, format_url_tenant, format_url_api, auth_method_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', [
      id,
      _obligatoire(nom, 'name'),
      _obligatoire(formatUrlTenant, 'tenantUrl'),
      _obligatoire(formatUrlApi, 'apiUrl'),
      _obligatoire(authMethodId, 'authMethod'),
      maintenant,
      maintenant,
    ]);
    return id;
  }

  void updateSolution(
    String id, {
    required String nom,
    required String formatUrlTenant,
    required String formatUrlApi,
    required String authMethodId,
  }) {
    _db.execute('''
      UPDATE solutions SET nom = ?, format_url_tenant = ?, format_url_api = ?, auth_method_id = ?, updated_at = ?
      WHERE id = ?
    ''', [
      _obligatoire(nom, 'name'),
      _obligatoire(formatUrlTenant, 'tenantUrl'),
      _obligatoire(formatUrlApi, 'apiUrl'),
      _obligatoire(authMethodId, 'authMethod'),
      _maintenant(),
      id,
    ]);
  }

  UsageDependents solutionDependents(String id) => UsageDependents(
        environnements:
            _db.select('SELECT COUNT(*) AS n FROM environnements WHERE solution_id = ?', [id]).first['n'] as int,
      );

  /// Supprime une solution ; refusée tant que des environnements l'utilisent, sauf [cascade].
  void deleteSolution(String id, {bool cascade = false}) {
    final dependants = solutionDependents(id);
    if (dependants.any && !cascade) throw HasDependentsException(dependants);
    _transaction(() {
      _db.execute('DELETE FROM environnements WHERE solution_id = ?', [id]);
      _db.execute('DELETE FROM solutions WHERE id = ?', [id]);
    });
  }

  List<AuthMethodRow> authMethods() => [
        for (final r in _db.select('''
          SELECT a.id, a.nom, a.definition,
                 (SELECT COUNT(*) FROM solutions s WHERE s.auth_method_id = a.id) AS sols
          FROM auth_methods a
          ORDER BY a.nom COLLATE NOCASE
        '''))
          AuthMethodRow(
            id: r['id'] as String,
            nom: r['nom'] as String,
            definition: AuthDefinition.fromJson(r['definition'] as String),
            solutions: r['sols'] as int,
          ),
      ];

  /// Valide la définition avec les règles du serveur avant de l'écrire : un JSON invalide
  /// rendrait la méthode illisible par l'application web.
  static String _definitionValidee(AuthDefinitionDraft draft) {
    final erreurs = draft.validate();
    if (erreurs.isNotEmpty) throw AuthDefinitionInvalidException(erreurs);
    return jsonEncode(draft.toMap());
  }

  String createAuthMethod({required String nom, required AuthDefinitionDraft definition}) {
    final id = newCuid();
    final maintenant = _maintenant();
    _db.execute(
      'INSERT INTO auth_methods (id, nom, definition, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [id, _obligatoire(nom, 'name'), _definitionValidee(definition), maintenant, maintenant],
    );
    return id;
  }

  void updateAuthMethod(String id, {required String nom, required AuthDefinitionDraft definition}) {
    _db.execute(
      'UPDATE auth_methods SET nom = ?, definition = ?, updated_at = ? WHERE id = ?',
      [_obligatoire(nom, 'name'), _definitionValidee(definition), _maintenant(), id],
    );
  }

  /// Dépendants d'une méthode : ses solutions, et les environnements de ces solutions.
  UsageDependents authMethodDependents(String id) {
    final solutions =
        _db.select('SELECT COUNT(*) AS n FROM solutions WHERE auth_method_id = ?', [id]).first['n'] as int;
    final environnements = _db.select('''
      SELECT COUNT(*) AS n FROM environnements
      WHERE solution_id IN (SELECT id FROM solutions WHERE auth_method_id = ?)
    ''', [id]).first['n'] as int;
    return UsageDependents(solutions: solutions, environnements: environnements);
  }

  /// Supprime une méthode d'authentification ; cascade à deux niveaux (environnements des
  /// solutions concernées, puis ces solutions), jamais sans confirmation explicite.
  void deleteAuthMethod(String id, {bool cascade = false}) {
    final dependants = authMethodDependents(id);
    if (dependants.any && !cascade) throw HasDependentsException(dependants);
    _transaction(() {
      _db.execute('''
        DELETE FROM environnements
        WHERE solution_id IN (SELECT id FROM solutions WHERE auth_method_id = ?)
      ''', [id]);
      _db.execute('DELETE FROM solutions WHERE auth_method_id = ?', [id]);
      _db.execute('DELETE FROM auth_methods WHERE id = ?', [id]);
    });
  }

  // ---------------------------------------------------------------------------
  // Catalogue d'API — capabilities
  // ---------------------------------------------------------------------------

  List<CapabilityRow> capabilities() => [
        for (final r in _db.select('''
          SELECT c.id, c.cle, c.label, c.description, c.kind, c.contract,
                 (SELECT COUNT(*) FROM api_requests q WHERE q.capability_id = c.id) AS reqs,
                 (SELECT COUNT(*) FROM api_sequences s WHERE s.capability_id = c.id) AS seqs
          FROM api_capabilities c
          ORDER BY c.cle COLLATE NOCASE
        '''))
          CapabilityRow(
            id: r['id'] as String,
            cle: r['cle'] as String,
            label: r['label'] as String,
            description: r['description'] as String?,
            kind: r['kind'] as String,
            fields: CapabilityDraft.fieldsFromMap(
              (jsonDecode(r['contract'] as String) as Map).cast<String, dynamic>(),
            ),
            implementations: (r['reqs'] as int) + (r['seqs'] as int),
          ),
      ];

  static void _valider(CapabilityDraft draft) {
    final erreurs = draft.validate();
    if (erreurs.isNotEmpty) throw CapabilityInvalidException(erreurs);
  }

  /// La clé d'une capability est UNIQUE en base : un doublon revient comme une erreur de
  /// champ (et non comme une exception SQLite brute) pour s'afficher sous la bonne saisie.
  T _surCleUnique<T>(T Function() action) {
    try {
      return action();
    } on SqliteException catch (e) {
      if ((e.message).toUpperCase().contains('UNIQUE')) {
        throw CapabilityInvalidException({'cle': 'duplicateKey'});
      }
      rethrow;
    }
  }

  String createCapability(CapabilityDraft draft) {
    _valider(draft);
    final id = newCuid();
    final maintenant = _maintenant();
    return _surCleUnique(() {
      _db.execute('''
        INSERT INTO api_capabilities (id, cle, label, description, kind, contract, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ''', [
        id,
        draft.cle.trim(),
        draft.label.trim(),
        _facultatif(draft.description),
        draft.kind,
        jsonEncode(draft.contractToMap()),
        maintenant,
        maintenant,
      ]);
      return id;
    });
  }

  void updateCapability(String id, CapabilityDraft draft) {
    _valider(draft);
    _surCleUnique(() {
      _db.execute('''
        UPDATE api_capabilities SET cle = ?, label = ?, description = ?, kind = ?, contract = ?, updated_at = ?
        WHERE id = ?
      ''', [
        draft.cle.trim(),
        draft.label.trim(),
        _facultatif(draft.description),
        draft.kind,
        jsonEncode(draft.contractToMap()),
        _maintenant(),
        id,
      ]);
    });
  }

  UsageDependents capabilityDependents(String id) => UsageDependents(
        requests: _db.select('SELECT COUNT(*) AS n FROM api_requests WHERE capability_id = ?', [id]).first['n'] as int,
        sequences:
            _db.select('SELECT COUNT(*) AS n FROM api_sequences WHERE capability_id = ?', [id]).first['n'] as int,
      );

  /// Suppression d'une capability : **jamais de cascade**. Une implémentation existante
  /// (requête ou séquence) bloque, comme le 409 informatif du serveur.
  void deleteCapability(String id) {
    final dependants = capabilityDependents(id);
    if (dependants.any) throw HasDependentsException(dependants);
    _db.execute('DELETE FROM api_capabilities WHERE id = ?', [id]);
  }

  EnvironnementDetail environnementDetail(String id) {
    final rs = _db.select('''
      SELECT e.id, e.client_id, e.classification, e.nom_tenant, e.actif, e.demo_tenant, cr.valeurs,
             s.id AS solution_id, s.nom AS solution_nom, s.format_url_tenant, s.format_url_api, a.definition
      FROM environnements e
      JOIN solutions s ON s.id = e.solution_id
      JOIN auth_methods a ON a.id = s.auth_method_id
      LEFT JOIN credentials cr ON cr.environnement_id = e.id
      WHERE e.id = ?
    ''', [id]);
    if (rs.isEmpty) throw ExecutionContextException('Environnement introuvable');
    final r = rs.first;
    final solution = SolutionRow(
      id: r['solution_id'] as String,
      nom: r['solution_nom'] as String,
      formatUrlTenant: r['format_url_tenant'] as String,
      formatUrlApi: r['format_url_api'] as String,
      authDefinition: AuthDefinition.fromJson(r['definition'] as String),
    );
    final valeurs = r['valeurs'] as String?;
    final statut = _statut(valeurs);
    final masques = <String, String>{};
    if (statut == CredentialStatus.ok) {
      final clair = cipher!.decrypt(valeurs!);
      for (final champ in solution.authDefinition.champs) {
        final valeur = clair[champ.cle] ?? '';
        masques[champ.cle] = champ.secret ? maskSecret(valeur) : valeur;
      }
    }
    return EnvironnementDetail(
      id: r['id'] as String,
      clientId: r['client_id'] as String,
      solution: solution,
      classification: r['classification'] as String,
      nomTenant: r['nom_tenant'] as String,
      actif: _bool(r['actif']),
      demoTenant: _bool(r['demo_tenant']),
      credentialStatus: statut,
      maskedCredentials: masques,
    );
  }

  /// Mise à jour d'un environnement, comme le PATCH du serveur : les champs de credentials
  /// laissés VIDES conservent leur valeur (fusion avec les valeurs actuelles déchiffrées),
  /// puis l'ensemble est revalidé et rechiffré. Tout se fait en une transaction.
  void updateEnvironnement(
    String id, {
    required String classification,
    required String nomTenant,
    required bool actif,
    required bool demoTenant,
    Map<String, String> credentials = const {},
    CredentialCipher? cle,
  }) {
    final classe = _obligatoire(classification, 'classification');
    final tenant = _obligatoire(nomTenant, 'tenant');
    final saisis = {
      for (final e in credentials.entries)
        if (e.value.trim().isNotEmpty) e.key: e.value,
    };
    final detail = environnementDetail(id);

    String? chiffre;
    if (saisis.isNotEmpty) {
      if (cle == null) throw StateError('master.key absente : impossible de chiffrer les credentials');
      final existant = _db.select('SELECT valeurs FROM credentials WHERE environnement_id = ?', [id]);
      final actuels = existant.isEmpty ? <String, String>{} : cle.decrypt(existant.first['valeurs'] as String);
      chiffre = validateAndEncrypt(detail.solution.authDefinition, {...actuels, ...saisis}, cle);
    }

    _transaction(() {
      final maintenant = _maintenant();
      _db.execute('''
        UPDATE environnements SET classification = ?, nom_tenant = ?, actif = ?, demo_tenant = ?, updated_at = ?
        WHERE id = ?
      ''', [classe, tenant, actif ? 1 : 0, demoTenant ? 1 : 0, maintenant, id]);
      if (chiffre != null) {
        _db.execute('''
          INSERT INTO credentials (id, environnement_id, valeurs, date_maj) VALUES (?, ?, ?, ?)
          ON CONFLICT(environnement_id) DO UPDATE SET valeurs = excluded.valeurs, date_maj = excluded.date_maj
        ''', [newCuid(), id, chiffre, maintenant]);
      }
    });
  }

  /// Valide les credentials contre les champs déclarés par la méthode d'authentification, puis
  /// chiffre — comme `validateAndEncryptCredentials` : tout champ déclaré est obligatoire, et
  /// seuls les champs déclarés sont conservés.
  static String validateAndEncrypt(AuthDefinition definition, Map<String, String> valeurs, CredentialCipher cle) {
    final manquants = [
      for (final champ in definition.champs)
        if ((valeurs[champ.cle] ?? '').trim().isEmpty) champ.cle,
    ];
    if (manquants.isNotEmpty) throw CredentialValidationException(manquants);
    return cle.encrypt({for (final champ in definition.champs) champ.cle: valeurs[champ.cle]!});
  }

  /// Crée un environnement ET son credential chiffré, en une seule transaction : rien n'est
  /// écrit si les credentials sont incomplets.
  String createEnvironnement({
    required String clientId,
    required String solutionId,
    required String classification,
    required String nomTenant,
    required bool actif,
    required bool demoTenant,
    required Map<String, String> credentials,
    required CredentialCipher cle,
  }) {
    final classe = _obligatoire(classification, 'classification');
    final tenant = _obligatoire(nomTenant, 'tenant');
    final chiffre = validateAndEncrypt(authDefinitionForSolution(solutionId), credentials, cle);
    return _transaction(() {
      final id = newCuid();
      final maintenant = _maintenant();
      _db.execute('''
        INSERT INTO environnements
          (id, client_id, solution_id, classification, nom_tenant, actif, demo_tenant, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ''', [id, clientId, solutionId, classe, tenant, actif ? 1 : 0, demoTenant ? 1 : 0, maintenant, maintenant]);
      _db.execute(
        'INSERT INTO credentials (id, environnement_id, valeurs, date_maj) VALUES (?, ?, ?, ?)',
        [newCuid(), id, chiffre, maintenant],
      );
      return id;
    });
  }

  /// Remplace (ou crée) le credential d'un environnement.
  void updateCredentials(String environnementId, Map<String, String> valeurs, CredentialCipher cle) {
    final rs = _db.select('SELECT solution_id FROM environnements WHERE id = ?', [environnementId]);
    if (rs.isEmpty) throw ExecutionContextException('Environnement introuvable');
    final chiffre = validateAndEncrypt(authDefinitionForSolution(rs.first['solution_id'] as String), valeurs, cle);
    _db.execute('''
      INSERT INTO credentials (id, environnement_id, valeurs, date_maj) VALUES (?, ?, ?, ?)
      ON CONFLICT(environnement_id) DO UPDATE SET valeurs = excluded.valeurs, date_maj = excluded.date_maj
    ''', [newCuid(), environnementId, chiffre, _maintenant()]);
  }
}
