import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:pointycastle/export.dart';

/// Chiffrement des credentials, **compatible octet pour octet** avec `server/src/services/crypto.ts`.
///
/// Format : `iv.authTag.ciphertext`, chaque partie en base64, AES-256-GCM, IV de 12 octets,
/// tag de 16 octets, texte clair = JSON `{ champ: valeur }`. La clé est la `MASTER_KEY` (64
/// caractères hexadécimaux), lue dans `master.key` à côté de la base.
///
/// C'est ce qui permet de reprendre une base existante sans migration : un credential chiffré
/// par l'application Node se déchiffre ici, et inversement (vérifié en CI dans les deux sens).
class CredentialCipher {
  CredentialCipher(Uint8List key) : _key = key {
    if (key.length != 32) {
      throw ArgumentError('La clé doit faire 32 octets (${key.length} reçus)');
    }
  }

  factory CredentialCipher.fromHex(String hex) {
    final propre = hex.trim();
    if (!RegExp(r'^[0-9a-fA-F]{64}$').hasMatch(propre)) {
      throw const FormatException('MASTER_KEY doit être une clé hex de 32 octets (64 caractères)');
    }
    final octets = Uint8List(32);
    for (var i = 0; i < 32; i++) {
      octets[i] = int.parse(propre.substring(i * 2, i * 2 + 2), radix: 16);
    }
    return CredentialCipher(octets);
  }

  /// Clé lue dans [cheminFichier] (`master.key`), ou `null` si absente ou illisible.
  static CredentialCipher? tryLoad(String cheminFichier) {
    final fichier = File(cheminFichier);
    if (!fichier.existsSync()) return null;
    try {
      return CredentialCipher.fromHex(fichier.readAsStringSync());
    } on FormatException {
      return null;
    }
  }

  static const int ivLength = 12;
  static const int tagLength = 16;
  static final Random _aleatoire = Random.secure();

  final Uint8List _key;

  GCMBlockCipher _moteur(bool chiffrer, Uint8List iv) => GCMBlockCipher(AESEngine())
    ..init(chiffrer, AEADParameters(KeyParameter(_key), tagLength * 8, iv, Uint8List(0)));

  /// Chiffre `{ champ: valeur }` en un blob opaque `iv.authTag.ciphertext`.
  String encrypt(Map<String, String> values) {
    final iv = Uint8List.fromList(List<int>.generate(ivLength, (_) => _aleatoire.nextInt(256)));
    final sortie = _moteur(true, iv).process(Uint8List.fromList(utf8.encode(jsonEncode(values))));
    // PointyCastle renvoie `chiffré || tag` ; Node les sépare.
    final chiffre = sortie.sublist(0, sortie.length - tagLength);
    final tag = sortie.sublist(sortie.length - tagLength);
    return [base64Encode(iv), base64Encode(tag), base64Encode(chiffre)].join('.');
  }

  /// Déchiffre un blob produit par [encrypt] ou par le serveur Node.
  ///
  /// Lève une exception si le tag d'authentification ne correspond pas (clé erronée ou
  /// donnée altérée) : on ne rend jamais un contenu non authentifié.
  Map<String, String> decrypt(String payload) {
    final parties = payload.split('.');
    if (parties.length != 3 || parties.any((p) => p.isEmpty)) {
      throw const FormatException('Format de credential chiffré invalide');
    }
    final iv = base64Decode(parties[0]);
    final tag = base64Decode(parties[1]);
    final chiffre = base64Decode(parties[2]);
    final clair = _moteur(false, iv).process(Uint8List.fromList([...chiffre, ...tag]));
    final objet = jsonDecode(utf8.decode(clair)) as Map<String, dynamic>;
    return objet.map((cle, valeur) => MapEntry(cle, valeur is String ? valeur : '$valeur'));
  }
}

/// Masque une valeur secrète pour affichage (ex : « ••••1234 »), comme `maskSecret` côté Node.
String maskSecret(String value) => value.length <= 4 ? '••••' : '••••${value.substring(value.length - 4)}';
