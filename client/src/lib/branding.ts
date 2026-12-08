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

/* ─── Couleur primaire employée comme TEXTE ───
 * La couleur de marque est choisie librement : posée en texte (liens, `text-primary`), elle peut
 * manquer de contraste — un bleu #2563eb fait 3.4:1 sur une carte sombre. On en dérive une
 * variante par thème, assombrie (clair) ou éclaircie (sombre) jusqu'à 4.5:1 sur la surface la
 * plus défavorable, sans toucher aux aplats (`bg-primary`), qui gardent la couleur exacte. */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => lin(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
/** Mélange vers le noir (towards=0) ou le blanc (255) jusqu'au contraste visé contre `against` (luminance). */
export function readableOn(hex: string, against: number[], towards: 0 | 255, target = 4.6): string {
  const clean = hex.replace("#", "");
  const base = [0, 2, 4].map((i) => parseInt(clean.substring(i, i + 2), 16));
  const bgs = against;
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const rgb = base.map((v) => v + (towards - v) * t);
    const l = luminance(rgb);
    if (bgs.every((bg) => ratio(l, bg) >= target)) return toHex(rgb);
  }
  return towards === 0 ? "#000000" : "#ffffff";
}
// Luminances des surfaces par thème (oklch L³ pour ces gris neutres) : blanc, puis la plus foncée
// des surfaces claires (accent du thème contrasté, L 0.91) ; en sombre, du fond le plus noir
// (L 0.11) à l'accent le plus clair (L 0.305).
const LIGHT_SURFACES = [1, 0.91 ** 3];
const DARK_SURFACES = [0.11 ** 3, 0.305 ** 3];
const PRIMARY_TEXT_STYLE_ID = "branding-primary-text";

export function applyPrimaryColor(hex: string): void {
  const root = document.documentElement.style;
  const foreground = contrastingForeground(hex);

  const light = readableOn(hex, LIGHT_SURFACES, 0);
  const dark = readableOn(hex, DARK_SURFACES, 255);
  // Feuille injectée (spécificité 0,2,0) : l'emporte sur l'utilitaire `text-primary`, variantes comprises.
  let style = document.getElementById(PRIMARY_TEXT_STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = PRIMARY_TEXT_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = [
    `:root:not(.dark) .text-primary, :root:not(.dark) .hover\\:text-primary:hover, :root:not(.dark) .focus-visible\\:text-primary:focus-visible { color: ${light}; }`,
    `.dark .text-primary, .dark .hover\\:text-primary:hover, .dark .focus-visible\\:text-primary:focus-visible { color: ${dark}; }`,
  ].join("\n");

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
      "--background": "oklch(0.985 0.006 265)",
      "--card": "oklch(1 0 0)",
      "--popover": "oklch(1 0 0)",
      "--muted": "oklch(0.955 0.006 265)",
      "--secondary": "oklch(0.955 0.006 265)",
      "--accent": "oklch(0.945 0.006 265)",
      "--border": "oklch(0.9 0.006 265)",
      "--input": "oklch(0.9 0.006 265)",
      "--sidebar": "oklch(0.965 0.006 265)",
      "--sidebar-border": "oklch(0.9 0.006 265)",
      "--sidebar-accent": "oklch(0.94 0.006 265)",
    },
    dark: {
      "--background": "oklch(0.13 0.02 265)",
      "--card": "oklch(0.215 0.02 265)",
      "--popover": "oklch(0.215 0.02 265)",
      "--muted": "oklch(0.265 0.02 265)",
      "--secondary": "oklch(0.265 0.02 265)",
      "--accent": "oklch(0.285 0.02 265)",
      "--border": "oklch(1 0 0 / 14%)",
      "--input": "oklch(1 0 0 / 18%)",
      "--sidebar": "oklch(0.19 0.02 265)",
      "--sidebar-border": "oklch(1 0 0 / 14%)",
      "--sidebar-accent": "oklch(0.265 0.02 265)",
    },
  },
  strong: {
    light: {
      "--background": "oklch(0.96 0.006 265)",
      "--card": "oklch(1 0 0)",
      "--popover": "oklch(1 0 0)",
      "--muted": "oklch(0.93 0.006 265)",
      "--secondary": "oklch(0.93 0.006 265)",
      "--accent": "oklch(0.91 0.006 265)",
      "--border": "oklch(0.86 0.006 265)",
      "--input": "oklch(0.86 0.006 265)",
      "--sidebar": "oklch(0.945 0.006 265)",
      "--sidebar-border": "oklch(0.86 0.006 265)",
      "--sidebar-accent": "oklch(0.915 0.006 265)",
    },
    dark: {
      "--background": "oklch(0.11 0.02 265)",
      "--card": "oklch(0.225 0.02 265)",
      "--popover": "oklch(0.225 0.02 265)",
      "--muted": "oklch(0.28 0.02 265)",
      "--secondary": "oklch(0.28 0.02 265)",
      "--accent": "oklch(0.305 0.02 265)",
      "--border": "oklch(1 0 0 / 20%)",
      "--input": "oklch(1 0 0 / 24%)",
      "--sidebar": "oklch(0.2 0.02 265)",
      "--sidebar-border": "oklch(1 0 0 / 20%)",
      "--sidebar-accent": "oklch(0.28 0.02 265)",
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
