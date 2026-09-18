import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:identity_hub/data/hub_database.dart';
import 'package:identity_hub/i18n.dart';
import 'package:identity_hub/screens/client_detail_screen.dart';
import 'package:identity_hub/screens/clients_list_screen.dart';
import 'package:identity_hub/ui/theme.dart';
import 'package:identity_hub/ui/widgets.dart';

/// Parcours d'interface réels (clics, saisie) sur une COPIE de la base créée par les migrations
/// Prisma — job CI « core ». La copie évite d'altérer la base que Node relit ensuite.
void main() {
  final dossier = Directory('test/fixtures/generated');
  final base = File('${dossier.path}/fixture.db');
  final vecteurs = File('${dossier.path}/vectors.json');
  final present = base.existsSync() && vecteurs.existsSync();

  group(
    'écrans Clients',
    () {
      late Directory temp;
      late HubDatabase db;
      late Map<String, dynamic> seed;

      setUp(() {
        temp = Directory.systemTemp.createTempSync('ih_ui_');
        base.copySync('${temp.path}/app.db');
        final v = jsonDecode(vecteurs.readAsStringSync()) as Map<String, dynamic>;
        seed = v['seed'] as Map<String, dynamic>;
        // master.key à côté de la base, comme dans un dossier userdata/ réel.
        File('${temp.path}/master.key').writeAsStringSync(v['masterKey'] as String);
        db = HubDatabase.openBest('${temp.path}/app.db');
      });

      tearDown(() {
        db.close();
        temp.deleteSync(recursive: true);
      });

      Future<void> monter(WidgetTester tester, Widget ecran) async {
        tester.view.physicalSize = const Size(1600, 1100);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);
        await tester.pumpWidget(MaterialApp(
          theme: buildHubTheme(Brightness.light, const Color(0xFF2563EB)),
          home: Scaffold(body: ecran),
        ));
        await tester.pumpAndSettle();
      }

      testWidgets('créer un client ouvre sa fiche', (tester) async {
        expect(db.writable, isTrue);
        String? ouvert;
        await monter(tester, ClientsListScreen(db: db, lang: Lang.en, onOpen: (c) => ouvert = c.nom));
        await tester.tap(find.widgetWithText(HubButton, 'New client'));
        await tester.pumpAndSettle();
        await tester.enterText(find.byType(TextField).first, 'Widget client');
        await tester.tap(find.widgetWithText(HubButton, 'Create'));
        await tester.pumpAndSettle();
        expect(ouvert, 'Widget client');
        expect(db.clients().any((c) => c.nom == 'Widget client'), isTrue);
      });

      testWidgets('un nom vide est refusé, rien n’est créé', (tester) async {
        final avant = db.clients().length;
        await monter(tester, ClientsListScreen(db: db, lang: Lang.en, onOpen: (_) {}));
        await tester.tap(find.widgetWithText(HubButton, 'New client'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(HubButton, 'Create'));
        await tester.pumpAndSettle();
        expect(find.text('Required'), findsOneWidget);
        expect(db.clients().length, avant);
      });

      testWidgets('suppression : dépendants listés, confirmation exigée', (tester) async {
        final clientId = seed['clientId'] as String;
        var supprime = false;
        await monter(
          tester,
          ClientDetailScreen(db: db, lang: Lang.en, clientId: clientId, onChanged: () {}, onDeleted: () => supprime = true),
        );
        await tester.tap(find.widgetWithText(HubButton, 'Delete'));
        await tester.pumpAndSettle();
        expect(find.textContaining('environment(s)'), findsWidgets);

        final bouton = tester.widget<HubButton>(find.widgetWithText(HubButton, 'Delete everything'));
        expect(bouton.onPressed, isNull, reason: 'désactivé tant que la case n’est pas cochée');

        await tester.tap(find.byType(Checkbox));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(HubButton, 'Delete everything'));
        await tester.pumpAndSettle();
        expect(supprime, isTrue);
        expect(db.clientName(clientId), isNull);
      });

      testWidgets('édition d’environnement : secret masqué, laissé vide = conservé', (tester) async {
        final envId = seed['envId'] as String;
        final avant = db.loadExecutionContext(envId, db.cipher!).credentials;
        await monter(
          tester,
          ClientDetailScreen(
            db: db,
            lang: Lang.en,
            clientId: seed['clientId'] as String,
            onChanged: () {},
            onDeleted: () {},
          ),
        );
        await tester.tap(find.text('production'));
        await tester.pumpAndSettle();
        expect(find.textContaining('Leave blank to keep'), findsOneWidget);
        await tester.tap(find.widgetWithText(HubButton, 'Save'));
        await tester.pumpAndSettle();
        expect(db.loadExecutionContext(envId, db.cipher!).credentials, avant);
      });
    },
    skip: present ? false : 'Base Prisma absente (produite par le job CI « core »)',
  );
}
