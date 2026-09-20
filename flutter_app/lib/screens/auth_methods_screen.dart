import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/widgets.dart';
import 'auth_method_form_dialog.dart';

/// Catalogue des méthodes d'authentification, réutilisées par les Solutions.
class AuthMethodsScreen extends StatefulWidget {
  const AuthMethodsScreen({super.key, required this.db, required this.lang});

  final HubDatabase db;
  final Lang lang;

  @override
  State<AuthMethodsScreen> createState() => _AuthMethodsScreenState();
}

class _AuthMethodsScreenState extends State<AuthMethodsScreen> {
  Future<void> _ouvrir([AuthMethodRow? methode]) async {
    final change = await showAuthMethodFormDialog(context, db: widget.db, lang: widget.lang, methode: methode);
    if (change != true || !mounted) return;
    setState(() {});
    showHubToast(context, tr(widget.lang, 'saved'));
  }

  @override
  Widget build(BuildContext context) {
    final lang = widget.lang;
    final methodes = widget.db.authMethods();
    final ecriture = widget.db.writable;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: tr(lang, 'authMethods'),
            description: tr(lang, 'authMethodsDescription'),
            actions: [
              HubButton(label: tr(lang, 'newAuthMethod'), icon: Icons.add, onPressed: ecriture ? _ouvrir : null),
            ],
          ),
          const SizedBox(height: 24),
          HubCard(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: methodes.isEmpty
                ? EmptyState(message: tr(lang, 'noAuthMethods'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'name'), flex: 4),
                      HubColumn(tr(lang, 'mode'), flex: 3),
                      HubColumn(tr(lang, 'fields'), flex: 2),
                      HubColumn(tr(lang, 'solutions'), flex: 2),
                    ],
                    rows: [
                      for (final m in methodes)
                        [
                          Row(
                            children: [
                              InitialsAvatar(name: m.nom, size: 28),
                              const SizedBox(width: 10),
                              Flexible(
                                child: Text(m.nom,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                              ),
                            ],
                          ),
                          HubBadge(label: tr(lang, 'mode_${m.definition.mode}')),
                          Text('${m.definition.champs.length}'),
                          Text('${m.solutions}'),
                        ],
                    ],
                    onRowTap: ecriture ? (i) => _ouvrir(methodes[i]) : null,
                  ),
          ),
        ],
      ),
    );
  }
}
