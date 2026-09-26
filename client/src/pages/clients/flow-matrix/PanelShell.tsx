import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LucideIcon } from "lucide-react";

/**
 * Cadre commun aux trois panneaux (zones, systèmes, connexions) de la matrice de flux.
 *
 * Le formulaire d'ajout est REPLIÉ par défaut derrière le bouton « + ». Auparavant les trois
 * formulaires restaient dépliés en permanence : sur un panneau de 380 px, ils occupaient plus
 * de place que les listes elles-mêmes, si bien que l'inventaire réel — ce qu'on vient lire —
 * était repoussé hors de l'écran. La saisie est ponctuelle, la lecture continue : c'est donc
 * la lecture qui garde la place.
 *
 * Chaque panneau DÉFILE CHEZ LUI (à partir de `xl`, là où la colonne a une hauteur à partager).
 * Les trois listes empilées dans une seule zone de défilement obligeaient à traverser toutes
 * les zones pour atteindre les systèmes, et l'en-tête « Zones » — avec son compteur et son
 * bouton d'ajout — sortait de l'écran dès que la liste s'allongeait : on ne voyait alors plus
 * ni combien il y avait de zones, ni comment en ajouter une. Les trois en-têtes restent
 * désormais visibles en permanence, chaque liste défilant sous le sien.
 */
export function PanelShell({
  icon: Icon,
  title,
  count,
  addLabel,
  form,
  children,
  canAdd = true,
}: {
  icon: LucideIcon;
  title: string;
  count: number;
  addLabel: string;
  form: React.ReactNode;
  children: React.ReactNode;
  canAdd?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    /* `flex-auto` et non `flex-1` : la base reste le contenu, donc un panneau de 20 systèmes
       reçoit plus de hauteur qu'un panneau de 2 zones, au lieu d'un tiers chacun. */
    <Card size="sm" className="gap-0 py-0 xl:flex xl:min-h-0 xl:flex-auto xl:flex-col">
      <CardHeader className="flex shrink-0 flex-row items-center justify-between border-b px-3 py-2.5">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Icon className="size-3.5 text-muted-foreground" />
          {title}
          {/* `text-muted-foreground` sur `bg-muted` tombe à 4,16:1, sous le seuil AA : les deux
              jetons sont trop proches (même écueil que les initiales d'avatar). */}
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-normal text-foreground/75 tabular-nums">
            {count}
          </span>
        </CardTitle>
        {canAdd && (
          <Button
            type="button"
            size="icon-xs"
            variant={open ? "secondary" : "ghost"}
            aria-expanded={open}
            title={open ? t("common.cancel") : addLabel}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X /> : <Plus />}
          </Button>
        )}
      </CardHeader>

      {canAdd && open && <div className="shrink-0 border-b bg-muted/30 px-3 py-2.5">{form}</div>}

      <CardContent className="px-1.5 py-1.5 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">{children}</CardContent>
    </Card>
  );
}

/** Ligne d'inventaire : gabarit unique pour zones, systèmes et connexions. */
export function PanelRow({
  children,
  actions,
}: {
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div className="group flex min-h-8 items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-muted/60">
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {/* `focus-within` autant que `hover` : sans lui, les actions restent invisibles pour qui
          navigue au clavier — elles seraient focusables sans jamais être vues. */}
      <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {actions}
      </div>
    </div>
  );
}

/** Message d'inventaire vide, homogène entre les trois panneaux. */
export function PanelEmpty({ children }: { children: React.ReactNode }) {
  return <p className="px-1.5 py-3 text-center text-xs text-muted-foreground">{children}</p>;
}
