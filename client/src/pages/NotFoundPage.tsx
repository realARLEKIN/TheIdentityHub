import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, House, Search, Shuffle, UserRoundX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { OPEN_SEARCH_EVENT } from "@/components/layout/GlobalSearch";

/**
 * Page introuvable, racontée comme une revue d'accès : le chemin demandé est un droit que
 * personne n'a jamais provisionné. Un ton complice pour un public IAM, et trois sorties utiles.
 */
export function NotFoundPage() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useSetBreadcrumb([{ label: t("notFound.title") }]);

  const notes = t("notFound.notes", { returnObjects: true }) as string[];
  const [note, setNote] = useState(() => Math.floor(Math.random() * notes.length));
  // L'historique ne contient que cette page : « Retour » ne mènerait nulle part.
  const peutRevenir = window.history.state?.idx > 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 py-16 text-center">
      <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">{t("notFound.code")}</p>

      <div aria-hidden="true" className="flex items-center gap-3 text-8xl font-black tracking-tighter text-foreground/90 sm:text-9xl">
        <span>4</span>
        <span className="flex size-20 items-center justify-center rounded-full border-4 border-dashed border-primary/60 bg-primary/10 text-primary motion-safe:animate-[spin_24s_linear_infinite] sm:size-28">
          <UserRoundX className="size-10 motion-safe:animate-[spin_24s_linear_infinite_reverse] sm:size-14" />
        </span>
        <span>4</span>
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("notFound.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("notFound.subtitle")}</p>
      </div>

      <dl className="w-full divide-y rounded-lg border bg-card text-left text-sm shadow-sm">
        <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
          <dt className="text-muted-foreground">{t("notFound.review.requestedBy")}</dt>
          <dd className="font-medium">{t("notFound.review.you")}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
          <dt className="shrink-0 text-muted-foreground">{t("notFound.review.entitlement")}</dt>
          <dd className="min-w-0 truncate font-mono text-xs" title={pathname}>
            {pathname}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
          <dt className="text-muted-foreground">{t("notFound.review.source")}</dt>
          <dd className="text-muted-foreground italic">{t("notFound.review.noSource")}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 px-4 py-2.5">
          <dt className="text-muted-foreground">{t("notFound.review.decision")}</dt>
          <dd>
            <span className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
              {t("notFound.review.notFound")}
            </span>
          </dd>
        </div>
        <div className="flex items-start justify-between gap-4 px-4 py-2.5">
          <dt className="shrink-0 pt-0.5 text-muted-foreground">{t("notFound.review.note")}</dt>
          <dd className="flex min-w-0 items-start gap-2 text-right">
            <q className="italic" aria-live="polite">
              {notes[note]}
            </q>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("notFound.anotherReviewer")}
              title={t("notFound.anotherReviewer")}
              onClick={() => setNote((n) => (n + 1 + Math.floor(Math.random() * (notes.length - 1))) % notes.length)}
            >
              <Shuffle />
            </Button>
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button render={<Link to="/" />}>
          <House /> {t("notFound.backHome")}
        </Button>
        {peutRevenir && (
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft /> {t("notFound.goBack")}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}>
          <Search /> {t("notFound.search")}
          <kbd className="ml-1 rounded border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">Ctrl K</kbd>
        </Button>
      </div>
    </div>
  );
}
