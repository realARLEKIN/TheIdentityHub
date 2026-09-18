import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';

import 'data/hub_database.dart';
import 'i18n.dart';
import 'screens/clients_screen.dart';
import 'screens/home_screen.dart';
import 'screens/no_database_screen.dart';

void main() => runApp(const IdentityHubApp());

/// Couleur primaire par défaut de l'application web (Branding).
const Color kPrimary = Color(0xFF2563EB);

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

  @override
  void initState() {
    super.initState();
    final chemin = HubDatabase.locate();
    if (chemin != null) {
      try {
        _db = HubDatabase.open(chemin);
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

  void _open(String chemin) {
    try {
      final db = HubDatabase.open(chemin);
      setState(() {
        _db?.close();
        _db = db;
        _error = null;
      });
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

  ThemeData _theme(Brightness brightness) => ThemeData(
        colorSchemeSeed: kPrimary,
        brightness: brightness,
        useMaterial3: true,
      );

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Identity Hub',
      debugShowCheckedModeBanner: false,
      theme: _theme(Brightness.light),
      darkTheme: _theme(Brightness.dark),
      themeMode: _themeMode,
      home: Shell(
        db: _db,
        error: _error,
        lang: _lang,
        themeMode: _themeMode,
        onOpenDatabase: _pickDatabase,
        onCycleTheme: _cycleTheme,
        onToggleLang: _toggleLang,
      ),
    );
  }
}

/// Coquille : navigation latérale (comme la barre latérale de l'application web) + contenu.
class Shell extends StatefulWidget {
  const Shell({
    super.key,
    required this.db,
    required this.error,
    required this.lang,
    required this.themeMode,
    required this.onOpenDatabase,
    required this.onCycleTheme,
    required this.onToggleLang,
  });

  final HubDatabase? db;
  final String? error;
  final Lang lang;
  final ThemeMode themeMode;
  final VoidCallback onOpenDatabase;
  final VoidCallback onCycleTheme;
  final VoidCallback onToggleLang;

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;

  IconData get _themeIcon => switch (widget.themeMode) {
        ThemeMode.system => Icons.brightness_auto,
        ThemeMode.light => Icons.light_mode,
        ThemeMode.dark => Icons.dark_mode,
      };

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final db = widget.db;

    final Widget contenu;
    if (db == null) {
      contenu = NoDatabaseScreen(lang: lang, error: widget.error, onOpen: widget.onOpenDatabase);
    } else if (_index == 0) {
      contenu = HomeScreen(db: db, lang: lang);
    } else {
      contenu = ClientsScreen(db: db, lang: lang);
    }

    return Scaffold(
      body: Row(
        children: [
          NavigationRail(
            selectedIndex: _index,
            onDestinationSelected: (i) => setState(() => _index = i),
            labelType: NavigationRailLabelType.all,
            leading: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: CircleAvatar(
                backgroundColor: Theme.of(context).colorScheme.primary,
                foregroundColor: Theme.of(context).colorScheme.onPrimary,
                child: const Text('IH'),
              ),
            ),
            trailing: Expanded(
              child: Align(
                alignment: Alignment.bottomCenter,
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 16),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: tr(lang, 'openDb'),
                        icon: const Icon(Icons.folder_open),
                        onPressed: widget.onOpenDatabase,
                      ),
                      IconButton(
                        tooltip: tr(lang, 'theme'),
                        icon: Icon(_themeIcon),
                        onPressed: widget.onCycleTheme,
                      ),
                      TextButton(
                        onPressed: widget.onToggleLang,
                        child: Text(lang == Lang.fr ? 'FR' : 'EN'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            destinations: [
              NavigationRailDestination(
                icon: const Icon(Icons.home_outlined),
                selectedIcon: const Icon(Icons.home),
                label: Text(tr(lang, 'home')),
              ),
              NavigationRailDestination(
                icon: const Icon(Icons.business_outlined),
                selectedIcon: const Icon(Icons.business),
                label: Text(tr(lang, 'clients')),
              ),
            ],
          ),
          const VerticalDivider(width: 1),
          Expanded(child: contenu),
        ],
      ),
    );
  }
}
