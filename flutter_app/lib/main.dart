import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';

import 'data/hub_database.dart';
import 'i18n.dart';
import 'ui/app_shell.dart';
import 'ui/theme.dart';
import 'ui/tokens.dart';

void main() => runApp(const IdentityHubApp());

/// Couleur primaire par défaut de l'application web (Branding, `#2563eb`).
const Color kDefaultPrimary = Color(0xFF2563EB);

class IdentityHubApp extends StatefulWidget {
  const IdentityHubApp({super.key});

  @override
  State<IdentityHubApp> createState() => _IdentityHubAppState();
}

class _IdentityHubAppState extends State<IdentityHubApp> {
  ThemeMode _themeMode = ThemeMode.system;
  Lang _lang = Lang.fr;
  HubDatabase? _db;
  String? _error;

  // Branding lu dans la base, comme l'application web (app_settings).
  Color _primary = kDefaultPrimary;
  String? _logoFile;

  @override
  void initState() {
    super.initState();
    final chemin = HubDatabase.locate();
    if (chemin != null) {
      try {
        _brancher(HubDatabase.openBest(chemin));
      } catch (e) {
        _error = '$e';
      }
    }
  }

  @override
  void dispose() {
    _db?.close();
    super.dispose();
  }

  /// Adopte une base : la conserve et applique son Branding.
  void _brancher(HubDatabase db) {
    _db?.close();
    _db = db;
    _error = null;
    final branding = db.branding();
    _primary = parseHexColor(branding.primaryColor) ?? kDefaultPrimary;
    _logoFile = branding.logoFile;
  }

  void _open(String chemin) {
    try {
      final db = HubDatabase.openBest(chemin);
      setState(() => _brancher(db));
    } catch (e) {
      setState(() => _error = '$e');
    }
  }

  Future<void> _pickDatabase() async {
    const groupe = XTypeGroup(label: 'SQLite', extensions: <String>['db', 'sqlite']);
    final fichier = await openFile(acceptedTypeGroups: const <XTypeGroup>[groupe]);
    if (fichier != null) _open(fichier.path);
  }

  void _cycleTheme() {
    setState(() {
      _themeMode = switch (_themeMode) {
        ThemeMode.system => ThemeMode.light,
        ThemeMode.light => ThemeMode.dark,
        ThemeMode.dark => ThemeMode.system,
      };
    });
  }

  void _toggleLang() => setState(() => _lang = _lang == Lang.fr ? Lang.en : Lang.fr);

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Identity Hub',
      debugShowCheckedModeBanner: false,
      theme: buildHubTheme(Brightness.light, _primary),
      darkTheme: buildHubTheme(Brightness.dark, _primary),
      themeMode: _themeMode,
      home: AppShell(
        db: _db,
        error: _error,
        lang: _lang,
        themeMode: _themeMode,
        logoFile: _logoFile,
        onOpenDatabase: _pickDatabase,
        onCycleTheme: _cycleTheme,
        onToggleLang: _toggleLang,
      ),
    );
  }
}
