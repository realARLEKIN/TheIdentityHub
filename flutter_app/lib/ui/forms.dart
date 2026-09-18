import 'package:flutter/material.dart';

import '../i18n.dart';
import 'tokens.dart';
import 'widgets.dart';

/// Composants de formulaire et de dialogue au gabarit shadcn/ui de l'application web :
/// champ, liste déroulante, case à cocher, interrupteur, dialogue, garde de saisie, toast.

InputDecoration hubInputDecoration(BuildContext context, {String? hint, String? errorText}) {
  final hub = context.hub;
  OutlineInputBorder bord(Color couleur, [double epaisseur = 1]) => OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: couleur, width: epaisseur),
      );
  return InputDecoration(
    isDense: true,
    hintText: hint,
    hintStyle: TextStyle(fontSize: 14, color: hub.mutedForeground),
    errorText: errorText,
    errorStyle: TextStyle(fontSize: 12, color: hub.destructive),
    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
    filled: true,
    fillColor: hub.background,
    hoverColor: Colors.transparent,
    border: bord(hub.input),
    enabledBorder: bord(hub.input),
    disabledBorder: bord(hub.border),
    focusedBorder: bord(hub.ring, 1.5),
    errorBorder: bord(hub.destructive),
    focusedErrorBorder: bord(hub.destructive, 1.5),
  );
}

/// Libellé au-dessus d'un contrôle, texte d'aide en dessous.
class HubField extends StatelessWidget {
  const HubField({super.key, required this.label, required this.child, this.help});

  final String label;
  final Widget child;
  final String? help;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: hub.foreground)),
        const SizedBox(height: 6),
        child,
        if (help != null) ...[
          const SizedBox(height: 4),
          Text(help!, style: TextStyle(fontSize: 12, color: hub.mutedForeground)),
        ],
      ],
    );
  }
}

class HubTextField extends StatelessWidget {
  const HubTextField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.help,
    this.errorText,
    this.obscure = false,
    this.autofocus = false,
    this.maxLines = 1,
    this.onChanged,
    this.onSubmitted,
  });

  final String label;
  final TextEditingController controller;
  final String? hint;
  final String? help;
  final String? errorText;
  final bool obscure;
  final bool autofocus;
  final int maxLines;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return HubField(
      label: label,
      help: help,
      child: TextField(
        controller: controller,
        obscureText: obscure,
        autofocus: autofocus,
        maxLines: obscure ? 1 : maxLines,
        onChanged: onChanged,
        onSubmitted: onSubmitted,
        style: TextStyle(fontSize: 14, color: hub.foreground),
        cursorColor: hub.foreground,
        decoration: hubInputDecoration(context, hint: hint, errorText: errorText),
      ),
    );
  }
}

class HubSelect<T> extends StatelessWidget {
  const HubSelect({
    super.key,
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
    this.hint,
    this.errorText,
  });

  final String label;
  final T? value;
  final List<(T, String)> items;
  final ValueChanged<T?>? onChanged;
  final String? hint;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return HubField(
      label: label,
      child: DropdownButtonFormField<T>(
        value: value,
        isExpanded: true,
        items: [
          for (final (valeur, libelle) in items)
            DropdownMenuItem<T>(value: valeur, child: Text(libelle, overflow: TextOverflow.ellipsis)),
        ],
        onChanged: onChanged,
        hint: hint == null ? null : Text(hint!, style: TextStyle(fontSize: 14, color: hub.mutedForeground)),
        decoration: hubInputDecoration(context, errorText: errorText),
        dropdownColor: hub.card,
        borderRadius: BorderRadius.circular(HubTokens.radius),
        icon: Icon(Icons.unfold_more, size: 16, color: hub.mutedForeground),
        style: TextStyle(fontSize: 14, color: hub.foreground),
      ),
    );
  }
}

class HubCheckboxRow extends StatelessWidget {
  const HubCheckboxRow({super.key, required this.label, required this.value, required this.onChanged, this.hint});

