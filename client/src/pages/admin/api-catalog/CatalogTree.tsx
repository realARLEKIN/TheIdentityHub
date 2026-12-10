import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Folder, FolderPlus, Pencil, Plus, Search, Sparkles, Upload } from "lucide-react";
import {
  useCreateApiFolder,
  useDeleteApiFolder,
  useReorderApiFolders,
  useReorderApiRequests,
  useUpdateApiFolder,
} from "@/hooks/useApiCatalog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import {
  applyDropToGroups,
  SortableProvider,
  SortableRow,
  SortableZone,
  useDraggingId,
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
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { childFoldersByParent, descendantIds } from "@/lib/apiCatalog/folderTree";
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
  parent,
  trigger,
  open: openProp,
  onOpenChange: onOpenChangeProp,
}: {
  solutionId: string;
  folder?: ApiRequestFolder;
  /** Création d'un sous-dossier : le dossier qui le contiendra. */
  parent?: ApiRequestFolder;
  /** Absent quand l'ouverture est pilotée de l'extérieur (menu « Nouveau »). */
  trigger?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const isEdit = !!folder;
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChangeProp?.(next);
  };
  const [name, setNom] = useState(folder?.name ?? "");
  const createFolder = useCreateApiFolder(solutionId);
  const updateFolder = useUpdateApiFolder(solutionId);
  const apiErrorMessage = useApiErrorMessage();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) setNom(folder?.name ?? "");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (isEdit) {
        await updateFolder.mutateAsync({ id: folder!.id, data: { name: name.trim() } });
        toast.success(t("apiCatalog.folder.updateSuccess"));
      } else {
        await createFolder.mutateAsync({ name: name.trim(), parentId: parent?.id ?? null });
        toast.success(t("apiCatalog.folder.createSuccess"));
      }
      setOpen(false);
    } catch (err) {
      toast.error(apiErrorMessage(err, "apiCatalog.folder.saveFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit
              ? t("apiCatalog.folder.editTitle")
              : parent
                ? t("apiCatalog.folder.newSubTitle", { parent: parent.name })
                : t("apiCatalog.folder.newTitle")}
          </DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="folder-nom">{t("apiCatalog.folder.nameLabel")}</Label>
            <Input id="folder-nom" value={name} onChange={(e) => setNom(e.target.value)} required autoFocus />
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
      <span className="min-w-0 flex-1 truncate">{request.name}</span>
      {request.capability && (
        <span
          className="shrink-0 text-primary"
          title={t("apiCatalog.capabilityTooltip", { key: request.capability.key })}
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

const ROOT_GROUP = "__root__";

function collapsedStorageKey(solutionId: string) {
  return `apiCatalog.collapsedFolders.${solutionId}`;
}

/** État replié des dossiers : une préférence d'interface, gardée par Solution dans le navigateur. */
function useCollapsedFolders(solutionId: string) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(collapsedStorageKey(solutionId)) ?? "{}") as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  function update(next: Record<string, boolean>) {
    setCollapsed(next);
    try {
      localStorage.setItem(collapsedStorageKey(solutionId), JSON.stringify(next));
    } catch {
      // Stockage indisponible (navigation privée…) : l'état reste en mémoire pour la session.
    }
  }
  return [collapsed, update] as const;
}

export function CatalogTree({
  solutionId,
  folders,
  requests,
  selectedRequestId,
  onSelectRequest,
  onNewRequest,
  onImportPostman,
  emptyState,
  revealFolderId,
}: {
  solutionId: string;
  folders: ApiRequestFolder[];
  requests: ApiRequest[];
  selectedRequestId: string | null;
  onSelectRequest: (id: string) => void;
  onNewRequest: () => void;
  onImportPostman: () => void;
  /** Contenu de l'arbre quand le catalogue est vide (aperçu de ce qu'un kit ajouterait). */
  emptyState?: React.ReactNode;
  /** Dossier à déplier et mettre en évidence (ex. dossier d'arrivée d'un import). */
  revealFolderId?: string | null;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [collapsed, setCollapsed] = useCollapsedFolders(solutionId);
  const deleteFolder = useDeleteApiFolder(solutionId);
  const apiErrorMessage = useApiErrorMessage();
  const reorderRequests = useReorderApiRequests(solutionId);
  const reorderFolders = useReorderApiFolders(solutionId);

  const folderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);
  const childFolders = useMemo(() => childFoldersByParent(folders), [folders]);
  const parentOf = useMemo(() => new Map(folders.map((f) => [f.id, f.parentId && folderIds.has(f.parentId) ? f.parentId : null])), [folders, folderIds]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return requests;
    return requests.filter((r) => normalize(r.name).includes(q));
  }, [requests, query]);

  const byFolder = useMemo(() => {
    const map = new Map<string | null, ApiRequest[]>();
    for (const r of filtered) {
      const key = r.folderId && folderIds.has(r.folderId) ? r.folderId : null;
      const list = map.get(key) ?? [];
      list.push(r);
      map.set(key, list);
    }
    return map;
  }, [filtered, folderIds]);

  // Compteur RÉCURSIF : ce qu'un dossier contient au total, sous-dossiers compris.
  const totalCount = useMemo(() => {
    const totals = new Map<string, number>();
    const visit = (id: string, depth: number): number => {
      const cached = totals.get(id);
      if (cached !== undefined) return cached;
      let n = (byFolder.get(id) ?? []).length;
      if (depth <= folders.length) for (const child of childFolders.get(id) ?? []) n += visit(child.id, depth + 1);
      totals.set(id, n);
      return n;
    };
    for (const f of folders) visit(f.id, 0);
    return totals;
  }, [folders, childFolders, byFolder]);

  // Un dossier révélé (dossier d'arrivée d'un import) s'ouvre, ainsi que tous ses ancêtres.
  useEffect(() => {
    if (!revealFolderId) return;
    const next = { ...collapsed };
    let changed = false;
    for (let id: string | null = revealFolderId, pas = 0; id && pas <= folders.length; id = parentOf.get(id) ?? null, pas++) {
      if (next[id]) {
        next[id] = false;
        changed = true;
      }
    }
    if (changed) setCollapsed(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealFolderId, parentOf]);

  const searching = !!query.trim();
  // Le glisser-déposer réordonne par rang manuel : il n'a de sens que sans filtre de recherche
  // (positions ambiguës autrement). Sous recherche, la liste redevient une simple sélection.
  const dndEnabled = !searching;

  const groupOf = (folderId: string | null) => folderId ?? ROOT_GROUP;
  const fromGroup = (groupId: string) => (groupId === ROOT_GROUP ? null : groupId);

  function expand(folderId: string | null) {
    if (folderId && collapsed[folderId]) setCollapsed({ ...collapsed, [folderId]: false });
  }

  function handleDrop(dragId: string, target: SortableDropTarget) {
    const containers: (string | null)[] = [null, ...folders.map((f) => f.id)];

    if (folderIds.has(dragId)) {
      // Dossier : chaque conteneur liste ses sous-dossiers ; le dépôt recompose l'ordre et le parent.
      const destination = fromGroup(target.groupId);
      if (destination && descendantIds(folders, dragId).has(destination)) return;
      const groups = containers.map((c) => ({ groupId: groupOf(c), ids: (childFolders.get(c) ?? []).map((f) => f.id) }));
      const next = applyDropToGroups(groups, dragId, target);
      reorderFolders.mutate(next.map((n) => ({ id: n.id, parentId: fromGroup(n.groupId) })), {
        onError: (err) => toast.error(apiErrorMessage(err, "apiCatalog.folder.moveFailed")),
      });
      // Un dossier replié qui reçoit un dépôt s'ouvre : sinon l'élément « disparaît » à l'œil.
      expand(destination);
      return;
    }

    // Requête : chaque conteneur liste ses requêtes, à tous les niveaux (repliés compris).
    const groups = containers.map((c) => ({ groupId: groupOf(c), ids: (byFolder.get(c) ?? []).map((r) => r.id) }));
    const next = applyDropToGroups(groups, dragId, target);
    reorderRequests.mutate(next.map((n) => ({ id: n.id, folderId: fromGroup(n.groupId) })));
    expand(fromGroup(target.groupId));
  }

  async function onDeleteFolder(folder: ApiRequestFolder) {
    try {
      await deleteFolder.mutateAsync(folder.id);
      toast.success(t("apiCatalog.folder.deleteSuccess"));
    } catch (err) {
      toast.error(apiErrorMessage(err, "apiCatalog.folder.deleteFailed"));
    }
  }

  /** Ce que la suppression fait remonter, et où — dit dans la boîte de confirmation. */
  function deleteDescription(folder: ApiRequestFolder): string {
    const subfolders = (childFolders.get(folder.id) ?? []).length;
    const reqs = requests.filter((r) => r.folderId === folder.id).length;
    if (subfolders === 0 && reqs === 0) return t("apiCatalog.folder.deleteEmpty");
    const parent = folder.parentId ? folders.find((f) => f.id === folder.parentId) : undefined;
    const content = [
      subfolders > 0 ? t("apiCatalog.folder.subfolderCount", { count: subfolders }) : null,
      reqs > 0 ? t("apiCatalog.folder.requestCount", { count: reqs }) : null,
    ]
      .filter(Boolean)
      .join(t("apiCatalog.folder.and"));
    const count = subfolders + reqs;
    return parent
      ? t("apiCatalog.folder.deleteMovesInto", { content, parent: parent.name, count })
      : t("apiCatalog.folder.deleteMovesToRoot", { content, count });
  }

  function renderRequests(folderId: string | null) {
    const groupId = groupOf(folderId);
    return (byFolder.get(folderId) ?? []).map((r) => (
      <RequestRowItem
        key={r.id}
        request={r}
        groupId={groupId}
        dndEnabled={dndEnabled}
        selected={r.id === selectedRequestId}
        onSelect={() => onSelectRequest(r.id)}
      />
    ));
  }

  function renderFolders(parentId: string | null, depth: number): React.ReactNode {
    if (depth > folders.length) return null;
    return (childFolders.get(parentId) ?? []).map((folder) => {
      const total = totalCount.get(folder.id) ?? 0;
      if (searching && total === 0) return null;
      return (
        <FolderNode
          key={folder.id}
          folder={folder}
          groupId={groupOf(parentId)}
          total={total}
          // Sous recherche, tout ce qui contient un résultat est déplié.
          isCollapsed={!searching && !!collapsed[folder.id]}
          highlighted={folder.id === revealFolderId}
          dndEnabled={dndEnabled}
          hasVisibleContent={(childFolders.get(folder.id) ?? []).length + (byFolder.get(folder.id) ?? []).length > 0}
          folderIds={folderIds}
          isInside={(dragId) => descendantIds(folders, dragId).has(folder.id)}
          solutionId={solutionId}
          onToggle={() => setCollapsed({ ...collapsed, [folder.id]: !collapsed[folder.id] })}
          deleteDescription={() => deleteDescription(folder)}
          onDelete={() => onDeleteFolder(folder)}
        >
          {renderFolders(folder.id, depth + 1)}
          {renderRequests(folder.id)}
        </FolderNode>
      );
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Filtre et UN menu « Nouveau » (requête, dossier, import Postman) : la barre tient sur
          une ligne, même dans une colonne étroite. */}
      <div className="flex items-center gap-1.5 px-1 pb-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("apiCatalog.searchPlaceholder")}
            aria-label={t("apiCatalog.searchPlaceholder")}
            className="h-8 pl-8"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" size="sm" />}>
            <Plus /> {t("apiCatalog.new")} <ChevronDown aria-hidden className="size-3.5 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onClick={onNewRequest}>
              <Plus /> {t("apiCatalog.newRequest")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setNewFolderOpen(true)}>
              <FolderPlus /> {t("apiCatalog.newFolder")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onImportPostman}>
              <Upload /> {t("apiCatalog.postmanImport.button")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <FolderDialog solutionId={solutionId} open={newFolderOpen} onOpenChange={setNewFolderOpen} />
      </div>

      <SortableProvider onDrop={handleDrop}>
        {/* Racine = zone de dépôt englobante : un dépôt qu'aucun élément intérieur n'accepte
            range l'élément en fin de racine. */}
        <SortableZone groupId={ROOT_GROUP} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1 pb-6" activeClassName="bg-primary/5">
          {requests.length === 0 &&
            folders.length === 0 &&
            (emptyState ?? <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.emptyRequests")}</p>)}
          {requests.length > 0 && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("apiCatalog.noSearchResult")}</p>
          )}

          {renderFolders(null, 0)}

          {(byFolder.get(null) ?? []).length > 0 && folders.length > 0 && (
            <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{t("apiCatalog.rootFolder")}</div>
          )}
          {renderRequests(null)}
        </SortableZone>
      </SortableProvider>
    </div>
  );
}

/**
 * Un dossier de l'arbre : à la fois une LIGNE dans le groupe de son parent (réordonnancement
 * entre frères) et une ZONE de dépôt pour ses enfants (déposer dedans).
 */
function FolderNode({
  folder,
  groupId,
  total,
  isCollapsed,
  highlighted,
  dndEnabled,
  hasVisibleContent,
  folderIds,
  isInside,
  solutionId,
  onToggle,
  deleteDescription,
  onDelete,
  children,
}: {
  folder: ApiRequestFolder;
  groupId: string;
  total: number;
  isCollapsed: boolean;
  highlighted: boolean;
  dndEnabled: boolean;
  hasVisibleContent: boolean;
  folderIds: Set<string>;
  /** Vrai si ce dossier est l'élément glissé ou l'un de ses descendants. */
  isInside: (dragId: string) => boolean;
  solutionId: string;
  onToggle: () => void;
  deleteDescription: () => string;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const draggingId = useDraggingId();
  // Le dossier glissé et tout son sous-arbre refusent le dépôt : jamais un dossier dans lui-même
  // ni dans l'un de ses descendants. Bloqué en phase de capture, rien à l'intérieur ne l'accepte.
  const blocked = !!draggingId && folderIds.has(draggingId) && isInside(draggingId);
  const block = (e: React.DragEvent) => {
    if (!blocked) return;
    e.stopPropagation();
    e.dataTransfer.dropEffect = "none";
  };

  const header = (
    <div className={cn("group flex items-center gap-1 rounded-md px-1 py-1 hover:bg-muted/40", highlighted && "bg-primary/10")}>
      <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-medium">
        {isCollapsed ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{folder.name}</span>
        <span className="text-xs text-muted-foreground" title={t("apiCatalog.folder.totalTooltip", { count: total })}>
          <span aria-hidden>({total})</span>
          <span className="sr-only">{t("apiCatalog.folder.totalTooltip", { count: total })}</span>
        </span>
      </button>
      <div className="flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        <FolderDialog
          solutionId={solutionId}
          parent={folder}
          trigger={
            <Button type="button" variant="ghost" size="icon-xs" title={t("apiCatalog.folder.newSub")} aria-label={t("apiCatalog.folder.newSub")}>
              <FolderPlus />
            </Button>
          }
        />
        <FolderDialog
          solutionId={solutionId}
          folder={folder}
          trigger={
            <Button type="button" variant="ghost" size="icon-xs" title={t("apiCatalog.folder.rename")} aria-label={t("apiCatalog.folder.rename")}>
              <Pencil />
            </Button>
          }
        />
        <ConfirmDeleteButton
          size="icon-xs"
          title={t("apiCatalog.folder.deleteTitle", { name: folder.name })}
          description={deleteDescription()}
          onConfirm={onDelete}
        />
      </div>
    </div>
  );

  return (
    <div onDragOverCapture={block} onDropCapture={block}>
      {dndEnabled ? (
        <SortableRow
          id={folder.id}
          groupId={groupId}
          insideGroupId={folder.id}
          canDrop={(dragId, position) => {
            // Une requête ne se range pas PARMI les dossiers : sur un en-tête, elle va dedans.
            if (!folderIds.has(dragId)) return position === "inside";
            // Déplié, le bas de l'en-tête touche le premier enfant : « après » y serait trompeur.
            if (position === "after" && !isCollapsed && hasVisibleContent) return false;
            return true;
          }}
        >
          {header}
        </SortableRow>
      ) : (
        header
      )}
      {!isCollapsed && (
        // Corps = zone de dépôt (espace vide inclus) pour ranger en fin de dossier.
        <SortableZone groupId={folder.id} className="ml-4 min-h-1 space-y-0.5 border-l pl-2" activeClassName="bg-primary/5">
          {children}
        </SortableZone>
      )}
    </div>
  );
}
