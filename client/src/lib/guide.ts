/**
 * Lecture du guide d'aide Markdown (`client/src/content/guide/<langue>.md`).
 *
 * Le guide est la SOURCE UNIQUE de trois usages : la page « Guide d'aide », les cartes de
 * l'accueil et les étapes de la visite guidée. Chaque section `##` porte, juste sous son
 * titre, une ligne de métadonnées :
 *
 *   ## Clients et environnements
 *   <!-- guide: id=clients; route=/clients; tour=nav-clients -->
 *   Une phrase de résumé (carte d'accueil, étape de visite).
 *
 *   Le détail…
 *
 * Un commentaire HTML plutôt qu'un front-matter : il reste invisible si le fichier est lu
 * ailleurs, et ne demande aucune dépendance d'analyse.
 */

export type GuideSection = {
  /** Ancre stable (`/guide#clients`), clé de rapprochement avec les cartes de l'accueil. */
  id: string;
  title: string;
  /** Menu ouvert par « Ouvrir le menu ». */
  route?: string;
  /** Valeur `data-tour` de l'élément mis en avant ; absente = pas une étape de visite. */
  tourTarget?: string;
  /** Première phrase de la section, en texte brut. */
  summary: string;
  /** Corps Markdown, sans la ligne de métadonnées. */
  body: string;
};

export type Guide = { intro: string; sections: GuideSection[] };

const RE_META = /^<!--\s*guide:\s*(.*?)\s*-->$/;

/** Markdown en ligne → texte brut, pour un résumé affiché hors rendu Markdown. */
export function texteBrut(markdown: string): string {
  return markdown
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function slug(titre: string): string {
  return titre
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function section(titre: string, lignes: string[]): GuideSection {
  const meta: Record<string, string> = {};
  const corps: string[] = [];
  for (const ligne of lignes) {
    const m = RE_META.exec(ligne.trim());
    if (!m) {
      corps.push(ligne);
      continue;
    }
    for (const paire of m[1].split(";")) {
      const [cle, ...valeur] = paire.split("=");
      if (cle?.trim()) meta[cle.trim()] = valeur.join("=").trim();
    }
  }
  const body = corps.join("\n").trim();
  return {
    id: meta.id || slug(titre),
    title: titre,
    route: meta.route || undefined,
    tourTarget: meta.tour || undefined,
    summary: texteBrut(body.split(/\n\s*\n/)[0] ?? ""),
    body,
  };
}

export function parseGuide(markdown: string): Guide {
  const intro: string[] = [];
  const sections: GuideSection[] = [];
  let courante: { titre: string; lignes: string[] } | null = null;

  for (const ligne of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (ligne.startsWith("## ")) {
      if (courante) sections.push(section(courante.titre, courante.lignes));
      courante = { titre: ligne.slice(3).trim(), lignes: [] };
    } else if (courante) {
      courante.lignes.push(ligne);
    } else if (!ligne.startsWith("# ")) {
      // Le titre de niveau 1 n'est pas repris : l'en-tête de page porte déjà le titre.
      intro.push(ligne);
    }
  }
  if (courante) sections.push(section(courante.titre, courante.lignes));

  return { intro: intro.join("\n").trim(), sections };
}
