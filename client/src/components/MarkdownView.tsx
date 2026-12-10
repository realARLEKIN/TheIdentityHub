import { useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { cn } from "@/lib/utils";

/**
 * Convertit du Markdown en HTML **assaini**.
 *
 * Point de sécurité central : une procédure n'est pas toujours écrite ici, elle peut arriver
 * par un package importé, qui n'est pas une source de confiance. Le Markdown autorise le HTML
 * brut — sans DOMPurify, un package forgé exécuterait du script. Tout contenu passe par cette
 * fonction, aussi bien à l'affichage (`MarkdownView`) qu'à l'impression (`printDocument`) :
 * c'est le seul endroit à protéger.
 */
export function renderMarkdown(content: string): string {
  // `marked.parse` est synchrone tant qu'aucune extension asynchrone n'est enregistrée.
  const brut = marked.parse(content, { async: false, gfm: true, breaks: false }) as string;
  return DOMPurify.sanitize(brut, {
    // Les liens externes s'ouvrent dans le navigateur du système : la cible est autorisée,
    // et `rel` est ajouté au rendu pour ne pas exposer `window.opener`.
    ADD_ATTR: ["target", "rel"],
  });
}

/**
 * Rendu Markdown d'une procédure à l'écran.
 *
 * La mise en forme est portée par des classes explicites (`.markdown-body`) plutôt que par un
 * plugin de typographie : le projet n'utilise pas `@tailwindcss/typography`.
 */
export function MarkdownView({ content, className }: { content: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(content), [content]);

  return (
    <div
      className={cn("markdown-body text-sm leading-relaxed", className)}
      // Sûr : `html` sort de DOMPurify dans `renderMarkdown`.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
