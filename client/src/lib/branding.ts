/**
 * Vrai si la couleur est assez claire pour porter un texte SOMBRE.
 *
 * Exporté parce que c'est la même décision partout : la teinte de l'encre posée sur une
 * pastille de couleur (coche du sélecteur) doit être celle que l'application posera réellement
 * sur cette couleur une fois appliquée. Deux seuils différents donneraient un aperçu qui ment.
 */
export function estCouleurClaire(hex: string): boolean {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.6;
}

/** Luminance relative simple (sRGB) pour choisir un texte de premier plan lisible sur la couleur primaire. */
function contrastingForeground(hex: string): string {
  return estCouleurClaire(hex) ? "oklch(0.145 0 0)" : "oklch(0.985 0 0)";
}

export function applyPrimaryColor(hex: string): void {
  const root = document.documentElement.style;
  const foreground = contrastingForeground(hex);

  root.setProperty("--primary", hex);
  root.setProperty("--primary-foreground", foreground);
  root.setProperty("--sidebar-primary", hex);
  root.setProperty("--sidebar-primary-foreground", foreground);
  root.setProperty("--ring", hex);
  root.setProperty("--sidebar-ring", hex);
}

/**
 * Contraste global de l'interface, piloté depuis le Branding.
 *
 * Principe : le fond de PAGE se teinte de plus en plus tandis que les cartes restent claires —
 * les composants « ressortent » au lieu du blanc-sur-blanc. Les bordures et surfaces secondaires
 * se renforcent d'autant. On surcharge les variables de surface (jamais les couleurs de marque
 * ni les rôles de texte), en injectant un `<style>` qui gère à la fois `:root` et `.dark` : une
 * surcharge en ligne sur documentElement casserait le mode sombre (elle gagnerait dans les deux).
 *
 * "flat" = aucune surcharge (rendu d'origine). Les valeurs sont des niveaux de gris oklch,
 * cohérents avec la palette neutre d'index.css.
 *
 * Le bloc clair est écrit `:root:not(.dark)` et NON `:root` : à spécificité égale, la feuille
 * injectée passe après index.css, donc un `:root` y gagnerait contre le `.dark` d'index.css
 * pour toute variable que le bloc sombre ne redéclare pas — les surfaces claires fuyaient
 * ainsi en mode sombre (menu actif et avatars en gris clair, texte blanc dessus, illisibles).
 * Les deux blocs déclarent désormais les mêmes clés, et l'exclusion garantit qu'un futur
 * oubli dégraderait vers les jetons d'index.css plutôt que vers la surface inverse.
 */
type SurfaceVars = Record<string, string>;
type ContrastTheme = { light: SurfaceVars; dark: SurfaceVars };

const CONTRAST_THEMES: Record<"soft" | "strong", ContrastTheme> = {
  soft: {
    light: {
      "--background": "oklch(0.985 0 0)",
      "--card": "oklch(1 0 0)",
      "--popover": "oklch(1 0 0)",
      "--muted": "oklch(0.955 0 0)",
      "--secondary": "oklch(0.955 0 0)",
      "--accent": "oklch(0.945 0 0)",
      "--border": "oklch(0.9 0 0)",
      "--input": "oklch(0.9 0 0)",
      "--sidebar": "oklch(0.965 0 0)",
      "--sidebar-border": "oklch(0.9 0 0)",
      "--sidebar-accent": "oklch(0.94 0 0)",
    },
    dark: {
      "--background": "oklch(0.13 0 0)",
      "--card": "oklch(0.215 0 0)",
      "--popover": "oklch(0.215 0 0)",
      "--muted": "oklch(0.265 0 0)",
      "--secondary": "oklch(0.265 0 0)",
      "--accent": "oklch(0.285 0 0)",
      "--border": "oklch(1 0 0 / 14%)",
      "--input": "oklch(1 0 0 / 18%)",
      "--sidebar": "oklch(0.19 0 0)",
      "--sidebar-border": "oklch(1 0 0 / 14%)",
      "--sidebar-accent": "oklch(0.265 0 0)",
    },
  },
  strong: {
    light: {
      "--background": "oklch(0.96 0 0)",
      "--card": "oklch(1 0 0)",
      "--popover": "oklch(1 0 0)",
      "--muted": "oklch(0.93 0 0)",
      "--secondary": "oklch(0.93 0 0)",
      "--accent": "oklch(0.91 0 0)",
      "--border": "oklch(0.86 0 0)",
      "--input": "oklch(0.86 0 0)",
      "--sidebar": "oklch(0.945 0 0)",
      "--sidebar-border": "oklch(0.86 0 0)",
      "--sidebar-accent": "oklch(0.915 0 0)",
    },
    dark: {
      "--background": "oklch(0.11 0 0)",
      "--card": "oklch(0.225 0 0)",
      "--popover": "oklch(0.225 0 0)",
      "--muted": "oklch(0.28 0 0)",
      "--secondary": "oklch(0.28 0 0)",
      "--accent": "oklch(0.305 0 0)",
      "--border": "oklch(1 0 0 / 20%)",
      "--input": "oklch(1 0 0 / 24%)",
      "--sidebar": "oklch(0.2 0 0)",
      "--sidebar-border": "oklch(1 0 0 / 20%)",
      "--sidebar-accent": "oklch(0.28 0 0)",
    },
  },
};

const CONTRAST_STYLE_ID = "branding-contrast";

function serializeVars(vars: SurfaceVars): string {
  return Object.entries(vars)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");
}

export function applyContrast(level: "flat" | "soft" | "strong"): void {
  const existing = document.getElementById(CONTRAST_STYLE_ID);
  if (level === "flat") {
    existing?.remove();
    return;
  }
  const theme = CONTRAST_THEMES[level];
  const css = `:root:not(.dark) { ${serializeVars(theme.light)} }\n.dark { ${serializeVars(theme.dark)} }`;
  const style = existing ?? document.createElement("style");
  style.id = CONTRAST_STYLE_ID;
  style.textContent = css;
  if (!existing) document.head.appendChild(style);
}
