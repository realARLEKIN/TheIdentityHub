import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClients, useCreateClient } from "@/hooks/useClients";
import { PageHeader } from "@/components/PageHeader";
import { EntityAvatar } from "@/components/EntityAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/EmptyState";
import { Activity, ArrowRight, Loader2, Plus, Upload, Users } from "lucide-react";
import { ApiError, uploadLogo } from "@/lib/api";
import { useConsole } from "@/contexts/console-context";
import { HealthStatusBadge } from "@/components/HealthStatusBadge";
import type { Environnement, HealthReport } from "@/lib/types";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useVisualizerAvailability } from "@/hooks/useVisualizers";
import { EnvironmentShortcuts } from "@/components/EnvironmentShortcuts";
import { cn } from "@/lib/utils";
import { useApiErrorMessage } from "@/lib/i18nMessage";

function NewClientDialog() {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createClient = useCreateClient();

  const createClientSchema = z.object({
    nom: z.string().trim().min(1, t("clients.dialog.nameRequired")),
    description: z.string().trim().optional(),
  });
  type CreateClientForm = z.infer<typeof createClientSchema>;

  const form = useForm<CreateClientForm>({
    resolver: zodResolver(createClientSchema),
    defaultValues: { nom: "", description: "" },
  });

  async function onLogoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { path } = await uploadLogo(file);
      setLogo(path);
    } catch (err) {
      toast.error(apiError(err, "clients.dialog.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function onSubmit(values: CreateClientForm) {
    try {
      const created = await createClient.mutateAsync({ ...values, logo: logo ?? undefined });
      toast.success(t("clients.dialog.createSuccess"));
      form.reset();
      setLogo(null);
      setOpen(false);
      // On enchaîne sur la fiche : créer un client n'est jamais une fin en soi, la suite
      // est toujours de le renseigner (environnements, matrices). Revenir à la liste
      // obligerait à y retrouver le client qu'on vient tout juste de saisir.
      navigate(`/clients/${created.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("clients.dialog.createFailed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus /> {t("clients.newClient")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("clients.dialog.title")}</DialogTitle>
          <DialogDescription>{t("clients.dialog.description")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
          <div className="flex items-center gap-4">
            <EntityAvatar logo={logo} name={form.watch("nom") || "?"} size="lg" />
            <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
              <Upload /> {logo ? t("common.logoReplace") : t("common.logoImport")}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.svg,.webp"
              className="hidden"
              onChange={onLogoSelected}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="nom">{t("clients.dialog.nameLabel")}</Label>
            <Input id="nom" {...form.register("nom")} />
            {form.formState.errors.nom && (
              <p className="text-sm text-destructive">{form.formState.errors.nom.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">{t("clients.dialog.descriptionLabel")}</Label>
            <Textarea id="description" {...form.register("description")} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Environnements montrés sur une carte avant « + N autres » : trois couvrent la plupart des clients. */
const MAX_ENVS_ON_CARD = 3;

export function ClientsListPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("clients.title") }]);
  const { data: clients, isLoading } = useClients();
  const { data: environnements } = useEnvironnements();
  const { data: availability } = useVisualizerAvailability();
  const { runGlobalCheck, isGlobalRunning, results } = useConsole();

  // Environnements de chaque client (actifs d'abord, puis par solution et classification).
  const envsByClient = useMemo(() => {
    const grouped = new Map<string, Environnement[]>();
    for (const env of environnements ?? []) (grouped.get(env.clientId) ?? grouped.set(env.clientId, []).get(env.clientId)!).push(env);
    for (const list of grouped.values()) {
      list.sort((a, b) => Number(b.actif) - Number(a.actif) || (a.solution?.nom ?? "").localeCompare(b.solution?.nom ?? "") || a.classification.localeCompare(b.classification));
    }
    return grouped;
  }, [environnements]);
  const availabilityBySolution = useMemo(() => new Map((availability ?? []).map((a) => [a.solutionId, a])), [availability]);
  // Dernière vérification de santé de chaque environnement (console) : pastille sur sa ligne.
  const healthByEnv = useMemo(() => {
    const map = new Map<string, HealthReport>();
    for (const report of Object.values(results)) if (report.environnementId) map.set(report.environnementId, report);
    return map;
  }, [results]);

  return (
    <div>
      <PageHeader
        title={t("clients.title")}
        description={t("clients.description")}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => runGlobalCheck()} disabled={isGlobalRunning}>
              {isGlobalRunning ? <Loader2 className="animate-spin" /> : <Activity />}
              {t("healthCheck.globalButton")}
            </Button>
            <NewClientDialog />
          </div>
        }
      />

      {isLoading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-48 w-full" />
          ))}
        </div>
      )}

      {!isLoading && clients?.length === 0 && (
        <EmptyState icon={Users} title={t("clients.empty")} description={t("clients.emptyHint")}>
          <NewClientDialog />
        </EmptyState>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clients?.map((client) => {
          const envs = envsByClient.get(client.id) ?? [];
          const shown = envs.slice(0, MAX_ENVS_ON_CARD);
          const extra = envs.length - shown.length;
          const inactive = envs.filter((e) => !e.actif).length;
          const total = client._count?.environnements ?? envs.length;
          return (
            /*
             * La carte n'est plus un lien d'un seul tenant : elle porte des raccourcis (supervision,
             * visualiseur), et un lien ne peut pas en contenir d'autres. Le nom du client et
             * « Ouvrir le client » mènent à sa fiche.
             */
            <Card key={client.id} className="flex h-full flex-col gap-0 py-0 transition-shadow hover:shadow-md">
              <div className="flex items-center gap-3 px-4 pt-4 pb-3">
                <EntityAvatar logo={client.logo} name={client.nom} size="lg" />
                <div className="min-w-0">
                  <Link to={`/clients/${client.id}`} className="font-medium leading-tight underline-offset-4 hover:underline">
                    {client.nom}
                  </Link>
                  <p className="line-clamp-1 text-sm text-muted-foreground">{client.description || t("clients.noDescription")}</p>
                </div>
              </div>
              <CardContent className="flex-1 border-t px-2 py-1.5">
                {envs.length === 0 ? (
                  <div className="flex items-center justify-between gap-2 px-2 py-2 text-sm text-muted-foreground">
                    {t("clients.card.noEnvironment")}
                    <Button render={<Link to={`/clients/${client.id}`} />} variant="outline" size="sm">
                      <Plus /> {t("clients.card.addEnvironment")}
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-0.5">
                    {shown.map((env) => {
                      const health = healthByEnv.get(env.id)?.result.status;
                      return (
                        <li key={env.id} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60", !env.actif && "opacity-55")}>
                          <EntityAvatar logo={env.solution?.logo} name={env.solution?.nom ?? "?"} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Link
                                to={`/clients/${client.id}/environnements/${env.id}`}
                                className="truncate text-sm font-medium underline-offset-4 hover:underline"
                              >
                                {env.solution?.nom}
                              </Link>
                              <span className="shrink-0 rounded-full border px-1.5 text-[11px] leading-4 text-muted-foreground">{env.classification}</span>
                              {env.actif ? (
                                health && <HealthStatusBadge status={health} showLabel={false} />
                              ) : (
                                <span className="shrink-0 rounded-full border px-1.5 text-[11px] leading-4 text-muted-foreground">{t("clients.card.inactive")}</span>
                              )}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">{env.nomTenant}</div>
                          </div>
                          <EnvironmentShortcuts env={env} availability={availabilityBySolution.get(env.solutionId)} variant="icons" />
                        </li>
                      );
                    })}
                    {extra > 0 && (
                      <li>
                        <Link to={`/clients/${client.id}`} className="block px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
                          {t("clients.card.more", { count: extra })}
                        </Link>
                      </li>
                    )}
                  </ul>
                )}
              </CardContent>
              <div className="flex items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-3.5" />
                  {t("clients.environmentCount", { count: total })}
                  {inactive > 0 && ` · ${t("clients.card.inactiveCount", { count: inactive })}`}
                </span>
                <Link to={`/clients/${client.id}`} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
                  {t("clients.card.open")} <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
