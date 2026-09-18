import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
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
    },
    skip: present ? false : 'Base Prisma absente (produite par le job CI « core »)',
  );
}
