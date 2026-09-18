import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';

/// Accueil : les mêmes cartes « En un coup d'œil » que l'application web.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.db, required this.lang});

  final HubDatabase db;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final c = db.counts();
    final theme = Theme.of(context);

    final cartes = <_Carte>[
      _Carte(Icons.business, tr(lang, 'clients'), c.clients,
          tr(lang, 'envCount', n: c.environnements)),
      _Carte(Icons.dns, tr(lang, 'environments'), c.environnements,
          tr(lang, 'activeCount', n: c.environnementsActifs)),
      _Carte(Icons.extension, tr(lang, 'solutions'), c.solutions,
          tr(lang, 'authMethods', n: c.authMethods)),
      _Carte(Icons.send, tr(lang, 'apiCatalog'), c.apiRequests,
          tr(lang, 'sequences', n: c.apiSequences)),
      _Carte(Icons.widgets_outlined, tr(lang, 'capabilities'), c.capabilities, null),
      _Carte(Icons.dashboard_outlined, tr(lang, 'dashboards'), c.dashboards,
          tr(lang, 'widgets', n: c.widgets)),
      _Carte(Icons.menu_book_outlined, tr(lang, 'procedures'), c.procedures, null),
      _Carte(Icons.account_tree_outlined, tr(lang, 'matrixTemplates'), c.flowMatrixTemplates,
          tr(lang, 'customerMatrices', n: c.flowMatrices)),
    ];

    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text(tr(lang, 'home'), style: theme.textTheme.headlineSmall),
        const SizedBox(height: 4),
        Text(
          '${tr(lang, 'readOnly')} — ${db.path}',
          style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
        const SizedBox(height: 24),
        Text(tr(lang, 'glance'), style: theme.textTheme.titleSmall),
        const SizedBox(height: 12),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [for (final carte in cartes) _CarteView(carte: carte)],
        ),
      ],
    );
  }
}

class _Carte {
  const _Carte(this.icon, this.label, this.valeur, this.detail);

  final IconData icon;
  final String label;
  final int valeur;
  final String? detail;
}

class _CarteView extends StatelessWidget {
  const _CarteView({required this.carte});

  final _Carte carte;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      width: 240,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(carte.icon, size: 18, color: theme.colorScheme.onSurfaceVariant),
                  const SizedBox(width: 8),
                  Expanded(child: Text(carte.label, style: theme.textTheme.titleSmall)),
                ],
              ),
              const SizedBox(height: 8),
              Text('${carte.valeur}', style: theme.textTheme.headlineMedium),
              if (carte.detail != null)
                Text(
                  carte.detail!,
                  style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
