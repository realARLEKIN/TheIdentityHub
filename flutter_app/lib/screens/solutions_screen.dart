import 'package:flutter/material.dart';

import '../data/hub_database.dart';
import '../i18n.dart';
import '../ui/forms.dart';
import '../ui/tokens.dart';
import '../ui/widgets.dart';
import 'solution_form_dialog.dart';

/// Solutions (types de plateformes) : URL et méthode d'authentification.
class SolutionsScreen extends StatefulWidget {
  const SolutionsScreen({super.key, required this.db, required this.lang});

  final HubDatabase db;
  final Lang lang;

  @override
  State<SolutionsScreen> createState() => _SolutionsScreenState();
}

class _SolutionsScreenState extends State<SolutionsScreen> {
  Future<void> _ouvrir([SolutionRow? solution]) async {
    final change = await showSolutionFormDialog(context, db: widget.db, lang: widget.lang, solution: solution);
    if (change != true || !mounted) return;
    setState(() {});
    showHubToast(context, tr(widget.lang, 'saved'));
  }

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final lang = widget.lang;
    final solutions = widget.db.solutionsWithUsage();
    final mono = TextStyle(fontSize: 13, fontFamily: 'GeistMono', color: hub.mutedForeground);
    final ecriture = widget.db.writable;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          PageHeader(
            title: tr(lang, 'solutions'),
            description: tr(lang, 'solutionsDescription'),
            actions: [
              HubButton(label: tr(lang, 'newSolution'), icon: Icons.add, onPressed: ecriture ? _ouvrir : null),
            ],
          ),
          const SizedBox(height: 24),
          HubCard(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: solutions.isEmpty
                ? EmptyState(message: tr(lang, 'noSolutions'))
                : HubTable(
                    columns: [
                      HubColumn(tr(lang, 'name'), flex: 3),
                      HubColumn(tr(lang, 'authMethodLabel'), flex: 3),
                      HubColumn(tr(lang, 'tenantUrlLabel'), flex: 4),
                      HubColumn(tr(lang, 'apiUrlLabel'), flex: 4),
                      HubColumn(tr(lang, 'environments'), flex: 2),
                    ],
                    rows: [
                      for (final s in solutions)
                        [
                          Row(
                            children: [
                              InitialsAvatar(name: s.nom, size: 28),
                              const SizedBox(width: 10),
                              Flexible(
                                child: Text(s.nom,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                              ),
                            ],
                          ),
                          Text(s.authMethodNom, overflow: TextOverflow.ellipsis),
                          Text(s.formatUrlTenant, overflow: TextOverflow.ellipsis, style: mono),
                          Text(s.formatUrlApi, overflow: TextOverflow.ellipsis, style: mono),
                          Text('${s.environnements}'),
                        ],
                    ],
                    onRowTap: ecriture ? (i) => _ouvrir(solutions[i]) : null,
                  ),
          ),
        ],
      ),
    );
  }
}
