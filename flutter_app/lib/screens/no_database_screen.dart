import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';

/// Écran affiché quand aucune base n'a été trouvée (ou n'a pu être ouverte).
class NoDatabaseScreen extends StatelessWidget {
  const NoDatabaseScreen({
    super.key,
    required this.lang,
    required this.error,
    required this.onOpen,
  });

  final Lang lang;
  final String? error;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.storage, size: 48, color: theme.colorScheme.primary),
              const SizedBox(height: 16),
              Text(tr(lang, 'noDbTitle'), style: theme.textTheme.headlineSmall),
              const SizedBox(height: 8),
              Text(tr(lang, 'noDbHint'), textAlign: TextAlign.center),
              if (error != null) ...[
                const SizedBox(height: 12),
                Text(
                  '${tr(lang, 'openError')} : $error',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ],
              const SizedBox(height: 20),
              FilledButton.icon(
                onPressed: onOpen,
                icon: const Icon(Icons.folder_open),
                label: Text(tr(lang, 'openDb')),
              ),
              const SizedBox(height: 16),
              // Où l'application a cherché : utile pour comprendre un « rien trouvé ».
              for (final chemin in HubDatabase.candidates())
                Text(chemin, style: theme.textTheme.bodySmall, textAlign: TextAlign.center),
            ],
          ),
        ),
      ),
    );
  }
}
