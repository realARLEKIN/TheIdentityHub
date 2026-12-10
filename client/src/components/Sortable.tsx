import { createContext, useContext, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Réordonnancement par glisser-déposer, réutilisable et sans dépendance (HTML5 DnD natif).
 *
 * Conçu comme brique GLOBALE : les listes (requêtes, séquences, dossiers…) l'habillent sans
 * connaître le détail du drag. Le composant ne fait que RAPPORTER l'intention de dépôt ; c'est
 * le consommateur qui recompose l'ordre et le persiste — ainsi la même primitive sert partout,
 * qu'il y ait un seul groupe (liste à plat) ou plusieurs (déplacement inter-dossiers).
 *
 * `groupId` identifie le conteneur d'un élément : un dépôt qui change de groupe EST un
 * déplacement (ex. requête changeant de dossier), enregistré dans le même geste que le rang.
 */

export type SortableDropTarget =
  // Déposé sur un élément : insérer avant/après lui, dans le groupe de cet élément.
  | { kind: "item"; groupId: string; overId: string; position: "before" | "after" }
  // Déposé dans la zone d'un groupe (en-tête ou espace vide) : ajouter en fin de ce groupe.
  | { kind: "group"; groupId: string };

type SortableContextValue = {
  draggingId: string | null;
  droppedId: string | null;
  setDraggingId: (id: string | null) => void;
  onDrop: (dragId: string, target: SortableDropTarget) => void;
};

const SortableContext = createContext<SortableContextValue | null>(null);

function useSortableContext(): SortableContextValue {
  const ctx = useContext(SortableContext);
  if (!ctx) throw new Error("Les éléments Sortable doivent être enfants d'un <SortableProvider>");
  return ctx;
}

export function SortableProvider({
  onDrop,
  children,
}: {
  onDrop: (dragId: string, target: SortableDropTarget) => void;
  children: React.ReactNode;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // Ligne tout juste déposée : surlignée le temps de l'animation ih-highlight (1,2 s).
  const [droppedId, setDroppedId] = useState<string | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const deposer = (dragId: string, target: SortableDropTarget) => {
    onDrop(dragId, target);
    setDroppedId(dragId);
    clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => setDroppedId(null), 1200);
  };
  return (
    <SortableContext.Provider value={{ draggingId, droppedId, setDraggingId, onDrop: deposer }}>
      {children}
    </SortableContext.Provider>
  );
}

/** Vrai pendant qu'un glisser est en cours (utile pour révéler des zones de dépôt). */
export function useIsDragging(): boolean {
  return useSortableContext().draggingId !== null;
}

/** Identifiant de l'élément en cours de glisser (`null` hors glisser). */
export function useDraggingId(): string | null {
  return useSortableContext().draggingId;
}

export type SortableRowPosition = "before" | "after" | "inside";

/**
 * Ligne déplaçable. Enveloppe le contenu existant sans le modifier : une poignée apparaît au
 * survol, la ligne s'estompe pendant son propre glisser, et un liseré indique le point d'insertion.
 *
 * Arbre : une ligne qui est AUSSI un conteneur (un dossier) reçoit `insideGroupId`. Son quart
 * haut insère avant, son quart bas après, son milieu dépose DEDANS (rapporté comme un dépôt de
 * groupe). `canDrop` refuse un geste : refusé, le survol n'est pas accepté et l'événement
 * remonte au conteneur englobant — l'écran ne propose jamais un geste que le serveur refuserait.
 */
export function SortableRow({
  id,
  groupId,
  insideGroupId,
  canDrop,
  children,
  className,
}: {
  id: string;
  groupId: string;
  insideGroupId?: string;
  canDrop?: (dragId: string, position: SortableRowPosition) => boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const { draggingId, droppedId, setDraggingId, onDrop } = useSortableContext();
  const [indicator, setIndicator] = useState<SortableRowPosition | null>(null);
  const isDragging = draggingId === id;

  /** Position retenue sous le pointeur, ou `null` si le geste est refusé ici. */
  function positionAt(e: React.DragEvent<HTMLDivElement>, dragId: string): SortableRowPosition | null {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / rect.height;
    const natural: SortableRowPosition = insideGroupId
      ? ratio < 0.25
        ? "before"
        : ratio > 0.75
          ? "after"
          : "inside"
      : ratio < 0.5
        ? "before"
        : "after";
    const allowed = (p: SortableRowPosition) => (p !== "inside" || !!insideGroupId) && (canDrop?.(dragId, p) ?? true);
    if (allowed(natural)) return natural;
    // Avant/après refusé sur un conteneur (ex. une requête parmi des dossiers) : y déposer dedans.
    if (insideGroupId && allowed("inside")) return "inside";
    return null;
  }

  return (
    <div
      draggable
      onDragStart={(e) => {
        // Lignes imbriquées (dossier dans un dossier) : seule la plus profonde est saisie.
        e.stopPropagation();
        e.dataTransfer.setData("text/plain", id);
        e.dataTransfer.effectAllowed = "move";
        setDraggingId(id);
      }}
      onDragEnd={() => {
        setDraggingId(null);
        setIndicator(null);
      }}
      onDragOver={(e) => {
        if (!draggingId || draggingId === id) return;
        const position = positionAt(e, draggingId);
        if (!position) {
          setIndicator(null);
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setIndicator(position);
      }}
      onDragLeave={() => setIndicator(null)}
      onDrop={(e) => {
        if (!draggingId || draggingId === id) return;
        const position = positionAt(e, draggingId);
        setIndicator(null);
        if (!position) return;
        e.preventDefault();
        // Empêche la zone de groupe parente de traiter aussi ce dépôt.
        e.stopPropagation();
        onDrop(
          draggingId,
          position === "inside" && insideGroupId
            ? { kind: "group", groupId: insideGroupId }
            : { kind: "item", groupId, overId: id, position: position === "inside" ? "after" : position }
        );
        setDraggingId(null);
      }}
      className={cn(
        "group/sortable relative flex items-center rounded-md",
        isDragging && "opacity-40",
        droppedId === id && "ih-highlight",
        // Liseré d'insertion : 2 px pleine couleur primaire, sans décaler la mise en page.
        indicator === "before" && "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:rounded-full before:bg-primary",
        indicator === "after" && "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
        indicator === "inside" && "bg-primary/10 ring-1 ring-primary/40",
        className
      )}
    >
      <span
        className="flex cursor-grab items-center self-stretch pl-0.5 text-muted-foreground/40 opacity-0 transition-opacity group-hover/sortable:opacity-100"
        aria-hidden
      >
        <GripVertical className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Zone de dépôt d'un groupe : en-tête de dossier ou espace vide. Accueille un élément déposé
 * ailleurs que sur une ligne (ajout en fin de groupe, y compris un dossier vide ou replié).
 */
export function SortableZone({
  groupId,
  canDrop,
  children,
  className,
  activeClassName,
}: {
  groupId: string;
  canDrop?: (dragId: string) => boolean;
  children: React.ReactNode;
  className?: string;
  activeClassName?: string;
}) {
  const { draggingId, setDraggingId, onDrop } = useSortableContext();
  const [over, setOver] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        // Zones imbriquées : un élément intérieur (ligne ou zone) a déjà accepté ce survol.
        if (!draggingId || e.defaultPrevented || !(canDrop?.(draggingId) ?? true)) {
          setOver(false);
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!draggingId || e.defaultPrevented || !(canDrop?.(draggingId) ?? true)) return;
        e.preventDefault();
        e.stopPropagation();
        onDrop(draggingId, { kind: "group", groupId });
        setOver(false);
        setDraggingId(null);
      }}
      className={cn(className, over && (activeClassName ?? "bg-primary/10 ring-1 ring-primary/40"))}
    >
      {children}
    </div>
  );
}

/**
 * Recompose l'ordre d'un ensemble de listes groupées après un dépôt. Générique : le consommateur
 * fournit les groupes courants (dans l'ordre affiché) et reçoit, pour chaque élément, son groupe
 * et son rang final — prêts à persister. Un seul groupe = simple réordonnancement à plat.
 */
export function applyDropToGroups(
  groups: { groupId: string; ids: string[] }[],
  dragId: string,
  target: SortableDropTarget
): { id: string; groupId: string; position: number }[] {
  // Retire l'élément déplacé de partout, puis on le réinsère à la cible.
  const working = groups.map((g) => ({ groupId: g.groupId, ids: g.ids.filter((id) => id !== dragId) }));
  const ensure = (groupId: string) => {
    let g = working.find((x) => x.groupId === groupId);
    if (!g) {
      g = { groupId, ids: [] };
      working.push(g);
    }
    return g;
  };

  if (target.kind === "group") {
    ensure(target.groupId).ids.push(dragId);
  } else {
    const g = ensure(target.groupId);
    const overIndex = g.ids.indexOf(target.overId);
    const insertAt = overIndex < 0 ? g.ids.length : target.position === "before" ? overIndex : overIndex + 1;
    g.ids.splice(insertAt, 0, dragId);
  }

  return working.flatMap((g) => g.ids.map((id, index) => ({ id, groupId: g.groupId, position: index })));
}
