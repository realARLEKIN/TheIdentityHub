import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';

/// Clients : liste à gauche, fiche à droite (environnements + matrices de flux).
class ClientsScreen extends StatefulWidget {
  const ClientsScreen({super.key, required this.db, required this.lang});

  final HubDatabase db;
  final Lang lang;

  @override
  State<ClientsScreen> createState() => _ClientsScreenState();
}

class _ClientsScreenState extends State<ClientsScreen> {
  String? _selectionne;

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final clients = widget.db.clients();
    ClientRow? client;
    for (final c in clients) {
      if (c.id == _selectionne) client = c;
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          width: 320,
          child: clients.isEmpty
              ? Center(child: Text(tr(lang, 'noClients')))
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  itemCount: clients.length,
                  itemBuilder: (context, i) {
                    final c = clients[i];
                    return ListTile(
                      leading: CircleAvatar(child: Text(c.nom.isEmpty ? '?' : c.nom[0].toUpperCase())),
                      title: Text(c.nom),
                      subtitle: Text(tr(lang, 'envCount', n: c.environnements)),
                      selected: c.id == _selectionne,
                      onTap: () => setState(() => _selectionne = c.id),
                    );
                  },
                ),
        ),
        const VerticalDivider(width: 1),
        Expanded(
          child: client == null
              ? Center(child: Text(tr(lang, 'selectClient')))
              : _FicheClient(db: widget.db, client: client, lang: lang),
        ),
      ],
    );
  }
}

class _FicheClient extends StatelessWidget {
  const _FicheClient({required this.db, required this.client, required this.lang});

  final HubDatabase db;
  final ClientRow client;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final environnements = db.environnements(client.id);
    final matrices = db.flowMatrices(client.id);

    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text(client.nom, style: theme.textTheme.headlineSmall),
        if ((client.description ?? '').isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(client.description!, style: theme.textTheme.bodyMedium),
        ],
        const SizedBox(height: 24),
        Text(tr(lang, 'environments'), style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        if (environnements.isEmpty)
          Text(tr(lang, 'noEnvironments'))
        else
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: DataTable(
              columns: [
                DataColumn(label: Text(tr(lang, 'solution'))),
                DataColumn(label: Text(tr(lang, 'classification'))),
                DataColumn(label: Text(tr(lang, 'tenant'))),
                DataColumn(label: Text(tr(lang, 'status'))),
                DataColumn(label: Text(tr(lang, 'credentials'))),
              ],
              rows: [
                for (final e in environnements)
                  DataRow(cells: [
                    DataCell(Text(e.solution)),
                    DataCell(Text(e.classification)),
                    DataCell(Text(e.demo ? '${e.tenant} (${tr(lang, 'demo')})' : e.tenant)),
                    DataCell(_Statut(actif: e.actif, lang: lang)),
                    DataCell(_StatutCredential(statut: e.credential, lang: lang)),
                  ]),
              ],
            ),
          ),
        const SizedBox(height: 24),
        Text(tr(lang, 'flowMatrices'), style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        if (matrices.isEmpty)
          Text(tr(lang, 'noMatrices'))
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final m in matrices) Chip(label: Text(m))],
          ),
      ],
    );
  }
}

/// Le credential se déchiffre-t-il ici ? Preuve visible que la clé et le format sont compatibles
/// avec l'application actuelle — la valeur elle-même n'est jamais affichée.
class _StatutCredential extends StatelessWidget {
  const _StatutCredential({required this.statut, required this.lang});

  final CredentialStatus statut;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final (IconData icone, Color couleur, String cle) = switch (statut) {
      CredentialStatus.ok => (Icons.lock_open, scheme.primary, 'credOk'),
      CredentialStatus.none => (Icons.remove_circle_outline, scheme.onSurfaceVariant, 'credNone'),
      CredentialStatus.missingKey => (Icons.key_off, scheme.error, 'credMissingKey'),
      CredentialStatus.unreadable => (Icons.error_outline, scheme.error, 'credUnreadable'),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icone, size: 16, color: couleur),
        const SizedBox(width: 6),
        Text(tr(lang, cle)),
      ],
    );
  }
}

class _Statut extends StatelessWidget {
  const _Statut({required this.actif, required this.lang});

  final bool actif;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Chip(
      visualDensity: VisualDensity.compact,
      backgroundColor: actif ? scheme.primaryContainer : scheme.surfaceContainerHighest,
      label: Text(tr(lang, actif ? 'active' : 'inactive')),
    );
  }
}
