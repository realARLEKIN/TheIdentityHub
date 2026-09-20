import 'package:flutter/material.dart';

import '../core/auth_definition_draft.dart';
import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'delete_dialog.dart';

/// Création ou modification d'une méthode d'authentification : champs de credentials,
/// requête d'échange de jeton, extraction, injection, sonde de test.
///
/// La définition produite est validée avec les règles du serveur avant écriture — c'est le
/// même JSON que lit l'application web.
Future<bool?> showAuthMethodFormDialog(
  BuildContext context, {
  required HubDatabase db,
  required Lang lang,
  AuthMethodRow? methode,
}) =>
    showDialog<bool>(
      context: context,
      builder: (_) => _AuthMethodFormDialog(db: db, lang: lang, methode: methode),
    );

class _AuthMethodFormDialog extends StatefulWidget {
  const _AuthMethodFormDialog({required this.db, required this.lang, this.methode});

  final HubDatabase db;
  final Lang lang;
  final AuthMethodRow? methode;

  @override
  State<_AuthMethodFormDialog> createState() => _AuthMethodFormDialogState();
}

class _AuthMethodFormDialogState extends State<_AuthMethodFormDialog> {
  late final AuthDefinitionDraft _draft =
      widget.methode == null ? AuthDefinitionDraft() : AuthDefinitionDraft.fromMap(widget.methode!.definition.raw);

  late final TextEditingController _nom = TextEditingController(text: widget.methode?.nom ?? '');
  late final TextEditingController _path = TextEditingController(text: _draft.path);
  late final TextEditingController _bodyTemplate = TextEditingController(text: _draft.bodyTemplate);
  late final TextEditingController _tokenPath = TextEditingController(text: _draft.tokenPath);
  late final TextEditingController _expiresInPath = TextEditingController(text: _draft.expiresInPath);
  late final TextEditingController _defaultTtl = TextEditingController(text: _draft.defaultTtl);
  late final TextEditingController _injectionHeader = TextEditingController(text: _draft.injectionHeader);
  late final TextEditingController _injectionValue = TextEditingController(text: _draft.injectionValueTemplate);
  late final TextEditingController _healthPath = TextEditingController(text: _draft.healthCheckPath);
  late final TextEditingController _healthStatus = TextEditingController(text: _draft.healthCheckExpectedStatus);

  final Map<String, String> _erreurs = {};
  String? _erreur;
  bool _modifie = false;

  bool get _creation => widget.methode == null;

  void _touche() => setState(() => _modifie = true);

