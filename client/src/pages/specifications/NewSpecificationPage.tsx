import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useFlowMatrices } from "@/hooks/useFlowMatrix";
import { useCreateSpecification, useSpecifications } from "@/hooks/useSpecifications";
import { useIscEnvironments } from "@/hooks/useVisualizers";
import { readSpecificationTenant } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { draftFromTenant, standardDraft } from "@/lib/specifications/draft";
import type { SpecificationDraft, SpecLanguage, TenantFacts } from "@/lib/specifications/types";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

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
  const { data: iscEnvironments } = useIscEnvironments();
  const { data: matrices } = useFlowMatrices(clientId);
  const ofClient = environments?.filter((e) => e.clientId === clientId) ?? [];
  const tenants = iscEnvironments?.filter((e) => ofClient.some((x) => x.id === e.id)) ?? [];
  const [environmentId, setEnvironmentId] = useState("");
  const environment = tenants.find((e) => e.id === environmentId) ?? (tenants.length === 1 ? tenants[0] : undefined);
  const callsMissing = Boolean(environment?.readiness && environment.readiness.requiredReady < environment.readiness.required);

  const classifications = [...new Set([...ofClient.map((e) => e.classification), ...(matrices ?? []).map((m) => m.classification)])];
  if (!classifications.length) classifications.push("production");
  const [pickedClassification, setClassification] = useState("");
  const classification = classifications.includes(pickedClassification) ? pickedClassification : (classifications.find((c) => /prod/i.test(c)) ?? classifications[0]);

  const [facts, setFacts] = useState<TenantFacts | null>(null);
  const read = useMutation({ mutationFn: readSpecificationTenant, onSuccess: setFacts, onError: (err) => toast.error(apiError(err, "specifications.start.readFailed")) });
  const create = useCreateSpecification();
  const documentT = i18n.getFixedT(language);
  const matrixFilled = (c: string) => Boolean(matrices?.some((m) => m.classification === c && (m._count?.zones ?? 0) + (m._count?.systems ?? 0) > 0));

  async function onCreate(draft: SpecificationDraft, forClassification: string) {
    try {
      const created = await create.mutateAsync({ ...draft, clientId, platform: "isc", language, classification: forClassification });
      if (created.matrixKept) toast.info(t("specifications.start.matrixKept"));
      navigate(`/specifications/${created.id}`);
    } catch (err) {
      toast.error(apiError(err, "specifications.start.createFailed"));
    }
  }

  const matrixWarning = (c: string) =>
    matrixFilled(c) && <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("specifications.start.matrixWarning", { classification: c })}</p>;

  if (facts) {
    const draft = draftFromTenant(facts, documentT);
    const names = (list: string[]) => (list.length ? `${list.length}: ${list.slice(0, 6).join(", ")}${list.length > 6 ? "…" : ""}` : "0");
    const found: [string, string][] = [
      ["clusters", names(facts.clusters.map((c) => c.name))],
      ["sources", names(facts.sources.map((s) => s.name))],
      ["flows", String(draft.matrix.connections.filter((c) => c.port !== "?").length)],
      ["profiles", names(facts.profiles.map((p) => p.name))],
      ["attributes", String(facts.attributes.length)],
      ["transforms", String(facts.transforms)],
      ["rules", names(facts.customRules)],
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
              <Button disabled={create.isPending} onClick={() => onCreate(draft, facts.classification)}>
                {t("specifications.review.create")}
              </Button>
            </>
          }
        />
        {matrixWarning(facts.classification)}
        {facts.failed.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="size-4 text-warning" /> {t("specifications.review.failedTitle")}
            </p>
            <p className="mt-1">{t("specifications.review.failedIntro")}</p>
            <ul className="mt-1 list-disc pl-5">
              {facts.failed.map((k) => (
                <li key={k}>{t(`specifications.review.failed.${k.replaceAll(".", "_")}`)}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  {["read", "found", "becomes"].map((c) => (
                    <TableHead key={c}>{t(`specifications.review.columns.${c}`)}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {found.map(([key, value]) => (
                  <TableRow key={key}>
                    <TableCell className="font-medium whitespace-normal">{t(`specifications.review.rows.${key}`)}</TableCell>
                    <TableCell className="whitespace-normal">{value}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{t(`specifications.review.becomes.${key}`)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="rounded-md border border-warning/40 bg-warning/10 p-4 text-sm">
            <h2 className="font-medium">{t("specifications.review.cannotTitle")}</h2>
            <p className="mt-2">{t("specifications.review.cannotIntro")}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {["zones", "why", "planned"].map((k) => (
                <li key={k}>{t(`specifications.review.cannot.${k}`)}</li>
              ))}
            </ul>
          </div>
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
            <p className="pt-1.5 text-sm">{t("specifications.platforms.isc")}</p>
            <p className="text-xs text-muted-foreground">{t("specifications.start.platformHint")}</p>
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
              {clientId && iscEnvironments && !tenants.length && <p className="text-xs text-muted-foreground">{t("specifications.start.noEnvironment")}</p>}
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
            <Button variant="outline" disabled={blocked} onClick={() => onCreate(standardDraft(documentT), classification)}>
              {t("specifications.start.create")}
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge>{t("specifications.sections.architecture")}</Badge>
        <Badge>{t("specifications.sections.identityModel")}</Badge>
        <span>{t("specifications.sections.later")}:</span>
        {LATER_SECTIONS.map((s) => (
          <Badge key={s} variant="outline" className="text-muted-foreground">
            {t(`specifications.sections.${s}`)}
          </Badge>
        ))}
      </div>
    </div>
  );
}

const LATER_SECTIONS = ["access", "lifecycle", "processes", "reporting", "certifications", "notifications", "branding"];
