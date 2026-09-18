import 'package:flutter/material.dart';

import 'tokens.dart';

/// Briques d'interface reprenant les composants shadcn/ui de l'application web :
/// en-tête de page, carte, carte de section, bouton, badge, avatar à initiales, tableau.

class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.description, this.actions = const []});

  final String title;
  final String? description;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: theme.textTheme.headlineSmall),
              if (description != null) ...[
                const SizedBox(height: 4),
                Text(description!, style: theme.textTheme.bodyMedium?.copyWith(color: context.hub.mutedForeground)),
              ],
            ],
          ),
        ),
        if (actions.isNotEmpty) ...[
          const SizedBox(width: 16),
          Wrap(spacing: 8, runSpacing: 8, children: actions),
        ],
      ],
    );
  }
}

/// Carte : fond carte, bordure fine, rayon `rounded-xl`, ombre `shadow-xs` ; survol souligné
/// quand elle est cliquable.
class HubCard extends StatefulWidget {
  const HubCard({super.key, required this.child, this.padding = const EdgeInsets.all(20), this.onTap});

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  State<HubCard> createState() => _HubCardState();
}

class _HubCardState extends State<HubCard> {
  bool _survol = false;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final cliquable = widget.onTap != null;
    final carte = AnimatedContainer(
      duration: const Duration(milliseconds: 150),
      padding: widget.padding,
      decoration: BoxDecoration(
        color: hub.card,
        borderRadius: BorderRadius.circular(HubTokens.cardRadius),
        border: Border.all(color: _survol && cliquable ? hub.ring.withValues(alpha: 0.5) : hub.border),
        boxShadow: [
          BoxShadow(
            color: hub.shadow,
            blurRadius: _survol && cliquable ? 12 : 2,
            offset: Offset(0, _survol && cliquable ? 4 : 1),
          ),
        ],
      ),
      child: widget.child,
    );
    if (!cliquable) return carte;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _survol = true),
      onExit: (_) => setState(() => _survol = false),
      child: GestureDetector(onTap: widget.onTap, child: carte),
    );
  }
}

/// Carte à titre (« Environnements », « Matrices de flux ») avec actions à droite.
class SectionCard extends StatelessWidget {
  const SectionCard({
    super.key,
    required this.title,
    required this.child,
    this.icon,
    this.actions = const [],
    this.flushContent = false,
  });

  final String title;
  final IconData? icon;
  final List<Widget> actions;
  final Widget child;

  /// Contenu collé aux bords (tableaux) plutôt qu'avec la marge intérieure de la carte.
  final bool flushContent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return HubCard(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
            child: Row(
              children: [
                if (icon != null) ...[Icon(icon, size: 16), const SizedBox(width: 8)],
                Expanded(child: Text(title, style: theme.textTheme.titleMedium)),
                ...actions,
              ],
            ),
          ),
          Padding(
            padding: flushContent ? const EdgeInsets.only(bottom: 8) : const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: child,
          ),
        ],
      ),
    );
  }
}

/// `destructive` : action irréversible confirmée (fond rouge) ; `dangerOutline` : bouton
/// « Supprimer » d'un en-tête de page (contour, texte rouge), comme dans l'application web.
enum HubButtonVariant { primary, outline, ghost, destructive, dangerOutline }

class HubButton extends StatelessWidget {
  const HubButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.variant = HubButtonVariant.primary,
  });

  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final HubButtonVariant variant;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final (Color fond, Color texte, Color? bordure) = switch (variant) {
      HubButtonVariant.primary => (hub.primary, hub.primaryForeground, null),
      HubButtonVariant.outline => (hub.background, hub.foreground, hub.border),
      HubButtonVariant.ghost => (Colors.transparent, hub.foreground, null),
      HubButtonVariant.destructive => (hub.destructive, const Color(0xFFFFFFFF), null),
      HubButtonVariant.dangerOutline => (hub.background, hub.destructive, hub.border),
    };
    // Bouton désactivé : mêmes couleurs, atténuées (comme `disabled:opacity-50`).
    final actif = onPressed != null;
    return Opacity(
      opacity: actif ? 1 : 0.5,
      child: TextButton(
      onPressed: onPressed,
      style: ButtonStyle(
        backgroundColor: WidgetStatePropertyAll(fond),
        foregroundColor: WidgetStatePropertyAll(texte),
        overlayColor: WidgetStatePropertyAll(texte.withValues(alpha: 0.07)),
        side: bordure == null ? null : WidgetStatePropertyAll(BorderSide(color: bordure)),
        shape: WidgetStatePropertyAll(RoundedRectangleBorder(borderRadius: BorderRadius.circular(8))),
        padding: const WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
        minimumSize: const WidgetStatePropertyAll(Size(0, 34)),
        textStyle: const WidgetStatePropertyAll(TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[Icon(icon, size: 16, color: texte), const SizedBox(width: 6)],
          Text(label),
        ],
      ),
      ),
    );
  }
}

