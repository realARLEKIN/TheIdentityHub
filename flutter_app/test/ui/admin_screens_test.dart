import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/data/hub_database.dart';
import 'package:identity_hub/i18n.dart';
import 'package:identity_hub/screens/auth_methods_screen.dart';
import 'package:identity_hub/screens/solutions_screen.dart';
import 'package:identity_hub/ui/theme.dart';
import 'package:identity_hub/ui/widgets.dart';

/// Parcours réels sur les écrans d'administration, contre une COPIE de la base créée par les
/// migrations Prisma (job CI « core »).
void main() {
  final dossier = Directory('test/fixtures/generated');
  final base = File('${dossier.path}/fixture.db');
  final vecteurs = File('${dossier.path}/vectors.json');
  final present = base.existsSync() && vecteurs.existsSync();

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
        tester.view.physicalSize = const Size(1800, 1400);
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
        await monter(tester, AuthMethodsScreen(db: db, lang: Lang.en));
        await tester.tap(find.widgetWithText(HubButton, 'New method'));
        await tester.pumpAndSettle();

        // Champs dans l'ordre : nom, (clé, libellé) × 2 champs de credentials, chemin…
        final champs = find.byType(TextField);
        await tester.enterText(champs.at(0), 'Méthode UI');
        await tester.tap(find.widgetWithText(HubButton, 'Create'));
        await tester.pumpAndSettle();
        expect(find.text('Required'), findsWidgets, reason: 'chemin de la requête manquant');
        expect(db.authMethods().length, avant);

        await tester.enterText(find.byType(TextField).at(5), '/oauth/token');
        await tester.tap(find.widgetWithText(HubButton, 'Create'));
        await tester.pumpAndSettle();

        final creee = db.authMethods().where((m) => m.nom == 'Méthode UI').toList();
        expect(creee, hasLength(1));
        expect(creee.first.definition.mode, 'token_request');
        expect(creee.first.definition.champs.length, 2);
      });

      testWidgets('solution : création en choisissant sa méthode', (tester) async {
        final methode = db.authMethods().first;
        await monter(tester, SolutionsScreen(db: db, lang: Lang.en));
        await tester.tap(find.widgetWithText(HubButton, 'New solution'));
        await tester.pumpAndSettle();

        await tester.enterText(find.byType(TextField).at(0), 'Solution UI');
        await tester.tap(find.byType(DropdownButtonFormField<String>));
        await tester.pumpAndSettle();
        await tester.tap(find.text(methode.nom).last);
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(HubButton, 'Create'));
        await tester.pumpAndSettle();

        final creee = db.solutionsWithUsage().where((s) => s.nom == 'Solution UI').toList();
        expect(creee, hasLength(1));
        expect(creee.first.authMethodId, methode.id);
      });
    },
    skip: present ? false : 'Base Prisma absente (produite par le job CI « core »)',
  );
}
