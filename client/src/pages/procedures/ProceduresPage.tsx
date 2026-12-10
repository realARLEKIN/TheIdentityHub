import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FileText, Plus, Search } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useProcedureTags, useProcedures } from "@/hooks/useProcedures";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ProcedureEditor } from "./ProcedureEditor";

const TOUTES = "__toutes__";

/**
 * Bibliothèque de procédures opératoires : liste à gauche, éditeur à droite.
 *
 * Vue **globale** et non rattachée à l'écran d'une solution : on cherche d'abord une
 * procédure (par tag, par nom), la solution n'est qu'un des axes de filtrage.
 */
export function ProceduresPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.procedures") }]);

  const { data: solutions } = useSolutions();
  const { data: tags } = useProcedureTags();
  const [searchParams] = useSearchParams();

  const [solutionId, setSolutionId] = useState(TOUTES);
  const [tag, setTag] = useState(TOUTES);
  const [recherche, setRecherche] = useState("");
  const [selection, setSelection] = useState<string | null>(searchParams.get("procedure"));
  const [creation, setCreation] = useState(false);

  // Lien profond depuis la recherche globale (`/procedures?procedure=<id>`) : on retire les
  // filtres solution/tag pour garantir que la procédure ciblée figure bien dans la liste chargée,
  // quel que soit le filtre actif au moment où l'utilisateur arrive sur l'écran.
  useEffect(() => {
    const procedureId = searchParams.get("procedure");
    if (procedureId) {
      setSolutionId(TOUTES);
      setTag(TOUTES);
      setSelection(procedureId);
      setCreation(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const { data: procedures, isLoading } = useProcedures({
    solutionId: solutionId === TOUTES ? undefined : solutionId,
    tag: tag === TOUTES ? undefined : tag,
  });

  // La recherche plein texte est locale : le corpus tient en mémoire et le filtrage est
  // instantané, comme la recherche globale de l'en-tête.
  const visibles = useMemo(() => {
    const q = recherche.trim().toLocaleLowerCase();
    if (!q) return procedures ?? [];
    return (procedures ?? []).filter(
      (p) =>
        p.name.toLocaleLowerCase().includes(q) ||
        p.content.toLocaleLowerCase().includes(q) ||
        p.tags.some((tg) => tg.toLocaleLowerCase().includes(q))
    );
  }, [procedures, recherche]);

  const courante = useMemo(() => visibles.find((p) => p.id === selection) ?? null, [visibles, selection]);
  const tagsConnus = useMemo(() => (tags ?? []).map((t) => t.tag), [tags]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t("procedures.title")}
        description={t("procedures.description")}
        actions={
          <Button
            type="button"
            onClick={() => {
              setCreation(true);
              setSelection(null);
            }}
            disabled={(solutions?.length ?? 0) === 0}
          >
            <Plus /> {t("procedures.new")}
          </Button>
        }
      />

      {(solutions?.length ?? 0) === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          {t("procedures.noSolution")}
        </p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[20rem_1fr]">
          {/* Colonne de gauche : filtres + liste */}
          <div className="flex min-h-0 flex-col gap-2">
            <div className="relative">
              <Search className="absolute top-2.5 left-2 size-4 text-muted-foreground" />
              <Input
                className="pl-8"
                value={recherche}
                placeholder={t("procedures.searchPlaceholder")}
                onChange={(e) => setRecherche(e.target.value)}
              />
            </div>

            <SearchableSelect aria-label={t("a11y.solution")}
              className="w-full"
              value={solutionId}
              onValueChange={(v) => setSolutionId(v || TOUTES)}
              options={[
                { value: TOUTES, label: t("procedures.allSolutions") },
                ...(solutions ?? []).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />

            <SearchableSelect aria-label={t("a11y.tag")}
              className="w-full"
              value={tag}
              onValueChange={(v) => setTag(v || TOUTES)}
              options={[
                { value: TOUTES, label: t("procedures.allTags") },
                ...(tags ?? []).map((tg) => ({ value: tg.tag, label: `${tg.tag} (${tg.count})` })),
              ]}
            />

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto rounded-md border p-1">
              {isLoading && <Skeleton className="h-16 w-full" />}
              {!isLoading && visibles.length === 0 && (
                <p className="p-4 text-center text-xs text-muted-foreground">{t("procedures.empty")}</p>
              )}
              {visibles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelection(p.id);
                    setCreation(false);
                  }}
                  className={cn(
                    "w-full rounded-md p-2 text-left hover:bg-accent",
                    selection === p.id && "bg-accent"
                  )}
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">{p.solution?.name}</div>
                  {p.tags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {p.tags.map((tg) => (
                        <Badge key={tg} variant="outline" className="px-1 py-0 text-[11px]">
                          {tg}
                        </Badge>
                      ))}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Colonne de droite : éditeur */}
          <div className="min-h-0 rounded-lg border p-4">
            {creation || courante ? (
              <ProcedureEditor
                // `key` remonte un éditeur neuf à chaque changement de cible : le brouillon
                // local ne doit jamais survivre d'une procédure à l'autre.
                key={courante?.id ?? "nouvelle"}
                procedure={courante}
                solutions={solutions ?? []}
                tagsConnus={tagsConnus}
                solutionParDefaut={solutionId === TOUTES ? (solutions?.[0]?.id ?? "") : solutionId}
                onSaved={(id) => {
                  setCreation(false);
                  setSelection(id);
                }}
                onDeleted={() => {
                  setSelection(null);
                  setCreation(false);
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-muted-foreground">{t("procedures.pickHint")}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
