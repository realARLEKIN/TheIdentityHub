import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Copy, Download, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Sortie uniforme des outils Toolbox : copier dans le presse-papiers ou télécharger en fichier.
 * Aucune persistance : le contenu ne vit que dans cet état React, perdu à la fermeture de l'onglet
 * (comportement assumé, voir docs/archive/PLAN-toolbox.md §0.2).
 *
 * `previewInModal` (opt-in, défaut `false` — comportement inchangé pour le Formatter et le
 * convertisseur CSV) : au lieu d'un `<pre>` toujours affiché en ligne, un bouton « Aperçu » ouvre
 * le contenu dans une modale. Demandé pour Qualité de données, dont la page peut afficher de gros
 * volumes de lignes — copier/télécharger restent accessibles sans ouvrir la modale.
 */
export function OutputPanel({
  content,
  filename,
  mimeType,
  previewInModal = false,
}: {
  content: string;
  filename: string;
  mimeType: string;
  previewInModal?: boolean;
}) {
  const { t } = useTranslation();
  const [previewOpen, setPreviewOpen] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      toast.success(t("toolbox.output.copied"));
    } catch {
      toast.error(t("toolbox.output.copyFailed"));
    }
  }

  function download() {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{t("toolbox.output.title")}</span>
        <div className="flex gap-2">
          {previewInModal && (
            <Button type="button" variant="outline" size="sm" onClick={() => setPreviewOpen(true)} disabled={!content}>
              <Eye /> {t("toolbox.output.preview")}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={copy} disabled={!content}>
            <Copy /> {t("toolbox.output.copy")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={download} disabled={!content}>
            <Download /> {t("toolbox.output.download")}
          </Button>
        </div>
      </div>

      {!previewInModal && (
        <pre className="max-h-96 overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap break-all">
          {content || t("toolbox.output.empty")}
        </pre>
      )}

      {previewInModal && (
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="flex max-h-[85vh] w-full flex-col overflow-hidden sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{t("toolbox.output.title")}</DialogTitle>
            </DialogHeader>
            <pre className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap break-all">
              {content || t("toolbox.output.empty")}
            </pre>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
