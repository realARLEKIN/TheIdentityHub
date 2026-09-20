import 'dart:io';

import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../screens/auth_methods_screen.dart';
import '../screens/capabilities_screen.dart';
import '../screens/client_detail_screen.dart';
import '../screens/clients_list_screen.dart';
import '../screens/home_screen.dart';
import '../screens/no_database_screen.dart';
import '../screens/solutions_screen.dart';
import 'tokens.dart';

/// Écrans atteignables. Classe scellée : l'aiguillage ci-dessous est vérifié exhaustif.
sealed class HubRoute {
  const HubRoute();
}

class HomeRoute extends HubRoute {
  const HomeRoute();
}

class ClientsRoute extends HubRoute {
  const ClientsRoute();
}

class ClientDetailRoute extends HubRoute {
  const ClientDetailRoute(this.id, this.nom);

  final String id;
  final String nom;
}

class SolutionsRoute extends HubRoute {
  const SolutionsRoute();
}

class AuthMethodsRoute extends HubRoute {
  const AuthMethodsRoute();
}

class CapabilitiesRoute extends HubRoute {
  const CapabilitiesRoute();
}

/// Coquille : barre latérale (repliable) + barre supérieure à fil d'Ariane + page — la même
/// structure que `AppShell.tsx` de l'application web.
class AppShell extends StatefulWidget {
  const AppShell({
    super.key,
    required this.db,
    required this.error,
    required this.lang,
    required this.themeMode,
    required this.logoFile,
    required this.onOpenDatabase,
    required this.onCycleTheme,
    required this.onToggleLang,
  });

  final HubDatabase? db;
  final String? error;
  final Lang lang;
  final ThemeMode themeMode;

  /// Logo du Branding (fichier dans uploads/), sinon le logo de l'application.
  final String? logoFile;
  final VoidCallback onOpenDatabase;
  final VoidCallback onCycleTheme;
  final VoidCallback onToggleLang;

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  HubRoute _route = const HomeRoute();
  bool? _replieManuellement;

  void _aller(HubRoute route) => setState(() => _route = route);

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final lang = widget.lang;
    final db = widget.db;

    final Widget page;
    if (db == null) {
      page = NoDatabaseScreen(lang: lang, error: widget.error, onOpen: widget.onOpenDatabase);
    } else {
      page = switch (_route) {
        HomeRoute() => HomeScreen(db: db, lang: lang, onNavigate: _aller),
        ClientsRoute() => ClientsListScreen(
            db: db,
            lang: lang,
            onOpen: (c) => _aller(ClientDetailRoute(c.id, c.nom)),
          ),
        ClientDetailRoute(:final id) => ClientDetailScreen(
            db: db,
            lang: lang,
            clientId: id,
            onChanged: () => setState(() {}),
            onDeleted: () => _aller(const ClientsRoute()),
          ),
        SolutionsRoute() => SolutionsScreen(db: db, lang: lang),
        AuthMethodsRoute() => AuthMethodsScreen(db: db, lang: lang),
        CapabilitiesRoute() => CapabilitiesScreen(db: db, lang: lang),
      };
    }