  final String label;
  final String? hint;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => onChanged(!value),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 20,
              height: 20,
              child: Checkbox(
                value: value,
                onChanged: (v) => onChanged(v ?? false),
                activeColor: hub.primary,
                checkColor: hub.primaryForeground,
                side: BorderSide(color: hub.ring),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                visualDensity: VisualDensity.compact,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: hub.foreground)),
                  if (hint != null) ...[
                    const SizedBox(height: 2),
                    Text(hint!, style: TextStyle(fontSize: 12, color: hub.mutedForeground)),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class HubSwitchRow extends StatelessWidget {
  const HubSwitchRow({super.key, required this.label, required this.value, required this.onChanged});

  final String label;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Row(
      children: [
        Switch(
          value: value,
          onChanged: onChanged,
          thumbColor: const WidgetStatePropertyAll(Colors.white),
          trackColor: WidgetStateProperty.resolveWith(
            (etats) => etats.contains(WidgetState.selected) ? hub.primary : hub.input,
          ),
          trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
          materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        const SizedBox(width: 8),
        Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: hub.foreground)),
      ],
    );
  }
}

/// Encadré d'erreur (rouge discret), pour un échec d'enregistrement.
class ErrorBox extends StatelessWidget {
  const ErrorBox({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: hub.destructive.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(HubTokens.radius),
      ),
      child: Text(message, style: TextStyle(fontSize: 13, color: hub.destructive)),
    );
  }
}

/// Dialogue au gabarit de `DialogContent` : titre, description, corps, actions à droite.
class HubDialog extends StatelessWidget {
  const HubDialog({
    super.key,
    required this.title,
    required this.actions,
    this.description,
    this.child,
    this.width = 520,
  });

  final String title;
  final String? description;
  final Widget? child;
  final List<Widget> actions;
  final double width;

  @override
  Widget build(BuildContext context) {
    final hub = context.hub;
    return Dialog(
      backgroundColor: hub.card,
      surfaceTintColor: Colors.transparent,
      elevation: 10,
      insetPadding: const EdgeInsets.all(24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HubTokens.cardRadius),
        side: BorderSide(color: hub.border),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: width),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(title, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: hub.foreground)),
              if (description != null) ...[
                const SizedBox(height: 6),
                Text(description!, style: TextStyle(fontSize: 14, color: hub.mutedForeground, height: 1.45)),
              ],
              if (child != null) ...[const SizedBox(height: 20), child!],
              const SizedBox(height: 24),
              Wrap(alignment: WrapAlignment.end, spacing: 8, runSpacing: 8, children: actions),
            ],
          ),
        ),
      ),
    );
  }
}

/// Demande confirmation avant d'abandonner une saisie (« Abandonner les modifications ? »).
Future<bool> confirmDiscard(BuildContext context, Lang lang) async {
  final abandon = await showDialog<bool>(
    context: context,
    builder: (dialogue) => HubDialog(
      title: tr(lang, 'unsavedTitle'),
      description: tr(lang, 'unsavedDescription'),
      width: 440,
      actions: [
        HubButton(
          label: tr(lang, 'keepEditing'),
          variant: HubButtonVariant.outline,
          onPressed: () => Navigator.of(dialogue).pop(false),
        ),
        HubButton(
          label: tr(lang, 'discard'),
          variant: HubButtonVariant.destructive,
          onPressed: () => Navigator.of(dialogue).pop(true),
        ),
      ],
    ),
  );
  return abandon ?? false;
}

/// Garde de saisie : un clic extérieur, Échap ou « Annuler » sur un formulaire modifié demande
/// confirmation au lieu de perdre la saisie — même comportement que les modales du web.
class UnsavedGuard extends StatelessWidget {
  const UnsavedGuard({super.key, required this.dirty, required this.lang, required this.child});

  final bool dirty;
  final Lang lang;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !dirty,
      onPopInvokedWithResult: (dejaFerme, _) async {
        if (dejaFerme) return;
        final abandon = await confirmDiscard(context, lang);
        if (abandon && context.mounted) Navigator.of(context).pop();
      },
      child: child,
    );
  }
}

/// Notification discrète en bas d'écran, comme les toasts de l'application web.
void showHubToast(BuildContext context, String message, {bool error = false}) {
  final hub = context.hub;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      behavior: SnackBarBehavior.floating,
      width: 380,
      elevation: 6,
      backgroundColor: hub.card,
      duration: const Duration(seconds: 3),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HubTokens.radius),
        side: BorderSide(color: hub.border),
      ),
      content: Row(
        children: [
          Icon(error ? Icons.error_outline : Icons.check_circle_outline,
              size: 16, color: error ? hub.destructive : hub.success),
          const SizedBox(width: 10),
          Expanded(child: Text(message, style: TextStyle(fontSize: 14, color: hub.foreground))),
        ],
      ),
    ),
  );
}
