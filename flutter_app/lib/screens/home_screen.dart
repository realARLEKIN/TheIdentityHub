import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/app_shell.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Accueil : les cartes « En un coup d'œil » de l'application web (mêmes objets, mêmes textes).
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.db, required this.lang, required this.onNavigate});

  final HubDatabase db;
  final Lang lang;
  final ValueChanged<HubRoute> onNavigate;

  @override
  Widget build(BuildContext context) {
    final c = db.counts();
    final hub = context.hub;

    final cartes = <_Stat>[
      _Stat(Icons.apartment_outlined, tr(lang, 'clients'), c.clients,
          tr(lang, 'envActiveCount', n: c.environnements).replaceAll('{a}', '${c.environnementsActifs}'),
          tr(lang, 'descClients'), const ClientsRoute()),
      _Stat(Icons.extension_outlined, tr(lang, 'solutions'), c.solutions,
          tr(lang, 'authMethodsCount', n: c.authMethods), tr(lang, 'descSolutions'), const SolutionsRoute()),
      _Stat(Icons.send_outlined, tr(lang, 'apiCatalog'), c.apiRequests, tr(lang, 'sequences', n: c.apiSequences),
          tr(lang, 'descApiCatalog'), null),
      _Stat(Icons.widgets_outlined, tr(lang, 'capabilities'), c.capabilities, null, tr(lang, 'descCapabilities'),
          const CapabilitiesRoute()),
      _Stat(Icons.space_dashboard_outlined, tr(lang, 'dashboards'), c.dashboards, tr(lang, 'widgets', n: c.widgets),
          tr(lang, 'descDashboards'), null),
      _Stat(Icons.description_outlined, tr(lang, 'procedures'), c.procedures, null, tr(lang, 'descProcedures'), null),
      _Stat(Icons.account_tree_outlined, tr(lang, 'matrixTemplates'), c.flowMatrixTemplates,
          tr(lang, 'customerMatrices', n: c.flowMatrices), tr(lang, 'descMatrixTemplates'), null),
    ];

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          PageHeader(title: tr(lang, 'home'), description: tr(lang, 'homeDescription')),
          const SizedBox(height: 28),
          Text(tr(lang, 'glance'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: hub.mutedForeground)),
          const SizedBox(height: 12),
          LayoutBuilder(
            builder: (context, contraintes) {
              const ecart = 12.0;
              final colonnes = contraintes.maxWidth >= 1100 ? 4 : (contraintes.maxWidth >= 620 ? 2 : 1);
              final largeur = (contraintes.maxWidth - ecart * (colonnes - 1)) / colonnes;
              return Wrap(
                spacing: ecart,
                runSpacing: ecart,
                children: [
                  for (final carte in cartes)
                    SizedBox(
                      width: largeur,
                      child: _CarteStat(
                        stat: carte,
                        onTap: carte.route == null ? null : () => onNavigate(carte.route!),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _Stat {
  const _Stat(this.icon, this.label, this.valeur, this.detail, this.description, this.route);

  final IconData icon;
  final String label;
  final int valeur;
  final String? detail;
  final String description;

  /// Écran ouvert au clic ; `null` tant que l'écran n'est pas encore porté.
  final HubRoute? route;
}

class _CarteStat extends StatelessWidget {
  const _CarteStat({required this.stat, this.onTap});

  final _Stat stat;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final theme = Theme.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 150),
      child: HubCard(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(stat.icon, size: 16, color: hub.mutedForeground),
                const SizedBox(width: 8),
                Expanded(child: Text(stat.label, style: theme.textTheme.titleSmall)),
                if (onTap != null) Icon(Icons.arrow_forward, size: 14, color: hub.mutedForeground),
              ],
            ),
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(
                  '${stat.valeur}',
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()]),
                ),
                if (stat.detail != null) ...[
                  const SizedBox(width: 8),
                  Flexible(child: Text(stat.detail!, style: theme.textTheme.bodySmall)),
                ],
              ],
            ),
            const SizedBox(height: 8),
            Text(stat.description, style: theme.textTheme.bodySmall),
          ],
        ),
      ),
    );
  }
}
