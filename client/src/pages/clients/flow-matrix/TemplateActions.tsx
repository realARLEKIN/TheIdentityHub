import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { LayoutTemplate, Download } from "lucide-react";
import { useCreateFlowMatrixTemplate, useFlowMatrixTemplates, useApplyFlowMatrixTemplate } from "@/hooks/useFlowMatrixTemplates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/SearchableSelect";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";

/**
 * Les deux sens de circulation entre une matrice et les modèles.
 *
 * « Définir comme modèle » capture un INSTANTANÉ de la matrice : le modèle créé est
 * indépendant, la matrice peut ensuite évoluer sans le modifier (et réciproquement). C'est
 * volontaire — un lien vivant ferait qu'éditer une matrice cliente changerait le référentiel
 * commun sans prévenir.
 *
 * « Appliquer un modèle » va dans l'autre sens et REMPLACE le contenu de la matrice, comme le
 * fait déjà l'import Excel. D'où l'avertissement explicite dès que la matrice n'est pas vide :
 * c'est la seule action de cet écran qui détruit du travail existant.
 *
 * Les deux tiennent dans UN SEUL menu de la barre de titre :
 * En boutons séparés elles portaient le nombre d'actions de cet en-tête à quatre : le titre
 * se retrouvait comprimé sur une colonne étroite et le dernier bouton débordait de l'écran.
 * Regroupées, l'en-tête retrouve les trois entrées qu'il avait — et les deux actions liées
 * aux modèles se lisent comme ce qu'elles sont, une paire.
 */
export function TemplateMenu({
  matrixId,
  classification,
  estVide,
}: {
  matrixId: string;
  classification: string;
  estVide: boolean;
}) {
  const { t } = useTranslation();
  const { data: templates } = useFlowMatrixTemplates();
  const [definir, setDefinir] = useState(false);
  const [appliquer, setAppliquer] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" />}>
          <LayoutTemplate /> {t("flowMatrixTemplates.menu")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setDefinir(true)}>
            <LayoutTemplate /> {t("flowMatrixTemplates.defineAsTemplate")}
          </DropdownMenuItem>
          {/* Sans modèle enregistré, « Appliquer » n'aurait rien à proposer. */}
          <DropdownMenuItem disabled={(templates?.length ?? 0) === 0} onClick={() => setAppliquer(true)}>
            <Download /> {t("flowMatrixTemplates.applyTemplate")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DefineAsTemplateDialog
        matrixId={matrixId}
        classification={classification}
        open={definir}
        onOpenChange={setDefinir}
      />
      <ApplyTemplateDialog matrixId={matrixId} estVide={estVide} open={appliquer} onOpenChange={setAppliquer} />
    </>
  );
}

function DefineAsTemplateDialog({
  matrixId,
  classification,
  open,
  onOpenChange,
}: {
  matrixId: string;
  classification: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const createTemplate = useCreateFlowMatrixTemplate();
  const [name, setNom] = useState("");
  const [description, setDescription] = useState("");

  // Amorce le nom sur la classification : c'est le point de départ le plus probable.
  useEffect(() => {
    if (open) {
      setNom(classification ?? "");
      setDescription("");
    }
  }, [open, classification]);

  const setOpen = onOpenChange;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await createTemplate.mutateAsync({
        name: name.trim(),
        description: description.trim() || null,
        fromMatrixId: matrixId,
      });
      toast.success(t("flowMatrixTemplates.createFromMatrixSuccess"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.saveFailed"));
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("flowMatrixTemplates.defineAsTemplate")}</DialogTitle>
            <DialogDescription>{t("flowMatrixTemplates.defineAsTemplateDescription")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="template-nom">{t("flowMatrixTemplates.nameLabel")}</Label>
              <Input id="template-nom" value={name} onChange={(e) => setNom(e.target.value)} autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-description">{t("flowMatrixTemplates.descriptionLabel")}</Label>
              <Textarea
                id="template-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!name.trim() || createTemplate.isPending}>
                {t("common.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ApplyTemplateDialog({
  matrixId,
  estVide,
  open,
  onOpenChange,
}: {
  matrixId: string;
  estVide: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const { data: templates } = useFlowMatrixTemplates();
  const applyTemplate = useApplyFlowMatrixTemplate(matrixId);
  const [templateId, setTemplateId] = useState("");
  const setOpen = onOpenChange;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!templateId) return;
    try {
      const result = await applyTemplate.mutateAsync(templateId);
      toast.success(
        t("flowMatrix.importSuccess", {
          zones: result.zones,
          systems: result.systems,
          connections: result.connections,
        })
      );
      setOpen(false);
      setTemplateId("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.applyFailed"));
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* Plus large que le défaut : un nom de modèle suivi de ses trois compteurs est long,
            et le tronquer dès l'ouverture rendrait le choix illisible. */}
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("flowMatrixTemplates.applyTemplate")}</DialogTitle>
            <DialogDescription>{t("flowMatrixTemplates.applyTemplateDescription")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={onSubmit}>
            <SearchableSelect aria-label={t("flowMatrixTemplates.pickTemplate")}
              className="w-full"
              value={templateId}
              onValueChange={setTemplateId}
              placeholder={t("flowMatrixTemplates.pickTemplate")}
              options={(templates ?? []).map((tpl) => ({
                value: tpl.id,
                label: `${tpl.name} (${t("flowMatrixTemplates.counts", {
                  zones: tpl.counts.zones,
                  systems: tpl.counts.systems,
                  connections: tpl.counts.connections,
                })})`,
              }))}
            />

            {!estVide && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {t("flowMatrixTemplates.applyWarning")}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant={estVide ? "default" : "destructive"}
                disabled={!templateId || applyTemplate.isPending}
              >
                {t("flowMatrixTemplates.applyConfirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
