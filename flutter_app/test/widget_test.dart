import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/i18n.dart';

void main() {
  test('chaque libellé existe en français et en anglais', () {
    expect(translationsComplete(), isTrue);
  });

  test('le compteur {n} est remplacé', () {
    expect(tr(Lang.fr, 'envCount', n: 3), '3 environnement(s)');
    expect(tr(Lang.en, 'envCount', n: 3), '3 environment(s)');
  });

  test('une clé inconnue retombe sur la clé elle-même', () {
    expect(tr(Lang.fr, 'inconnue'), 'inconnue');
  });
}
