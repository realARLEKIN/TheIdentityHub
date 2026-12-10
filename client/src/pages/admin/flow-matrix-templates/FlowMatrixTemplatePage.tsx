import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Download, Save, Upload } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import {
  useDuplicateFlowMatrixTemplate,
  useFlowMatrixTemplate,
  useImportFlowMatrixTemplate,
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
import { ApiError, exportFlowMatrixTemplate } from "@/lib/api";
import { CONTENU_TEMPLATE_VIDE, type TemplateContenu } from "@/lib/types";
import { TemplateContentEditor } from "./TemplateContentEditor";
import {
  EditTemplateConnexionDialog,
  EditTemplateSystemeDialog,
  NewTemplateConnexionDialog,
} from "./TemplateEditDialogs";
import { contenuVersApercu, indexDeConnexionApercu, nomDuSystemeApercu } from "./apercu";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

/**
 * Éditeur d'un modèle de matrice de flux.
 *
 * Le contenu est un DOCUMENT : il s'édite entièrement en mémoire puis s'enregistre d'un bloc,
 * contrairement à une vraie matrice dont chaque zone/système/connexion est une ligne appelée
 * séparément. C'est ce qui permet de renommer une zone et de voir aussitôt les systèmes qui la
 * citent suivre, sans état intermédiaire incohérent en base.
 *
 * Le diagramme est le MÊME composant que celui des matrices, et depuis la mise à parité il offre
 * LES MÊMES GESTES : tracer un lien d'un système à un autre, cliquer un système ou une connexion
 * pour la corriger. Les identifiants du modèle restent synthétiques — d'où les `interactions`,
 * qui les retraduisent en noms et en rangs avant d'ouvrir les boîtes de cet écran.
 */
export function FlowMatrixTemplatePage() {
  const { t } = useTranslation();
  const { templateId } = useParams<{ templateId: string }>();
  const { data: template, isLoading } = useFlowMatrixTemplate(templateId);
  const updateTemplate = useUpdateFlowMatrixTemplate(templateId!);
  const duplicateTemplate = useDuplicateFlowMatrixTemplate();
  const importTemplate = useImportFlowMatrixTemplate(templateId!);
  const navigate = useNavigate();
  const fichierRef = useRef<HTMLInputElement>(null);
  const [exportEnCours, setExportEnCours] = useState(false);

  const [name, setNom] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContenu] = useState<TemplateContenu>(CONTENU_TEMPLATE_VIDE);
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
    setNom(template.name);
    setDescription(template.description ?? "");
    setContenu(template.content);
    setCharge(true);
  }, [template, charge]);

  useSetBreadcrumb([
    { label: t("nav.configuration") },
    { label: t("flowMatrixTemplates.title"), href: "/admin/flow-matrix-templates" },
    { label: template?.name ?? "…" },
  ]);

  const apercu = useMemo(() => contenuVersApercu(content), [content]);

  // Ce que le SCHÉMA a ouvert. Distinct de l'état des listes latérales : les deux chemins mènent
  // aux mêmes boîtes, mais une seule est ouverte à la fois, donc les faire cohabiter ne coûte rien.
  const [systemeDuSchema, setSystemeDuSchema] = useState<string | null>(null);
  const [connexionDuSchema, setConnexionDuSchema] = useState<number | null>(null);
  const [paireEnCours, setPaireEnCours] = useState<{ source: string; destination: string } | null>(null);

  const interactions = useMemo(
    () => ({
      onConnecter: (sourceId: string, destinationId: string) => {
        const source = nomDuSystemeApercu(sourceId);
        const destination = nomDuSystemeApercu(destinationId);
        if (source && destination) setPaireEnCours({ source, destination });
      },
      onModifierSysteme: (id: string) => setSystemeDuSchema(nomDuSystemeApercu(id)),
      onModifierConnexion: (id: string) => setConnexionDuSchema(indexDeConnexionApercu(id)),
    }),
    []
  );

  // Écart avec la version enregistrée : c'est elle que le serveur duplique.
  const dirty =
    charge &&
    !!template &&
    (name !== template.name ||
      description !== (template.description ?? "") ||
      JSON.stringify(content) !== JSON.stringify(template.content));

  async function onSave() {
    try {
      await updateTemplate.mutateAsync({ name: name.trim(), description: description.trim() || null, content });
      toast.success(t("flowMatrixTemplates.saveSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrixTemplates.saveFailed"));
    }
  }

  async function onExport() {
    setExportEnCours(true);
    try {
      const blob = await exportFlowMatrixTemplate(templateId!);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `flow-matrix-template-${template?.name ?? templateId}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.exportFailed"));
    } finally {
      setExportEnCours(false);
    }
  }

  async function onFichierChoisi(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const maj = await importTemplate.mutateAsync(file);
      // Le contenu importé fait foi : on réarme l'amorçage pour que l'écran reparte de ce qui
      // vient d'être enregistré, au lieu de garder la version en cours d'édition.
      setContenu(maj.content);
      toast.success(
        t("flowMatrix.importSuccess", {
          zones: maj.counts.zones,
          systems: maj.counts.systems,
          connections: maj.counts.connections,
        })
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("flowMatrix.importFailed"));
    } finally {
      if (fichierRef.current) fichierRef.current.value = "";
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateTemplate.mutateAsync({ id: templateId!, suffix: t("common.copySuffix") });
      toast.success(t("common.duplicateSuccess", { name: copie.name }));
      navigate(`/admin/flow-matrix-templates/${copie.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  if (isLoading || !template) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesGuard dirty={dirty} />
      <PageHeader
        title={template.name}
        description={t("flowMatrixTemplates.editDescription")}
        actions={
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" onClick={onExport} disabled={exportEnCours}>
              <Download /> {t("flowMatrix.exportButton")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => fichierRef.current?.click()}
              disabled={importTemplate.isPending}
            >
              <Upload /> {t("flowMatrix.importButton")}
            </Button>
            <input ref={fichierRef} type="file" accept=".xlsx" className="hidden" onChange={onFichierChoisi} />
            <DuplicateButton size="icon" dirty={dirty} onDuplicate={onDuplicate} />
            <SaveButton saved={updateTemplate.isSuccess} type="button" onClick={onSave} disabled={!name.trim() || updateTemplate.isPending}>
              <Save /> {t("common.save")}
            </SaveButton>
          </div>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="name">{t("flowMatrixTemplates.nameLabel")}</Label>
            <Input id="name" value={name} onChange={(e) => setNom(e.target.value)} />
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
          interactions={interactions}
          zones={apercu.zones}
          systems={apercu.systems}
          connections={apercu.connections}
        />
        <div className="flex flex-col gap-3 overflow-y-auto pr-1 xl:h-full xl:min-h-0 xl:w-[380px] xl:shrink-0 xl:overflow-hidden">
          <TemplateContentEditor content={content} onChange={setContenu} />
        </div>
      </div>

      {/* Boîtes ouvertes DEPUIS le schéma. Ce sont les mêmes composants que ceux des listes. */}
      <NewTemplateConnexionDialog
        content={content}
        paire={paireEnCours}
        onClose={() => setPaireEnCours(null)}
        onChange={setContenu}
      />
      <EditTemplateSystemeDialog
        content={content}
        system={content.systems.find((s) => s.name === systemeDuSchema) ?? null}
        open={systemeDuSchema !== null}
        onOpenChange={(v) => !v && setSystemeDuSchema(null)}
        onChange={setContenu}
      />
      <EditTemplateConnexionDialog
        content={content}
        index={connexionDuSchema}
        open={connexionDuSchema !== null}
        onOpenChange={(v) => !v && setConnexionDuSchema(null)}
        onChange={setContenu}
      />
    </div>
  );
}
