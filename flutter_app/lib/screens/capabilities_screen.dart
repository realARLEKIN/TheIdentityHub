import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'capability_form_dialog.dart';

/// Capabilities : contrats de sortie nommés, consommés par les tableaux de bord et les outils.
class CapabilitiesScreen extends StatefulWidget {
  const CapabilitiesScreen({super.key, required this.db, required this.lang});

  final HubDatabase db;
  final Lang lang;

  @override
  State<CapabilitiesScreen> createState() => _CapabilitiesScreenState();
}

class _CapabilitiesScreenState extends State<CapabilitiesScreen> {
  Future<void> _ouvrir([CapabilityRow? capability]) async {
    final change = await showCapabilityFormDialog(context, db: widget.db, lang: widget.lang, capability: capability);
    if (change != true || !mounted) return;
    setState(() {});
    showHubToast(context, tr(widget.lang, 'saved'));
  }

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final lang = widget.lang;
    final capabilities = widget.db.capabilities();
    final ecriture = widget.db.writable;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: tr(lang, 'capabilities'),
            description: tr(lang, 'capabilitiesDescription'),
            actions: [
              HubButton(label: tr(lang, 'newCapability'), icon: Icons.add, onPressed: ecriture ? _ouvrir : null),
            ],
          ),
          const SizedBox(height: 24),
          HubCard(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: capabilities.isEmpty
                ? EmptyState(message: tr(lang, 'noCapabilities'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'keyLabel'), flex: 3),
                      HubColumn(tr(lang, 'labelLabel'), flex: 3),
                      HubColumn(tr(lang, 'kindLabel'), flex: 2),
                      HubColumn(tr(lang, 'fields'), flex: 1),
                      HubColumn(tr(lang, 'implementations'), flex: 2),
                    ],
                    rows: [
                      for (final c in capabilities)
                        [
                          Text(
                            c.cle,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 13, fontFamily: 'GeistMono', fontWeight: FontWeight.w500),
                          ),
                          Text(c.label, overflow: TextOverflow.ellipsis),
                          HubBadge(label: tr(lang, 'kind_${c.kind}')),
                          Text('${c.fields.length}'),
                          Text(
                            '${c.implementations}',
                            style: TextStyle(
                              fontSize: 14,
                              color: c.implementations == 0 ? hub.mutedForeground : hub.foreground,
                            ),
                          ),
                        ],
                    ],
                    onRowTap: ecriture ? (i) => _ouvrir(capabilities[i]) : null,
                  ),
          ),
        ],
      ),
    );
  }
}
