import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/core/object_path.dart';
import 'package:identity_hub/core/template.dart';

void main() {
  group('templates (cas de référence)', () {
    test('substitution simple, clé inconnue conservée', () {
      expect(resolveTemplate('Bearer {access_token}', {'access_token': 'abc'}), 'Bearer abc');
      expect(resolveTemplate('{a}/{inconnue}', {'a': 'x'}), 'x/{inconnue}');
    });

    test('base64 du mode basic', () {
      expect(
        resolveTemplate('Basic {{base64(user:pass)}}', {'user': 'alice', 'pass': 'p@ss'}),
        'Basic ${base64Encode(utf8.encode('alice:p@ss'))}',
      );
    });

    test('marqueur {demo}', () {
      const format = 'https://{tenant}.api.identitynow{demo}.com';
      expect(resolveTemplate(format, envUrlContext(nomTenant: 'acme', demoTenant: true)),
          'https://acme.api.identitynow-demo.com');
      expect(resolveTemplate(format, envUrlContext(nomTenant: 'acme', demoTenant: false)),
          'https://acme.api.identitynow.com');
    });

    test('échappements JSON et formulaire', () {
      expect(resolveJsonTemplate('{"s":"{v}"}', {'v': 'a"b\n'}), r'{"s":"a\"b\n"}');
      expect(resolveFormUrlEncodedTemplate('x={v}', {'v': 'a b&c'}), 'x=a%20b%26c');
    });

    test('chemin pointillé', () {
      final json = {
        'data': {'access_token': 't', 'items': [{'id': 1}]},
      };
      expect(getByPath(json, 'data.access_token'), 't');
      expect(getByPath(json, 'data.items.0.id'), 1);
      expect(getByPath(json, 'data.absent'), isNull);
    });
  });

  final vecteurs = File('test/fixtures/generated/vectors.json');
  test(
    'parité avec template.ts (résultats produits par le code TypeScript)',
    () {
      final v = jsonDecode(vecteurs.readAsStringSync()) as Map<String, dynamic>;
      final cas = v['templates'] as List;
      expect(cas, isNotEmpty);
      for (final c in cas) {
        final contexte = Map<String, String>.from(c['context'] as Map);
        final template = c['template'] as String;
        final obtenu = switch (c['fn'] as String) {
          'resolveTemplate' => resolveTemplate(template, contexte),
          'resolveJsonTemplate' => resolveJsonTemplate(template, contexte),
          'resolveFormUrlEncodedTemplate' => resolveFormUrlEncodedTemplate(template, contexte),
          final autre => throw StateError('Fonction inconnue : $autre'),
        };
        expect(obtenu, c['expected'], reason: '${c['fn']}("$template")');
      }
    },
    skip: vecteurs.existsSync() ? false : 'Vecteurs Node absents (produits par le job CI « core »)',
  );
}
