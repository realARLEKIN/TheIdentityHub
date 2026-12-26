import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { useSpecificationTenants } from "@/hooks/useSpecifications";
import { readSpecificationTenant } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { useUpdateSysteme } from "@/hooks/useFlowMatrix";
import { platformT, SAVIYNT_FINDINGS } from "@/lib/specifications/platform";
import { accessFinding } from "@/lib/specifications/access";
import { brandingFinding, isReplaceableBrand } from "@/lib/specifications/branding";
import { isReplaceableContract } from "@/lib/specifications/contracts";
import { applianceUpdates, appliancesOf } from "@/lib/specifications/clusters";
import { addressOf, type SpecMatrix } from "@/lib/specifications/document";
import { draftFromTenant, isIp } from "@/lib/specifications/draft";
import { applyReading, contractsFinding, lifecycleFindings, unmatchedTypes, type ReadingPart } from "@/lib/specifications/lifecycle";
import { isReplaceableNotification, notificationsFinding } from "@/lib/specifications/notifications";
import { isReplaceableProcess, processesFinding } from "@/lib/specifications/processes";
import { reviewFindings } from "@/lib/specifications/reviews";
import { isReplaceableRow } from "@/lib/specifications/rows";
import { isReplaceable, schedulesFinding } from "@/lib/specifications/schedules";
import { ACCESS_LISTS, EVENTS, point, REPORT_LISTS, type Specification, type SpecPlatform } from "@/lib/specifications/types";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function FindingsTable({ rows: all, platform }: { rows: [string, string][]; platform: SpecPlatform }) {
  const { t: base } = useTranslation();
  const t = platformT(base, platform);
  const rows = platform === "isc" ? all : all.filter(([key]) => SAVIYNT_FINDINGS.includes(key));
  return (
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
          {rows.map(([key, value]) => (
            <TableRow key={key}>
              <TableCell className="font-medium whitespace-normal">{t(`specifications.review.rows.${key}`)}</TableCell>
              <TableCell className="whitespace-normal">{value}</TableCell>
              <TableCell className="whitespace-normal text-muted-foreground">{t(`specifications.review.becomes.${key}`)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function FailedReads({ failed }: { failed: string[] }) {
  const { t } = useTranslation();
  if (!failed.length) return null;
  return (
    <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4 text-warning" /> {t("specifications.review.failedTitle")}
      </p>
      <p className="mt-1">{t("specifications.review.failedIntro")}</p>
      <ul className="mt-1 list-disc pl-5">
        {failed.map((k) => (
          <li key={k}>{t(`specifications.review.failed.${k.replaceAll(".", "_")}`)}</li>
        ))}
      </ul>
    </div>
  );
}

export function CannotSay({ keys }: { keys: string[] }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-md border border-warning/40 bg-warning/10 p-4 text-sm">
      <h2 className="font-medium">{t("specifications.review.cannotTitle")}</h2>
      <p className="mt-2">{t("specifications.review.cannotIntro")}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {keys.map((k) => (
          <li key={k}>{t(`specifications.review.cannot.${k}`)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Relit un tenant pour une spécification existante : rien n'est remplacé sans avoir été coché. */
export function TenantReading({ spec, matrix, update, onClose }: { spec: Specification; matrix: SpecMatrix; update: SpecificationUpdate; onClose: () => void }) {
  const { t: base, i18n } = useTranslation();
  const t = platformT(base, spec.platform);
  const apiError = useApiErrorMessage();
  const { tenants: all, ready } = useSpecificationTenants(spec.clientId);
  const tenants = all.filter((e) => e.platform === spec.platform);
  const [picked, setPicked] = useState("");
  const environment = tenants.find((e) => e.id === picked) ?? (tenants.length === 1 ? tenants[0] : undefined);

  const { identityModel, lifecycle } = spec.content;
  const size: Record<ReadingPart, number> = {
    states: identityModel.states.length,
    sources: identityModel.attributes.filter((a) => Object.values(a.sources).some(Boolean)).length,
    contracts: spec.content.contracts.filter(isReplaceableContract).length,
    access: ACCESS_LISTS.flatMap((l) => spec.content.access[l]).filter(isReplaceableRow).length,
    certifications: [...spec.content.certifications.campaigns.filter(isReplaceableRow).flatMap((c) => c.rows), ...spec.content.certifications.removals.filter(isReplaceableRow)].length,
    reporting: REPORT_LISTS.flatMap((l) => spec.content.reporting[l]).filter(isReplaceableRow).length,
    branding: spec.content.branding.filter(isReplaceableBrand).flatMap((b) => b.elements).length,
    notifications: spec.content.notifications.items.filter(isReplaceableNotification).length,
    processes: spec.content.processes.filter(isReplaceableProcess).length,
    schedules: spec.content.schedules.filter(isReplaceable).length,
    ...(Object.fromEntries(EVENTS.map((e) => [e, lifecycle[e].flow.steps.length + Object.values(lifecycle[e].typeFlows).reduce((n, f) => n + f.steps.length, 0)])) as Record<(typeof EVENTS)[number], number>),
  };
  const PARTS: ReadingPart[] = spec.platform === "saviynt" ? ["contracts", "sources", ...EVENTS, "schedules"] : ["contracts", "access", "branding", "states", "sources", ...EVENTS, "processes", "notifications", "certifications", "reporting", "schedules"];
  // Coché d'office : ce qui est vide, et les attributs de source, qui ne remplissent que les vides.
  const [chosen, setChosen] = useState<ReadingPart[]>(() => PARTS.filter((p) => p === "sources" || !size[p]));
  const read = useMutation({ mutationFn: readSpecificationTenant, onError: (err) => toast.error(apiError(err, "specifications.start.readFailed")) });
  const updateSystem = useUpdateSysteme(spec.matrixId ?? "");
  const [addresses, setAddresses] = useState(true);
  const draft = useMemo(() => read.data && draftFromTenant(read.data, platformT(i18n.getFixedT(spec.language), spec.platform), spec.language).content, [read.data, i18n, spec.language, spec.platform]);

  if (!read.data || !draft) {
    return (
      <div className="max-w-xl space-y-4 rounded-lg border bg-card p-4">
        <p className="text-sm">{t("specifications.reading.intro")}</p>
        <div className="space-y-1.5">
          <Label htmlFor="reading-environment">{t("specifications.start.environment")}</Label>
          <SearchableSelect id="reading-environment" className="w-full" disabled={!tenants.length} value={environment?.id ?? ""} onValueChange={setPicked} placeholder={t("specifications.start.environmentPlaceholder")} options={tenants.map((e) => ({ value: e.id, label: `${e.tenantName} (${e.classification})` }))} />
          {ready && !tenants.length && <p className="text-xs text-muted-foreground">{t("specifications.start.noEnvironment", { platform: t(`specifications.platforms.${spec.platform}`) })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            <ArrowLeft /> {t("specifications.review.back")}
          </Button>
          <Button type="button" disabled={!environment || read.isPending} onClick={() => read.mutate(environment!.id)}>
            {read.isPending && <Loader2 className="animate-spin" />}
            {t(read.isPending ? "specifications.start.reading" : "specifications.start.read")}
          </Button>
        </div>
      </div>
    );
  }

  /** Rien lu pour cette partie : la choisir effacerait ce qui est écrit. */
  const missing = (p: ReadingPart) => (p === "states" ? !draft.identityModel.states.length : p === "schedules" || p === "contracts" ? !draft[p].length : p === "certifications" ? !read.data.reviews.campaigns && !draft.certifications.removals.length : p === "reporting" ? !read.data.reviews.searches && !read.data.reviews.subscriptions && !read.data.reviews.policies : p === "access" ? !ACCESS_LISTS.some((l) => draft.access[l].some((r) => r.id.startsWith("isc:"))) : p === "branding" ? !draft.branding.some((b) => b.id.startsWith("isc:")) : p === "processes" ? !draft.processes.some((x) => x.id.startsWith("isc:")) : p === "notifications" ? !draft.notifications.items.length && !draft.notifications.standard.length : p !== "sources" && !draft.lifecycle[p].flow.steps.length);
  const { clusters } = spec.content.architecture;
  const without = clusters.flatMap((c) => appliancesOf(matrix, c)).filter((s) => !addressOf(s));
  const found = applianceUpdates(matrix, clusters, read.data);
  const parts = chosen.filter((p) => !missing(p));
  const apply = async () => {
    if (parts.length) update((c) => applyReading(c, draft, parts, read.data.failed.some((k) => /^sav\.|sources\.(list|schedules)|workflows|scheduledSearches|campaignTemplates/.test(k)), read.data.failed.some((k) => /workflows|notification/.test(k)), read.data.failed.some((k) => /workflows|launchers|forms|roles|accessProfiles\.list|governanceGroups|accessRequest/.test(k)), platformT(i18n.getFixedT(spec.language), spec.platform)));
    try {
      if (addresses) for (const { system, name, address } of found) await updateSystem.mutateAsync({ id: system.id, data: { ...(name && { name }), ...(address && (isIp(address) ? { ip: address } : { domain: address })) } });
      // La question posée faute d'adresse n'a plus lieu d'être ; une question réécrite reste.
      const asked = new Set(read.data.clusters.map((c) => platformT(i18n.getFixedT(spec.language), spec.platform)("specifications.draft.unknownAddresses", { cluster: c.name })));
      if (addresses && without.length && without.every((s) => found.some((x) => x.system.id === s.id && x.address))) update((c) => ({ ...c, architecture: { ...c.architecture, clusters: c.architecture.clusters.map((x) => (x.status === "toConfirm" && asked.has(x.question) ? { ...x, ...point("read") } : x)) } }));
      onClose();
    } catch (err) {
      toast.error(apiError(err, "specifications.errors.saveFailed"));
    }
  };
  const unmatched = unmatchedTypes(spec.content, draft);
  return (
    <div className="space-y-4">
      <FailedReads failed={read.data.failed} />
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
        <FindingsTable platform={spec.platform} rows={[...lifecycleFindings(read.data, t), processesFinding(read.data, t), schedulesFinding(read.data, t), contractsFinding(read.data, t), accessFinding(read.data, t), brandingFinding(read.data), notificationsFinding(read.data, t), ...reviewFindings(read.data, t)]} />
        <CannotSay keys={spec.platform === "saviynt" ? ["rules", "people", "urgent", "notRead"] : ["people", "delays", "urgent", "workflows", "roles", "brandAddress", "reviews"]} />
      </div>
      <fieldset className="space-y-3 rounded-lg border bg-card p-4">
        <legend className="sr-only">{t("specifications.reading.choose")}</legend>
        <p className="text-base font-medium" aria-hidden="true">{t("specifications.reading.choose")}</p>
        {(without.length > 0 || found.length > 0) && (
          <div className="flex items-start gap-2 text-sm">
            <Checkbox id="reading-addresses" disabled={!found.length} checked={addresses && found.length > 0} onCheckedChange={(on) => setAddresses(on === true)} />
            <Label htmlFor="reading-addresses" className="flex-wrap font-normal [overflow-wrap:anywhere]">
              <span className="font-medium">{t("specifications.reading.addresses")}</span>
              <span className="text-muted-foreground">{found.length ? found.map((x) => [x.name ? `${x.system.name} → ${x.name}` : x.system.name, x.address].filter(Boolean).join(": ")).join(", ") : t("specifications.reading.noAddress")}</span>
            </Label>
          </div>
        )}
        {PARTS.map((p) => (
          <div key={p} className="flex items-start gap-2 text-sm">
            <Checkbox id={`reading-${p}`} disabled={missing(p)} checked={chosen.includes(p) && !missing(p)} onCheckedChange={(on) => setChosen((list) => (on ? [...list, p] : list.filter((x) => x !== p)))} />
            <Label htmlFor={`reading-${p}`} className="flex-wrap font-normal">
              <span className="font-medium">{t(p === "schedules" || p === "contracts" || p === "access" || p === "branding" || p === "certifications" || p === "reporting" || p === "notifications" || p === "processes" ? `specifications.sections.${p}` : p === "states" || p === "sources" ? `specifications.reading.${p}` : `specifications.events.${p}`)}</span>
              <span className={size[p] && p !== "sources" && !missing(p) ? "text-warning" : "text-muted-foreground"}>{missing(p) ? t("specifications.reading.nothing") : p === "sources" ? t("specifications.reading.fillsBlanks") : size[p] ? t("specifications.reading.replaces", { count: size[p] }) : t("specifications.reading.empty")}</span>
            </Label>
          </div>
        ))}
        {unmatched.length > 0 && <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("specifications.reading.unmatched", { names: unmatched.join(", ") })}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            <ArrowLeft /> {t("specifications.review.back")}
          </Button>
          <Button
            type="button"
            disabled={(!parts.length && !(addresses && found.length)) || updateSystem.isPending}
            onClick={() => void apply()}
          >
            {t("specifications.reading.apply")}
          </Button>
        </div>
      </fieldset>
    </div>
  );
}
