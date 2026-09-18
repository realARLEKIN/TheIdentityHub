import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/core/auth.dart';

/// Méthodes d'authentification contre un faux serveur de jetons local.
void main() {
  late HttpServer serveur;
  var appels = 0;
  String? corpsRecu;
  String? typeRecu;
  var statut = 200;
  var reponse = '';

  setUpAll(() async {
    serveur = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    serveur.listen((req) async {
      try {
        appels++;
        typeRecu = req.headers.contentType?.mimeType;
        corpsRecu = await utf8.decoder.bind(req).join();
        req.response.statusCode = statut;
        req.response.write(reponse);
        await req.response.close();
      } catch (_) {}
    });
  });

  tearDownAll(() async => serveur.close(force: true));

  setUp(() {
    appels = 0;
    corpsRecu = null;
    typeRecu = null;
    statut = 200;
    reponse = jsonEncode({
      'data': {'access_token': 'TOK1', 'expires_in': '3600'},
    });
  });

  String urlApi() => 'http://127.0.0.1:${serveur.port}/';
  const delai = Duration(seconds: 5);

  AuthDefinition definitionJeton({
    required String typeCorps,
    required String corps,
    String? cheminExpiration = 'data.expires_in',
    int? ttlParDefaut,
  }) =>
      AuthDefinition.fromMap({
        'champs': [
          {'cle': 'client_id', 'label': 'Client ID', 'secret': false},
          {'cle': 'client_secret', 'label': 'Secret', 'secret': true},
        ],
        'mode': 'token_request',
        'token_request': {
          'method': 'POST',
          'path': '/oauth/token',
          'headers': [
            {'nom': 'X-Tenant', 'value_template': '{client_id}'},
          ],
          'body_type': typeCorps,
          'body_template': corps,
        },
        'token_extraction': {
          'token_path': 'data.access_token',
          if (cheminExpiration != null) 'expires_in_path': cheminExpiration,
          if (ttlParDefaut != null) 'default_ttl_seconds': ttlParDefaut,
        },
        'injection': {'header': 'Authorization', 'value_template': 'Bearer {access_token}'},
      });

  const credentials = {'client_id': 'id 1', 'client_secret': 's&cr=t"'};

  test('token_request en formulaire : corps url-encodé, jeton injecté', () async {
    final entetes = await buildAuthHeaders(
      environnementId: 'env1',
      definition: definitionJeton(
        typeCorps: 'form_urlencoded',
        corps: 'grant_type=client_credentials&client_id={client_id}&client_secret={client_secret}',
      ),
      credentials: credentials,
      resolvedApiUrl: urlApi(),
      timeout: delai,
      cache: TokenCache(),
    );
    expect(entetes, {'Authorization': 'Bearer TOK1'});
    expect(typeRecu, 'application/x-www-form-urlencoded');
    expect(corpsRecu, 'grant_type=client_credentials&client_id=id%201&client_secret=s%26cr%3Dt%22');
  });

  test('token_request en JSON : valeurs échappées, JSON valide', () async {
    await buildAuthHeaders(
      environnementId: 'env1',
      definition: definitionJeton(typeCorps: 'json', corps: '{"id":"{client_id}","secret":"{client_secret}"}'),
      credentials: credentials,
      resolvedApiUrl: urlApi(),
      timeout: delai,
      cache: TokenCache(),
    );
    expect(typeRecu, 'application/json');
    expect(jsonDecode(corpsRecu!), {'id': 'id 1', 'secret': 's&cr=t"'});
  });

  test('jeton en cache, redemandé passé la marge de 30 s avant expiration', () async {
    var maintenant = DateTime(2026, 1, 1, 12);
    final cache = TokenCache(now: () => maintenant);
    reponse = jsonEncode({
      'data': {'access_token': 'TOK1', 'expires_in': 60},
    });
    final definition = definitionJeton(typeCorps: 'json', corps: '{}');
    Future<void> appeler() => buildAuthHeaders(
          environnementId: 'env1',
          definition: definition,
          credentials: credentials,
          resolvedApiUrl: urlApi(),
          timeout: delai,
          cache: cache,
        );

    await appeler();
    expect(appels, 1);
    maintenant = maintenant.add(const Duration(seconds: 20));
    await appeler();
    expect(appels, 1, reason: 'encore valide : 60 s de vie, 30 s de marge');
    maintenant = maintenant.add(const Duration(seconds: 11));
    await appeler();
    expect(appels, 2, reason: 'dans la marge de sécurité : redemandé');
  });

  test('sans durée de vie : jamais mis en cache', () async {
    final cache = TokenCache();
    final definition = definitionJeton(typeCorps: 'json', corps: '{}', cheminExpiration: null);
    for (var i = 0; i < 2; i++) {
      await buildAuthHeaders(
        environnementId: 'env1',
        definition: definition,
        credentials: credentials,
        resolvedApiUrl: urlApi(),
        timeout: delai,
        cache: cache,
      );
    }
    expect(appels, 2);
  });

  test('échec HTTP et jeton introuvable : erreurs explicites', () async {
    final definition = definitionJeton(typeCorps: 'json', corps: '{}');
    statut = 401;
    await expectLater(
      buildAuthHeaders(
        environnementId: 'e',
        definition: definition,
        credentials: credentials,
        resolvedApiUrl: urlApi(),
        timeout: delai,
        cache: TokenCache(),
      ),
      throwsA(isA<AuthException>().having((e) => e.message, 'message', contains('HTTP 401'))),
    );
    statut = 200;
    reponse = jsonEncode({'autre': 'x'});
    await expectLater(
      buildAuthHeaders(
        environnementId: 'e',
        definition: definition,
        credentials: credentials,
        resolvedApiUrl: urlApi(),
        timeout: delai,
        cache: TokenCache(),
      ),
      throwsA(isA<AuthException>().having((e) => e.message, 'message', contains('data.access_token'))),
    );
  });

  test('mode basic : base64(identifiant:mot de passe)', () async {
    final entetes = await buildAuthHeaders(
      environnementId: 'e',
      definition: AuthDefinition.fromMap({
        'champs': [
          {'cle': 'user', 'label': 'User', 'secret': false},
          {'cle': 'pass', 'label': 'Password', 'secret': true},
        ],
        'mode': 'basic',
        'injection': {'header': 'Authorization', 'value_template': 'Basic {{base64(user:pass)}}'},
      }),
      credentials: {'user': 'alice', 'pass': 'p@ss'},
      resolvedApiUrl: urlApi(),
      timeout: delai,
      cache: TokenCache(),
    );
    expect(entetes, {'Authorization': 'Basic ${base64Encode(utf8.encode('alice:p@ss'))}'});
    expect(appels, 0);
  });

  test('mode custom : plusieurs en-têtes', () async {
    final entetes = await buildAuthHeaders(
      environnementId: 'e',
      definition: AuthDefinition.fromMap({
        'champs': [
          {'cle': 'key', 'label': 'Key', 'secret': true},
        ],
        'mode': 'custom',
        'injection': {
          'headers': [
            {'nom': 'X-API-Key', 'value_template': '{key}'},
            {'nom': 'X-Client', 'value_template': 'hub'},
          ],
        },
      }),
      credentials: {'key': 'K1'},
      resolvedApiUrl: urlApi(),
      timeout: delai,
      cache: TokenCache(),
    );
    expect(entetes, {'X-API-Key': 'K1', 'X-Client': 'hub'});
  });

  test('définition invalide refusée', () {
    expect(() => AuthDefinition.fromMap({'mode': 'magique', 'champs': []}), throwsFormatException);
  });
}
