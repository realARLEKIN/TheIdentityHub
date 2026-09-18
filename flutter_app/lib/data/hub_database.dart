import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:sqlite3/sqlite3.dart';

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

class EnvironnementRow {
  const EnvironnementRow({
    required this.solution,
    required this.classification,
    required this.tenant,
    required this.actif,
    required this.demo,
  });

  final String solution;
  final String classification;
  final String tenant;
  final bool actif;
  final bool demo;
}

/// Accès à la base SQLite de l'application, **en lecture seule**.
///
/// L'essai lit la base existante telle que Prisma l'a créée (mêmes tables, mêmes colonnes) :
/// aucun serveur Node n'est nécessaire. L'ouverture en lecture seule garantit que l'essai ne
/// peut rien modifier, même par erreur. Les credentials (chiffrés) ne sont jamais lus.
class HubDatabase {
  HubDatabase._(this.path, this._db);

  final String path;
  final Database _db;

  /// Ouvre [path] et vérifie qu'il s'agit bien d'une base Identity Hub.
  static HubDatabase open(String path) {
    final db = sqlite3.open(path, mode: OpenMode.readOnly);
    try {
      db.select('SELECT 1 FROM clients LIMIT 1');
    } on SqliteException {
      db.dispose();
      throw StateError('Not an Identity Hub database: $path');
    }
    return HubDatabase._(path, db);
  }

  /// Emplacements essayés au démarrage, dans l'ordre.
  ///
  /// Même convention que l'exe actuel : un dossier `data/` à côté de l'application. Sur macOS,
  /// l'exécutable est DANS le paquet `.app` (`X.app/Contents/MacOS/x`) : on remonte donc au
  /// dossier qui contient le paquet, puis on essaie l'emplacement standard des données d'une
  /// application Mac.
  static List<String> candidates() {
    final env = Platform.environment['IDENTITYHUB_DB'];
    final exeDir = p.dirname(Platform.resolvedExecutable);
    final chemins = <String>[
      if (env != null && env.isNotEmpty) env,
      p.join(exeDir, 'data', 'app.db'),
    ];
    if (Platform.isMacOS) {
      final dossierDuPaquet = p.dirname(p.dirname(p.dirname(exeDir)));
      chemins.add(p.join(dossierDuPaquet, 'data', 'app.db'));
      final home = Platform.environment['HOME'];
      if (home != null) {
        chemins.add(p.join(home, 'Library', 'Application Support', 'Identity Hub', 'data', 'app.db'));
      }
    }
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

  List<EnvironnementRow> environnements(String clientId) {
    final rs = _db.select('''
      SELECT s.nom AS solution, e.classification, e.nom_tenant, e.actif, e.demo_tenant
      FROM environnements e
      JOIN solutions s ON s.id = e.solution_id
      WHERE e.client_id = ?
      ORDER BY s.nom COLLATE NOCASE, e.classification
    ''', [clientId]);
    return [
      for (final r in rs)
        EnvironnementRow(
          solution: r['solution'] as String,
          classification: r['classification'] as String,
          tenant: r['nom_tenant'] as String,
          actif: _bool(r['actif']),
          demo: _bool(r['demo_tenant']),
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
}
