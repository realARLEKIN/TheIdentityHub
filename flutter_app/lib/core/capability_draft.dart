/// Brouillon de capability : contrat de sortie nommé que les tableaux de bord et les outils
/// consomment, quelle que soit la plateforme. Validé avec les règles du serveur
/// (`schemas/apiCatalog.schema.ts`) avant écriture.
library;

const List<String> capabilityKinds = ['collection', 'item', 'scalar'];
const List<String> contractFieldTypes = ['string', 'number', 'boolean', 'object', 'array'];

/// Clé fonctionnelle stable (`sources.list`) : minuscules, chiffres, séparés par . _ ou -.
final RegExp capabilityKeyPattern = RegExp(r'^[a-z0-9]+([._-][a-z0-9]+)*$');

class ContractFieldDraft {
  ContractFieldDraft({this.cle = '', this.label = '', this.type = 'string', this.required = false});

  String cle;
  String label;
  String type;
  bool required;
}

class CapabilityDraft {
  CapabilityDraft({
    this.cle = '',
    this.label = '',
    this.description = '',
    this.kind = 'collection',
    List<ContractFieldDraft>? fields,
  }) : fields = fields ?? [];

  String cle;
  String label;
  String description;
  String kind;
  List<ContractFieldDraft> fields;

  factory CapabilityDraft.fromValues({
    required String cle,
    required String label,
    String? description,
    required String kind,
    required List<ContractFieldDraft> fields,
  }) =>
      CapabilityDraft(cle: cle, label: label, description: description ?? '', kind: kind, fields: fields);

  /// Erreurs par champ (clé → code de message), vide si la capability est valide.
  Map<String, String> validate() {
    final erreurs = <String, String>{};
    if (cle.trim().isEmpty) {
      erreurs['cle'] = 'required';
    } else if (!capabilityKeyPattern.hasMatch(cle.trim())) {
      erreurs['cle'] = 'invalidKey';
    }
    if (label.trim().isEmpty) erreurs['label'] = 'required';
    if (!capabilityKinds.contains(kind)) erreurs['kind'] = 'invalid';

    for (var i = 0; i < fields.length; i++) {
      if (fields[i].cle.trim().isEmpty) erreurs['field:$i:cle'] = 'required';
      if (!contractFieldTypes.contains(fields[i].type)) erreurs['field:$i:type'] = 'invalid';
    }
    final cles = [for (final f in fields) f.cle.trim()].where((c) => c.isNotEmpty).toList();
    if (cles.toSet().length != cles.length) erreurs['fields'] = 'duplicateKeys';

    return erreurs;
  }

  /// Contrat au format stocké : `{ "fields": [{ cle, label?, type, required }] }`.
  Map<String, dynamic> contractToMap() => {
        'fields': [
          for (final f in fields)
            {
              'cle': f.cle.trim(),
              if (f.label.trim().isNotEmpty) 'label': f.label.trim(),
              'type': f.type,
              'required': f.required,
            },
        ],
      };

  static List<ContractFieldDraft> fieldsFromMap(Map<String, dynamic> contrat) => [
        for (final f in (contrat['fields'] as List? ?? const []))
          ContractFieldDraft(
            cle: (f as Map)['cle'] as String? ?? '',
            label: f['label'] as String? ?? '',
            type: f['type'] as String? ?? 'string',
            required: f['required'] == true,
          ),
      ];
}
