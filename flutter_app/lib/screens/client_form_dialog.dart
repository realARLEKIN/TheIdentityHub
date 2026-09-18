import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/widgets.dart';

/// Création ([client] nul) ou modification d'un client. Renvoie l'identifiant enregistré,
/// ou `null` si l'utilisateur a annulé.
Future<String?> showClientFormDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  ClientRow? client,
}) =>
    showDialog<String>(
      context: context,
      builder: (_) => _ClientFormDialog(db: db, lang: lang, client: client),
    );

class _ClientFormDialog extends StatefulWidget {
  const _ClientFormDialog({required this.db, required this.lang, this.client});

  final HubDatabase db;
  final Lang lang;
  final ClientRow? client;

  @override
  State<_ClientFormDialog> createState() => _ClientFormDialogState();
}

class _ClientFormDialogState extends State<_ClientFormDialog> {
  late final TextEditingController _nom = TextEditingController(text: widget.client?.nom ?? '');
  late final TextEditingController _description = TextEditingController(text: widget.client?.description ?? '');
  String? _erreurNom;
  String? _erreur;

  bool get _modifie =>
      _nom.text != (widget.client?.nom ?? '') || _description.text != (widget.client?.description ?? '');

  @override
  void dispose() {
    _nom.dispose();
    _description.dispose();
    super.dispose();
  }

  void _enregistrer() {
    final lang = widget.lang;
    try {
      final client = widget.client;
      final String id;
      if (client == null) {
        id = widget.db.createClient(nom: _nom.text, description: _description.text);
      } else {
        widget.db.updateClient(client.id, nom: _nom.text, description: _description.text);
        id = client.id;
      }
      Navigator.of(context).pop(id);
    } on FieldValidationException {
      setState(() => _erreurNom = tr(lang, 'required'));
    } catch (e) {
      setState(() => _erreur = '${tr(lang, 'saveFailed')} : $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final creation = widget.client == null;
    return UnsavedGuard(
      dirty: _modifie,
      lang: lang,
      child: HubDialog(
        title: tr(lang, creation ? 'newClient' : 'editClient'),
        description: tr(lang, creation ? 'newClientDescription' : 'editClientDescription'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            HubTextField(
              label: tr(lang, 'name'),
              controller: _nom,
              autofocus: true,
              errorText: _erreurNom,
              onChanged: (_) => setState(() => _erreurNom = null),
              onSubmitted: (_) => _enregistrer(),
            ),
            const SizedBox(height: 16),
            HubTextField(
              label: tr(lang, 'description'),
              controller: _description,
              maxLines: 3,
              onChanged: (_) => setState(() {}),
            ),
            if (_erreur != null) ...[const SizedBox(height: 16), ErrorBox(message: _erreur!)],
          ],
        ),
        actions: [
          HubButton(
            label: tr(lang, 'cancel'),
            variant: HubButtonVariant.outline,
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          HubButton(label: tr(lang, creation ? 'create' : 'save'), onPressed: _enregistrer),
        ],
      ),
    );
  }
}
