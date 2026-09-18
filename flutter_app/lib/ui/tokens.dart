import 'package:flutter/material.dart';

/// Jetons de design de l'application web (client/src/index.css), convertis en sRGB.
///
/// Les gris sont la palette « neutral » de Tailwind utilisée par shadcn/ui : un oklch
/// achromatique `L` donne exactement ces valeurs (0.985 → #FAFAFA, 0.922 → #E5E5E5, …).
/// La couleur primaire vient du Branding (table app_settings), comme dans l'application web.
@immutable
class HubTokens extends ThemeExtension<HubTokens> {
  const HubTokens({
    required this.background,
    required this.foreground,
    required this.card,
    required this.muted,
    required this.mutedForeground,
    required this.accent,
    required this.border,
    required this.input,
    required this.ring,
    required this.sidebar,
    required this.sidebarForeground,
    required this.sidebarAccent,
    required this.sidebarBorder,
    required this.primary,
    required this.primaryForeground,
    required this.destructive,
    required this.success,
    required this.successMuted,
    required this.shadow,
  });

  /// `--radius: 0.625rem` : rayon de base des contrôles (boutons, champs, éléments de menu).
  static const double radius = 10;

  /// `rounded-xl` des cartes shadcn (rayon × 1,4).
  static const double cardRadius = 14;

  final Color background;
  final Color foreground;
  final Color card;
  final Color muted;
  final Color mutedForeground;
  final Color accent;
  final Color border;
  final Color input;
  final Color ring;
  final Color sidebar;
  final Color sidebarForeground;
  final Color sidebarAccent;
  final Color sidebarBorder;
  final Color primary;
  final Color primaryForeground;
  final Color destructive;
  final Color success;
  final Color successMuted;
  final Color shadow;

  static HubTokens light(Color primary) => HubTokens(
        background: const Color(0xFFFFFFFF),
        foreground: const Color(0xFF0A0A0A),
        card: const Color(0xFFFFFFFF),
        muted: const Color(0xFFF5F5F5),
        mutedForeground: const Color(0xFF737373),
        accent: const Color(0xFFF5F5F5),
        border: const Color(0xFFE5E5E5),
        input: const Color(0xFFE5E5E5),
        ring: const Color(0xFFA1A1A1),
        sidebar: const Color(0xFFFAFAFA),
        sidebarForeground: const Color(0xFF0A0A0A),
        sidebarAccent: const Color(0xFFF0F0F0),
        sidebarBorder: const Color(0xFFE5E5E5),
        primary: primary,
        primaryForeground: foregroundOn(primary),
        destructive: const Color(0xFFE7000B),
        success: const Color(0xFF008236),
        successMuted: const Color(0xFFDCFCE7),
        shadow: const Color(0x0D000000),
      );

  static HubTokens dark(Color primary) => HubTokens(
        background: const Color(0xFF0A0A0A),
        foreground: const Color(0xFFFAFAFA),
        card: const Color(0xFF171717),
        muted: const Color(0xFF262626),
        mutedForeground: const Color(0xFFA1A1A1),
        accent: const Color(0xFF262626),
        border: const Color(0x1AFFFFFF),
        input: const Color(0x26FFFFFF),
        ring: const Color(0xFF737373),
        sidebar: const Color(0xFF171717),
        sidebarForeground: const Color(0xFFFAFAFA),
        sidebarAccent: const Color(0xFF262626),
        sidebarBorder: const Color(0x1AFFFFFF),
        primary: primary,
        primaryForeground: foregroundOn(primary),
        destructive: const Color(0xFFFF6467),
        success: const Color(0xFF05DF72),
        successMuted: const Color(0x2605DF72),
        shadow: const Color(0x40000000),
      );

  /// Texte lisible sur une couleur donnée (même logique que `contrastingForeground` du web).
  static Color foregroundOn(Color couleur) =>
      couleur.computeLuminance() > 0.45 ? const Color(0xFF0A0A0A) : const Color(0xFFFFFFFF);

  @override
  HubTokens copyWith() => this;

  @override
  HubTokens lerp(covariant ThemeExtension<HubTokens>? other, double t) =>
      other is HubTokens && t >= 0.5 ? other : this;
}

extension HubContext on BuildContext {
  HubTokens get hub => Theme.of(this).extension<HubTokens>()!;
}

/// `#2563eb` → Color ; `null` si la valeur n'est pas un hexadécimal à 6 chiffres.
Color? parseHexColor(String? hex) {
  if (hex == null) return null;
  final propre = hex.trim().replaceFirst('#', '');
  if (!RegExp(r'^[0-9a-fA-F]{6}$').hasMatch(propre)) return null;
  return Color(0xFF000000 | int.parse(propre, radix: 16));
}
