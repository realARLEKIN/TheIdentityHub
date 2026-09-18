import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';

/// Création ([environnementId] nul) ou modification d'un environnement. Renvoie `true` si
/// quelque chose a été enregistré.
///
/// Le formulaire des credentials est construit à partir des champs déclarés par la méthode
/// d'authentification de la solution. En modification, un champ SECRET est laissé vide : il
/// conserve alors sa valeur (fusion côté données, comme le PATCH du serveur) ; un champ non
/// secret est prérempli avec sa valeur actuelle.
Future<bool?> showEnvironmentFormDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  required String clientId,
  String? environnementId,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _EnvironmentFormDialog(db: db, lang: lang, clientId: clientId, environnementId: environnementId),
    );

class _EnvironmentFormDialog extends StatefulWidget {
  const _EnvironmentFormDialog({required this.db, required this.lang, required this.clientId, this.environnementId});

  final HubDatabase db;
  final Lang lang;
  final String clientId;
  final String? environnementId;

  @override
  State<_EnvironmentFormDialog> createState() => _EnvironmentFormDialogState();
}

class _EnvironmentFormDialogState extends State<_EnvironmentFormDialog> {
  late final List<SolutionRow> _solutions = widget.db.solutions();
  EnvironnementDetail? _detail;
  String? _solutionId;
  final TextEditingController _classification = TextEditingController();
  final TextEditingController _tenant = TextEditingController();
  bool _actif = true;
  bool _demo = false;
  final Map<String, TextEditingController> _credentials = {};
  final Map<String, String> _erreurs = {};
  String? _erreur;
  late String _etatInitial;

  bool get _creation => widget.environnementId == null;

  SolutionRow? get _solution {
    for (final s in _solutions) {
      if (s.id == _solutionId) return s;
    }
    return _detail?.solution;
  }

  @override
  void initState() {
    super.initState();
    final id = widget.environnementId;
    if (id != null) {
      final detail = widget.db.environnementDetail(id);
      _detail = detail;
      _solutionId = detail.solution.id;
      _classification.text = detail.classification;
      _tenant.text = detail.nomTenant;
      _actif = detail.actif;
      _demo = detail.demoTenant;
    }
    _reconstruireCredentials();
    _etatInitial = _signature();
  }

  @override
  void dispose() {
    _classification.dispose();
    _tenant.dispose();
    for (final c in _credentials.values) {
      c.dispose();
    }
    super.dispose();
  }

  /// Un champ par clé déclarée ; valeurs non secrètes préremplies en modification.
  void _reconstruireCredentials() {
    for (final c in _credentials.values) {
      c.dispose();
    }
    _credentials.clear();
    final solution = _solution;
    if (solution == null) return;
    for (final champ in solution.authDefinition.champs) {
      final actuelle = champ.secret ? '' : (_detail?.maskedCredentials[champ.cle] ?? '');
      _credentials[champ.cle] = TextEditingController(text: actuelle);
    }
  }

  String _signature() => [
        _solutionId,
        _classification.text,
        _tenant.text,
        _actif,
        _demo,
        for (final e in _credentials.entries) '${e.key}=${e.value.text}',
      ].join('|');

  bool get _modifie => _signature() != _etatInitial;

  void _choisirSolution(String? id) {
    setState(() {
      _solutionId = id;
      _demo = false;
      _erreurs.remove('solution');
      _reconstruireCredentials();
    });
  }

