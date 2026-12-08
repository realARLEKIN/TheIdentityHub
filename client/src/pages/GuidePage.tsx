import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, Compass } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { MarkdownView } from "@/components/MarkdownView";
import { Button } from "@/components/ui/button";
import { useTour } from "@/components/tour/TourProvider";
import { useGuide } from "@/hooks/useGuide";

/**
 * Guide d'aide : le guide Markdown en entier, section par section, avec un sommaire.
 *
 * Chaque section est ancrée (`/guide#dashboards`) : c'est la cible du lien « Lire dans le
 * guide » de la visite guidée.
 */
export function GuidePage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.guide") }]);
  const guide = useGuide();
  const { start } = useTour();
  const { hash } = useLocation();

  useEffect(() => {
    const id = decodeURIComponent(hash.slice(1));
    if (!id) return;
    // Après le rendu : la section doit exister pour qu'on puisse y défiler.
    requestAnimationFrame(() => document.getElementById(`guide-${id}`)?.scrollIntoView({ block: "start" }));
  }, [hash, guide]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("guide.title")}
        description={t("guide.description")}
        actions={
          <Button type="button" variant="outline" onClick={start}>
            <Compass /> {t("guide.restartTour")}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav className="space-y-0.5 lg:sticky lg:top-0 lg:self-start" aria-label={t("guide.contents")}>
          <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t("guide.contents")}</p>
          {guide.sections.map((s) => (
            <Link
              key={s.id}
              to={`#${s.id}`}
              className="block rounded-md px-2 py-1 text-sm hover:bg-muted/60 aria-[current=true]:bg-accent aria-[current=true]:text-accent-foreground"
              aria-current={hash === `#${s.id}`}
            >
              {s.title}
            </Link>
          ))}
        </nav>

        <article className="min-w-0 space-y-4">
          {guide.intro && <MarkdownView contenu={guide.intro} />}
          {guide.sections.map((s) => (
            <section key={s.id} id={`guide-${s.id}`} className="scroll-mt-2 space-y-2 rounded-lg border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-semibold">{s.title}</h2>
                {s.route && (
                  <Button type="button" variant="ghost" size="sm" render={<Link to={s.route} />}>
                    {t("guide.openMenu")} <ArrowRight />
                  </Button>
                )}
              </div>
              <MarkdownView contenu={s.body} />
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
