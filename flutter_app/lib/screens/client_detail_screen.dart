import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'client_form_dialog.dart';
import 'delete_dialog.dart';
import 'environment_form_dialog.dart';

/// Fiche client : informations, environnements et matrices de flux, comme `ClientDetailPage`
/// du web. Modification, suppression, création et édition d'environnements.
/// (« Tester la connexion » arrive avec le moteur d'exécution des API, à l'étape suivante.)
class ClientDetailScreen extends StatefulWidget {
  const ClientDetailScreen({
    super.key,
    required this.db,
    required this.lang,
    required this.clientId,
    required this.onChanged,
    required this.onDeleted,
  });

  final HubDatabase db;
  final Lang lang;
  final String clientId;

  /// Le client a changé (nom…) : la coquille rafraîchit son fil d'Ariane.
  final VoidCallback onChanged;

  /// Le client a été supprimé : la coquille revient à la liste.
  final VoidCallback onDeleted;

  @override
  State<ClientDetailScreen> createState() => _ClientDetailScreenState();
}

class _ClientDetailScreenState extends State<ClientDetailScreen> {
  ClientRow? _client() {
    for (final c in widget.db.clients()) {
      if (c.id == widget.clientId) return c;
    }
    return null;
  }

  Future<void> _modifier(ClientRow client) async {
    final id = await showClientFormDialog(context, db: widget.db, lang: widget.lang, client: client);
    if (id == null || !mounted) return;
    setState(() {});
    widget.onChanged();
    showHubToast(context, tr(widget.lang, 'clientUpdated'));
  }

  Future<void> _supprimer(ClientRow client) async {
    final lang = widget.lang;
    final dependants = widget.db.clientDependents(client.id);
    final supprime = await showDeleteDialog(
      context,
      lang: lang,
      title: tr(lang, 'deleteClientTitle').replaceAll('{name}', client.nom),
      description: tr(lang, 'deleteClientDescription'),
      dependents: [
        if (dependants.environnements > 0) tr(lang, 'depEnvironments', n: dependants.environnements),
        if (dependants.flowMatrices > 0) tr(lang, 'depFlowMatrices', n: dependants.flowMatrices),
      ],
      onConfirm: ({required cascade}) => widget.db.deleteClient(client.id, cascade: cascade),
    );
    if (supprime != true || !mounted) return;
    showHubToast(context, tr(widget.lang, 'clientDeleted'));
    widget.onDeleted();
  }

  Future<void> _environnement({String? id}) async {
    final enregistre = await showEnvironmentFormDialog(
      context,
      db: widget.db,
      lang: widget.lang,
      clientId: widget.clientId,
      environnementId: id,
    );
    if (enregistre != true || !mounted) return;
    setState(() {});
    showHubToast(context, tr(widget.lang, id == null ? 'envCreated' : 'envUpdated'));
  }

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final lang = widget.lang;
    final db = widget.db;
    final client = _client();
    if (client == null) return EmptyState(message: tr(lang, 'noClients'));

    final environnements = db.environnements(widget.clientId);
    final matrices = db.flowMatrices(widget.clientId);
    final discret = TextStyle(fontSize: 14, color: hub.mutedForeground);
    final ecriture = db.writable;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: client.nom,
            description: (client.description ?? '').isEmpty ? tr(lang, 'clientDetailDescription') : client.description,
            actions: [
              HubButton(
                label: tr(lang, 'edit'),
                icon: Icons.edit_outlined,
                variant: HubButtonVariant.outline,
                onPressed: ecriture ? () => _modifier(client) : null,
              ),
              HubButton(
                label: tr(lang, 'delete'),
                icon: Icons.delete_outline,
                variant: HubButtonVariant.dangerOutline,
                onPressed: ecriture ? () => _supprimer(client) : null,
              ),
            ],
          ),
          const SizedBox(height: 24),
          SectionCard(
            title: tr(lang, 'environments'),
            flushContent: environnements.isNotEmpty,
            actions: [
              HubButton(
                label: tr(lang, 'newEnvironment'),
                icon: Icons.add,
                onPressed: ecriture ? () => _environnement() : null,
              ),
            ],
            child: environnements.isEmpty
                ? EmptyState(message: tr(lang, 'noEnvironments'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'solution'), flex: 3),
                      HubColumn(tr(lang, 'classification'), flex: 2),
                      HubColumn(tr(lang, 'tenant'), flex: 2),
                      HubColumn(tr(lang, 'status'), flex: 2),
                      HubColumn(tr(lang, 'credentials'), flex: 3),
                    ],
                    rows: [
                      for (final e in environnements)
                        [
                          Row(
                            children: [
                              InitialsAvatar(name: e.solution),
                              const SizedBox(width: 8),
                              Flexible(child: Text(e.solution, overflow: TextOverflow.ellipsis)),
                            ],
                          ),
                          Text(e.classification),
                          Text(e.demo ? '${e.tenant} · ${tr(lang, 'demo')}' : e.tenant, style: discret),
                          HubBadge(
                            label: tr(lang, e.actif ? 'active' : 'inactive'),
                            tone: e.actif ? BadgeTone.success : BadgeTone.neutral,
                          ),
                          _StatutCredential(statut: e.credential, lang: lang),
                        ],
                    ],
                    onRowTap: ecriture ? (i) => _environnement(id: environnements[i].id) : null,
                  ),
          ),
          const SizedBox(height: 16),
          SectionCard(
            title: tr(lang, 'flowMatrices'),
            icon: Icons.account_tree_outlined,
            child: matrices.isEmpty
                ? EmptyState(message: tr(lang, 'noMatrices'))
                : Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final m in matrices) HubBadge(label: m)],
                  ),
          ),
        ],
      ),
    );
  }
}

/// Le credential se déchiffre-t-il sur ce poste ? Preuve visible que la clé et le format sont
/// compatibles avec l'application actuelle — la valeur elle-même n'est jamais affichée.
class _StatutCredential extends StatelessWidget {
  const _StatutCredential({required this.statut, required this.lang});

  final CredentialStatus statut;
  final Lang lang;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final (IconData icone, Color couleur, String cle) = switch (statut) {
      CredentialStatus.ok => (Icons.lock_open_outlined, hub.success, 'credOk'),
      CredentialStatus.none => (Icons.remove_circle_outline, hub.mutedForeground, 'credNone'),
      CredentialStatus.missingKey => (Icons.key_off_outlined, hub.destructive, 'credMissingKey'),
      CredentialStatus.unreadable => (Icons.error_outline, hub.destructive, 'credUnreadable'),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icone, size: 14, color: couleur),
        const SizedBox(width: 6),
        Flexible(child: Text(tr(lang, cle), overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: couleur))),
      ],
    );
  }
}
