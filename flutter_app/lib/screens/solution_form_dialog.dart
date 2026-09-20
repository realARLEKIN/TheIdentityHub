import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/widgets.dart';
import 'delete_dialog.dart';

/// Création ou modification d'une solution (URL et méthode d'authentification).
/// Renvoie `true` si quelque chose a été enregistré ou supprimé.
Future<bool?> showSolutionFormDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  SolutionRow? solution,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _SolutionFormDialog(db: db, lang: lang, solution: solution),
    );

class _SolutionFormDialog extends StatefulWidget {
  const _SolutionFormDialog({required this.db, required this.lang, this.solution});

  final HubDatabase db;
  final Lang lang;
  final SolutionRow? solution;

  @override
  State<_SolutionFormDialog> createState() => _SolutionFormDialogState();
}

class _SolutionFormDialogState extends State<_SolutionFormDialog> {
  late final List<AuthMethodRow> _methodes = widget.db.authMethods();
  late final TextEditingController _nom = TextEditingController(text: widget.solution?.nom ?? '');
  late final TextEditingController _urlTenant =
      TextEditingController(text: widget.solution?.formatUrlTenant ?? 'https://{tenant}.example.com');
  late final TextEditingController _urlApi =
      TextEditingController(text: widget.solution?.formatUrlApi ?? 'https://{tenant}.api.example{demo}.com');
  late String? _methodeId = widget.solution?.authMethodId.isEmpty ?? true ? null : widget.solution!.authMethodId;
  final Map<String, String> _erreurs = {};
  String? _erreur;
  late final String _etatInitial = _signature();

  bool get _creation => widget.solution == null;

  String _signature() => '$_methodeId|${_nom.text}|${_urlTenant.text}|${_urlApi.text}';

  @override
  void dispose() {
    _nom.dispose();
    _urlTenant.dispose();
    _urlApi.dispose();
    super.dispose();
  }

  void _enregistrer() {
    final lang = widget.lang;
    setState(() {
      _erreurs.clear();
      _erreur = null;
    });
    final methode = _methodeId;
    if (methode == null) {
      setState(() => _erreurs['authMethod'] = tr(lang, 'required'));
      return;
    }
    try {
      final solution = widget.solution;
      if (solution == null) {
        widget.db.createSolution(
          nom: _nom.text,
          formatUrlTenant: _urlTenant.text,
          formatUrlApi: _urlApi.text,
          authMethodId: methode,
        );
      } else {
        widget.db.updateSolution(
          solution.id,
          nom: _nom.text,
          formatUrlTenant: _urlTenant.text,
          formatUrlApi: _urlApi.text,
          authMethodId: methode,
        );
      }
      Navigator.of(context).pop(true);
    } on FieldValidationException catch (e) {
      setState(() => _erreurs[e.field] = tr(lang, 'required'));
    } catch (e) {
      setState(() => _erreur = '${tr(lang, 'saveFailed')} : $e');
    }
  }

  Future<void> _supprimer(SolutionRow solution) async {
    final lang = widget.lang;
    final dependants = widget.db.solutionDependents(solution.id);
    final supprime = await showDeleteDialog(
      context,
      lang: lang,
      title: tr(lang, 'deleteSolutionTitle').replaceAll('{name}', solution.nom),
      description: tr(lang, 'deleteSolutionDescription'),
      dependents: [
        if (dependants.environnements > 0) tr(lang, 'depEnvironments', n: dependants.environnements),
      ],
      onConfirm: ({required cascade}) => widget.db.deleteSolution(solution.id, cascade: cascade),
    );
    if (supprime == true && mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final solution = widget.solution;
    void rafraichir(String _) => setState(() {});

    return UnsavedGuard(
      dirty: _signature() != _etatInitial,
      lang: lang,
      child: HubDialog(
        width: 600,
        title: tr(lang, _creation ? 'newSolution' : 'editSolution'),
        description: tr(lang, 'solutionsDescription'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            HubTextField(
              label: tr(lang, 'name'),
              controller: _nom,
              autofocus: true,
              errorText: _erreurs['name'],
              onChanged: rafraichir,
            ),
            const SizedBox(height: 16),
            HubSelect<String>(
              label: tr(lang, 'authMethodLabel'),
              value: _methodeId,
              hint: tr(lang, 'authMethodPlaceholder'),
              items: [for (final m in _methodes) (m.id, m.nom)],
              onChanged: (v) => setState(() {
                _methodeId = v;
                _erreurs.remove('authMethod');
              }),
              errorText: _erreurs['authMethod'],
            ),
            const SizedBox(height: 16),
            HubTextField(
              label: tr(lang, 'tenantUrlLabel'),
              controller: _urlTenant,
              errorText: _erreurs['tenantUrl'],
              onChanged: rafraichir,
            ),
            const SizedBox(height: 16),
            HubTextField(
              label: tr(lang, 'apiUrlLabel'),
              controller: _urlApi,
              help: tr(lang, 'urlPlaceholdersHint'),
              errorText: _erreurs['apiUrl'],
              onChanged: rafraichir,
            ),
            if (_erreur != null) ...[const SizedBox(height: 16), ErrorBox(message: _erreur!)],
          ],
        ),
        actions: [
          if (solution != null)
            HubButton(
              label: tr(lang, 'delete'),
              icon: Icons.delete_outline,
              variant: HubButtonVariant.dangerOutline,
              onPressed: () => _supprimer(solution),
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
