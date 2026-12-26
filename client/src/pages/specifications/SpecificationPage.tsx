import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSpecification, useSpecificationMatrix } from "@/hooks/useSpecifications";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { platformT } from "@/lib/specifications/platform";
import { openPoints } from "@/lib/specifications/document";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AccessSection } from "./AccessSection";
import { ArchitectureSection } from "./ArchitectureSection";
import { BrandingSection } from "./BrandingSection";
import { CertificationsSection } from "./CertificationsSection";
import { ContractsSection } from "./ContractsSection";
import { DocumentSection } from "./DocumentSection";
import { IdentityModelSection } from "./IdentityModelSection";
import { LifecycleSection } from "./LifecycleSection";
import { NotificationsSection } from "./NotificationsSection";
import { ProcessesSection } from "./ProcessesSection";
import { ReportingSection } from "./ReportingSection";
import { SchedulesSection } from "./SchedulesSection";
import { TenantReading } from "./TenantReading";

const SECTIONS = ["architecture", "contracts", "access", "branding", "identityModel", "lifecycle", "processes", "notifications", "certifications", "reporting", "schedules", "document"] as const;
type Section = (typeof SECTIONS)[number];
/** Les onglets débordent : celui de la section ouverte reste visible. */
const showTab = (tab: HTMLElement | null) => {
  const nav = tab?.parentElement;
  // Pas `scrollIntoView`, qui décale aussi la page.
  if (tab && nav) nav.scrollLeft = tab.offsetLeft - nav.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
};
const DESCRIPTION: Record<Section, string> = { architecture: "architecture", contracts: "contracts", access: "access", branding: "branding", identityModel: "identity", lifecycle: "lifecycle", processes: "processes", notifications: "notifications", certifications: "certifications", reporting: "reporting", schedules: "schedules", document: "preview" };

export function SpecificationPage() {
  const { t, i18n } = useTranslation();
  const { specificationId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const section = SECTIONS.find((s) => s === params.get("section")) ?? "architecture";
  // Relecture d'un tenant : un écran à part, dans l'adresse pour que « précédent » en sorte.
  const readable = section !== "identityModel" && section !== "document";
  const reading = readable && params.has("read");
  const spec = useSpecification(specificationId);
  const matrix = useSpecificationMatrix(spec.data?.matrixId);
  const apiError = useApiErrorMessage();
  useSetBreadcrumb([{ label: t("nav.specifications"), href: "/specifications" }, { label: spec.data?.client.name ?? "…" }]);

  const points = useMemo(() => (spec.data && matrix ? openPoints(spec.data, matrix, platformT(i18n.getFixedT(spec.data.language), spec.data.platform)) : []), [spec.data, matrix, i18n]);

  if (spec.error && !spec.data) return <p className="text-sm text-destructive">{apiError(spec.error, "specifications.errors.loadFailed")}</p>;
  if (!spec.data || !matrix) return <Skeleton className="h-96 w-full" />;

  const next = SECTIONS[SECTIONS.indexOf(section) + 1];
  const href = (s: Section) => `/specifications/${specificationId}?section=${s}`;
  return (
    <div className="flex flex-col gap-6 min-[1680px]:flex-row min-[1680px]:items-start">
      <nav aria-label={t("specifications.sections.nav")} className="flex shrink-0 gap-1 overflow-x-auto min-[1680px]:sticky min-[1680px]:top-0 min-[1680px]:w-48 min-[1680px]:flex-col">
        {SECTIONS.map((s) => {
          const count = s === "document" ? null : points.filter((p) => p.section === s).length;
          return (
            <Link key={s} ref={s === section ? showTab : undefined} to={href(s)} aria-current={s === section ? "page" : undefined} className={cn("shrink-0 rounded-lg border border-transparent px-3 py-2 text-sm transition-colors hover:bg-muted/60", s === section && "border-border bg-card font-medium shadow-sm")}>
              {t(`specifications.sections.${s}`)}
              {count !== null && <span className={cn("block text-xs font-normal", count ? "text-warning" : "text-muted-foreground")}>{count ? t("specifications.openPoints", { count }) : t("specifications.noOpenPoint")}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="@container min-w-0 flex-1">
        <PageHeader
          title={reading ? t("specifications.reading.title") : t(`specifications.sections.${section}`)}
          description={reading ? t("specifications.reading.description") : platformT(t, spec.data.platform)(`specifications.${DESCRIPTION[section]}.description`)}
          actions={
            <>
              <span role="status" className={cn("text-xs", spec.save.isError ? "text-destructive" : "text-muted-foreground")}>
                {spec.save.isPending ? t("specifications.saving") : spec.save.isError ? t("specifications.notSaved") : spec.save.isSuccess ? t("specifications.saved") : ""}
              </span>
              {readable && !reading && (
                <Button variant="outline" render={<Link to={`${href(section)}&read=1`} />}>
                  {t("specifications.lifecycle.read")}
                </Button>
              )}
              {next && !reading && (
                <Button render={<Link to={href(next)} />}>
                  {t("specifications.next", { section: t(`specifications.sections.${next}`) })}
                </Button>
              )}
            </>
          }
        />
        {section === "architecture" && !reading && <ArchitectureSection spec={spec.data} matrix={matrix} update={spec.update} addAppliances={spec.addAppliances} onMatrix={(id) => spec.setMatrix.mutate(id)} />}
        {section === "contracts" && !reading && <ContractsSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "contracts", read: "1" })} />}
        {section === "access" && !reading && <AccessSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "access", read: "1" })} />}
        {section === "branding" && !reading && <BrandingSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "branding", read: "1" })} />}
        {section === "identityModel" && <IdentityModelSection spec={spec.data} update={spec.update} />}
        {section === "lifecycle" && !reading && <LifecycleSection spec={spec.data} matrix={matrix} update={spec.update} onRead={() => setParams({ section: "lifecycle", read: "1" })} />}
        {section === "processes" && !reading && <ProcessesSection spec={spec.data} matrix={matrix} update={spec.update} onRead={() => setParams({ section: "processes", read: "1" })} />}
        {section === "notifications" && !reading && <NotificationsSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "notifications", read: "1" })} />}
        {section === "certifications" && !reading && <CertificationsSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "certifications", read: "1" })} />}
        {section === "reporting" && !reading && <ReportingSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "reporting", read: "1" })} />}
        {section === "schedules" && !reading && <SchedulesSection spec={spec.data} update={spec.update} onRead={() => setParams({ section: "schedules", read: "1" })} />}
        {reading && <TenantReading spec={spec.data} matrix={matrix} update={spec.update} onClose={() => setParams({ section }, { replace: true })} />}
        {section === "document" && <DocumentSection spec={spec.data} matrix={matrix} />}
      </div>
    </div>
  );
}
