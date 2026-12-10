import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/TagInput";
import { useCreateKnowledge, useKnowledge, useUpdateKnowledge } from "@/hooks/useAssistant";
import { ApiError } from "@/lib/api";
import type { AssistantKnowledge } from "@/lib/assistant";

/**
 * Création / édition d'une fiche de la base de connaissances. Ouverte depuis l'écran Assistant,
 * ou depuis une réponse du chat (« Retenir ») avec le contenu prérempli.
 */
export function KnowledgeDialog({
  open,
  onOpenChange,
  fiche,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fiche?: AssistantKnowledge | null;
  initial?: { title?: string; content?: string };
}) {
  const { t } = useTranslation();
  const create = useCreateKnowledge();
  const update = useUpdateKnowledge();
  const { data: fiches } = useKnowledge();
  const [title, setTitre] = useState("");
  const [content, setContenu] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [active, setActif] = useState(true);

  useEffect(() => {
    if (!open) return;
    setTitre(fiche?.title ?? initial?.title ?? "");
    setContenu(fiche?.content ?? initial?.content ?? "");
    setTags(fiche?.tags ?? []);
    setActif(fiche?.active ?? true);
  }, [open, fiche, initial?.title, initial?.content]);

  const suggestions = [...new Set((fiches ?? []).flatMap((f) => f.tags))];
  const enCours = create.isPending || update.isPending;

  async function enregistrer() {
    try {
      const data = { title: title.trim(), content: content.trim(), tags, active };
      if (fiche) await update.mutateAsync({ id: fiche.id, data });
      else await create.mutateAsync(data);
      toast.success(t("assistant.knowledge.saved"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("assistant.knowledge.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Hauteur bornée : une réponse longue fait défiler le champ, jamais sortir les boutons de l'écran. */}
      <DialogContent className="flex max-h-[90svh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{fiche ? t("assistant.knowledge.editTitle") : t("assistant.knowledge.newTitle")}</DialogTitle>
          <DialogDescription>{t("assistant.knowledge.dialogHint")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <Label htmlFor="kn-titre">{t("assistant.knowledge.fieldTitle")}</Label>
            <Input id="kn-titre" value={title} onChange={(e) => setTitre(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kn-contenu">{t("assistant.knowledge.fieldContent")}</Label>
            <Textarea
              id="kn-contenu"
              value={content}
              onChange={(e) => setContenu(e.target.value)}
              rows={12}
              className="max-h-[45svh] min-h-40 overflow-y-auto font-mono text-xs [field-sizing:fixed]"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("assistant.knowledge.fieldTags")}</Label>
            <TagInput tags={tags} onChange={setTags} suggestions={suggestions} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={active} onCheckedChange={setActif} />
            {t("assistant.knowledge.fieldActive")}
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={enregistrer} disabled={enCours || !title.trim() || !content.trim()}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