  @override
  void dispose() {
    for (final c in [
      _nom,
      _path,
      _bodyTemplate,
      _tokenPath,
      _expiresInPath,
      _defaultTtl,
      _injectionHeader,
      _injectionValue,
      _healthPath,
      _healthStatus,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  /// Reporte les champs saisis dans le brouillon avant validation.
  void _collecter() {
    _draft
      ..path = _path.text
      ..bodyTemplate = _bodyTemplate.text
      ..tokenPath = _tokenPath.text
      ..expiresInPath = _expiresInPath.text
      ..defaultTtl = _defaultTtl.text
      ..injectionHeader = _injectionHeader.text
      ..injectionValueTemplate = _injectionValue.text
      ..healthCheckPath = _healthPath.text
      ..healthCheckExpectedStatus = _healthStatus.text;
  }

  void _enregistrer() {
    final lang = widget.lang;
    setState(() {
      _erreurs.clear();
      _erreur = null;
    });
    _collecter();
    try {
      final methode = widget.methode;
      if (methode == null) {
        widget.db.createAuthMethod(nom: _nom.text, definition: _draft);
      } else {
        widget.db.updateAuthMethod(methode.id, nom: _nom.text, definition: _draft);
      }
      Navigator.of(context).pop(true);
    } on FieldValidationException catch (e) {
      setState(() => _erreurs[e.field] = tr(lang, 'required'));
    } on AuthDefinitionInvalidException catch (e) {
      setState(() {
        for (final entree in e.errors.entries) {
          _erreurs[entree.key] = entree.value == 'required' ? tr(lang, 'required') : tr(lang, 'err_${entree.value}');
        }
      });
    } catch (e) {
      setState(() => _erreur = '${tr(lang, 'saveFailed')} : $e');
    }
  }

  Future<void> _supprimer(AuthMethodRow methode) async {
    final lang = widget.lang;
    final dependants = widget.db.authMethodDependents(methode.id);
    final supprime = await showDeleteDialog(
      context,
      lang: lang,
      title: tr(lang, 'deleteAuthMethodTitle').replaceAll('{name}', methode.nom),
      description: tr(lang, 'deleteAuthMethodDescription'),
      dependents: [
        if (dependants.solutions > 0) tr(lang, 'depSolutions', n: dependants.solutions),
        if (dependants.environnements > 0) tr(lang, 'depEnvironments', n: dependants.environnements),
      ],
      onConfirm: ({required cascade}) => widget.db.deleteAuthMethod(methode.id, cascade: cascade),
    );
    if (supprime == true && mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final methode = widget.methode;
    void rafraichir(String _) => _touche();

    return UnsavedGuard(
      dirty: _modifie,
      lang: lang,
      child: HubDialog(
        width: 720,
        title: tr(lang, _creation ? 'newAuthMethod' : 'editAuthMethod'),
        description: tr(lang, 'authMethodsDescription'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            HubTextField(
              label: tr(lang, 'name'),
              controller: _nom,
              hint: tr(lang, 'authMethodNamePlaceholder'),
              autofocus: true,
              errorText: _erreurs['name'],
              onChanged: rafraichir,
            ),
            const SizedBox(height: 16),
            HubSelect<String>(
              label: tr(lang, 'modeLabel'),
              value: _draft.mode,
              items: [for (final m in authModes) (m, tr(lang, 'mode_$m'))],
              onChanged: (v) => setState(() {
                _draft.mode = v ?? _draft.mode;
                _modifie = true;
              }),
            ),
            _Section(
              titre: tr(lang, 'fieldsTitle'),
              erreur: _erreurs['champs'],
              children: [
                for (final champ in _draft.champs)
                  _ChampRow(
                    key: ObjectKey(champ),
                    champ: champ,
                    lang: lang,
                    erreurCle: _erreurs['champ:${_draft.champs.indexOf(champ)}:cle'],
                    erreurLabel: _erreurs['champ:${_draft.champs.indexOf(champ)}:label'],
                    onChanged: _touche,
                    onRemove: _draft.champs.length <= 1
                        ? null
                        : () => setState(() {
                              _draft.champs.remove(champ);
                              _modifie = true;
                            }),
                  ),
                _BoutonAjout(
                  label: tr(lang, 'addField'),
                  onPressed: () => setState(() {
                    _draft.champs.add(ChampDraft());
                    _modifie = true;
                  }),
                ),
              ],
            ),
            if (_draft.mode == 'token_request') ...[
              _Section(
                titre: tr(lang, 'requestTitle'),
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 150,
                        child: HubSelect<String>(
                          label: tr(lang, 'methodLabel'),
                          value: _draft.method,
                          items: [for (final m in tokenRequestMethods) (m, m)],
                          onChanged: (v) => setState(() {
                            _draft.method = v ?? _draft.method;
                            _modifie = true;
                          }),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: HubTextField(
                          label: tr(lang, 'pathLabel'),
                          controller: _path,
                          hint: '/oauth/token',
                          errorText: _erreurs['path'],
                          onChanged: rafraichir,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Text(tr(lang, 'additionalHeadersLabel'),
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                  const SizedBox(height: 8),
                  for (final entete in _draft.headers)
                    _EnteteRow(
                      key: ObjectKey(entete),
                      entete: entete,
                      lang: lang,
                      erreurNom: _erreurs['header:${_draft.headers.indexOf(entete)}:nom'],
                      erreurValeur: _erreurs['header:${_draft.headers.indexOf(entete)}:value'],
                      onChanged: _touche,
                      onRemove: () => setState(() {
                        _draft.headers.remove(entete);
                        _modifie = true;
                      }),
                    ),
                  _BoutonAjout(
                    label: tr(lang, 'addHeader'),
                    onPressed: () => setState(() {
                      _draft.headers.add(EnteteDraft());
                      _modifie = true;
                    }),
                  ),
                  const SizedBox(height: 14),
                  HubSelect<String>(
                    label: tr(lang, 'bodyTypeLabel'),
                    value: _draft.bodyType,
                    items: [for (final t in bodyTypes) (t, tr(lang, 'bodyType_$t'))],
                    onChanged: (v) => setState(() {
                      _draft.bodyType = v ?? _draft.bodyType;
                      _modifie = true;
                    }),
                  ),
                  if (_draft.bodyType != 'none') ...[
                    const SizedBox(height: 14),
                    HubTextField(
                      label: tr(lang, 'bodyContentLabel'),
                      controller: _bodyTemplate,
                      maxLines: 4,
                      errorText: _erreurs['bodyTemplate'],
                      onChanged: rafraichir,
                    ),
                  ],
                ],
              ),
              _Section(
                titre: tr(lang, 'extractionTitle'),
                children: [
                  HubTextField(
                    label: tr(lang, 'tokenPathLabel'),
                    controller: _tokenPath,
                    hint: 'access_token',
                    errorText: _erreurs['tokenPath'],
                    onChanged: rafraichir,
                  ),
                  const SizedBox(height: 14),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: HubTextField(
                          label: tr(lang, 'expiresPathLabel'),
                          controller: _expiresInPath,
                          hint: 'expires_in',
                          onChanged: rafraichir,
                        ),
                      ),
                      const SizedBox(width: 12),
                      SizedBox(
                        width: 200,
                        child: HubTextField(
                          label: tr(lang, 'defaultTtlLabel'),
                          controller: _defaultTtl,
                          errorText: _erreurs['defaultTtl'],
                          onChanged: rafraichir,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ],
            _Section(
              titre: tr(lang, 'injectionTitle'),
              erreur: _erreurs['injectionHeaders'],
              children: [
                if (_draft.mode == 'custom') ...[
                  for (final entete in _draft.injectionHeaders)
                    _EnteteRow(
                      key: ObjectKey(entete),
                      entete: entete,
                      lang: lang,
                      erreurNom: _erreurs['injection:${_draft.injectionHeaders.indexOf(entete)}:nom'],
                      erreurValeur: _erreurs['injection:${_draft.injectionHeaders.indexOf(entete)}:value'],
                      onChanged: _touche,
                      onRemove: _draft.injectionHeaders.length <= 1
                          ? null
                          : () => setState(() {
                                _draft.injectionHeaders.remove(entete);
                                _modifie = true;
                              }),
                    ),
                  _BoutonAjout(
                    label: tr(lang, 'addHeader'),
                    onPressed: () => setState(() {
                      _draft.injectionHeaders.add(EnteteDraft());
                      _modifie = true;
                    }),
                  ),
                ] else
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 220,
                        child: HubTextField(
                          label: tr(lang, 'headerLabel'),
                          controller: _injectionHeader,
                          hint: 'Authorization',
                          errorText: _erreurs['injectionHeader'],
                          onChanged: rafraichir,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: HubTextField(
                          label: tr(lang, 'valueTemplateLabel'),
                          controller: _injectionValue,
                          hint: _draft.mode == 'basic' ? 'Basic {{base64(user:pass)}}' : 'Bearer {access_token}',
                          errorText: _erreurs['injectionValueTemplate'],
                          onChanged: rafraichir,
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            _Section(
              titre: tr(lang, 'healthCheckTitle'),
              children: [
                HubCheckboxRow(
                  label: tr(lang, 'healthCheckEnable'),
                  hint: tr(lang, 'healthCheckHint'),
                  value: _draft.healthCheckEnabled,
                  onChanged: (v) => setState(() {
                    _draft.healthCheckEnabled = v;
                    _modifie = true;
                  }),
                ),
                if (_draft.healthCheckEnabled) ...[
                  const SizedBox(height: 14),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 130,
                        child: HubSelect<String>(
                          label: tr(lang, 'methodLabel'),
                          value: _draft.healthCheckMethod,
                          items: [for (final m in healthCheckMethods) (m, m)],
                          onChanged: (v) => setState(() {
                            _draft.healthCheckMethod = v ?? _draft.healthCheckMethod;
                            _modifie = true;
                          }),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: HubTextField(
                          label: tr(lang, 'pathLabel'),
                          controller: _healthPath,
                          hint: '/v3/public/ping',
                          errorText: _erreurs['healthCheckPath'],
                          onChanged: rafraichir,
                        ),
                      ),
                      const SizedBox(width: 12),
                      SizedBox(
                        width: 150,
                        child: HubTextField(
                          label: tr(lang, 'expectedStatusLabel'),
                          controller: _healthStatus,
                          hint: '200',
                          errorText: _erreurs['healthCheckExpectedStatus'],
                          onChanged: rafraichir,
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
            if (_erreur != null) ...[const SizedBox(height: 16), ErrorBox(message: _erreur!)],
          ],
        ),
        actions: [
          if (methode != null)
            HubButton(
              label: tr(lang, 'delete'),
              icon: Icons.delete_outline,
              variant: HubButtonVariant.dangerOutline,
              onPressed: () => _supprimer(methode),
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

/// Bloc titré séparé par un filet, comme les sections du formulaire web.
class _Section extends StatelessWidget {
  const _Section({required this.titre, required this.children, this.erreur});

  final String titre;
  final List<Widget> children;
  final String? erreur;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 22),
        Container(height: 1, color: hub.border),
        const SizedBox(height: 16),
        Text(titre, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
        if (erreur != null) ...[
          const SizedBox(height: 6),
          Text(erreur!, style: TextStyle(fontSize: 12, color: hub.destructive)),
        ],
        const SizedBox(height: 12),
        ...children,
      ],
    );
  }
}

class _BoutonAjout extends StatelessWidget {
  const _BoutonAjout({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerLeft,
        child: Padding(
          padding: const EdgeInsets.only(top: 6),
          child: HubButton(label: label, icon: Icons.add, variant: HubButtonVariant.ghost, onPressed: onPressed),
        ),
      );
}

/// Ligne « champ de credential » : clé, libellé, secret, suppression.
class _ChampRow extends StatefulWidget {
  const _ChampRow({
    super.key,
    required this.champ,
    required this.lang,
    required this.onChanged,
    required this.onRemove,
    this.erreurCle,
    this.erreurLabel,
  });

  final ChampDraft champ;
  final Lang lang;
  final VoidCallback onChanged;
  final VoidCallback? onRemove;
  final String? erreurCle;
  final String? erreurLabel;

  @override
  State<_ChampRow> createState() => _ChampRowState();
}

class _ChampRowState extends State<_ChampRow> {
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
              label: tr(lang, 'fieldKeyLabel'),
              controller: _cle,
              hint: 'client_id',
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
              label: tr(lang, 'fieldLabelLabel'),
              controller: _label,
              hint: 'Client ID',
              errorText: widget.erreurLabel,
              onChanged: (v) {
                widget.champ.label = v;
                widget.onChanged();
              },
            ),
          ),
          const SizedBox(width: 12),
          Padding(
            padding: const EdgeInsets.only(top: 26),
            child: SizedBox(
              width: 110,
              child: HubCheckboxRow(
                label: tr(lang, 'secretLabel'),
                value: widget.champ.secret,
                onChanged: (v) => setState(() {
                  widget.champ.secret = v;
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

/// Ligne « en-tête HTTP » : nom, template de valeur, suppression.
class _EnteteRow extends StatefulWidget {
  const _EnteteRow({
    super.key,
    required this.entete,
    required this.lang,
    required this.onChanged,
    required this.onRemove,
    this.erreurNom,
    this.erreurValeur,
  });

  final EnteteDraft entete;
  final Lang lang;
  final VoidCallback onChanged;
  final VoidCallback? onRemove;
  final String? erreurNom;
  final String? erreurValeur;

  @override
  State<_EnteteRow> createState() => _EnteteRowState();
}

class _EnteteRowState extends State<_EnteteRow> {
  late final TextEditingController _nom = TextEditingController(text: widget.entete.nom);
  late final TextEditingController _valeur = TextEditingController(text: widget.entete.valueTemplate);

  @override
  void dispose() {
    _nom.dispose();
    _valeur.dispose();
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
          SizedBox(
            width: 220,
            child: HubTextField(
              label: tr(lang, 'headerLabel'),
              controller: _nom,
              hint: 'X-Custom-Header',
              errorText: widget.erreurNom,
              onChanged: (v) {
                widget.entete.nom = v;
                widget.onChanged();
              },
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: HubTextField(
              label: tr(lang, 'valueTemplateLabel'),
              controller: _valeur,
              errorText: widget.erreurValeur,
              onChanged: (v) {
                widget.entete.valueTemplate = v;
                widget.onChanged();
              },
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
