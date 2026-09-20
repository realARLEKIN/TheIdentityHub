import 'dart:convert';

import 'http_client.dart';
import 'object_path.dart';
import 'template.dart';

/// Échec d'authentification, avec un message destiné à l'utilisateur (jamais de secret).
class AuthException implements Exception {
  AuthException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Champ de credential déclaré par une méthode d'authentification.
class Champ {
  const Champ(this.cle, this.label, this.secret);

  final String cle;
  final String label;
  final bool secret;
}

/// Définition d'une méthode d'authentification (`auth_methods.definition`), telle que la
/// décrit `server/src/schemas/authDefinition.schema.ts` : `token_request`, `basic` ou `custom`.
class AuthDefinition {
  AuthDefinition._(this.mode, this.champs, this._brut);

  factory AuthDefinition.fromJson(String json) =>
      AuthDefinition.fromMap(jsonDecode(json) as Map<String, dynamic>);

  factory AuthDefinition.fromMap(Map<String, dynamic> m) {
    final mode = m['mode'];
    if (mode != 'token_request' && mode != 'basic' && mode != 'custom') {
      throw FormatException('Mode d’authentification inconnu : $mode');
    }
    final champs = <Champ>[
      for (final c in (m['champs'] as List? ?? const []))
        Champ(
          (c as Map)['cle'] as String,
          (c['label'] as String?) ?? (c['cle'] as String),
          c['secret'] == true,
        ),
    ];
    if (champs.isEmpty) throw const FormatException('Aucun champ de credential déclaré');
    return AuthDefinition._(mode as String, champs, m);
  }

  final String mode;
  final List<Champ> champs;
  final Map<String, dynamic> _brut;

  /// Définition brute, telle qu'elle est stockée — lue par l'éditeur de méthode.
  Map<String, dynamic> get raw => _brut;

  Map<String, dynamic> get injection => _brut['injection'] as Map<String, dynamic>;
  Map<String, dynamic> get tokenRequest => _brut['token_request'] as Map<String, dynamic>;
  Map<String, dynamic> get tokenExtraction => _brut['token_extraction'] as Map<String, dynamic>;
}

/// Cache des jetons par environnement, avec la même marge de sécurité (30 s) que le serveur :
/// un jeton qui expire dans moins de 30 s est redemandé plutôt que risqué.
class TokenCache {
  TokenCache({DateTime Function()? now}) : _now = now ?? DateTime.now;

  static const Duration safetyMargin = Duration(seconds: 30);

  final DateTime Function() _now;
  final Map<String, (String, DateTime)> _entrees = {};

  String? get(String environnementId) {
    final entree = _entrees[environnementId];
    if (entree != null && entree.$2.subtract(safetyMargin).isAfter(_now())) return entree.$1;
    return null;
  }

  void set(String environnementId, String token, num ttlSeconds) {
    _entrees[environnementId] = (token, _now().add(Duration(milliseconds: (ttlSeconds * 1000).round())));
  }
}

String _sansSlashFinal(String s) => s.replaceAll(RegExp(r'/+$'), '');
String _sansSlashInitial(String s) => s.replaceAll(RegExp(r'^/+'), '');

/// En-têtes d'authentification à injecter dans un appel, selon le mode de la méthode —
/// portage de `buildAuthHeaders` (`server/src/services/proxyAuth.service.ts`).
Future<Map<String, String>> buildAuthHeaders({
  required String environnementId,
  required AuthDefinition definition,
  required Map<String, String> credentials,
  required String resolvedApiUrl,
  required Duration timeout,
  required TokenCache cache,
}) async {
  switch (definition.mode) {
    case 'basic':
      final injectionBasic = definition.injection;
      return {
        injectionBasic['header'] as String:
            resolveTemplate(injectionBasic['value_template'] as String, credentials),
      };
    case 'custom':
      return {
        for (final h in definition.injection['headers'] as List)
          (h as Map)['nom'] as String: resolveTemplate(h['value_template'] as String, credentials),
      };
    default:
      final jeton = cache.get(environnementId) ??
          await _demanderJeton(
            environnementId: environnementId,
            definition: definition,
            credentials: credentials,
            resolvedApiUrl: resolvedApiUrl,
            timeout: timeout,
            cache: cache,
          );
      final injectionJeton = definition.injection;
      return {
        injectionJeton['header'] as String: resolveTemplate(
          injectionJeton['value_template'] as String,
          {...credentials, 'access_token': jeton},
        ),
      };
  }
}

Future<String> _demanderJeton({
  required String environnementId,
  required AuthDefinition definition,
  required Map<String, String> credentials,
  required String resolvedApiUrl,
  required Duration timeout,
  required TokenCache cache,
}) async {
  final contexte = {...credentials, 'format_url_api': resolvedApiUrl};
  final requete = definition.tokenRequest;
  final extraction = definition.tokenExtraction;

  final chemin = resolveTemplate(requete['path'] as String, contexte);
  final url = '${_sansSlashFinal(resolvedApiUrl)}/${_sansSlashInitial(chemin)}';

  final typeCorps = (requete['body_type'] as String?) ?? 'none';
  final entetes = <String, String>{};
  if (typeCorps == 'json') entetes['content-type'] = 'application/json';
  if (typeCorps == 'form_urlencoded') entetes['content-type'] = 'application/x-www-form-urlencoded';
  for (final h in (requete['headers'] as List? ?? const [])) {
    final entete = h as Map;
    entetes[entete['nom'] as String] = resolveTemplate(entete['value_template'] as String, contexte);
  }

  String? corps;
  if (typeCorps == 'json') {
    corps = resolveJsonTemplate((requete['body_template'] as String?) ?? '', contexte);
  } else if (typeCorps == 'form_urlencoded') {
    corps = resolveFormUrlEncodedTemplate((requete['body_template'] as String?) ?? '', contexte);
  }

  final HttpResult reponse;
  try {
    reponse = await sendWithTimeout(
      requete['method'] as String,
      Uri.parse(url),
      headers: entetes,
      body: corps,
      timeout: timeout,
    );
  } catch (e) {
    throw AuthException('Échec de connexion au serveur d’authentification : $e');
  }

  if (!reponse.ok) {
    throw AuthException('Échec de la requête d’authentification (HTTP ${reponse.status})');
  }

  final Object? json;
  try {
    json = jsonDecode(reponse.body);
  } on FormatException {
    throw AuthException('Réponse d’authentification invalide (JSON attendu)');
  }

  final cheminJeton = extraction['token_path'] as String;
  final jeton = getByPath(json, cheminJeton);
  if (jeton is! String || jeton.isEmpty) {
    throw AuthException('Champ "$cheminJeton" introuvable dans la réponse d’authentification');
  }

  final cheminExpiration = extraction['expires_in_path'] as String?;
  final brut = cheminExpiration == null ? null : getByPath(json, cheminExpiration);
  final num ttl;
  if (brut is num && brut > 0) {
    ttl = brut;
  } else if (brut is String && (num.tryParse(brut) ?? 0) > 0) {
    ttl = num.parse(brut);
  } else {
    ttl = (extraction['default_ttl_seconds'] as num?) ?? 0;
  }
  if (ttl > 0) cache.set(environnementId, jeton, ttl);

  return jeton;
}
