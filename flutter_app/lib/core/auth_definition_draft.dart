/// Brouillon de définition d'une méthode d'authentification : ce que l'éditeur manipule, et
/// que l'on valide **avec les mêmes règles** que `server/src/schemas/authDefinition.schema.ts`
/// avant d'écrire en base. Écrire un JSON invalide rendrait la méthode inutilisable par
/// l'application web, qui le refuserait au chargement.
library;

const List<String> authModes = ['token_request', 'basic', 'custom'];
const List<String> tokenRequestMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const List<String> bodyTypes = ['none', 'json', 'form_urlencoded'];
const List<String> healthCheckMethods = ['GET', 'HEAD', 'POST'];

class ChampDraft {
  ChampDraft({this.cle = '', this.label = '', this.secret = false});

  String cle;
  String label;
  bool secret;
}

class EnteteDraft {
  EnteteDraft({this.nom = '', this.valueTemplate = ''});

  String nom;
  String valueTemplate;
}

class AuthDefinitionDraft {
  AuthDefinitionDraft({
    this.mode = 'token_request',
    List<ChampDraft>? champs,
    this.method = 'POST',
    this.path = '',
    List<EnteteDraft>? headers,
    this.bodyType = 'none',
    this.bodyTemplate = '',
    this.tokenPath = 'access_token',
    this.expiresInPath = '',
    this.defaultTtl = '',
    this.injectionHeader = 'Authorization',
    this.injectionValueTemplate = 'Bearer {access_token}',
    List<EnteteDraft>? injectionHeaders,
    this.healthCheckEnabled = false,
    this.healthCheckMethod = 'GET',
    this.healthCheckPath = '',
    this.healthCheckExpectedStatus = '',
  })  : champs = champs ?? [ChampDraft(cle: 'client_id', label: 'Client ID'), ChampDraft(cle: 'client_secret', label: 'Client secret', secret: true)],
        headers = headers ?? [],
        injectionHeaders = injectionHeaders ?? [EnteteDraft(nom: 'X-API-KEY', valueTemplate: '{api_key}')];

  String mode;
  List<ChampDraft> champs;

  // Mode token_request : requête d'échange
  String method;
  String path;
  List<EnteteDraft> headers;
  String bodyType;
  String bodyTemplate;

  // Mode token_request : extraction
  String tokenPath;
  String expiresInPath;
  String defaultTtl;

  // Injection (token_request et basic : un seul en-tête ; custom : plusieurs)
  String injectionHeader;
  String injectionValueTemplate;
  List<EnteteDraft> injectionHeaders;

  // Sonde de test facultative
  bool healthCheckEnabled;
  String healthCheckMethod;
  String healthCheckPath;
  String healthCheckExpectedStatus;

  /// Reprend une définition existante (telle que stockée) pour l'éditer.
  factory AuthDefinitionDraft.fromMap(Map<String, dynamic> m) {
    final requete = (m['token_request'] as Map?)?.cast<String, dynamic>() ?? const {};
    final extraction = (m['token_extraction'] as Map?)?.cast<String, dynamic>() ?? const {};
    final injection = (m['injection'] as Map?)?.cast<String, dynamic>() ?? const {};
    final sonde = (m['health_check'] as Map?)?.cast<String, dynamic>();
    List<EnteteDraft> entetes(Object? liste) => [
          for (final h in (liste as List? ?? const []))
            EnteteDraft(nom: (h as Map)['nom'] as String? ?? '', valueTemplate: h['value_template'] as String? ?? ''),
        ];

    final defaut = AuthDefinitionDraft();
    return AuthDefinitionDraft(
      mode: m['mode'] as String? ?? 'token_request',
      champs: [
        for (final c in (m['champs'] as List? ?? const []))
          ChampDraft(
            cle: (c as Map)['cle'] as String? ?? '',
            label: c['label'] as String? ?? '',
            secret: c['secret'] == true,
          ),
      ],
      method: requete['method'] as String? ?? 'POST',
      path: requete['path'] as String? ?? '',
      headers: entetes(requete['headers']),
      bodyType: requete['body_type'] as String? ?? 'none',
      bodyTemplate: requete['body_template'] as String? ?? '',
      tokenPath: extraction['token_path'] as String? ?? 'access_token',
      expiresInPath: extraction['expires_in_path'] as String? ?? '',
      defaultTtl: extraction['default_ttl_seconds']?.toString() ?? '',
      injectionHeader: injection['header'] as String? ?? 'Authorization',
      injectionValueTemplate: injection['value_template'] as String? ?? 'Bearer {access_token}',
      injectionHeaders: injection['headers'] == null ? defaut.injectionHeaders : entetes(injection['headers']),
      healthCheckEnabled: sonde != null,
      healthCheckMethod: sonde?['method'] as String? ?? 'GET',
      healthCheckPath: sonde?['path'] as String? ?? '',
      healthCheckExpectedStatus: sonde?['expected_status']?.toString() ?? '',
    );
  }

