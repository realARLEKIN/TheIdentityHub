import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Suppression d'un client. S'il a des dépendants, ils sont listés et la suppression exige
/// une confirmation explicite (« Je comprends… ») — rien n'est jamais détruit silencieusement.
/// Renvoie `true` si le client a été supprimé.
Future<bool?> showDeleteClientDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  required String clientId,
  required String nom,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _DeleteClientDialog(db: db, lang: lang, clientId: clientId, nom: nom),
    );

class _DeleteClientDialog extends StatefulWidget {
  const _DeleteClientDialog({required this.db, required this.lang, required this.clientId, required this.nom});

  final HubDatabase db;
  final Lang lang;
  final String clientId;
  final String nom;

  @override
  State<_DeleteClientDialog> createState() => _DeleteClientDialogState();
}

class _DeleteClientDialogState extends State<_DeleteClientDialog> {
  late final ClientDependents _dependants = widget.db.clientDependents(widget.clientId);
  bool _compris = false;
  String? _erreur;

  void _supprimer() {
    try {
      widget.db.deleteClient(widget.clientId, cascade: _dependants.any);
      Navigator.of(context).pop(true);
    } catch (e) {
      setState(() => _erreur = '${tr(widget.lang, 'deleteFailed')} : $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final hub = context.hub;
    final bloque = _dependants.any;

    Widget puce(String texte) => Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: Row(
            children: [
              Container(width: 5, height: 5, decoration: BoxDecoration(color: hub.mutedForeground, shape: BoxShape.circle)),
              const SizedBox(width: 10),
              Expanded(child: Text(texte, style: const TextStyle(fontSize: 14))),
            ],
          ),
        );

    return HubDialog(
      width: 480,
      title: tr(lang, 'deleteClientTitle').replaceAll('{name}', widget.nom),
      description: tr(lang, bloque ? 'deleteBlocked' : 'deleteClientDescription'),
      child: bloque || _erreur != null
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (bloque) ...[
                  if (_dependants.environnements > 0) puce(tr(lang, 'depEnvironments', n: _dependants.environnements)),
                  if (_dependants.flowMatrices > 0) puce(tr(lang, 'depFlowMatrices', n: _dependants.flowMatrices)),
                  const SizedBox(height: 12),
                  HubCheckboxRow(
                    label: tr(lang, 'cascadeLabel'),
                    value: _compris,
                    onChanged: (v) => setState(() => _compris = v),
                  ),
                ],
                if (_erreur != null) ...[const SizedBox(height: 12), ErrorBox(message: _erreur!)],
              ],
            )
          : null,
      actions: [
        HubButton(
          label: tr(lang, 'cancel'),
          variant: HubButtonVariant.outline,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        HubButton(
          label: tr(lang, bloque ? 'deleteEverything' : 'delete'),
          variant: HubButtonVariant.destructive,
          onPressed: bloque && !_compris ? null : _supprimer,
        ),
      ],
    );
  }
}
