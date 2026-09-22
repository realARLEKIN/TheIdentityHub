/**
 * Zoom de l'interface, à la manière d'un navigateur : 100 % par défaut, `Ctrl + molette`,
 * `Ctrl +` / `Ctrl -` / `Ctrl 0`.
 *
 * Mis en œuvre par la TAILLE DE POLICE DE BASE : tout ce que Tailwind produit est exprimé en
 * `rem` (espacements, tailles de texte, icônes, largeur de la barre latérale), donc l'interface
 * entière suit — proportions comprises.
 *
 * La propriété CSS `zoom` sur la racine, plus directe en apparence, a été ESSAYÉE PUIS ÉCARTÉE :
 * elle décale les popups. Listes déroulantes, menus et infobulles sont positionnés en
 * coordonnées calculées (`position: fixed`), et le facteur de zoom leur est appliqué une seconde
 * fois — à 125 %, une liste s'ouvrait à une centaine de pixels sous son champ, visiblement
 * détachée. Ne pas y revenir sans vérifier ce point précis.
 *
 * Contrepartie assumée : la quarantaine de dimensions écrites en pixels (hauteur d'un diagramme,
 * largeur d'un panneau) ne suit pas. Ce sont des zones de dessin, pas du texte à lire.
 *
 * Le facteur est appliqué une première fois par le script inline de `index.html`, avant le
 * premier rendu ; ce module reprend la main ensuite. Les deux lisent la MÊME clé.
 */

/** Taille de police de base du navigateur, à laquelle le facteur s'applique. */
const BASE_PX = 16;

export const CLE_ZOOM = "ih.zoom";

/** Paliers repris des navigateurs : on retombe toujours sur des valeurs rondes. */
export const PALIERS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export const ZOOM_DEFAUT = 1;

function borner(facteur: number): number {
  return Math.min(Math.max(facteur, PALIERS[0]), PALIERS[PALIERS.length - 1]);
}

export function lireZoom(): number {
  try {
    const brut = parseFloat(localStorage.getItem(CLE_ZOOM) ?? "");
    return Number.isFinite(brut) && brut > 0 ? borner(brut) : ZOOM_DEFAUT;
  } catch {
    // localStorage indisponible (navigation privée stricte) : le zoom n'est alors pas retenu.
    return ZOOM_DEFAUT;
  }
}

export function appliquerZoom(facteur: number): number {
  const valeur = borner(facteur);
  // À 100 %, la propriété est retirée plutôt qu'écrite : la page retrouve exactement la taille
  // de police du navigateur, y compris si l'utilisateur en a réglé une autre.
  document.documentElement.style.fontSize = valeur === 1 ? "" : `${BASE_PX * valeur}px`;
  try {
    if (valeur === ZOOM_DEFAUT) localStorage.removeItem(CLE_ZOOM);
    else localStorage.setItem(CLE_ZOOM, String(valeur));
  } catch {
    // Sans stockage, le zoom vaut pour la session ; l'interface reste utilisable.
  }
  return valeur;
}

/** Palier suivant (sens = +1) ou précédent (sens = −1), sans jamais sortir des bornes. */
export function palierSuivant(facteur: number, sens: 1 | -1): number {
  const courant = borner(facteur);
  if (sens === 1) return PALIERS.find((p) => p > courant + 0.001) ?? courant;
  return [...PALIERS].reverse().find((p) => p < courant - 0.001) ?? courant;
}

export function enPourcentage(facteur: number): number {
  return Math.round(facteur * 100);
}
