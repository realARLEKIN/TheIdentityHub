import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSpecification, useSpecificationMatrix } from "@/hooks/useSpecifications";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { openPoints } from "@/lib/specifications/document";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArchitectureSection } from "./ArchitectureSection";
import { DocumentSection } from "./DocumentSection";
import { IdentityModelSection } from "./IdentityModelSection";

const SECTIONS = ["architecture", "identityModel", "document"] as const;
type Section = (typeof SECTIONS)[number];
const DESCRIPTION: Record<Section, string> = { architecture: "architecture", identityModel: "identity", document: "preview" };

export function SpecificationPage() {
  const { t, i18n } = useTranslation();
  const { specificationId = "" } = useParams();
  const [params] = useSearchParams();
  const section = SECTIONS.find((s) => s === params.get("section")) ?? "architecture";
  const spec = useSpecification(specificationId);
  const matrix = useSpecificationMatrix(spec.data?.matrixId);
  const apiError = useApiErrorMessage();
  useSetBreadcrumb([{ label: t("nav.specifications"), href: "/specifications" }, { label: spec.data?.client.name ?? "…" }]);

  const points = useMemo(() => (spec.data && matrix ? openPoints(spec.data, matrix, i18n.getFixedT(spec.data.language)) : []), [spec.data, matrix, i18n]);

  if (spec.error && !spec.data) return <p className="text-sm text-destructive">{apiError(spec.error, "specifications.errors.loadFailed")}</p>;
  if (!spec.data || !matrix) return <Skeleton className="h-96 w-full" />;

  const next = SECTIONS[SECTIONS.indexOf(section) + 1];
  const href = (s: Section) => `/specifications/${specificationId}?section=${s}`;
  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <nav aria-label={t("specifications.sections.nav")} className="flex shrink-0 gap-1 overflow-x-auto lg:sticky lg:top-0 lg:w-48 lg:flex-col">
        {SECTIONS.map((s) => {
          const count = s === "document" ? null : points.filter((p) => p.section === s).length;
          return (
            <Link key={s} to={href(s)} aria-current={s === section ? "page" : undefined} className={cn("rounded-lg border border-transparent px-3 py-2 text-sm transition-colors hover:bg-muted/60", s === section && "border-border bg-card font-medium shadow-sm")}>
              {t(`specifications.sections.${s}`)}
              {count !== null && <span className={cn("block text-xs font-normal", count ? "text-warning" : "text-muted-foreground")}>{count ? t("specifications.openPoints", { count }) : t("specifications.noOpenPoint")}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="min-w-0 flex-1">
        <PageHeader
          title={t(`specifications.sections.${section}`)}
          description={t(`specifications.${DESCRIPTION[section]}.description`)}
          actions={
            <>
              <span role="status" className={cn("text-xs", spec.save.isError ? "text-destructive" : "text-muted-foreground")}>
                {spec.save.isPending ? t("specifications.saving") : spec.save.isError ? t("specifications.notSaved") : spec.save.isSuccess ? t("specifications.saved") : ""}
              </span>
              {next && (
                <Button render={<Link to={href(next)} />}>
                  {t("specifications.next", { section: t(`specifications.sections.${next}`) })}
                </Button>
              )}
            </>
          }
        />
        {section === "architecture" && <ArchitectureSection spec={spec.data} matrix={matrix} update={spec.update} onMatrix={(id) => spec.setMatrix.mutate(id)} />}
        {section === "identityModel" && <IdentityModelSection spec={spec.data} update={spec.update} />}
        {section === "document" && <DocumentSection spec={spec.data} matrix={matrix} />}
      </div>
    </div>
  );
}