  void _enregistrer() {
    final lang = widget.lang;
    final db = widget.db;
    final solution = _solution;
    setState(() {
      _erreurs.clear();
      _erreur = null;
    });
    if (solution == null) {
      setState(() => _erreurs['solution'] = tr(lang, 'required'));
      return;
    }
    final valeurs = {for (final e in _credentials.entries) e.key: e.value.text};
    final demo = _demo && solution.supportsDemo;
    try {
      final id = widget.environnementId;
      if (id == null) {
        final cle = db.cipher;
        if (cle == null) {
          setState(() => _erreur = tr(lang, 'keyMissingCannotSave'));
          return;
        }
        db.createEnvironnement(
          clientId: widget.clientId,
          solutionId: solution.id,
          classification: _classification.text,
          nomTenant: _tenant.text,
          actif: true,
          demoTenant: demo,
          credentials: valeurs,
          cle: cle,
        );
      } else {
        db.updateEnvironnement(
          id,
          classification: _classification.text,
          nomTenant: _tenant.text,
          actif: _actif,
          demoTenant: demo,
          credentials: valeurs,
          cle: db.cipher,
        );
      }
      Navigator.of(context).pop(true);
    } on FieldValidationException catch (e) {
      setState(() => _erreurs[e.field] = tr(lang, 'required'));
    } on CredentialValidationException catch (e) {
      setState(() {
        for (final cle in e.manquants) {
          _erreurs['cred:$cle'] = tr(lang, 'required');
        }
      });
    } on StateError {
      setState(() => _erreur = tr(lang, 'keyMissingCannotSave'));
    } catch (e) {
      setState(() => _erreur = '${tr(lang, 'saveFailed')} : $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final hub = context.hub;
    final solution = _solution;
    final detail = _detail;
    void rafraichir(String _) => setState(() {});

    return UnsavedGuard(
      dirty: _modifie,
      lang: lang,
      child: HubDialog(
        width: 580,
        title: tr(lang, _creation ? 'newEnvironment' : 'editEnvironment'),
        description: tr(lang, _creation ? 'newEnvironmentDescription' : 'editEnvironmentDescription'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_creation)
              HubSelect<String>(
                label: tr(lang, 'solution'),
                value: _solutionId,
                hint: tr(lang, 'solutionPlaceholder'),
                items: [for (final s in _solutions) (s.id, s.nom)],
                onChanged: _choisirSolution,
                errorText: _erreurs['solution'],
              )
            else
              HubField(
                label: tr(lang, 'solution'),
                child: Text(detail!.solution.nom, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
              ),
            const SizedBox(height: 16),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: HubTextField(
                    label: tr(lang, 'classification'),
                    controller: _classification,
                    hint: tr(lang, 'classificationPlaceholder'),
                    errorText: _erreurs['classification'],
                    onChanged: rafraichir,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: HubTextField(
                    label: tr(lang, 'tenantLabel'),
                    controller: _tenant,
                    errorText: _erreurs['tenant'],
                    onChanged: rafraichir,
                  ),
                ),
              ],
            ),
            if (solution != null && solution.supportsDemo) ...[
              const SizedBox(height: 14),
              HubCheckboxRow(
                label: tr(lang, 'demoTenantLabel'),
                hint: tr(lang, 'demoTenantHint'),
                value: _demo,
                onChanged: (v) => setState(() => _demo = v),
              ),
            ],
            if (!_creation) ...[
              const SizedBox(height: 10),
              HubSwitchRow(
                label: tr(lang, 'activeLabel'),
                value: _actif,
                onChanged: (v) => setState(() => _actif = v),
              ),
            ],
            if (solution != null) ...[
              const SizedBox(height: 22),
              Container(height: 1, color: hub.border),
              const SizedBox(height: 16),
              Text(tr(lang, 'credentials'), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              if (widget.db.cipher == null) ...[
                const SizedBox(height: 10),
                ErrorBox(message: tr(lang, 'keyMissingCannotSave')),
              ],
              for (final champ in solution.authDefinition.champs) ...[
                const SizedBox(height: 12),
                HubTextField(
                  label: champ.label,
                  controller: _credentials[champ.cle]!,
                  obscure: champ.secret,
                  hint: !_creation && champ.secret && (detail?.maskedCredentials[champ.cle] ?? '').isNotEmpty
                      ? tr(lang, 'keepValue').replaceAll('{masked}', detail!.maskedCredentials[champ.cle]!)
                      : null,
                  errorText: _erreurs['cred:${champ.cle}'],
                  onChanged: rafraichir,
                ),
              ],
            ],
            if (_erreur != null) ...[const SizedBox(height: 16), ErrorBox(message: _erreur!)],
          ],
        ),
        actions: [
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