enum BadgeTone { success, neutral, destructive }

class HubBadge extends StatelessWidget {
  const HubBadge({super.key, required this.label, this.tone = BadgeTone.neutral});

  final String label;
  final BadgeTone tone;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final (Color fond, Color texte) = switch (tone) {
      BadgeTone.success => (hub.successMuted, hub.success),
      BadgeTone.neutral => (hub.muted, hub.mutedForeground),
      BadgeTone.destructive => (hub.destructive.withValues(alpha: 0.1), hub.destructive),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(6)),
      child: Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: texte)),
    );
  }
}

/// Avatar à initiales (« SP imbriqué » → « SI »), comme le repli des logos de l'application web.
class InitialsAvatar extends StatelessWidget {
  const InitialsAvatar({super.key, required this.name, this.size = 24});

  final String name;
  final double size;

  static String initiales(String nom) {
    final mots = nom.trim().split(RegExp(r'\s+')).where((m) => m.isNotEmpty).toList();
    if (mots.isEmpty) return '?';
    final lettres = mots.take(2).map((m) => m.characters.first.toUpperCase()).join();
    return lettres;
  }

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: hub.muted, shape: BoxShape.circle),
      child: Text(
        initiales(name),
        style: TextStyle(fontSize: size * 0.4, fontWeight: FontWeight.w600, color: hub.mutedForeground),
      ),
    );
  }
}

class HubColumn {
  const HubColumn(this.label, {this.flex = 1});

  final String label;
  final int flex;
}

/// Tableau : en-tête en gras moyen, lignes séparées par une bordure fine, survol discret.
class HubTable extends StatelessWidget {
  const HubTable({super.key, required this.columns, required this.rows, this.onRowTap});

  final List<HubColumn> columns;
  final List<List<Widget>> rows;
  final ValueChanged<int>? onRowTap;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: hub.border))),
          child: Row(
            children: [
              for (final c in columns)
                Expanded(flex: c.flex, child: Text(c.label, style: theme.textTheme.titleSmall)),
            ],
          ),
        ),
        for (var i = 0; i < rows.length; i++)
          _LigneTableau(
            cellules: rows[i],
            colonnes: columns,
            derniere: i == rows.length - 1,
            onTap: onRowTap == null ? null : () => onRowTap!(i),
          ),
      ],
    );
  }
}

class _LigneTableau extends StatefulWidget {
  const _LigneTableau({required this.cellules, required this.colonnes, required this.derniere, this.onTap});

  final List<Widget> cellules;
  final List<HubColumn> colonnes;
  final bool derniere;
  final VoidCallback? onTap;

  @override
  State<_LigneTableau> createState() => _LigneTableauState();
}

class _LigneTableauState extends State<_LigneTableau> {
  bool _survol = false;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    final ligne = Container(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      decoration: BoxDecoration(
        color: _survol ? hub.muted.withValues(alpha: 0.6) : Colors.transparent,
        border: widget.derniere ? null : Border(bottom: BorderSide(color: hub.border)),
      ),
      child: Row(
        children: [
          for (var i = 0; i < widget.colonnes.length; i++)
            Expanded(
              flex: widget.colonnes[i].flex,
              child: Align(
                alignment: Alignment.centerLeft,
                child: i < widget.cellules.length ? widget.cellules[i] : const SizedBox.shrink(),
              ),
            ),
        ],
      ),
    );
    return MouseRegion(
      cursor: widget.onTap != null ? SystemMouseCursors.click : MouseCursor.defer,
      onEnter: (_) => setState(() => _survol = true),
      onExit: (_) => setState(() => _survol = false),
      child: GestureDetector(onTap: widget.onTap, behavior: HitTestBehavior.opaque, child: ligne),
    );
  }
}

/// État vide centré, texte discret (« Aucune matrice de flux… »).
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 20),
        child: Center(
          child: Text(
            message,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: context.hub.mutedForeground),
          ),
        ),
      );
}
