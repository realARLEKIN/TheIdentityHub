import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'client_form_dialog.dart';

/// Liste des clients : tableau cliquable et création, comme `ClientsListPage` du web.
class ClientsListScreen extends StatefulWidget {
  const ClientsListScreen({super.key, required this.db, required this.lang, required this.onOpen});

  final HubDatabase db;
  final Lang lang;
  final ValueChanged<ClientRow> onOpen;

  @override
  State<ClientsListScreen> createState() => _ClientsListScreenState();
}

class _ClientsListScreenState extends State<ClientsListScreen> {
  /// Création : comme dans l'application web, la fiche du nouveau client s'ouvre aussitôt.
  Future<void> _nouveau() async {
    final id = await showClientFormDialog(context, db: widget.db, lang: widget.lang);
    if (id == null || !mounted) return;
    showHubToast(context, tr(widget.lang, 'clientCreated'));
    for (final c in widget.db.clients()) {
      if (c.id == id) {
        widget.onOpen(c);
        return;
      }
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final lang = widget.lang;
    final clients = widget.db.clients();

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: tr(lang, 'clients'),
            description: tr(lang, 'clientsDescription'),
            actions: [
              HubButton(
                label: tr(lang, 'newClient'),
                icon: Icons.add,
                onPressed: widget.db.writable ? _nouveau : null,
              ),
            ],
          ),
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
                    onRowTap: (i) => widget.onOpen(clients[i]),
                  ),
          ),
        ],
      ),
    );
  }
}
