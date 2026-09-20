import 'package:flutter/material.dart';

import '../core/capability_draft.dart';
import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'delete_dialog.dart';

/// Création ou modification d'une capability : clé fonctionnelle, libellé, nature et
/// contrat de sortie (les champs que les tableaux de bord et les outils consomment).
Future<bool?> showCapabilityFormDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  CapabilityRow? capability,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _CapabilityFormDialog(db: db, lang: lang, capability: capability),
    );

class _CapabilityFormDialog extends StatefulWidget {
  const _CapabilityFormDialog({required this.db, required this.lang, this.capability});

  final HubDatabase db;
  final Lang lang;
  final CapabilityRow? capability;

  @override
  State<_CapabilityFormDialog> createState() => _CapabilityFormDialogState();
}

class _CapabilityFormDialogState extends State<_CapabilityFormDialog> {
  late final CapabilityDraft _draft = widget.capability == null
      ? CapabilityDraft(fields: [ContractFieldDraft(cle: 'id')])
      : CapabilityDraft(
          cle: widget.capability!.cle,
          label: widget.capability!.label,
          description: widget.capability!.description ?? '',
          kind: widget.capability!.kind,
          fields: widget.capability!.fields,
        );

  late final TextEditingController _cle = TextEditingController(text: _draft.cle);
  late final TextEditingController _label = TextEditingController(text: _draft.label);
  late final TextEditingController _description = TextEditingController(text: _draft.description);
  final Map<String, String> _erreurs = {};
  String? _erreur;
  bool _modifie = false;

  bool get _creation => widget.capability == null;

  void _touche() => setState(() => _modifie = true);

  @override
  void dispose() {
    _cle.dispose();
    _label.dispose();
    _description.dispose();
    super.dispose();
  }

  void _enregistrer() {
    final lang = widget.lang;
    setState(() {
      _erreurs.clear();
      _erreur = null;
    });
    _draft
      ..cle = _cle.text
      ..label = _label.text
      ..description = _description.text;
    try {
      final capability = widget.capability;
      if (capability == null) {
        widget.db.createCapability(_draft);
      } else {
        widget.db.updateCapability(capability.id, _draft);
      }
      Navigator.of(context).pop(true);
    } on CapabilityInvalidException catch (e) {
      setState(() {
        for (final entree in e.errors.entries) {
          _erreurs[entree.key] = entree.value == 'required' ? tr(lang, 'required') : tr(lang, 'err_${entree.value}');
        }
      });
    } catch (e) {
      setState(() => _erreur = '${tr(lang, 'saveFailed')} : $e');
    }
  }

