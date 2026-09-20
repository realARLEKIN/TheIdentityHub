import 'package:flutter/material.dart';

import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Dialogue de suppression commun aux clients, solutions et méthodes d'authentification.
///
/// Quand des objets dépendent de celui qu'on supprime, ils sont LISTÉS et la suppression
/// exige une confirmation explicite : c'est la règle du serveur (409 + détail, puis cascade
/// demandée en connaissance de cause). Renvoie `true` si la suppression a eu lieu.
Future<bool?> showDeleteDialog(
  BuildContext context, {
  required Lang lang,
  required String title,
  required String description,
  required List<String> dependents,
  required void Function({required bool cascade}) onConfirm,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _DeleteDialog(
        lang: lang,
        title: title,
        description: description,
        dependents: dependents,
        onConfirm: onConfirm,
      ),
    );

class _DeleteDialog extends StatefulWidget {
  const _DeleteDialog({
    required this.lang,
    required this.title,
    required this.description,
    required this.dependents,
    required this.onConfirm,
  });

  final Lang lang;
  final String title;
  final String description;
  final List<String> dependents;
  final void Function({required bool cascade}) onConfirm;

  @override
  State<_DeleteDialog> createState() => _DeleteDialogState();
}

class _DeleteDialogState extends State<_DeleteDialog> {
  bool _compris = false;
  String? _erreur;

  void _supprimer() {
    try {
      widget.onConfirm(cascade: widget.dependents.isNotEmpty);
      Navigator.of(context).pop(true);
    } catch (e) {
      setState(() => _erreur = '${tr(widget.lang, 'deleteFailed')} : $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final hub = context.hub;
    final bloque = widget.dependents.isNotEmpty;

    Widget puce(String texte) => Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: Row(
            children: [
              Container(
                width: 5,
                height: 5,
                decoration: BoxDecoration(color: hub.mutedForeground, shape: BoxShape.circle),
              ),
              const SizedBox(width: 10),
              Expanded(child: Text(texte, style: const TextStyle(fontSize: 14))),
            ],
          ),
        );

    return HubDialog(
      width: 480,
      title: widget.title,
      description: bloque ? tr(lang, 'deleteBlocked') : widget.description,
      child: bloque || _erreur != null
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (bloque) ...[
                  for (final d in widget.dependents) puce(d),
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
