import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/core/crypto.dart';

const _cleTest = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';

void main() {
  group('chiffrement Dart', () {
    final cipher = CredentialCipher.fromHex(_cleTest);

    test('aller-retour, caractères spéciaux et emoji compris', () {
      final valeurs = {'client_id': 'abc', 'secret': 'é€😀 "quote" \\ \n', 'vide': ''};
      expect(cipher.decrypt(cipher.encrypt(valeurs)), valeurs);
    });

    test('IV aléatoire : deux chiffrés du même contenu diffèrent', () {
      final valeurs = {'a': 'b'};
      expect(cipher.encrypt(valeurs), isNot(cipher.encrypt(valeurs)));
    });

    test('format iv.tag.chiffré avec un IV de 12 octets et un tag de 16', () {
      final parties = cipher.encrypt({'a': 'b'}).split('.');
      expect(parties, hasLength(3));
      expect(base64Decode(parties[0]), hasLength(12));
      expect(base64Decode(parties[1]), hasLength(16));
    });

    test('une donnée altérée est refusée', () {
      final parties = cipher.encrypt({'a': 'b'}).split('.');
      final chiffre = base64Decode(parties[2]);
      chiffre[0] ^= 0xff;
      final altere = [parties[0], parties[1], base64Encode(chiffre)].join('.');
      expect(() => cipher.decrypt(altere), throwsA(anything));
    });

    test('une autre clé est refusée', () {
      final autre = CredentialCipher.fromHex('ff' * 32);
      expect(() => autre.decrypt(cipher.encrypt({'a': 'b'})), throwsA(anything));
    });

    test('format et clé invalides', () {
      expect(() => cipher.decrypt('pas-un-blob'), throwsFormatException);
      expect(() => CredentialCipher.fromHex('abc'), throwsFormatException);
    });

    test('masquage identique au serveur', () {
      expect(maskSecret('abc'), '••••');
      expect(maskSecret('secret1234'), '••••1234');
    });
  });

  final vecteurs = File('test/fixtures/generated/vectors.json');
  group(
    'parité avec le serveur Node',
    () {
      late Map<String, dynamic> v;
      late CredentialCipher cipher;
      setUpAll(() {
        v = jsonDecode(vecteurs.readAsStringSync()) as Map<String, dynamic>;
        cipher = CredentialCipher.fromHex(v['masterKey'] as String);
      });

      test('déchiffre ce que Node a chiffré', () {
        final cas = v['crypto'] as List;
        expect(cas, isNotEmpty);
        for (final c in cas) {
          final attendu = Map<String, String>.from(c['values'] as Map);
          expect(cipher.decrypt(c['payload'] as String), attendu);
        }
      });

      test('produit des chiffrés que Node relira (vérifié par tool/verify_dart_writes.mts)', () {
        final cas = [
          for (final c in v['crypto'] as List)
            {'values': c['values'], 'payload': cipher.encrypt(Map<String, String>.from(c['values'] as Map))},
        ];
        File('test/fixtures/generated/dart_ciphertexts.json').writeAsStringSync(jsonEncode(cas));
      });
    },
    skip: vecteurs.existsSync() ? false : 'Vecteurs Node absents (produits par le job CI « core »)',
  );
}
