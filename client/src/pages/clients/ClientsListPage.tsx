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
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Activity, Loader2, Plus, Upload, Users } from "lucide-react";
import { ApiError, uploadLogo } from "@/lib/api";
import { useConsole } from "@/contexts/console-context";
import { HealthStatusBadge } from "@/components/HealthStatusBadge";
import type { HealthReport } from "@/lib/types";

function NewClientDialog() {
  const { t } = useTranslation();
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
      toast.error(err instanceof ApiError ? err.message : t("clients.dialog.uploadFailed"));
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

export function ClientsListPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("clients.title") }]);
  const { data: clients, isLoading } = useClients();
  const { runGlobalCheck, isGlobalRunning, results } = useConsole();

  // Les rapports portent l'identité de l'environnement : on les regroupe par client
  // pour rendre le résultat lisible dans la tuile, sans dépendre de la console.
  const reportsByClient = useMemo(() => {
    const grouped: Record<string, HealthReport[]> = {};
    for (const report of Object.values(results)) {
      if (!report.clientId) continue;
      (grouped[report.clientId] ??= []).push(report);
    }
    for (const list of Object.values(grouped)) {
      list.sort((a, b) => a.classification.localeCompare(b.classification));
    }
    return grouped;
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
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      )}

      {!isLoading && clients?.length === 0 && (
        <div className="rounded-lg border py-16 text-center text-muted-foreground">{t("clients.empty")}</div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clients?.map((client) => (
          <Link key={client.id} to={`/clients/${client.id}`} className="block">
            <Card className="h-full transition-shadow hover:shadow-md">
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div className="flex items-center gap-3">
                  <EntityAvatar logo={client.logo} name={client.nom} size="lg" />
                  <div>
                    <p className="font-medium leading-tight">{client.nom}</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
                  {client.description || t("clients.noDescription")}
                </p>
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Users className="size-4" />
                  {t("clients.environmentCount", { count: client._count?.environnements ?? 0 })}
                </div>

                {/* Résultats de la dernière vérification : visibles directement dans la tuile,
                    sans obliger à dépouiller la console. */}
                {(reportsByClient[client.id]?.length ?? 0) > 0 && (
                  <ul className="space-y-1 border-t pt-2">
                    {reportsByClient[client.id].map((report) => (
                      <li key={report.environnementId} className="flex items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate text-muted-foreground">
                          {[report.solutionNom, report.classification].filter(Boolean).join(" · ")}
                        </span>
                        <HealthStatusBadge status={report.result.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
