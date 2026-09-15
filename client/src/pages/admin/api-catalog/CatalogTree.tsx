import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FolderPlus, Pencil, Plus, Search, Sparkles } from "lucide-react";
import {
  useCreateApiFolder,
  useDeleteApiFolder,
  useReorderApiRequests,
  useUpdateApiFolder,
} from "@/hooks/useApiCatalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import {
  applyDropToGroups,
  SortableProvider,
  SortableRow,
  SortableZone,
  type SortableDropTarget,
} from "@/components/Sortable";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ApiRequest, ApiRequestFolder } from "@/lib/types";
import { MethodBadge } from "./MethodBadge";

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function FolderDialog({
  solutionId,
  folder,
  trigger,
}: {
  solutionId: string;
  folder?: ApiRequestFolder;
  trigger: React.ReactElement;
}) {
  const { t } = useTranslation();
  const isEdit = !!folder;
  const [open, setOpen] = useState(false);
  const [nom, setNom] = useState(folder?.nom ?? "");
  const createFolder = useCreateApiFolder(solutionId);
  const updateFolder = useUpdateApiFolder(solutionId);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) setNom(folder?.nom ?? "");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (isEdit) {
        await updateFolder.mutateAsync({ id: folder!.id, data: { nom: nom.trim() } });
        toast.success(t("apiCatalog.folder.updateSuccess"));
      } else {
        await createFolder.mutateAsync({ nom: nom.trim() });
        toast.success(t("apiCatalog.folder.createSuccess"));
      }
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("apiCatalog.folder.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("apiCatalog.folder.editTitle") : t("apiCatalog.folder.newTitle")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="folder-nom">{t("apiCatalog.folder.nameLabel")}</Label>
            <Input id="folder-nom" value={nom} onChange={(e) => setNom(e.target.value)} required autoFocus />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={createFolder.isPending || updateFolder.isPending}>
              {isEdit ? t("common.save") : t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestRow({
  request,
  selected,
  onSelect,
}: {
  request: ApiRequest;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60",
        selected && "bg-accent text-accent-foreground hover:bg-accent"
      )}
    >
      <MethodBadge method={request.method} />
      <span className="min-w-0 flex-1 truncate">{request.nom}</span>
      {request.capability && (
        <span
          className="shrink-0 text-primary"
          title={t("apiCatalog.capabilityTooltip", { key: request.capability.cle })}
        >
          <Sparkles className="size-3.5" />
        </span>
      )}
    </button>
  );
}

