import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/data/hub_database.dart';
import 'package:identity_hub/i18n.dart';
import 'package:identity_hub/screens/auth_methods_screen.dart';
import 'package:identity_hub/screens/capabilities_screen.dart';
import 'package:identity_hub/screens/solutions_screen.dart';
import 'package:identity_hub/ui/forms.dart';
import 'package:identity_hub/ui/theme.dart';
import 'package:identity_hub/ui/widgets.dart';

/// Parcours réels sur les écrans d'administration, contre une COPIE de la base créée par les
/// migrations Prisma (job CI « core »).
///
/// Les champs sont repérés par leur LIBELLÉ (via les mêmes clés i18n que l'écran), jamais par
/// leur position : une position ne dit rien quand elle change, et un test qui vise le mauvais
/// champ échoue sans expliquer pourquoi.
void main() {
  const lang = Lang.en;
  final dossier = Directory('test/fixtures/generated');
  final base = File('${dossier.path}/fixture.db');
  final vecteurs = File('${dossier.path}/vectors.json');
  final present = base.existsSync() && vecteurs.existsSync();

  /// Le champ de saisie situé sous ce libellé.
  Finder champ(String cleLibelle) => find.descendant(
        of: find.ancestor(of: find.text(tr(lang, cleLibelle)), matching: find.byType(HubField)).first,
        matching: find.byType(TextField),
      );

  Finder bouton(String cleLibelle) => find.widgetWithText(HubButton, tr(lang, cleLibelle));

  /// Amène le contrôle à l'écran avant d'agir : le formulaire de méthode est plus haut que la
  /// fenêtre, et un widget hors de l'écran n'est pas cliquable.
  Future<void> taper(WidgetTester tester, Finder cible) async {
    await tester.ensureVisible(cible);
    await tester.pumpAndSettle();
    await tester.tap(cible);
    await tester.pumpAndSettle();
  }

  Future<void> saisir(WidgetTester tester, Finder cible, String texte) async {
    await tester.ensureVisible(cible);
    await tester.pumpAndSettle();
    await tester.enterText(cible, texte);
    await tester.pumpAndSettle();
  }

  group(
    'écrans Administration',
    () {
      late Directory temp;
      late HubDatabase db;

      setUp(() {
        temp = Directory.systemTemp.createTempSync('ih_admin_');
        base.copySync('${temp.path}/app.db');
        final v = jsonDecode(vecteurs.readAsStringSync()) as Map<String, dynamic>;
        File('${temp.path}/master.key').writeAsStringSync(v['masterKey'] as String);
        db = HubDatabase.openBest('${temp.path}/app.db');
      });

      tearDown(() {
        db.close();
        temp.deleteSync(recursive: true);
      });

      Future<void> monter(WidgetTester tester, Widget ecran) async {
        tester.view.physicalSize = const Size(1800, 1600);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);
        await tester.pumpWidget(MaterialApp(
          theme: buildHubTheme(Brightness.light, const Color(0xFF2563EB)),
          home: Scaffold(body: ecran),
        ));
        await tester.pumpAndSettle();
      }

      testWidgets('méthode d’authentification : chemin manquant refusé, puis création', (tester) async {
        final avant = db.authMethods().length;
        await monter(tester, AuthMethodsScreen(db: db, lang: lang));
        await taper(tester, bouton('newAuthMethod'));

        await saisir(tester, champ('name'), 'Méthode UI');
        await taper(tester, bouton('create'));
        expect(find.text(tr(lang, 'required')), findsWidgets, reason: 'chemin de la requête manquant');
        expect(db.authMethods().length, avant, reason: 'rien ne doit être écrit tant que la définition est invalide');

        await saisir(tester, champ('pathLabel'), '/oauth/token');
        await taper(tester, bouton('create'));

        final creee = db.authMethods().where((m) => m.nom == 'Méthode UI').toList();
        expect(creee, hasLength(1));
        expect(creee.first.definition.mode, 'token_request');
        expect(creee.first.definition.champs.length, 2);
      });

      testWidgets('capability : clé invalide refusée, puis création', (tester) async {
        await monter(tester, CapabilitiesScreen(db: db, lang: lang));
        await taper(tester, bouton('newCapability'));

        await saisir(tester, champ('keyLabel'), 'Mauvaise Clé');
        await saisir(tester, champ('labelLabel'), 'Sources UI');
        await taper(tester, bouton('create'));
        expect(find.text(tr(lang, 'err_invalidKey')), findsOneWidget);
        expect(db.capabilities().any((c) => c.label == 'Sources UI'), isFalse);

        await saisir(tester, champ('keyLabel'), 'ui.sources');
        await taper(tester, bouton('create'));

        final creee = db.capabilities().where((c) => c.cle == 'ui.sources').toList();
        expect(creee, hasLength(1));
        expect(creee.first.kind, 'collection');
        expect(creee.first.fields, hasLength(1), reason: 'le champ « id » proposé par défaut');
      });

      testWidgets('solution : création en choisissant sa méthode', (tester) async {
        final methode = db.authMethods().first;
        await monter(tester, SolutionsScreen(db: db, lang: lang));
        await taper(tester, bouton('newSolution'));

        await saisir(tester, champ('name'), 'Solution UI');
        await taper(tester, find.byType(DropdownButtonFormField<String>));
        await taper(tester, find.text(methode.nom).last);
        await taper(tester, bouton('create'));

        final creee = db.solutionsWithUsage().where((s) => s.nom == 'Solution UI').toList();
        expect(creee, hasLength(1));
        expect(creee.first.authMethodId, methode.id);
      });
    },
    skip: present ? false : 'Base Prisma absente (produite par le job CI « core »)',
  );
}
