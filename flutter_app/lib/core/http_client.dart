import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// Réponse d'un appel sortant.
class HttpResult {
  const HttpResult(this.status, this.body, this.url);

  final int status;
  final String body;

  /// URL finale, après redirections éventuelles.
  final Uri url;

  bool get ok => status >= 200 && status < 300;
}

class RequestTimeoutException implements Exception {
  RequestTimeoutException(this.timeout);

  final Duration timeout;

  @override
  String toString() => 'Timeout après ${timeout.inMilliseconds}ms';
}

const int maxRedirections = 5;
const Set<int> _statutsRedirection = {301, 302, 303, 307, 308};

/// En-têtes conservés lors d'une redirection vers une AUTRE origine — tout le reste est retiré.
///
/// Même règle que `server/src/services/httpClient.ts` (durcissement du 2026-09-16) : un en-tête
/// d'authentification personnalisé (`X-API-Key`) ne doit jamais partir vers le site désigné par
/// une redirection. Liste blanche plutôt que noire : aucun nom d'en-tête secret n'est prévisible.
const Set<String> crossOriginHeaders = {'accept', 'accept-language', 'user-agent'};

String _origine(Uri u) => '${u.scheme}://${u.host}:${u.port}';

/// Appel HTTP avec délai global (redirections comprises) et suivi de redirections maîtrisé :
/// 5 sauts au plus, `http`/`https` seulement, 303 (et 301/302 après POST) repassent en GET sans corps.
Future<HttpResult> sendWithTimeout(
  String method,
  Uri url, {
  Map<String, String> headers = const {},
  String? body,
  required Duration timeout,
}) async {
  final client = HttpClient();
  try {
    return await _envoyer(client, method.toUpperCase(), url, Map.of(headers), body).timeout(timeout);
  } on TimeoutException {
    throw RequestTimeoutException(timeout);
  } finally {
    client.close(force: true);
  }
}

Future<HttpResult> _envoyer(
  HttpClient client,
  String method,
  Uri url,
  Map<String, String> headers,
  String? body,
) async {
  var courante = url;
  var methode = method;
  var entetes = headers;
  var corps = body;

  for (var saut = 0;; saut++) {
    final requete = await client.openUrl(methode, courante);
    requete.followRedirects = false;
    entetes.forEach((nom, valeur) => requete.headers.set(nom, valeur, preserveHeaderCase: true));
    if (corps != null) {
      final octets = utf8.encode(corps);
      requete.contentLength = octets.length;
      requete.add(octets);
    }
    final reponse = await requete.close();
    final location = reponse.headers.value(HttpHeaders.locationHeader);

    if (!_statutsRedirection.contains(reponse.statusCode) || location == null || saut >= maxRedirections) {
      final octets = await reponse.fold<List<int>>(<int>[], (acc, morceau) => acc..addAll(morceau));
      return HttpResult(reponse.statusCode, utf8.decode(octets, allowMalformed: true), courante);
    }
    await reponse.drain<void>();

    final suivante = courante.resolve(location);
    // Seuls http et https sont suivis ; toute autre cible est rendue telle quelle à l'appelant.
    if (suivante.scheme != 'http' && suivante.scheme != 'https') {
      return HttpResult(reponse.statusCode, '', courante);
    }

    if (_origine(suivante) != _origine(courante)) {
      entetes = {
        for (final e in entetes.entries)
          if (crossOriginHeaders.contains(e.key.toLowerCase())) e.key: e.value,
      };
    }

    final repasseEnGet = reponse.statusCode == 303 ||
        ((reponse.statusCode == 301 || reponse.statusCode == 302) && methode == 'POST');
    if (repasseEnGet) {
      methode = methode == 'HEAD' ? 'HEAD' : 'GET';
      corps = null;
      entetes = {
        for (final e in entetes.entries)
          if (e.key.toLowerCase() != 'content-type') e.key: e.value,
      };
    }

    courante = suivante;
  }
}
