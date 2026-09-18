import 'dart:math';

final Random _aleatoire = Random.secure();
int _compteur = _aleatoire.nextInt(36 * 36 * 36 * 36);

String _cadrer(String valeur, int longueur) =>
    valeur.length >= longueur ? valeur.substring(valeur.length - longueur) : valeur.padLeft(longueur, '0');

/// Identifiant au format cuid (25 caractères, `c` + base 36), la même forme que les
/// `@default(cuid())` de Prisma : une ligne créée ici est indiscernable d'une ligne créée par
/// le serveur. Horodatage + compteur + aléa : unicité assurée sans coordination.
String newCuid() {
  _compteur = (_compteur + 1) % (36 * 36 * 36 * 36);
  final horodatage = _cadrer(DateTime.now().millisecondsSinceEpoch.toRadixString(36), 8);
  final compteur = _cadrer(_compteur.toRadixString(36), 4);
  final empreinte = _cadrer(_aleatoire.nextInt(36 * 36 * 36 * 36).toRadixString(36), 4);
  final alea = _cadrer(_aleatoire.nextInt(1 << 32).toRadixString(36), 4) +
      _cadrer(_aleatoire.nextInt(1 << 32).toRadixString(36), 4);
  return 'c$horodatage$compteur$empreinte$alea';
}
