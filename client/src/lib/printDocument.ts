import { renderMarkdown } from "@/components/MarkdownView";

/**
 * Impression d'une procédure en PDF, via un **document dédié dans un iframe caché**.
 *
 * Pourquoi cette approche plutôt que masquer le reste de l'application avec `@media print` :
 * l'ancienne méthode sortait la zone à imprimer du flux avec `position: absolute`, et Chromium
 * **tronque à la première page** tout contenu absolument positionné — d'où l'impression
 * incomplète. Ici, on écrit un document HTML autonome dans un iframe : il s'écoule
 * naturellement sur plusieurs pages, sans positionnement absolu et sans subir la chaîne
 * `h-svh`/`overflow-hidden` du shell.
 *
 * Bénéfices : impression depuis n'importe quel mode d'édition (on part du texte, pas du DOM
 * affiché) ; style d'impression neutre, indépendant du thème de l'app ; comportement
 * identique en navigateur (dev) et dans l'exe Electron. Aucune dépendance ni pont IPC.
 *
 * Sécurité : le corps vient de `renderMarkdown` (assaini par DOMPurify) ; les métadonnées
 * (titre, solution, tags) sont échappées avant insertion — un package importé ne peut donc
 * pas injecter de HTML par ce chemin non plus.
 */

export type ProcedureAImprimer = {
  title: string;
  solution?: string;
  tags: string[];
  content: string;
  /** Libellés i18n pour le pied de page (fournis par l'appelant, qui a accès à `t`). */
  labels: { genereLe: string; language: string };
};

function echapper(texte: string): string {
  return texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Feuille de style du document imprimé.
 *
 * L'iframe est un document séparé : il n'hérite pas des feuilles de l'application, il faut donc
 * inliner ce dont il a besoin. Volontairement neutre (noir sur blanc, polices système) —
 * l'impression ne doit pas dépendre du thème courant. Reprend la typographie `.markdown-body`.
 */
const STYLE_IMPRESSION = `
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: #000;
    background: #fff;
  }

  .entete { margin-bottom: 1.2em; padding-bottom: 0.8em; border-bottom: 1px solid #ccc; }
  .entete .titre { margin: 0; font-size: 1.6em; font-weight: 600; }
  .entete .meta { margin: 0.3em 0 0; font-size: 0.85em; color: #555; }

  .corps > *:first-child { margin-top: 0; }
  .corps h1, .corps h2, .corps h3, .corps h4 { font-weight: 600; line-height: 1.3; margin: 1.4em 0 0.5em; break-after: avoid; }
  .corps h1 { font-size: 1.5em; }
  .corps h2 { font-size: 1.25em; }
  .corps h3 { font-size: 1.1em; }
  .corps h4 { font-size: 1em; }
  .corps p { margin: 0.7em 0; }
  .corps ul, .corps ol { margin: 0.7em 0; padding-left: 1.6em; }
  .corps ul { list-style: disc; }
  .corps ol { list-style: decimal; }
  .corps li { margin: 0.25em 0; }
  .corps a { color: #1a4ed8; text-decoration: underline; }
  .corps code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 0.9em; background: #f2f2f2; border-radius: 3px; padding: 0.1em 0.3em; }
  .corps pre { background: #f5f5f5; border-radius: 6px; padding: 0.7em 0.9em; margin: 0.7em 0; overflow-x: auto; break-inside: avoid; }
  .corps pre code { background: none; padding: 0; }
  .corps blockquote { margin: 0.7em 0; padding-left: 0.9em; border-left: 3px solid #ccc; color: #444; break-inside: avoid; }
  .corps table { width: 100%; border-collapse: collapse; margin: 0.7em 0; font-size: 0.95em; break-inside: avoid; }
  .corps th, .corps td { border: 1px solid #bbb; padding: 0.35em 0.55em; text-align: left; }
  .corps th { background: #f2f2f2; font-weight: 600; }
  .corps hr { border: 0; border-top: 1px solid #ccc; margin: 1.4em 0; }
  .corps img { max-width: 100%; height: auto; break-inside: avoid; }

  /* L'URL des liens n'est pas cliquable sur papier : on l'imprime en clair. */
  .corps a[href]:not([href^="#"])::after { content: " (" attr(href) ")"; font-size: 0.85em; color: #555; }
`;

/**
 * Construit le document, l'écrit dans un iframe caché, puis déclenche l'impression.
 * L'iframe est retiré à la fin (`afterprint`, qui se déclenche aussi à l'annulation), avec un
 * filet de sécurité pour ne jamais laisser d'iframe orphelin.
 */
export function printProcedure({ title, solution, tags, content, labels }: ProcedureAImprimer): void {
  const ligneMeta = [solution, tags.length > 0 ? tags.join(", ") : null]
    .filter((x): x is string => !!x)
    .map(echapper)
    .join(" · ");
  const dateJour = new Date().toLocaleDateString(labels.language, { year: "numeric", month: "long", day: "numeric" });

  const document_ = `<!doctype html>
<html lang="${echapper(labels.language)}">
  <head>
    <meta charset="utf-8" />
    <title>${echapper(title)}</title>
    <style>${STYLE_IMPRESSION}</style>
  </head>
  <body>
    <header class="entete">
      <h1 class="titre">${echapper(title)}</h1>
      ${ligneMeta ? `<p class="meta">${ligneMeta}</p>` : ""}
      <p class="meta">${echapper(labels.genereLe)} ${echapper(dateJour)}</p>
    </header>
    <main class="corps markdown-body">${renderMarkdown(content)}</main>
  </body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  // Hors écran, mais à la VRAIE largeur A4 : un iframe de largeur nulle forcerait le texte à
  // se replier verticalement et fausserait la mise en page. `display:none` est à proscrire —
  // certains navigateurs n'impriment pas un iframe masqué. Position très à gauche = jamais visible.
  iframe.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;";
  document.body.appendChild(iframe);

  const fenetre = iframe.contentWindow;
  if (!fenetre) {
    iframe.remove();
    return;
  }

  let retire = false;
  const retirer = () => {
    if (retire) return;
    retire = true;
    iframe.remove();
  };

  fenetre.addEventListener("afterprint", retirer, { once: true });
  // Filet : si `afterprint` ne se déclenchait pas, on ne laisse pas fuir l'iframe.
  setTimeout(retirer, 60_000);

  const idoc = fenetre.document;
  idoc.open();
  idoc.write(document_);
  idoc.close();

  const imprimer = () => {
    // `focus()` d'abord : sinon certains navigateurs impriment la fenêtre parente.
    fenetre.focus();
    fenetre.print();
  };

  // Attendre que le document de l'iframe soit rendu avant d'ouvrir la boîte d'impression.
  if (idoc.readyState === "complete") {
    requestAnimationFrame(imprimer);
  } else {
    fenetre.addEventListener("load", () => requestAnimationFrame(imprimer), { once: true });
  }
}
