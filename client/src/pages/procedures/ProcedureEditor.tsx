import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Eye, Pencil, Printer, Columns2 } from "lucide-react";
import {
  useCreateProcedure,
  useDeleteProcedure,
  useDuplicateProcedure,
  useUpdateProcedure,
} from "@/hooks/useProcedures";
import { MarkdownView } from "@/components/MarkdownView";
import { TagInput } from "@/components/TagInput";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import { printProcedure } from "@/lib/printDocument";
import { cn } from "@/lib/utils";
import type { Procedure, Solution } from "@/lib/types";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

type Mode = "edit" | "split" | "preview";

type Draft = { solutionId: string; nom: string; contenu: string; tags: string[] };

function initialDraft(procedure: Procedure | null, solutionParDefaut: string): Draft {
  if (!procedure) return { solutionId: solutionParDefaut, nom: "", contenu: "", tags: [] };
  return {
    solutionId: procedure.solutionId,
    nom: procedure.nom,
    contenu: procedure.contenu,
    tags: [...procedure.tags],
  };
}

export function ProcedureEditor({
  procedure,
  solutions,
  tagsConnus,
  solutionParDefaut,
  onSaved,
  onDeleted,
}: {
  procedure: Procedure | null;
  solutions: Solution[];
  tagsConnus: string[];
  solutionParDefaut: string;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isEdit = !!procedure;

  const [draft, setDraft] = useState<Draft>(() => initialDraft(procedure, solutionParDefaut));
  const snapshot = useRef(JSON.stringify(initialDraft(procedure, solutionParDefaut)));
  const [mode, setMode] = useState<Mode>(procedure ? "split" : "edit");

  const creer = useCreateProcedure();
  const modifier = useUpdateProcedure();
  const supprimer = useDeleteProcedure();
  const dupliquer = useDuplicateProcedure();

  const dirty = JSON.stringify(draft) !== snapshot.current;
  const enCours = creer.isPending || modifier.isPending;

  async function onSave() {
    const payload = {
      solutionId: draft.solutionId,
      nom: draft.nom.trim(),
      contenu: draft.contenu,
      tags: draft.tags,
    };
    try {
      if (isEdit) {
        const maj = await modifier.mutateAsync({ id: procedure!.id, data: payload });
        snapshot.current = JSON.stringify(draft);
        toast.success(t("procedures.saveSuccess"));
        onSaved(maj.id);
      } else {
        const cree = await creer.mutateAsync(payload);
        toast.success(t("procedures.createSuccess"));
        onSaved(cree.id);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("procedures.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await supprimer.mutateAsync(procedure!.id);
      toast.success(t("procedures.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("procedures.deleteFailed"));
    }
  }

  /** La copie s'ouvre aussitôt : on duplique une procédure pour en rédiger une variante. */
  async function onDuplicate() {
    try {
      const copie = await dupliquer.mutateAsync({ id: procedure!.id, suffixe: t("common.copySuffix") });
      toast.success(t("procedures.duplicateSuccess", { name: copie.nom }));
      onSaved(copie.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.duplicateFailed"));
    }
  }

  const MODES: { valeur: Mode; libelle: string; Icone: typeof Eye }[] = [
    { valeur: "edit", libelle: t("procedures.modeEdit"), Icone: Pencil },
    { valeur: "split", libelle: t("procedures.modeSplit"), Icone: Columns2 },
    { valeur: "preview", libelle: t("procedures.modePreview"), Icone: Eye },
  ];

  return (
    // `@container` : la largeur utile vient du panneau, pas de la fenêtre — les seuils
    // ci-dessous se mesurent donc sur ce bloc. Sans cet ancêtre, les `@…:` sont inertes.
    <div className="@container flex h-full min-h-0 flex-col gap-3">
      <UnsavedChangesGuard dirty={dirty} />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          value={draft.nom}
          placeholder={t("procedures.namePlaceholder")}
          onChange={(e) => setDraft({ ...draft, nom: e.target.value })}
        />
        {dirty && <span className="text-xs text-warning">{t("apiCatalog.unsavedChanges")}</span>}
        <SaveButton saved={modifier.isSuccess} type="button" size="sm" disabled={enCours || !draft.nom.trim()} onClick={onSave}>
          {isEdit ? t("common.save") : t("common.create")}
        </SaveButton>
        {isEdit && (
          <>
            {/* L'impression part du TEXTE (pas du DOM affiché) : elle fonctionne donc depuis
                n'importe quel mode d'édition, et produit un document multi-pages complet. */}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                printProcedure({
                  titre: draft.nom.trim() || t("procedures.untitled"),
                  solution: solutions.find((s) => s.id === draft.solutionId)?.nom,
                  tags: draft.tags,
                  contenu: draft.contenu,
                  labels: { genereLe: t("procedures.generatedOn"), langue: i18n.language },
                })
              }
            >
              <Printer /> {t("procedures.print")}
            </Button>
            <DuplicateButton size="icon" dirty={dirty} onDuplicate={onDuplicate} />
            <ConfirmDeleteButton
              onConfirm={onDelete}
              title={t("procedures.deleteTitle", { name: procedure!.nom })}
              description={t("procedures.deleteDescription")}
            />
          </>
        )}
      </div>

      <div className="grid gap-3 @md:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">{t("procedures.solution")}</Label>
          <SearchableSelect aria-label={t("procedures.solution")}
            className="w-full"
            value={draft.solutionId}
            onValueChange={(id) => setDraft({ ...draft, solutionId: id })}
            placeholder={t("procedures.pickSolution")}
            options={solutions.map((s) => ({ value: s.id, label: s.nom }))}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("procedures.tags")}</Label>
          <TagInput
            tags={draft.tags}
            onChange={(tags) => setDraft({ ...draft, tags })}
            suggestions={tagsConnus}
          />
        </div>
      </div>

      <div className="flex items-center gap-1">
        {MODES.map(({ valeur, libelle, Icone }) => (
          <Button
            key={valeur}
            type="button"
            size="sm"
            variant={mode === valeur ? "secondary" : "ghost"}
            onClick={() => setMode(valeur)}
          >
            <Icone /> {libelle}
          </Button>
        ))}
      </div>

      {/* En dessous de ~576 px, deux colonnes seraient illisibles : le mode « côte à côte »
          retombe alors sur un empilement plutôt que de comprimer les deux volets. */}
      <div className={cn("grid min-h-0 flex-1 gap-3", mode === "split" && "@xl:grid-cols-2")}>
        {mode !== "preview" && (
          <Textarea
            className="min-h-72 flex-1 resize-none font-mono text-xs"
            value={draft.contenu}
            placeholder={t("procedures.contentPlaceholder")}
            onChange={(e) => setDraft({ ...draft, contenu: e.target.value })}
          />
        )}
        {mode !== "edit" && (
          <div className="min-h-0 overflow-y-auto rounded-md border p-4">
            <h1 className="mb-1 text-lg font-semibold">{draft.nom || t("procedures.untitled")}</h1>
            <p className="mb-4 text-xs text-muted-foreground">
              {solutions.find((s) => s.id === draft.solutionId)?.nom}
              {draft.tags.length > 0 && ` · ${draft.tags.join(", ")}`}
            </p>
            {draft.contenu.trim() ? (
              <MarkdownView contenu={draft.contenu} />
            ) : (
              <p className="text-sm text-muted-foreground">{t("procedures.emptyPreview")}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
