import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/core/http_client.dart';

/// Deux serveurs sur deux ports = deux origines : c'est ce qui permet de vérifier qu'un
/// en-tête secret ne suit PAS une redirection vers un autre site.
void main() {
  late HttpServer cible;
  late HttpServer autre;
  final entetesRecus = <String, Map<String, String?>>{};
  String? methodeAutre;
  String? corpsAutre;
  var passagesBoucle = 0;

  Map<String, String?> capturer(HttpRequest req) => {
        'x-api-key': req.headers.value('x-api-key'),
        'authorization': req.headers.value('authorization'),
        'accept': req.headers.value('accept'),
      };

  setUpAll(() async {
    autre = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    autre.listen((req) async {
      try {
        entetesRecus[req.uri.path] = capturer(req);
        methodeAutre = req.method;
        corpsAutre = await utf8.decoder.bind(req).join();
        req.response.write('autre');
        await req.response.close();
      } catch (_) {}
    });

    cible = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    cible.listen((req) async {
      try {
        entetesRecus[req.uri.path] = capturer(req);
        await req.drain<void>();
        final r = req.response;
        switch (req.uri.path) {
          case '/depart':
            r.statusCode = 302;
            r.headers.set('location', '/arrivee');
          case '/arrivee':
            r.write('arrivé');
          case '/vers-autre':
            r.statusCode = 302;
            r.headers.set('location', 'http://127.0.0.1:${autre.port}/vol');
          case '/post-303':
            r.statusCode = 303;
            r.headers.set('location', 'http://127.0.0.1:${autre.port}/apres-303');
          case '/boucle':
            passagesBoucle++;
            r.statusCode = 302;
            r.headers.set('location', '/boucle');
          case '/lent':
            await Future<void>.delayed(const Duration(seconds: 2));
            r.write('trop tard');
          case '/unicode':
            r.headers.contentType = ContentType.json;
            r.add(utf8.encode('{"nom":"Évaluation ✓"}'));
          default:
            r.statusCode = 404;
        }
        await r.close();
      } catch (_) {}
    });
  });

  tearDownAll(() async {
    await cible.close(force: true);
    await autre.close(force: true);
  });

  Uri url(String chemin) => Uri.parse('http://127.0.0.1:${cible.port}$chemin');
  const secrets = {'Authorization': 'Bearer SECRET', 'X-API-Key': 'SECRET-API-KEY', 'Accept': 'application/json'};
  const delai = Duration(seconds: 5);

  test('même origine : les en-têtes d’authentification suivent la redirection', () async {
    final r = await sendWithTimeout('GET', url('/depart'), headers: secrets, timeout: delai);
    expect(r.status, 200);
    expect(r.body, 'arrivé');
    expect(entetesRecus['/arrivee']!['x-api-key'], 'SECRET-API-KEY');
    expect(entetesRecus['/arrivee']!['authorization'], 'Bearer SECRET');
  });

  test('autre origine : les en-têtes d’authentification sont retirés, accept est conservé', () async {
    final r = await sendWithTimeout('GET', url('/vers-autre'), headers: secrets, timeout: delai);
    expect(r.status, 200);
    expect(entetesRecus['/vol']!['x-api-key'], isNull);
    expect(entetesRecus['/vol']!['authorization'], isNull);
    expect(entetesRecus['/vol']!['accept'], 'application/json');
  });

  test('303 après POST : repasse en GET sans corps', () async {
    await sendWithTimeout(
      'POST',
      url('/post-303'),
      headers: {'content-type': 'application/json'},
      body: '{"a":1}',
      timeout: delai,
    );
    expect(methodeAutre, 'GET');
    expect(corpsAutre, isEmpty);
  });

  test('boucle de redirections bornée à 5 sauts', () async {
    passagesBoucle = 0;
    final r = await sendWithTimeout('GET', url('/boucle'), timeout: delai);
    expect(r.status, 302);
    expect(passagesBoucle, maxRedirections + 1);
  });

  test('délai dépassé', () async {
    await expectLater(
      sendWithTimeout('GET', url('/lent'), timeout: const Duration(milliseconds: 300)),
      throwsA(isA<RequestTimeoutException>()),
    );
  });

  test('corps UTF-8 préservé', () async {
    final r = await sendWithTimeout('GET', url('/unicode'), timeout: delai);
    expect(jsonDecode(r.body), {'nom': 'Évaluation ✓'});
  });
}
