import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Liste des clients : tableau cliquable, comme `ClientsListPage` de l'application web.
class ClientsListScreen extends StatelessWidget {
  const ClientsListScreen({super.key, required this.db, required this.lang, required this.onOpen});

  final HubDatabase db;
  final Lang lang;
  final ValueChanged<ClientRow> onOpen;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final clients = db.clients();

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(title: tr(lang, 'clients'), description: tr(lang, 'clientsDescription')),
          const SizedBox(height: 24),
          HubCard(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: clients.isEmpty
                ? EmptyState(message: tr(lang, 'noClients'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'name'), flex: 3),
                      HubColumn(tr(lang, 'environments'), flex: 2),
                      HubColumn(tr(lang, 'description'), flex: 4),
                    ],
                    rows: [
                      for (final c in clients)
                        [
                          Row(
                            children: [
                              InitialsAvatar(name: c.nom, size: 28),
                              const SizedBox(width: 10),
                              Flexible(
                                child: Text(c.nom,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                              ),
                            ],
                          ),
                          Text(tr(lang, 'envCount', n: c.environnements)),
                          Text(
                            (c.description ?? '').isEmpty ? '—' : c.description!,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 14, color: hub.mutedForeground),
                          ),
                        ],
                    ],
                    onRowTap: (i) => onOpen(clients[i]),
                  ),
          ),
        ],
      ),
    );
  }
}
