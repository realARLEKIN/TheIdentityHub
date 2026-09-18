import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Écran affiché quand aucune base n'a été trouvée (ou n'a pu être ouverte).
class NoDatabaseScreen extends StatelessWidget {
  const NoDatabaseScreen({super.key, required this.lang, required this.error, required this.onOpen});

  final Lang lang;
  final String? error;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: HubCard(
            padding: const EdgeInsets.all(32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Image.asset('assets/app_logo.png', width: 64, height: 64),
                ),
                const SizedBox(height: 20),
                Text(tr(lang, 'noDbTitle'), style: theme.textTheme.titleLarge),
                const SizedBox(height: 8),
                Text(tr(lang, 'noDbHint'), textAlign: TextAlign.center, style: theme.textTheme.bodyMedium?.copyWith(color: hub.mutedForeground)),
                if (error != null) ...[
                  const SizedBox(height: 16),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: hub.destructive.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(HubTokens.radius),
                    ),
                    child: Text('${tr(lang, 'openError')} : $error', style: TextStyle(fontSize: 13, color: hub.destructive)),
                  ),
                ],
                const SizedBox(height: 24),
                HubButton(label: tr(lang, 'openDb'), icon: Icons.folder_open_outlined, onPressed: onOpen),
                const SizedBox(height: 24),
                Text(tr(lang, 'searchedIn'), style: theme.textTheme.labelMedium),
                const SizedBox(height: 6),
                for (final chemin in HubDatabase.candidates())
                  Text(chemin, textAlign: TextAlign.center, style: theme.textTheme.bodySmall?.copyWith(fontFamily: 'monospace')),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