  Future<void> _supprimer(CapabilityRow capability) async {
    final lang = widget.lang;
    final dependants = widget.db.capabilityDependents(capability.id);
    final supprime = await showDeleteDialog(
      context,
      lang: lang,
      title: tr(lang, 'deleteCapabilityTitle').replaceAll('{name}', capability.cle),
      description: tr(lang, 'deleteCapabilityDescription'),
      dependents: [
        if (dependants.requests > 0) tr(lang, 'depRequests', n: dependants.requests),
        if (dependants.sequences > 0) tr(lang, 'depSequences', n: dependants.sequences),
      ],
      // Jamais de cascade : une implémentation existante bloque la suppression.
      onConfirm: ({required cascade}) => widget.db.deleteCapability(capability.id),
    );
    if (supprime == true && mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final hub = context.hub;
    final capability = widget.capability;
    void rafraichir(String _) => _touche();

    return UnsavedGuard(
      dirty: _modifie,
      lang: lang,
      child: HubDialog(
        width: 680,
        title: tr(lang, _creation ? 'newCapability' : 'editCapability'),
        description: tr(lang, 'capabilitiesDescription'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: HubTextField(
                    label: tr(lang, 'keyLabel'),
                    controller: _cle,
                    hint: 'sources.list',
                    autofocus: true,
                    errorText: _erreurs['cle'],
                    onChanged: rafraichir,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: HubTextField(
                    label: tr(lang, 'labelLabel'),
                    controller: _label,
                    hint: 'Sources',
                    errorText: _erreurs['label'],
                    onChanged: rafraichir,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            HubSelect<String>(
              label: tr(lang, 'kindLabel'),
              value: _draft.kind,
              items: [for (final k in capabilityKinds) (k, tr(lang, 'kind_$k'))],
              onChanged: (v) => setState(() {
                _draft.kind = v ?? _draft.kind;
                _modifie = true;
              }),
            ),
            const SizedBox(height: 16),
            HubTextField(
              label: tr(lang, 'description'),
              controller: _description,
              maxLines: 2,
              onChanged: rafraichir,
            ),
            const SizedBox(height: 22),
            Container(height: 1, color: hub.border),
            const SizedBox(height: 16),
            Text(tr(lang, 'contractTitle'), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text(tr(lang, 'contractHint'), style: TextStyle(fontSize: 12, color: hub.mutedForeground)),
            if (_erreurs['fields'] != null) ...[
              const SizedBox(height: 6),
              Text(_erreurs['fields']!, style: TextStyle(fontSize: 12, color: hub.destructive)),
            ],
            const SizedBox(height: 12),
            for (final champ in _draft.fields)
              _ChampContrat(
                key: ObjectKey(champ),
                champ: champ,
                lang: lang,
                erreurCle: _erreurs['field:${_draft.fields.indexOf(champ)}:cle'],
                onChanged: _touche,
                onRemove: () => setState(() {
                  _draft.fields.remove(champ);
                  _modifie = true;
                }),
              ),
            Align(
              alignment: Alignment.centerLeft,
              child: HubButton(
                label: tr(lang, 'addContractField'),
                icon: Icons.add,
                variant: HubButtonVariant.ghost,
                onPressed: () => setState(() {
                  _draft.fields.add(ContractFieldDraft());
                  _modifie = true;
                }),
              ),
            ),
            if (_erreur != null) ...[const SizedBox(height: 16), ErrorBox(message: _erreur!)],
          ],
        ),
        actions: [
          if (capability != null)
            HubButton(
              label: tr(lang, 'delete'),
              icon: Icons.delete_outline,
              variant: HubButtonVariant.dangerOutline,
              onPressed: () => _supprimer(capability),
            ),
          HubButton(
            label: tr(lang, 'cancel'),
            variant: HubButtonVariant.outline,
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          HubButton(label: tr(lang, _creation ? 'create' : 'save'), onPressed: _enregistrer),
        ],
      ),
    );
  }
}

/// Ligne « champ du contrat » : clé, libellé, type, obligatoire, suppression.
class _ChampContrat extends StatefulWidget {
  const _ChampContrat({
    super.key,
    required this.champ,
    required this.lang,
    required this.onChanged,
    required this.onRemove,
    this.erreurCle,
  });

  final ContractFieldDraft champ;
  final Lang lang;
  final VoidCallback onChanged;
  final VoidCallback onRemove;
  final String? erreurCle;

  @override
  State<_ChampContrat> createState() => _ChampContratState();
}

class _ChampContratState extends State<_ChampContrat> {
  late final TextEditingController _cle = TextEditingController(text: widget.champ.cle);
  late final TextEditingController _label = TextEditingController(text: widget.champ.label);

  @override
  void dispose() {
    _cle.dispose();
    _label.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: HubTextField(
              label: tr(lang, 'keyLabel'),
              controller: _cle,
              hint: 'name',
              errorText: widget.erreurCle,
              onChanged: (v) {
                widget.champ.cle = v;
                widget.onChanged();
              },
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: HubTextField(
              label: tr(lang, 'labelLabel'),
              controller: _label,
              onChanged: (v) {
                widget.champ.label = v;
                widget.onChanged();
              },
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 150,
            child: HubSelect<String>(
              label: tr(lang, 'typeLabel'),
              value: widget.champ.type,
              items: [for (final t in contractFieldTypes) (t, t)],
              onChanged: (v) => setState(() {
                widget.champ.type = v ?? widget.champ.type;
                widget.onChanged();
              }),
            ),
          ),
          const SizedBox(width: 12),
          Padding(
            padding: const EdgeInsets.only(top: 26),
            child: SizedBox(
              width: 130,
              child: HubCheckboxRow(
                label: tr(lang, 'requiredLabel'),
                value: widget.champ.required,
                onChanged: (v) => setState(() {
                  widget.champ.required = v;
                  widget.onChanged();
                }),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 22),
            child: IconButton(
              tooltip: tr(lang, 'remove'),
              onPressed: widget.onRemove,
              icon: const Icon(Icons.close, size: 16),
            ),
          ),
        ],
      ),
    );
  }
}