    return Scaffold(
      backgroundColor: hub.background,
      body: LayoutBuilder(
        builder: (context, contraintes) {
          // Repliée d'office sur une fenêtre étroite, sauf choix explicite de l'utilisateur.
          final replie = _replieManuellement ?? contraintes.maxWidth < 900;
          return Row(
            children: [
              _BarreLaterale(
                replie: replie,
                route: _route,
                lang: lang,
                themeMode: widget.themeMode,
                logoFile: widget.logoFile,
                baseOuverte: db != null,
                onNavigate: _aller,
                onOpenDatabase: widget.onOpenDatabase,
                onCycleTheme: widget.onCycleTheme,
                onToggleLang: widget.onToggleLang,
              ),
              Expanded(
                child: Column(
                  children: [
                    _BarreSuperieure(
                      route: db == null ? null : _route,
                      lang: lang,
                      nomClient: (id) => db?.clientName(id),
                      onToggleSidebar: () => setState(() => _replieManuellement = !replie),
                      onNavigate: _aller,
                    ),
                    Expanded(child: page),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _BarreLaterale extends StatelessWidget {
  const _BarreLaterale({
    required this.replie,
    required this.route,
    required this.lang,
    required this.themeMode,
    required this.logoFile,
    required this.baseOuverte,
    required this.onNavigate,
    required this.onOpenDatabase,
    required this.onCycleTheme,
    required this.onToggleLang,
  });

  final bool replie;
  final HubRoute route;
  final Lang lang;
  final ThemeMode themeMode;
  final String? logoFile;
  final bool baseOuverte;
  final ValueChanged<HubRoute> onNavigate;
  final VoidCallback onOpenDatabase;
  final VoidCallback onCycleTheme;
  final VoidCallback onToggleLang;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final (IconData iconeTheme, String cleTheme) = switch (themeMode) {
      ThemeMode.light => (Icons.light_mode_outlined, 'themeLight'),
      ThemeMode.dark => (Icons.dark_mode_outlined, 'themeDark'),
      ThemeMode.system => (Icons.brightness_auto_outlined, 'themeSystem'),
    };

    final logo = ClipRRect(
      borderRadius: BorderRadius.circular(7),
      child: logoFile != null
          ? Image.file(File(logoFile!), width: 28, height: 28, fit: BoxFit.contain)
          : Image.asset('assets/app_logo.png', width: 28, height: 28),
    );

    return AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      width: replie ? 60 : 256,
      decoration: BoxDecoration(
        color: hub.sidebar,
        border: Border(right: BorderSide(color: hub.sidebarBorder)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
            child: Row(
              children: [
                logo,
                if (!replie) ...[
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Identity Hub',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: hub.sidebarForeground),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (baseOuverte) ...[
            _ElementNav(
              icone: Icons.home_outlined,
              libelle: tr(lang, 'home'),
              actif: route is HomeRoute,
              replie: replie,
              onTap: () => onNavigate(const HomeRoute()),
            ),
            _ElementNav(
              icone: Icons.apartment_outlined,
              libelle: tr(lang, 'clients'),
              actif: route is ClientsRoute || route is ClientDetailRoute,
              replie: replie,
              onTap: () => onNavigate(const ClientsRoute()),
            ),
            // Groupe « Administration », comme la barre latérale du web.
            if (!replie)
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 16, 18, 4),
                child: Text(
                  tr(lang, 'administration'),
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: hub.mutedForeground),
                ),
              )
            else
              const SizedBox(height: 14),
            _ElementNav(
              icone: Icons.extension_outlined,
              libelle: tr(lang, 'solutions'),
              actif: route is SolutionsRoute,
              replie: replie,
              onTap: () => onNavigate(const SolutionsRoute()),
            ),
            _ElementNav(
              icone: Icons.key_outlined,
              libelle: tr(lang, 'authMethods'),
              actif: route is AuthMethodsRoute,
              replie: replie,
              onTap: () => onNavigate(const AuthMethodsRoute()),
            ),
            _ElementNav(
              icone: Icons.widgets_outlined,
              libelle: tr(lang, 'capabilities'),
              actif: route is CapabilitiesRoute,
              replie: replie,
              onTap: () => onNavigate(const CapabilitiesRoute()),
            ),
          ],
          const Spacer(),
          _ElementNav(icone: Icons.folder_open_outlined, libelle: tr(lang, 'openDb'), replie: replie, onTap: onOpenDatabase),
          _ElementNav(icone: iconeTheme, libelle: tr(lang, cleTheme), replie: replie, onTap: onCycleTheme),
          _ElementNav(icone: Icons.translate, libelle: tr(lang, 'languageName'), replie: replie, onTap: onToggleLang),
          const SizedBox(height: 10),
        ],
      ),
    );
  }
}

/// Élément de navigation : même gabarit que `SidebarMenuButton` (32 px, rayon 8, fond d'accent
/// à l'état actif ; icône seule avec infobulle quand la barre est repliée).
class _ElementNav extends StatefulWidget {
  const _ElementNav({
    required this.icone,
    required this.libelle,
    required this.replie,
    required this.onTap,
    this.actif = false,
  });

  final IconData icone;
  final String libelle;
  final bool replie;
  final bool actif;
  final VoidCallback onTap;

  @override
  State<_ElementNav> createState() => _ElementNavState();
}

class _ElementNavState extends State<_ElementNav> {
  bool _survol = false;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final fond = widget.actif
        ? hub.sidebarAccent
        : _survol
            ? hub.sidebarAccent.withValues(alpha: 0.7)
            : Colors.transparent;
    final element = MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _survol = true),
      onExit: (_) => setState(() => _survol = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: Container(
          height: 32,
          margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 1),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(8)),
          child: Row(
            mainAxisAlignment: widget.replie ? MainAxisAlignment.center : MainAxisAlignment.start,
            children: [
              Icon(widget.icone, size: 16, color: hub.sidebarForeground),
              if (!widget.replie) ...[
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    widget.libelle,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: widget.actif ? FontWeight.w500 : FontWeight.w400,
                      color: hub.sidebarForeground,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
    return widget.replie ? Tooltip(message: widget.libelle, child: element) : element;
  }
}

/// Chevron séparateur du fil d'Ariane.
Widget _separateur(HubTokens hub) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Icon(Icons.chevron_right, size: 14, color: hub.mutedForeground),
    );

class _BarreSuperieure extends StatelessWidget {
  const _BarreSuperieure({
    required this.route,
    required this.lang,
    required this.nomClient,
    required this.onToggleSidebar,
    required this.onNavigate,
  });

  final HubRoute? route;
  final Lang lang;

  /// Nom ACTUEL d'un client (il a pu être renommé depuis la navigation).
  final String? Function(String id) nomClient;
  final VoidCallback onToggleSidebar;
  final ValueChanged<HubRoute> onNavigate;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final discret = TextStyle(fontSize: 14, color: hub.mutedForeground);
    final courant = TextStyle(fontSize: 14, color: hub.foreground);

    final List<Widget> fil = switch (route) {
      null => [Text('Identity Hub', style: courant)],
      HomeRoute() => [Text(tr(lang, 'home'), style: courant)],
      ClientsRoute() => [Text(tr(lang, 'clients'), style: courant)],
      SolutionsRoute() => [Text(tr(lang, 'administration'), style: discret), _separateur(hub), Text(tr(lang, 'solutions'), style: courant)],
      AuthMethodsRoute() => [Text(tr(lang, 'administration'), style: discret), _separateur(hub), Text(tr(lang, 'authMethods'), style: courant)],
      CapabilitiesRoute() => [Text(tr(lang, 'administration'), style: discret), _separateur(hub), Text(tr(lang, 'capabilities'), style: courant)],
      ClientDetailRoute(:final id, :final nom) => [
          MouseRegion(
            cursor: SystemMouseCursors.click,
            child: GestureDetector(
              onTap: () => onNavigate(const ClientsRoute()),
              child: Text(tr(lang, 'clients'), style: discret),
            ),
          ),
          _separateur(hub),
          Flexible(child: Text(nomClient(id) ?? nom, overflow: TextOverflow.ellipsis, style: courant)),
        ],
    };

    return Container(
      height: 56,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: hub.border))),
      child: Row(
        children: [
          IconButton(
            tooltip: tr(lang, 'toggleSidebar'),
            onPressed: onToggleSidebar,
            icon: Icon(Icons.view_sidebar_outlined, size: 18, color: hub.foreground),
            style: IconButton.styleFrom(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              minimumSize: const Size(32, 32),
            ),
          ),
          Container(width: 1, height: 16, margin: const EdgeInsets.only(left: 6, right: 12), color: hub.border),
          Expanded(child: Row(children: fil)),
        ],
      ),
    );
  }
}