/** Ligne de requête, rendue déplaçable (SortableRow) sauf pendant une recherche. */
function RequestRowItem({
  request,
  groupId,
  dndEnabled,
  selected,
  onSelect,
}: {
  request: ApiRequest;
  groupId: string;
  dndEnabled: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const row = <RequestRow request={request} selected={selected} onSelect={onSelect} />;
  if (!dndEnabled) return row;
  return (
    <SortableRow id={request.id} groupId={groupId}>
      {row}
    </SortableRow>
  );
}

export function CatalogTree({
  solutionId,
  folders,
  requests,
  selectedRequestId,
  onSelectRequest,
  onNewRequest,
}: {
  solutionId: string;
  folders: ApiRequestFolder[];
  requests: ApiRequest[];
  selectedRequestId: string | null;
  onSelectRequest: (id: string) => void;
  onNewRequest: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const deleteFolder = useDeleteApiFolder(solutionId);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return requests;
    return requests.filter((r) => normalize(r.nom).includes(q));
  }, [requests, query]);

  const byFolder = useMemo(() => {
    const map = new Map<string | null, ApiRequest[]>();
    for (const r of filtered) {
      const key = r.folderId ?? null;
      const list = map.get(key) ?? [];
      list.push(r);
      map.set(key, list);
    }
    return map;
  }, [filtered]);

  const rootRequests = byFolder.get(null) ?? [];

  // Le glisser-déposer réordonne par rang manuel : il n'a de sens que sans filtre de recherche
  // (positions ambiguës autrement). Sous recherche, la liste redevient une simple sélection.
  const dndEnabled = !query.trim();
  const reorderRequests = useReorderApiRequests(solutionId);
  const ROOT_GROUP = "__root__";

  function handleDrop(dragId: string, target: SortableDropTarget) {
    // Groupes dans l'ordre affiché : chaque dossier, puis la racine. `applyDropToGroups`
    // recompose l'ordre complet ; on persiste le rang et, au passage, le dossier de destination.
    const groups = [
      ...folders.map((f) => ({ groupId: f.id, ids: (byFolder.get(f.id) ?? []).map((r) => r.id) })),
      { groupId: ROOT_GROUP, ids: rootRequests.map((r) => r.id) },
    ];
    const next = applyDropToGroups(groups, dragId, target);
    reorderRequests.mutate(
      next.map((n) => ({ id: n.id, folderId: n.groupId === ROOT_GROUP ? null : n.groupId }))
    );
  }

  async function onDeleteFolder(folder: ApiRequestFolder) {
    try {
      await deleteFolder.mutateAsync(folder.id);
      toast.success(t("apiCatalog.folder.deleteSuccess"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("apiCatalog.folder.deleteFailed"));
    }
  }

  function toggle(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* `flex-wrap` + `basis-32` : côte à côte quand la colonne est large, empilés quand
          elle se rétrécit. Sans cela, le `whitespace-nowrap` des boutons les empêche de
          se réduire et ils débordent sur le panneau d'édition. */}
      <div className="flex flex-wrap items-center gap-1 px-1 pb-2">
        <FolderDialog
          solutionId={solutionId}
          trigger={
            <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 basis-32">
              <FolderPlus /> {t("apiCatalog.newFolder")}
            </Button>
          }
        />
        <Button type="button" size="sm" className="min-w-0 flex-1 basis-32" onClick={onNewRequest}>
          <Plus /> {t("apiCatalog.newRequest")}
        </Button>
      </div>

      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("apiCatalog.searchPlaceholder")}
          className="h-8 pl-8"
        />
      </div>

      <SortableProvider onDrop={handleDrop}>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {requests.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.emptyRequests")}</p>
          )}
          {requests.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}

          {folders.map((folder) => {
            const folderRequests = byFolder.get(folder.id) ?? [];
            if (query.trim() && folderRequests.length === 0) return null;
            const isCollapsed = collapsed[folder.id];
            return (
              <div key={folder.id}>
                {/* En-tête = zone de dépôt du dossier : déposer ici (même replié) y range la requête. */}
                <SortableZone
                  groupId={folder.id}
                  className="group flex items-center gap-1 rounded-md px-1 py-1 hover:bg-muted/40"
                >
                  <button
                    type="button"
                    onClick={() => toggle(folder.id)}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-medium"
                  >
                    {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    <span className="truncate">{folder.nom}</span>
                    <span className="text-xs text-muted-foreground">({folderRequests.length})</span>
                  </button>
                  <div className="flex shrink-0 opacity-0 group-hover:opacity-100">
                    <FolderDialog
                      solutionId={solutionId}
                      folder={folder}
                      trigger={
                        <Button type="button" variant="ghost" size="icon-xs">
                          <Pencil />
                        </Button>
                      }
                    />
                    <ConfirmDeleteButton
                      size="icon-xs"
                      title={t("apiCatalog.folder.deleteTitle", { name: folder.nom })}
                      description={t("apiCatalog.folder.deleteDescription")}
                      onConfirm={() => onDeleteFolder(folder)}
                    />
                  </div>
                </SortableZone>
                {!isCollapsed && (
                  // Corps = zone de dépôt (espace vide inclus) pour ranger en fin de dossier.
                  <SortableZone groupId={folder.id} className="ml-4 min-h-1 space-y-0.5 border-l pl-2" activeClassName="bg-primary/5">
                    {folderRequests.map((r) => (
                      <RequestRowItem
                        key={r.id}
                        request={r}
                        groupId={folder.id}
                        dndEnabled={dndEnabled}
                        selected={r.id === selectedRequestId}
                        onSelect={() => onSelectRequest(r.id)}
                      />
                    ))}
                  </SortableZone>
                )}
              </div>
            );
          })}

          {(rootRequests.length > 0 || folders.length > 0) && (
            <div>
              {rootRequests.length > 0 && (
                <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("apiCatalog.rootFolder")}</div>
              )}
              {/* Racine = zone de dépôt « hors dossier ». */}
              <SortableZone groupId={ROOT_GROUP} className="min-h-2 space-y-0.5" activeClassName="rounded-md bg-primary/5">
                {rootRequests.map((r) => (
                  <RequestRowItem
                    key={r.id}
                    request={r}
                    groupId={ROOT_GROUP}
                    dndEnabled={dndEnabled}
                    selected={r.id === selectedRequestId}
                    onSelect={() => onSelectRequest(r.id)}
                  />
                ))}
              </SortableZone>
            </div>
          )}
        </div>
      </SortableProvider>
    </div>
  );
}
