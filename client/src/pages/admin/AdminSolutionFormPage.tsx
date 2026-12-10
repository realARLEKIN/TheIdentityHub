import { useEffect, useRef, useState } from "react";
import { useDirtySnapshot, useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useAuthMethods } from "@/hooks/useAuthMethods";
import { useCreateSolution, useSolution, useUpdateSolution } from "@/hooks/useSolutions";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { SearchableSelect } from "@/components/SearchableSelect";
import { VISUALIZERS, VISUALIZER_KEYS } from "@/lib/visualizerRegistry";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, uploadLogo } from "@/lib/api";
import { useApiErrorMessage } from "@/lib/i18nMessage";

export function AdminSolutionFormPage() {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { solutionId } = useParams<{ solutionId?: string }>();
  const isEdit = !!solutionId;
  const navigate = useNavigate();

  const { data: solution, isLoading } = useSolution(solutionId);
  const { data: authMethods } = useAuthMethods();
  const createSolution = useCreateSolution();
  const updateSolution = useUpdateSolution(solutionId ?? "");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setNom] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [formatUrlTenant, setFormatUrlTenant] = useState("");
  const [formatUrlApi, setFormatUrlApi] = useState("");
  const [authMethodId, setAuthMethodId] = useState("");
  const [visualizer, setVisualizer] = useState<string>("none");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!solution) return;
    setNom(solution.name);
    setLogo(solution.logo);
    setFormatUrlTenant(solution.formatUrlTenant);
    setFormatUrlApi(solution.formatUrlApi);
    setAuthMethodId(solution.authMethodId);
    setVisualizer(solution.visualizer ?? "none");
  }, [solution]);

  useSetBreadcrumb([
    { label: t("nav.configuration") },
    { label: t("nav.solutions"), href: "/admin/solutions" },
    { label: isEdit ? solution?.name ?? "…" : t("admin.solutions.form.titleNew") },
  ]);

  async function onLogoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { path } = await uploadLogo(file);
      setLogo(path);
    } catch (err) {
      toast.error(apiError(err, "admin.solutions.form.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const formState = JSON.stringify({ name, logo, formatUrlTenant, formatUrlApi, authMethodId, visualizer });
  const { dirty, reset } = useDirtySnapshot(formState, !isEdit || !!solution);
  const unsaved = useUnsavedChanges(dirty);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { name, logo: logo ?? undefined, formatUrlTenant, formatUrlApi, authMethodId, visualizer: visualizer === "none" ? null : visualizer };

    try {
      if (isEdit) {
        await updateSolution.mutateAsync(payload);
        reset();
        toast.success(t("admin.solutions.form.updateSuccess"));
      } else {
        const created = await createSolution.mutateAsync(payload);
        toast.success(t("admin.solutions.form.createSuccess"));
        unsaved.skip();
        navigate(`/admin/solutions/${created.id}`);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.solutions.form.saveFailed"));
    }
  }

  if (isEdit && isLoading) return <Skeleton className="h-96 w-full" />;

  const isSubmitting = createSolution.isPending || updateSolution.isPending;

  return (
    <div className="max-w-2xl">
      {unsaved.dialog}
      <PageHeader title={isEdit ? t("admin.solutions.form.titleEdit") : t("admin.solutions.form.titleNew")} />

      <Card>
        <CardContent>
          <form className="space-y-5" onSubmit={onSubmit}>
            <div className="flex items-center gap-4">
              <div className="flex size-14 items-center justify-center rounded-md border bg-muted shrink-0">
                {logo ? (
                  <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-xs text-muted-foreground">{t("admin.solutions.form.logoPlaceholder")}</span>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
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
              <Label htmlFor="name">{t("admin.solutions.form.nameLabel")}</Label>
              <Input id="name" value={name} onChange={(e) => setNom(e.target.value)} required />
            </div>

            <div className="space-y-2">
              <Label htmlFor="formatUrlTenant">{t("admin.solutions.form.tenantUrlLabel")}</Label>
              <Input
                id="formatUrlTenant"
                placeholder="https://{tenant}.identitynow.com"
                value={formatUrlTenant}
                onChange={(e) => setFormatUrlTenant(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="formatUrlApi">{t("admin.solutions.form.apiUrlLabel")}</Label>
              <Input
                id="formatUrlApi"
                placeholder="https://{tenant}.api.identitynow.com"
                value={formatUrlApi}
                onChange={(e) => setFormatUrlApi(e.target.value)}
                required
              />
              {/* Les marqueurs disponibles, rappelés ici : c'est le seul endroit d'où {demo}
                  peut être activé pour une solution, et rien d'autre ne l'annonce. */}
              <p className="text-xs text-muted-foreground">{t("admin.solutions.form.urlPlaceholdersHint")}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="authMethod">{t("admin.solutions.form.authMethodLabel")}</Label>
              <SearchableSelect
                id="authMethod"
                value={authMethodId}
                onValueChange={setAuthMethodId}
                className="w-full"
                placeholder={t("admin.solutions.form.authMethodPlaceholder")}
                options={(authMethods ?? []).map((am) => ({ value: am.id, label: am.name }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="visualizer">{t("admin.solutions.form.visualizerLabel")}</Label>
              <SearchableSelect
                id="visualizer"
                value={visualizer}
                onValueChange={setVisualizer}
                className="w-full"
                options={[
                  { value: "none", label: t("admin.solutions.form.visualizerNone") },
                  ...VISUALIZER_KEYS.map((k) => ({ value: k, label: t(VISUALIZERS[k].labelKey) })),
                ]}
              />
              <p className="text-xs text-muted-foreground">{t("admin.solutions.form.visualizerHint")}</p>
            </div>

            <div className="flex justify-end border-t pt-4">
              <Button type="submit" disabled={isSubmitting || !authMethodId}>
                {isEdit ? t("admin.solutions.form.save") : t("admin.solutions.form.create")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
