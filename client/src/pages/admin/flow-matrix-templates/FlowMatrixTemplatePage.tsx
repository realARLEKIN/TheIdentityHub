import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Save } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import {
  useDuplicateFlowMatrixTemplate,
  useFlowMatrixTemplate,
  useUpdateFlowMatrixTemplate,
} from "@/hooks/useFlowMatrixTemplates";
import { PageHeader } from "@/components/PageHeader";
import { DuplicateButton } from "@/components/DuplicateButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { FlowMatrixDiagram } from "@/pages/clients/flow-matrix/FlowMatrixDiagram";
import { ApiError } from "@/lib/api";
import { CONTENU_TEMPLATE_VIDE, type TemplateContenu } from "@/lib/types";
import { TemplateContentEditor } from "./TemplateContentEditor";
import { contenuVersApercu } from "./apercu";

/**
 * Éditeur d'un modèle de matrice de flux.
 *
 * Le contenu est un DOCUMENT : il s'édite entièrement en mémoire puis s'enregistre d'un bloc,
 * contrairement à une vraie matrice dont chaque zone/système/connexion est une ligne appelée
 * séparément. C'est ce qui permet de renommer une zone et de voir aussitôt les systèmes qui la
 * citent suivre, sans état intermédiaire incohérent en base.
 *
 * Le diagramme est le MÊME composant que celui des matrices, monté en `readOnly` : dessiner
 * l'architecture qu'on est en train de composer vaut mieux que de l'imaginer à partir de trois
 * listes. Il ne peut rien modifier ici, les identifiants du modèle étant synthétiques.
 */
export function FlowMatrixTemplatePage() {
  const { t } = useTranslation();
  const { templateId } = useParams<{ templateId: string }>();
  const { data: template, isLoading } = useFlowMatrixTemplate(templateId);
  const updateTemplate = useUpdateFlowMatrixTemplate(templateId!);
  const duplicateTemplate = useDuplicateFlowMatrixTemplate();
  const navigate = useNavigate();

  const [nom, setNom] = useState("");
  const [description, setDescription] = useState("");
  const [contenu, setContenu] = useState<TemplateContenu>(CONTENU_TEMPLATE_VIDE);
  const [charge, setCharge] = useState(false);

  // Ouvrir la copie change seulement l'identifiant de la route : le composant n'est PAS remonté.
  // Sans ce réarmement, l'amorçage ci-dessous resterait « déjà fait » et l'écran continuerait
  // d'afficher le nom et le contenu de l'original sous l'adresse de la copie.
  useEffect(() => {
    setCharge(false);
  }, [templateId]);

  // Amorçage unique : une fois la saisie commencée, un rafraîchissement de la requête ne doit
  // pas écraser le travail en cours.
  useEffect(() => {
    if (!template || charge) return;
    setNom(template.nom);
    setDescription(template.description ?? "");
    setContenu(template.contenu);
    setCharge(true);
  }, [template, charge]);

  useSetBreadcrumb([
    { label: t("nav.administration") },
    { label: t("flowMatrixTemplates.title"), href: "/admin/flow-matrix-templates" },
    { label: template?.nom ?? "…" },
  ]);

  const apercu = useMemo(() => contenuVersApercu(contenu), [contenu]);

  // Écart avec la version enregistrée : c'est elle que le serveur duplique.
  const dirty =
    charge &&
    !!template &&
    (nom !== template.nom ||
      description !== (template.description ?? "") ||
      JSON.stringify(contenu) !== JSON.stringify(template.contenu));

  async function onSave() {
    try {
      await updateTemplate.mutateAsync({ nom: nom.trim(), description: description.trim() || null, contenu });
      toast.success(t("flowMatrixTemplates.saveSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.saveFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateTemplate.mutateAsync({ id: templateId!, suffixe: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.nom }));
      navigate(`/admin/flow-matrix-templates/${copie.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  if (isLoading || !template) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={template.nom}
        description={t("flowMatrixTemplates.editDescription")}
        actions={
          <div className="flex items-center gap-1">
            <DuplicateButton size="icon" dirty={dirty} onDuplicate={onDuplicate} />
            <Button type="button" onClick={onSave} disabled={!nom.trim() || updateTemplate.isPending}>
              <Save /> {t("common.save")}
            </Button>
          </div>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="nom">{t("flowMatrixTemplates.nameLabel")}</Label>
            <Input id="nom" value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">{t("flowMatrixTemplates.descriptionLabel")}</Label>
            <Textarea
              id="description"
              className="min-h-9"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex min-h-0 flex-1 flex-col gap-4 xl:flex-row">
        <FlowMatrixDiagram
          matrixId=""
          readOnly
          zones={apercu.zones}
          systemes={apercu.systemes}
          connexions={apercu.connexions}
        />
        <div className="flex flex-col gap-3 overflow-y-auto pr-1 xl:h-full xl:w-[380px] xl:shrink-0">
          <TemplateContentEditor contenu={contenu} onChange={setContenu} />
        </div>
      </div>
    </div>
  );
}
