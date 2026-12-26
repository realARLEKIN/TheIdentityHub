import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useFlowMatrices } from "@/hooks/useFlowMatrix";
import { useCreateSpecification, useSpecifications, useSpecificationTenants } from "@/hooks/useSpecifications";
import { readSpecificationTenant } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { accessFinding } from "@/lib/specifications/access";
import { brandingFinding } from "@/lib/specifications/branding";
import { draftFromTenant, standardDraft } from "@/lib/specifications/draft";
import { contractsFinding, lifecycleFindings } from "@/lib/specifications/lifecycle";
import { names } from "@/lib/specifications/names";
import { notificationsFinding } from "@/lib/specifications/notifications";
import { processesFinding } from "@/lib/specifications/processes";
import { reviewFindings } from "@/lib/specifications/reviews";
import { schedulesFinding } from "@/lib/specifications/schedules";
import type { SpecificationDraft, SpecLanguage, SpecPlatform, TenantFacts } from "@/lib/specifications/types";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CannotSay, FailedReads, FindingsTable } from "./TenantReading";

export function NewSpecificationPage() {
  const { t, i18n } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.specifications"), href: "/specifications" }, { label: t("specifications.start.title") }]);
  const navigate = useNavigate();
  const apiError = useApiErrorMessage();
  const { clientId: active, clients, setClientId: setActive } = useActiveClient();
  const [picked, setPicked] = useState("");
  const clientId = active || picked;
  const [language, setLanguage] = useState<SpecLanguage>(i18n.language.startsWith("fr") ? "fr" : "en");
  const { data: specifications } = useSpecifications();
  const existing = specifications?.find((s) => s.clientId === clientId);

  const { data: environments } = useEnvironnements();
  const { tenants: all, ready } = useSpecificationTenants(clientId);
  const { data: matrices } = useFlowMatrices(clientId);
  const ofClient = environments?.filter((e) => e.clientId === clientId) ?? [];
  // Sans choix, la plateforme est celle que le client a déjà.
  const [pickedPlatform, setPlatform] = useState<SpecPlatform>();
  const platform = pickedPlatform ?? (all.length && all.every((e) => e.platform === "saviynt") ? "saviynt" : "isc");
  const tenants = all.filter((e) => e.platform === platform);
  const [environmentId, setEnvironmentId] = useState("");
  const environment = tenants.find((e) => e.id === environmentId) ?? (tenants.length === 1 ? tenants[0] : undefined);
  const callsMissing = Boolean(environment?.callsMissing);

  const classifications = [...new Set([...ofClient.map((e) => e.classification), ...(matrices ?? []).map((m) => m.classification)])];
  if (!classifications.length) classifications.push("production");
  const [pickedClassification, setClassification] = useState("");
  const classification = classifications.includes(pickedClassification) ? pickedClassification : (classifications.find((c) => /prod/i.test(c)) ?? classifications[0]);

  const [facts, setFacts] = useState<TenantFacts | null>(null);
  const read = useMutation({ mutationFn: readSpecificationTenant, onSuccess: setFacts, onError: (err) => toast.error(apiError(err, "specifications.start.readFailed")) });
  const create = useCreateSpecification();
  const documentT = i18n.getFixedT(language);
  const matrixFilled = (c: string) => Boolean(matrices?.some((m) => m.classification === c && (m._count?.zones ?? 0) + (m._count?.systems ?? 0) > 0));

  async function onCreate(draft: SpecificationDraft, forClassification: string, forPlatform: SpecPlatform) {
    try {
      const created = await create.mutateAsync({ ...draft, clientId, platform: forPlatform, language, classification: forClassification });
      if (created.matrixKept) toast.info(t("specifications.start.matrixKept"));
      navigate(`/specifications/${created.id}`);
    } catch (err) {
      toast.error(apiError(err, "specifications.start.createFailed"));
    }
  }

  const matrixWarning = (c: string) =>
    matrixFilled(c) && <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("specifications.start.matrixWarning", { classification: c })}</p>;

  if (facts) {
    const draft = draftFromTenant(facts, documentT, language);
    const found: [string, string][] = [
      ["clusters", names(facts.clusters.map((c) => c.name))],
      ["sources", names(facts.sources.map((s) => s.name))],
      ["flows", String(draft.matrix.connections.filter((c) => c.port !== "?").length)],
      ["profiles", names(facts.profiles.map((p) => p.name))],
      ["attributes", String(facts.attributes.length)],
      ["transforms", String(facts.transforms)],
      ["rules", names(facts.customRules)],
      ...lifecycleFindings(facts, t),
      processesFinding(facts, t),
      schedulesFinding(facts, t),
      contractsFinding(facts, t),
      accessFinding(facts, t),
      brandingFinding(facts),
      notificationsFinding(facts, t),
      ...reviewFindings(facts, t),
    ];
    return (
      <div className="space-y-4">
        <PageHeader
          title={t("specifications.review.title")}
          description={t("specifications.review.description", { tenant: facts.tenantName, classification: facts.classification })}
          actions={
            <>
              <Button variant="outline" onClick={() => setFacts(null)}>
                <ArrowLeft /> {t("specifications.review.back")}
              </Button>
              <Button disabled={create.isPending} onClick={() => onCreate(draft, facts.classification, facts.platform)}>
                {t("specifications.review.create")}
              </Button>
            </>
          }
        />
        {matrixWarning(facts.classification)}
        <FailedReads failed={facts.failed} />
        <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
          <FindingsTable platform={facts.platform} rows={found} />
          <CannotSay keys={facts.platform === "saviynt" ? ["zones", "why", "rules", "people", "notRead", "planned"] : ["zones", "why", "people", "delays", "workflows", "roles", "brandAddress", "reviews", "planned"]} />
        </div>
        <p className="text-sm text-muted-foreground">{t("specifications.review.secrets")}</p>
      </div>
    );
  }

  const blocked = !clientId || !specifications || Boolean(existing) || create.isPending || read.isPending;
  return (
    <div className="space-y-4">
      <PageHeader title={t("specifications.start.title")} description={t("specifications.start.description")} />
      <Card>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="spec-client">{t("specifications.start.client")}</Label>
            <SearchableSelect
              id="spec-client"
              className="w-full"
              value={clientId}
              onValueChange={(v) => {
                // Un client actif est déjà choisi dans la barre du haut : en changer ici le change partout.
                if (active) setActive(v);
                else setPicked(v);
              }}
              placeholder={t("specifications.start.clientPlaceholder")}
              options={(clients ?? []).map((c) => ({ value: c.id, label: c.name }))}
            />
            {clients?.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t("specifications.start.noClient")}{" "}
                <Button variant="link" size="inline" render={<Link to="/clients" />}>
                  {t("specifications.start.goToClients")}
                </Button>
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-sm leading-none font-medium">{t("specifications.start.platform")}</p>
            <ToggleGroup aria-label={t("specifications.start.platform")} value={platform} onValueChange={setPlatform}>
              {(["isc", "saviynt"] as const).map((p) => (
                <ToggleGroupItem key={p} value={p}>
                  {t(`specifications.platforms.${p}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {platform === "saviynt" && <p className="text-xs text-muted-foreground">{t("specifications.start.saviyntHint")}</p>}
          </div>
          <div className="space-y-1.5">
            <p className="text-sm leading-none font-medium">{t("specifications.start.language")}</p>
            <ToggleGroup aria-label={t("specifications.start.language")} value={language} onValueChange={setLanguage}>
              {(["en", "fr"] as const).map((l) => (
                <ToggleGroupItem key={l} value={l}>
                  {t(`specifications.languages.${l}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </CardContent>
      </Card>
      {existing && (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          {t("specifications.start.exists")}{" "}
          <Button variant="link" size="inline" render={<Link to={`/specifications/${existing.id}`} />}>
            {t("specifications.start.open")}
          </Button>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("specifications.start.tenantTitle")}</CardTitle>
            <CardDescription>{t("specifications.start.tenantDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="spec-environment">{t("specifications.start.environment")}</Label>
              <SearchableSelect
                id="spec-environment"
                className="w-full"
                disabled={!tenants.length}
                value={environment?.id ?? ""}
                onValueChange={setEnvironmentId}
                placeholder={t("specifications.start.environmentPlaceholder")}
                options={tenants.map((e) => ({ value: e.id, label: `${e.tenantName} (${e.classification})` }))}
              />
              {clientId && ready && !tenants.length && <p className="text-xs text-muted-foreground">{t("specifications.start.noEnvironment", { platform: t(`specifications.platforms.${platform}`) })}</p>}
            </div>
            {environment && callsMissing && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                {t("specifications.start.callsMissing")}{" "}
                <Button variant="link" size="inline" render={<Link to={`/visualizers/isc-identity?env=${environment.id}&tab=calls`} />}>
                  {t("specifications.start.callsMissingAction")}
                </Button>
              </p>
            )}
            <Button disabled={blocked || !environment || callsMissing} onClick={() => read.mutate(environment!.id)}>
              {read.isPending && <Loader2 className="animate-spin" />}
              {t(read.isPending ? "specifications.start.reading" : "specifications.start.read")}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("specifications.start.stepTitle")}</CardTitle>
            <CardDescription>{t("specifications.start.stepDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="spec-classification">{t("specifications.start.classification")}</Label>
              <SearchableSelect id="spec-classification" className="w-full" disabled={!clientId} value={classification} onValueChange={setClassification} options={classifications.map((c) => ({ value: c, label: c }))} />
            </div>
            {matrixWarning(classification)}
            <Button variant="outline" disabled={blocked} onClick={() => onCreate(standardDraft(documentT, platform), classification, platform)}>
              {t("specifications.start.create")}
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge>{t("specifications.sections.architecture")}</Badge>
        <Badge>{t("specifications.sections.contracts")}</Badge>
        <Badge>{t("specifications.sections.access")}</Badge>
        <Badge>{t("specifications.sections.branding")}</Badge>
        <Badge>{t("specifications.sections.identityModel")}</Badge>
        <Badge>{t("specifications.sections.lifecycle")}</Badge>
        <Badge>{t("specifications.sections.processes")}</Badge>
        <Badge>{t("specifications.sections.notifications")}</Badge>
        <Badge>{t("specifications.sections.certifications")}</Badge>
        <Badge>{t("specifications.sections.reporting")}</Badge>
        <Badge>{t("specifications.sections.schedules")}</Badge>
      </div>
    </div>
  );
}
