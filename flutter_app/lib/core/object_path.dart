/// Résout un chemin pointillé simple (ex : `data.access_token`) dans un JSON désérialisé,
/// comme `getByPath` côté serveur. Renvoie `null` si un segment manque.
///
/// Un segment numérique désigne un index de liste (`items.0.token`), comme l'opérateur `in`
/// de JavaScript le permet sur un tableau.
Object? getByPath(Object? value, String path) {
  Object? courant = value;
  for (final segment in path.split('.').map((s) => s.trim()).where((s) => s.isNotEmpty)) {
    if (courant is Map && courant.containsKey(segment)) {
      courant = courant[segment];
    } else if (courant is List) {
      final index = int.tryParse(segment);
      if (index == null || index < 0 || index >= courant.length) return null;
      courant = courant[index];
    } else {
      return null;
    }
  }
  return courant;
}
