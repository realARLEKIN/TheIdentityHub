import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Search, Sparkles, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useReorderApiSequences } from "@/hooks/useApiCatalog";
import {
  applyDropToGroups,
  SortableProvider,
  SortableRow,
  type SortableDropTarget,
} from "@/components/Sortable";
import type { ApiSequence } from "@/lib/types";

const SEQ_GROUP = "sequences";

function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function SequenceList({
  solutionId,
  sequences,
  selectedSequenceId,
  onSelectSequence,
  onNewSequence,
}: {
  solutionId: string;
  sequences: ApiSequence[];
  selectedSequenceId: string | null;
  onSelectSequence: (id: string) => void;
  onNewSequence: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const reorder = useReorderApiSequences(solutionId);
  const dndEnabled = !query.trim();

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return sequences;
    return sequences.filter((s) => normalize(s.name).includes(q));
  }, [sequences, query]);

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const next = applyDropToGroups([{ groupId: SEQ_GROUP, ids: sequences.map((s) => s.id) }], dragId, target);
    reorder.mutate(next.map((n) => n.id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-1 pb-2">
        <Button type="button" size="sm" className="w-full" onClick={onNewSequence}>
          <Plus /> {t("apiCatalog.sequence.new")}
        </Button>
      </div>

      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("apiCatalog.sequence.searchPlaceholder")}
          className="h-8 pl-8"
        />
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {sequences.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.sequence.empty")}</p>
          )}
          {sequences.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}
          {filtered.map((seq) => {
            const row = (
              <button
                type="button"
                onClick={() => onSelectSequence(seq.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
                  seq.id === selectedSequenceId && "bg-accent text-accent-foreground hover:bg-accent"
                )}
              >
                <Workflow className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{seq.name}</span>
                {seq.capability && (
                  <span className="shrink-0 text-primary" title={t("apiCatalog.capabilityTooltip", { key: seq.capability.key })}>
                    <Sparkles aria-hidden className="size-3.5" />
                    <span className="sr-only">{t("apiCatalog.capabilityTooltip", { key: seq.capability.key })}</span>
                  </span>
                )}
              </button>
            );
            return dndEnabled ? (
              <SortableRow key={seq.id} id={seq.id} groupId={SEQ_GROUP}>
                {row}
              </SortableRow>
            ) : (
              <div key={seq.id}>{row}</div>
            );
          })}
        </div>
      </SortableProvider>
    </div>
  );
}
