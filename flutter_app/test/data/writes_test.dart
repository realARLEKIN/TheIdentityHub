import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/core/auth_definition_draft.dart';
import 'package:identity_hub/core/capability_draft.dart';
import 'package:identity_hub/core/crypto.dart';
import 'package:identity_hub/data/hub_database.dart';
import 'package:sqlite3/sqlite3.dart';

/// Écritures contre une VRAIE base créée par les migrations Prisma (job CI « core »).
/// Ce que Dart écrit ici est ensuite relu par Prisma dans tool/verify_dart_writes.mts.
void main() {
  final dossier = Directory('test/fixtures/generated');
  final base = File('${dossier.path}/fixture.db');
  final vecteurs = File('${dossier.path}/vectors.json');
  final present = base.existsSync() && vecteurs.existsSync();

  group(
    'écritures au format Prisma',
    () {
      late Map<String, dynamic> seed;
      late CredentialCipher cle;
      late HubDatabase db;

      setUpAll(() {
        final v = jsonDecode(vecteurs.readAsStringSync()) as Map<String, dynamic>;
        seed = v['seed'] as Map<String, dynamic>;
        cle = CredentialCipher.fromHex(v['masterKey'] as String);
        db = HubDatabase.open(base.path, writable: true);
      });

      tearDownAll(() => db.close());

      int compter(String table) {
        final brut = sqlite3.open(base.path, mode: OpenMode.readOnly);
        try {
          return brut.select('SELECT COUNT(*) AS n FROM $table').first['n'] as int;
        } finally {
          brut.dispose();
        }
      }

      test('lit le contexte d’un environnement créé par Node', () {
        final ctx = db.loadExecutionContext(seed['envId'] as String, cle);
        expect(ctx.credentials, Map<String, String>.from(seed['nodeCredentials'] as Map));
        expect(ctx.resolvedApiUrl, 'https://acme.api.example.com');
        expect(ctx.authDefinition.mode, 'token_request');
        expect(ctx.envContext['clientNom'], 'Client Node');
      });

      test('mêmes refus que le serveur : désactivé, sans credential, introuvable', () {
        expect(() => db.loadExecutionContext(seed['inactiveEnvId'] as String, cle),
            throwsA(isA<ExecutionContextException>()));
        expect(() => db.loadExecutionContext(seed['noCredEnvId'] as String, cle),
            throwsA(isA<ExecutionContextException>()));
        expect(() => db.loadExecutionContext('inexistant', cle), throwsA(isA<ExecutionContextException>()));
      });

      test('crée client, environnement et credential ; relit le tout', () {
        final clientId = db.createClient(nom: 'Dart client', description: 'écrit par Dart');
        final credentials = {'client_id': 'dart-id', 'client_secret': 'dart-sécret-€'};
        final envId = db.createEnvironnement(
          clientId: clientId,
          solutionId: seed['solutionId'] as String,
          classification: 'recette',
          nomTenant: 'acme',
          actif: true,
          demoTenant: true,
          credentials: credentials,
          cle: cle,
        );

        expect(clientId, matches(RegExp(r'^c[a-z0-9]{24}$')));
        final ctx = db.loadExecutionContext(envId, cle);
        expect(ctx.credentials, credentials);
        expect(ctx.resolvedApiUrl, 'https://acme.api.example-demo.com');

        // Relu par Prisma à l'étape suivante du job.
        File('${dossier.path}/dart_writes.json').writeAsStringSync(jsonEncode({
          'clientId': clientId,
          'envId': envId,
          'credentials': credentials,
        }));
      });

      test('credentials incomplets : rien n’est écrit (transaction)', () {
        final avant = compter('environnements');
        expect(
          () => db.createEnvironnement(
            clientId: seed['clientId'] as String,
            solutionId: seed['solutionId'] as String,
            classification: 'dev',
            nomTenant: 'x',
            actif: true,
            demoTenant: false,
            credentials: {'client_id': 'seul'},
            cle: cle,
          ),
          throwsA(isA<CredentialValidationException>()),
        );
        expect(compter('environnements'), avant);
      });

      test('mise à jour des credentials d’un environnement existant', () {
        final envId = seed['envId'] as String;
        db.updateCredentials(envId, {'client_id': 'nouvel-id', 'client_secret': 'nouveau'}, cle);
        expect(db.loadExecutionContext(envId, cle).credentials['client_id'], 'nouvel-id');
        expect(compter('credentials'), greaterThanOrEqualTo(3));
      });

      test('client : nom obligatoire, textes rognés', () {
        expect(() => db.createClient(nom: '   '), throwsA(isA<FieldValidationException>()));
        final id = db.createClient(nom: '  Rogné  ', description: '   ');
        expect(db.clientName(id), 'Rogné');
        db.deleteClient(id);
        expect(db.clientName(id), isNull);
      });

      test('mise à jour d’environnement : un champ vide conserve sa valeur', () {
        final clientId = db.createClient(nom: 'Client fusion');
        final envId = db.createEnvironnement(
          clientId: clientId,
          solutionId: seed['solutionId'] as String,
          classification: 'dev',
          nomTenant: 'fusion',
          actif: true,
          demoTenant: false,
          credentials: {'client_id': 'id-1', 'client_secret': 'secret-1'},
          cle: cle,
        );
        db.updateEnvironnement(
          envId,
          classification: ' qa ',
          nomTenant: 'fusion2',
          actif: false,
          demoTenant: true,
          credentials: {'client_id': '', 'client_secret': 'secret-2'},
          cle: cle,
        );
        final detail = db.environnementDetail(envId);
        expect(detail.classification, 'qa');
        expect(detail.nomTenant, 'fusion2');
        expect(detail.actif, isFalse);
        expect(detail.demoTenant, isTrue);
        expect(detail.maskedCredentials['client_id'], 'id-1', reason: 'champ laissé vide : valeur conservée');
        expect(detail.maskedCredentials['client_secret'], maskSecret('secret-2'));
        expect(
          () => db.updateEnvironnement(envId, classification: '  ', nomTenant: 'x', actif: true, demoTenant: false),
          throwsA(isA<FieldValidationException>()),
        );
        db.deleteClient(clientId, cascade: true);
      });

      test('méthode d’authentification : définition validée comme par le serveur', () {
        final doublon = AuthDefinitionDraft()
          ..champs = [ChampDraft(cle: 'a', label: 'A'), ChampDraft(cle: 'a', label: 'A bis')];
        expect(
          () => db.createAuthMethod(nom: 'Doublon', definition: doublon),
          throwsA(isA<AuthDefinitionInvalidException>()),
        );
        final sansChemin = AuthDefinitionDraft()..path = '';
        expect(
          () => db.createAuthMethod(nom: 'Sans chemin', definition: sansChemin),
          throwsA(isA<AuthDefinitionInvalidException>()),
        );

        final valide = AuthDefinitionDraft()
          ..path = '/oauth/token'
          ..bodyType = 'form_urlencoded'
          ..bodyTemplate = 'grant_type=client_credentials'
          ..expiresInPath = 'expires_in';
        final id = db.createAuthMethod(nom: 'Méthode Dart', definition: valide);
        final creee = db.authMethods().firstWhere((m) => m.id == id);
        expect(creee.definition.mode, 'token_request');
        expect([for (final c in creee.definition.champs) c.cle], ['client_id', 'client_secret']);

        // Relecture par l'éditeur : la définition stockée revient telle quelle.
        final relu = AuthDefinitionDraft.fromMap(creee.definition.raw);
        expect(relu.bodyTemplate, 'grant_type=client_credentials');
        expect(relu.expiresInPath, 'expires_in');
        expect(relu.validate(), isEmpty);
      });

      test('méthode d’authentification : cascade à deux niveaux', () {
        final methodeId = db.createAuthMethod(nom: 'Méthode cascade', definition: AuthDefinitionDraft()..path = '/t');
        final solutionId = db.createSolution(
          nom: 'Solution cascade',
          formatUrlTenant: 'https://{tenant}.x.com',
          formatUrlApi: 'https://{tenant}.api.x{demo}.com',
          authMethodId: methodeId,
        );
        final clientId = db.createClient(nom: 'Client méthode');
        db.createEnvironnement(
          clientId: clientId,
          solutionId: solutionId,
          classification: 'prod',
          nomTenant: 't',
          actif: true,
          demoTenant: true,
          credentials: {'client_id': 'i', 'client_secret': 's'},
          cle: cle,
        );

        expect(() => db.deleteAuthMethod(methodeId), throwsA(isA<HasDependentsException>()));
        final deps = db.authMethodDependents(methodeId);
        expect(deps.solutions, 1);
        expect(deps.environnements, 1);

        db.deleteAuthMethod(methodeId, cascade: true);
        expect(db.authMethods().any((m) => m.id == methodeId), isFalse);
        expect(db.solutionsWithUsage().any((s) => s.id == solutionId), isFalse);
        db.deleteClient(clientId, cascade: true);
      });

      test('solution : création, modification, suppression avec environnement', () {
        final methodeId = db.authMethods().first.id;
        final solutionId = db.createSolution(
          nom: 'Sol A',
          formatUrlTenant: 'https://{tenant}.a.com',
          formatUrlApi: 'https://{tenant}.api.a.com',
          authMethodId: methodeId,
        );
        db.updateSolution(
          solutionId,
          nom: 'Sol B',
          formatUrlTenant: 'https://{tenant}.b.com',
          formatUrlApi: 'https://{tenant}.api.b{demo}.com',
          authMethodId: methodeId,
        );
        final solution = db.solutionsWithUsage().firstWhere((s) => s.id == solutionId);
        expect(solution.nom, 'Sol B');
        expect(solution.supportsDemo, isTrue, reason: '{demo} déclaré dans l’URL API');
        expect(solution.authMethodNom, isNotEmpty);
        expect(
          () => db.createSolution(nom: '  ', formatUrlTenant: 'x', formatUrlApi: 'y', authMethodId: methodeId),
          throwsA(isA<FieldValidationException>()),
        );

        final clientId = db.createClient(nom: 'Client sol');
        db.createEnvironnement(
          clientId: clientId,
          solutionId: solutionId,
          classification: 'prod',
          nomTenant: 't',
          actif: true,
          demoTenant: false,
          credentials: {'client_id': 'i', 'client_secret': 's'},
          cle: cle,
        );
        expect(() => db.deleteSolution(solutionId), throwsA(isA<HasDependentsException>()));
        db.deleteSolution(solutionId, cascade: true);
        expect(db.solutionsWithUsage().any((s) => s.id == solutionId), isFalse);
        db.deleteClient(clientId, cascade: true);
      });

      test('capability : clé contrôlée, doublon refusé, suppression bloquée par une implémentation', () {
        expect(
          () => db.createCapability(CapabilityDraft(cle: 'Sources List', label: 'X')),
          throwsA(isA<CapabilityInvalidException>()),
          reason: 'majuscules et espaces interdits dans une clé',
        );
        expect(
          () => db.createCapability(CapabilityDraft(
            cle: 'dart.doublons',
            label: 'X',
            fields: [ContractFieldDraft(cle: 'a'), ContractFieldDraft(cle: 'a')],
          )),
          throwsA(isA<CapabilityInvalidException>()),
          reason: 'clés de champs en double',
        );

        final id = db.createCapability(CapabilityDraft(
          cle: 'dart.sources',
          label: 'Sources Dart',
          kind: 'collection',
          fields: [ContractFieldDraft(cle: 'id', required: true), ContractFieldDraft(cle: 'name')],
        ));
        final creee = db.capabilities().firstWhere((c) => c.id == id);
        expect(creee.fields, hasLength(2));
        expect(creee.fields.first.required, isTrue);
        expect(creee.implementations, 0);

        expect(
          () => db.createCapability(CapabilityDraft(cle: 'dart.sources', label: 'Doublon')),
          throwsA(isA<CapabilityInvalidException>()),
          reason: 'la clé est unique en base',
        );

        // Une requête qui l'implémente bloque la suppression : jamais de cascade ici.
        const requeteId = 'creqcapability0000000000';
        final maintenant = DateTime.now().millisecondsSinceEpoch;
        final brut = sqlite3.open(base.path);
        brut.execute('''
          INSERT INTO api_requests
            (id, solution_id, capability_id, nom, ordre, method, path_template, headers, query_params,
             body_type, params, pagination, extraction, created_at, updated_at)
          VALUES (?, ?, ?, ?, 0, 'GET', '/v3/sources', '[]', '[]', 'none', '[]',
                  '{"mode":"none"}', '{"rootPath":"","mapping":{}}', ?, ?)
        ''', [requeteId, seed['solutionId'], id, 'Requête capability', maintenant, maintenant]);
        brut.dispose();

        expect(() => db.deleteCapability(id), throwsA(isA<HasDependentsException>()));
        expect(db.capabilityDependents(id).requests, 1);
        expect(db.capabilities().firstWhere((c) => c.id == id).implementations, 1);

        final nettoyage = sqlite3.open(base.path);
        nettoyage.execute('DELETE FROM api_requests WHERE id = ?', [requeteId]);
        nettoyage.dispose();
        db.deleteCapability(id);
        expect(db.capabilities().any((c) => c.id == id), isFalse);
      });

      test('suppression d’un client : refus avec dépendants, puis cascade complète', () {
        final clientId = db.createClient(nom: 'Client cascade');
        final envId = db.createEnvironnement(
          clientId: clientId,
          solutionId: seed['solutionId'] as String,
          classification: 'dev',
          nomTenant: 'cascade',
          actif: true,
          demoTenant: false,
          credentials: {'client_id': 'c', 'client_secret': 's'},
          cle: cle,
        );
        const matriceId = 'cmatrixcascade00000000000';
        final maintenant = DateTime.now().millisecondsSinceEpoch;
        final brut = sqlite3.open(base.path);
        brut.execute(
          'INSERT INTO flow_matrices (id, client_id, classification, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          [matriceId, clientId, 'dev', maintenant, maintenant],
        );
        brut.execute(
          'INSERT INTO zones (id, matrix_id, nom, couleur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          ['czonecascade0000000000000', matriceId, 'Z', '#64748b', maintenant, maintenant],
        );
        brut.dispose();

        try {
          db.deleteClient(clientId);
          fail('suppression acceptée malgré les dépendants');
        } on ClientHasDependentsException catch (e) {
          expect(e.dependents.environnements, 1);
          expect(e.dependents.flowMatrices, 1);
        }
        expect(db.clientName(clientId), isNotNull, reason: 'rien ne doit être supprimé sans confirmation');

        db.deleteClient(clientId, cascade: true);
        expect(db.clientName(clientId), isNull);
        final verif = sqlite3.open(base.path, mode: OpenMode.readOnly);
        int n(String sql, List<Object?> p) => verif.select(sql, p).first['n'] as int;
        expect(n('SELECT COUNT(*) AS n FROM environnements WHERE id = ?', [envId]), 0);
        expect(n('SELECT COUNT(*) AS n FROM credentials WHERE environnement_id = ?', [envId]), 0);
        expect(n('SELECT COUNT(*) AS n FROM flow_matrices WHERE client_id = ?', [clientId]), 0);
        expect(n('SELECT COUNT(*) AS n FROM zones WHERE matrix_id = ?', [matriceId]), 0);
        verif.dispose();
      });
    },
    skip: present ? false : 'Base Prisma absente (produite par le job CI « core »)',
  );
}