  /// Erreurs par champ (clé d'erreur → clé de libellé), vide si la définition est valide.
  /// Mêmes règles que le schéma Zod du serveur.
  Map<String, String> validate() {
    final erreurs = <String, String>{};
    void requis(String cle, String valeur) {
      if (valeur.trim().isEmpty) erreurs[cle] = 'required';
    }

    if (!authModes.contains(mode)) erreurs['mode'] = 'invalid';

    if (champs.isEmpty) erreurs['champs'] = 'atLeastOneField';
    for (var i = 0; i < champs.length; i++) {
      requis('champ:$i:cle', champs[i].cle);
      requis('champ:$i:label', champs[i].label);
    }
    final cles = [for (final c in champs) c.cle.trim()].where((c) => c.isNotEmpty).toList();
    if (cles.toSet().length != cles.length) erreurs['champs'] = 'duplicateKeys';

    if (mode == 'token_request') {
      requis('path', path);
      if (!tokenRequestMethods.contains(method)) erreurs['method'] = 'invalid';
      if (!bodyTypes.contains(bodyType)) erreurs['bodyType'] = 'invalid';
      if (bodyType != 'none') requis('bodyTemplate', bodyTemplate);
      for (var i = 0; i < headers.length; i++) {
        requis('header:$i:nom', headers[i].nom);
        requis('header:$i:value', headers[i].valueTemplate);
      }
      requis('tokenPath', tokenPath);
      if (defaultTtl.trim().isNotEmpty) {
        final ttl = int.tryParse(defaultTtl.trim());
        if (ttl == null || ttl <= 0) erreurs['defaultTtl'] = 'positiveInteger';
      }
    }

    if (mode == 'token_request' || mode == 'basic') {
      requis('injectionHeader', injectionHeader);
      requis('injectionValueTemplate', injectionValueTemplate);
    } else if (mode == 'custom') {
      if (injectionHeaders.isEmpty) erreurs['injectionHeaders'] = 'atLeastOneHeader';
      for (var i = 0; i < injectionHeaders.length; i++) {
        requis('injection:$i:nom', injectionHeaders[i].nom);
        requis('injection:$i:value', injectionHeaders[i].valueTemplate);
      }
    }

    if (healthCheckEnabled) {
      requis('healthCheckPath', healthCheckPath);
      if (!healthCheckMethods.contains(healthCheckMethod)) erreurs['healthCheckMethod'] = 'invalid';
      if (healthCheckExpectedStatus.trim().isNotEmpty) {
        final statut = int.tryParse(healthCheckExpectedStatus.trim());
        if (statut == null || statut < 100 || statut > 599) erreurs['healthCheckExpectedStatus'] = 'httpStatus';
      }
    }

    return erreurs;
  }

  /// Définition au format stocké (celui que lit l'application web).
  Map<String, dynamic> toMap() {
    Map<String, dynamic> entete(EnteteDraft h) => {'nom': h.nom.trim(), 'value_template': h.valueTemplate.trim()};

    final definition = <String, dynamic>{
      'champs': [
        for (final c in champs) {'cle': c.cle.trim(), 'label': c.label.trim(), 'secret': c.secret},
      ],
      'mode': mode,
    };

    if (mode == 'token_request') {
      definition['token_request'] = {
        'method': method,
        'path': path.trim(),
        'headers': [for (final h in headers) entete(h)],
        'body_type': bodyType,
        if (bodyType != 'none') 'body_template': bodyTemplate,
      };
      definition['token_extraction'] = {
        'token_path': tokenPath.trim(),
        if (expiresInPath.trim().isNotEmpty) 'expires_in_path': expiresInPath.trim(),
        if (defaultTtl.trim().isNotEmpty) 'default_ttl_seconds': int.parse(defaultTtl.trim()),
      };
    }

    definition['injection'] = mode == 'custom'
        ? {
            'headers': [for (final h in injectionHeaders) entete(h)],
          }
        : {'header': injectionHeader.trim(), 'value_template': injectionValueTemplate.trim()};

    if (healthCheckEnabled) {
      definition['health_check'] = {
        'path': healthCheckPath.trim(),
        'method': healthCheckMethod,
        if (healthCheckExpectedStatus.trim().isNotEmpty)
          'expected_status': int.parse(healthCheckExpectedStatus.trim()),
      };
    }

    return definition;
  }
}
