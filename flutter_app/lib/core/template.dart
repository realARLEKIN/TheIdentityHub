import 'dart:convert';

/// Portage de `server/src/services/template.ts` (partie authentification et URL).
///
/// La parité est vérifiée en CI : les résultats attendus sont produits par les fonctions
/// TypeScript réelles, puis comparés à ceux-ci.

/// Suffixe substitué au marqueur `{demo}` d'une URL de Solution, pour un tenant de démonstration.
const String demoSuffix = '-demo';

final RegExp _base64Pattern = RegExp(r'\{\{base64\(([^:{}]+):([^:{}]+)\)\}\}');
final RegExp _placeholder = RegExp(r'\{([a-zA-Z0-9_]+)\}');

/// Résout `"Bearer {access_token}"`, `"{format_url_api}/oauth/token"`, et la syntaxe
/// `"{{base64(champA:champB)}}"` du mode `basic`. Une clé absente du contexte est laissée telle quelle.
String resolveTemplate(String template, Map<String, String> context) {
  final avecBase64 = template.replaceAllMapped(_base64Pattern, (m) {
    final a = context[m.group(1)!.trim()] ?? '';
    final b = context[m.group(2)!.trim()] ?? '';
    return base64Encode(utf8.encode('$a:$b'));
  });
  return avecBase64.replaceAllMapped(
    _placeholder,
    (m) => context.containsKey(m.group(1)) ? context[m.group(1)]! : m.group(0)!,
  );
}

/// Échappement d'une valeur insérée dans une chaîne JSON (mêmes règles que le serveur).
String escapeJsonValue(String value) => value
    .replaceAll(r'\', r'\\')
    .replaceAll('"', r'\"')
    .replaceAll('\n', r'\n')
    .replaceAll('\r', r'\r')
    .replaceAll('\t', r'\t');

/// Comme [resolveTemplate], en échappant chaque valeur pour rester un JSON valide.
String resolveJsonTemplate(String template, Map<String, String> context) => template.replaceAllMapped(
      _placeholder,
      (m) => context.containsKey(m.group(1)) ? escapeJsonValue(context[m.group(1)]!) : m.group(0)!,
    );

/// Comme [resolveTemplate], en url-encodant chaque valeur (corps application/x-www-form-urlencoded).
String resolveFormUrlEncodedTemplate(String template, Map<String, String> context) =>
    template.replaceAllMapped(
      _placeholder,
      (m) => context.containsKey(m.group(1)) ? Uri.encodeComponent(context[m.group(1)]!) : m.group(0)!,
    );

/// Clés d'environnement adressables par un template du catalogue (`{env.tenant}`…).
const List<String> envContextKeys = ['tenant', 'classification', 'clientNom', 'solutionNom'];

final RegExp _strictPlaceholder = RegExp(r'\{([a-zA-Z0-9_.]+)\}');

/// Clés référencées par un template (`{sourceId}`, `{env.tenant}`…).
List<String> extractPlaceholders(String template) =>
    [for (final m in _strictPlaceholder.allMatches(template)) m.group(1)!];

/// Clés autorisées dans les templates d'une requête du catalogue : ses paramètres déclarés
/// et le contexte `env.*`, rien d'autre.
///
/// C'est LE garde-fou de sécurité de la fonctionnalité : les valeurs de credentials n'étant
/// ni des paramètres déclarés ni des clés `env`, un template `{client_secret}` est
/// mécaniquement rejeté (`validation.ts` côté serveur).
Set<String> allowedTemplateKeys(List<String> paramKeys) => {
      for (final cle in paramKeys) ...[cle, 'inputs.$cle'],
      for (final cle in envContextKeys) 'env.$cle',
    };

/// Contexte de résolution des URL d'un environnement. `{demo}` vaut la chaîne VIDE hors
/// démo : une URL sans tenant de démo se résout exactement comme avant le marqueur.
Map<String, String> envUrlContext({required String nomTenant, required bool demoTenant}) => {
      'tenant': nomTenant,
      'demo': demoTenant ? demoSuffix : '',
    };
