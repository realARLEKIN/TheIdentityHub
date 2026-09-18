import 'package:flutter/material.dart';

import 'tokens.dart';

/// Thème Material entièrement réglé sur les jetons de l'application web : pas d'effet
/// d'encre, pas de teinte de surface Material 3, typographie à l'échelle de Tailwind
/// (text-sm = 14, text-xs = 12, titres de page 24 semi-gras).
ThemeData buildHubTheme(Brightness brightness, Color primary) {
  final t = brightness == Brightness.light ? HubTokens.light(primary) : HubTokens.dark(primary);

  final scheme = ColorScheme(
    brightness: brightness,
    primary: t.primary,
    onPrimary: t.primaryForeground,
    secondary: t.muted,
    onSecondary: t.foreground,
    error: t.destructive,
    onError: const Color(0xFFFFFFFF),
    surface: t.background,
    onSurface: t.foreground,
    surfaceContainerHighest: t.muted,
    onSurfaceVariant: t.mutedForeground,
    outline: t.border,
    outlineVariant: t.border,
    surfaceTint: Colors.transparent,
  );

  TextStyle style(double taille, FontWeight graisse, Color couleur, {double? interligne, double? espacement}) =>
      TextStyle(fontSize: taille, fontWeight: graisse, color: couleur, height: interligne, letterSpacing: espacement);

  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: t.background,
    canvasColor: t.background,
    dividerColor: t.border,
    splashFactory: NoSplash.splashFactory,
    highlightColor: Colors.transparent,
    hoverColor: t.accent,
    // Geist, comme l'application web ; police de l'OS en repli pour les glyphes absents.
    fontFamily: 'Geist',
    fontFamilyFallback: const ['Segoe UI', '.AppleSystemUIFont', 'Helvetica Neue', 'Arial'],
    extensions: [t],
  );

  return base.copyWith(
    textTheme: base.textTheme.copyWith(
      headlineSmall: style(24, FontWeight.w600, t.foreground, espacement: -0.5, interligne: 1.25),
      titleLarge: style(20, FontWeight.w600, t.foreground, espacement: -0.3),
      titleMedium: style(16, FontWeight.w500, t.foreground),
      titleSmall: style(14, FontWeight.w500, t.foreground),
      bodyLarge: style(15, FontWeight.w400, t.foreground, interligne: 1.5),
      bodyMedium: style(14, FontWeight.w400, t.foreground, interligne: 1.45),
      bodySmall: style(12, FontWeight.w400, t.mutedForeground, interligne: 1.45),
      labelLarge: style(14, FontWeight.w500, t.foreground),
      labelMedium: style(12, FontWeight.w500, t.mutedForeground),
      labelSmall: style(11, FontWeight.w500, t.mutedForeground),
    ),
    dividerTheme: DividerThemeData(color: t.border, thickness: 1, space: 1),
    iconTheme: IconThemeData(color: t.foreground, size: 16),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: t.foreground, borderRadius: BorderRadius.circular(6)),
      textStyle: style(12, FontWeight.w500, t.background),
      waitDuration: const Duration(milliseconds: 400),
    ),
    scrollbarTheme: ScrollbarThemeData(
      thumbColor: WidgetStatePropertyAll(t.mutedForeground.withValues(alpha: 0.35)),
      radius: const Radius.circular(8),
      thickness: const WidgetStatePropertyAll(6),
    ),
  );
}
