import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Fiche client : environnements et matrices de flux, comme `ClientDetailPage` de l'application
/// web. Lecture seule tant que les formulaires ne sont pas portés : aucun bouton factice.
class ClientDetailScreen extends StatelessWidget {
  const ClientDetailScreen({super.key, required this.db, required this.lang, required this.clientId});

  final HubDatabase db;
  final Lang lang;
  final String clientId;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    ClientRow? client;
    for (final c in db.clients()) {
      if (c.id == clientId) client = c;
    }
    if (client == null) return EmptyState(message: tr(lang, 'noClients'));

    final environnements = db.environnements(clientId);
    final matrices = db.flowMatrices(clientId);
    final discret = TextStyle(fontSize: 14, color: hub.mutedForeground);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: client.nom,
            description: (client.description ?? '').isEmpty ? tr(lang, 'clientDetailDescription') : client.description,
          ),
          const SizedBox(height: 24),
          SectionCard(
            title: tr(lang, 'environments'),
            flushContent: environnements.isNotEmpty,
            child: environnements.isEmpty
                ? EmptyState(message: tr(lang, 'noEnvironments'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'solution'), flex: 3),
                      HubColumn(tr(lang, 'classification'), flex: 2),
                      HubColumn(tr(lang, 'tenant'), flex: 2),
                      HubColumn(tr(lang, 'status'), flex: 2),
                      HubColumn(tr(lang, 'credentials'), flex: 3),
                    ],
                    rows: [
                      for (final e in environnements)
                        [
                          Row(
                            children: [
                              InitialsAvatar(name: e.solution),
                              const SizedBox(width: 8),
                              Flexible(child: Text(e.solution, overflow: TextOverflow.ellipsis)),
                            ],
                          ),
                          Text(e.classification),
                          Text(e.demo ? '${e.tenant} · ${tr(lang, 'demo')}' : e.tenant, style: discret),
                          HubBadge(
                            label: tr(lang, e.actif ? 'active' : 'inactive'),
                            tone: e.actif ? BadgeTone.success : BadgeTone.neutral,
                          ),
                          _StatutCredential(statut: e.credential, lang: lang),
                        ],
                    ],
                  ),
          ),
          const SizedBox(height: 16),
          SectionCard(
            title: tr(lang, 'flowMatrices'),
            icon: Icons.account_tree_outlined,
            child: matrices.isEmpty
                ? EmptyState(message: tr(lang, 'noMatrices'))
                : Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final m in matrices) HubBadge(label: m)],
                  ),
          ),
        ],
      ),
    );
  }
}

/// Le credential se déchiffre-t-il sur ce poste ? Preuve visible que la clé et le format sont
/// compatibles avec l'application actuelle — la valeur elle-même n'est jamais affichée.
class _StatutCredential extends StatelessWidget {
  const _StatutCredential({required this.statut, required this.lang});

  final CredentialStatus statut;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final (IconData icone, Color couleur, String cle) = switch (statut) {
      CredentialStatus.ok => (Icons.lock_open_outlined, hub.success, 'credOk'),
      CredentialStatus.none => (Icons.remove_circle_outline, hub.mutedForeground, 'credNone'),
      CredentialStatus.missingKey => (Icons.key_off_outlined, hub.destructive, 'credMissingKey'),
      CredentialStatus.unreadable => (Icons.error_outline, hub.destructive, 'credUnreadable'),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icone, size: 14, color: couleur),
        const SizedBox(width: 6),
        Flexible(child: Text(tr(lang, cle), overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: couleur))),
      ],
    );
  }
}
