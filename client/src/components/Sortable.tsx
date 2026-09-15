import { createContext, useContext, useState } from "react";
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
  return (
    <SortableContext.Provider value={{ draggingId, setDraggingId, onDrop }}>{children}</SortableContext.Provider>
  );
}

/** Vrai pendant qu'un glisser est en cours (utile pour révéler des zones de dépôt). */
export function useIsDragging(): boolean {
  return useSortableContext().draggingId !== null;
}

/**
 * Ligne déplaçable. Enveloppe le contenu existant sans le modifier : une poignée apparaît au
 * survol, la ligne s'estompe pendant son propre glisser, et un liseré indique le point d'insertion.
 */
export function SortableRow({
  id,
  groupId,
  children,
  className,
}: {
  id: string;
  groupId: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { draggingId, setDraggingId, onDrop } = useSortableContext();
  const [indicator, setIndicator] = useState<"before" | "after" | null>(null);
  const isDragging = draggingId === id;

  return (
    <div
      draggable
      onDragStart={(e) => {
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
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = e.currentTarget.getBoundingClientRect();
        setIndicator(e.clientY - rect.top < rect.height / 2 ? "before" : "after");
      }}
      onDragLeave={() => setIndicator(null)}
      onDrop={(e) => {
        if (!draggingId || draggingId === id) return;
        e.preventDefault();
        // Empêche la zone de groupe parente de traiter aussi ce dépôt.
        e.stopPropagation();
        onDrop(draggingId, { kind: "item", groupId, overId: id, position: indicator ?? "before" });
        setIndicator(null);
        setDraggingId(null);
      }}
      className={cn(
        "group/sortable relative flex items-center rounded-md",
        isDragging && "opacity-40",
        // Liseré d'insertion : 2 px pleine couleur primaire, sans décaler la mise en page.
        indicator === "before" && "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:rounded-full before:bg-primary",
        indicator === "after" && "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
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
  children,
  className,
  activeClassName,
}: {
  groupId: string;
  children: React.ReactNode;
  className?: string;
  activeClassName?: string;
}) {
  const { draggingId, setDraggingId, onDrop } = useSortableContext();
  const [over, setOver] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        if (!draggingId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!draggingId) return;
        e.preventDefault();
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
): { id: string; groupId: string; ordre: number }[] {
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

  return working.flatMap((g) => g.ids.map((id, index) => ({ id, groupId: g.groupId, ordre: index })));
}
