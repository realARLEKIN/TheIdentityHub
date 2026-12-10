import { useEffect, useState } from "react";
import { useDirtySnapshot, useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useAuthMethod, useCreateAuthMethod, useUpdateAuthMethod } from "@/hooks/useAuthMethods";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";
import type { AuthDefinition, BodyType, Champ, HttpMethod } from "@/lib/types";

type Mode = AuthDefinition["mode"];
type RequestHeader = { name: string; value_template: string };

const METHOD_OPTIONS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function emptyChamp(): Champ {
  return { key: "", label: "", secret: false };
}

function emptyRequestHeader(): RequestHeader {
  return { name: "", value_template: "" };
}

export function AdminAuthMethodFormPage() {
  const { t } = useTranslation();
  const { authMethodId } = useParams<{ authMethodId?: string }>();
  const isEdit = !!authMethodId;
  const navigate = useNavigate();

  const MODE_OPTIONS: { value: Mode; label: string }[] = [
    { value: "token_request", label: t("admin.authMethods.modes.tokenRequestAdvanced") },
    { value: "basic", label: t("admin.authMethods.modes.basic") },
    { value: "custom", label: t("admin.authMethods.modes.customFreeHeaders") },
  ];

  const BODY_TYPE_OPTIONS: { value: BodyType; label: string }[] = [
    { value: "none", label: t("admin.authMethods.bodyTypes.none") },
    { value: "json", label: t("admin.authMethods.bodyTypes.json") },
    { value: "form_urlencoded", label: t("admin.authMethods.bodyTypes.formUrlencoded") },
  ];

  const { data: authMethod, isLoading } = useAuthMethod(authMethodId);
  const createAuthMethod = useCreateAuthMethod();
  const updateAuthMethod = useUpdateAuthMethod(authMethodId ?? "");

  const [name, setNom] = useState("");
  const [mode, setMode] = useState<Mode>("basic");
  const [fields, setChamps] = useState<Champ[]>([emptyChamp()]);

  // mode: token_request
  const [method, setMethod] = useState<HttpMethod>("POST");
  const [path, setPath] = useState("/oauth/token");
  const [requestHeaders, setRequestHeaders] = useState<RequestHeader[]>([]);
  const [bodyType, setBodyType] = useState<BodyType>("json");
  const [bodyTemplate, setBodyTemplate] = useState('{"username":"{username}","password":"{password}"}');
  const [tokenPath, setTokenPath] = useState("access_token");
  const [expiresInPath, setExpiresInPath] = useState("");
  const [defaultTtlSeconds, setDefaultTtlSeconds] = useState("3600");

  // mode: token_request / basic
  const [injectionHeader, setInjectionHeader] = useState("Authorization");
  const [injectionValueTemplate, setInjectionValueTemplate] = useState("");

  // mode: custom
  const [customHeaders, setCustomHeaders] = useState<RequestHeader[]>([{ name: "", value_template: "" }]);

  // Endpoint de test optionnel (health check), commun à tous les modes
  const [healthEnabled, setHealthEnabled] = useState(false);
  const [healthMethod, setHealthMethod] = useState<"GET" | "HEAD" | "POST">("GET");
  const [healthPath, setHealthPath] = useState("");
  const [healthExpectedStatus, setHealthExpectedStatus] = useState("");

  useEffect(() => {
    if (!authMethod) return;
    setNom(authMethod.name);
    const def = authMethod.definition;
    setMode(def.mode);
    setChamps(def.fields);
    if (def.mode === "token_request") {
      setMethod(def.token_request.method);
      setPath(def.token_request.path);
      setRequestHeaders(def.token_request.headers);
      setBodyType(def.token_request.body_type);
      setBodyTemplate(def.token_request.body_template ?? "");
      setTokenPath(def.token_extraction.token_path);
      setExpiresInPath(def.token_extraction.expires_in_path ?? "");
      setDefaultTtlSeconds(
        def.token_extraction.default_ttl_seconds ? String(def.token_extraction.default_ttl_seconds) : ""
      );
      setInjectionHeader(def.injection.header);
      setInjectionValueTemplate(def.injection.value_template);
    } else if (def.mode === "basic") {
      setInjectionHeader(def.injection.header);
      setInjectionValueTemplate(def.injection.value_template);
    } else {
      setCustomHeaders(def.injection.headers);
    }
    if (def.health_check) {
      setHealthEnabled(true);
      setHealthMethod(def.health_check.method);
      setHealthPath(def.health_check.path);
      setHealthExpectedStatus(def.health_check.expected_status ? String(def.health_check.expected_status) : "");
    }
  }, [authMethod]);

  useSetBreadcrumb([
    { label: t("nav.configuration") },
    { label: t("nav.authMethods"), href: "/admin/auth-methods" },
    { label: isEdit ? authMethod?.name ?? "…" : t("admin.authMethods.form.titleNew") },
  ]);

  function updateChamp(index: number, patch: Partial<Champ>) {
    setChamps((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }
  function removeChamp(index: number) {
    setChamps((prev) => prev.filter((_, i) => i !== index));
  }
  function addChamp() {
    setChamps((prev) => [...prev, emptyChamp()]);
  }

  function updateRequestHeader(index: number, patch: Partial<RequestHeader>) {
    setRequestHeaders((prev) => prev.map((h, i) => (i === index ? { ...h, ...patch } : h)));
  }
  function removeRequestHeader(index: number) {
    setRequestHeaders((prev) => prev.filter((_, i) => i !== index));
  }
  function addRequestHeader() {
    setRequestHeaders((prev) => [...prev, emptyRequestHeader()]);
  }

  function updateCustomHeader(index: number, patch: Partial<RequestHeader>) {
    setCustomHeaders((prev) => prev.map((h, i) => (i === index ? { ...h, ...patch } : h)));
  }
  function removeCustomHeader(index: number) {
    setCustomHeaders((prev) => prev.filter((_, i) => i !== index));
  }
  function addCustomHeader() {
    setCustomHeaders((prev) => [...prev, emptyRequestHeader()]);
  }

  function buildHealthCheck(): AuthDefinition["health_check"] {
    if (!healthEnabled || !healthPath.trim()) return undefined;
    return {
      path: healthPath.trim(),
      method: healthMethod,
      expected_status: healthExpectedStatus.trim() ? Number(healthExpectedStatus) : undefined,
    };
  }

  function buildDefinition(): AuthDefinition {
    const health_check = buildHealthCheck();
    if (mode === "token_request") {
      return {
        mode,
        fields,
        token_request: {
          method,
          path,
          headers: requestHeaders,
          body_type: bodyType,
          body_template: bodyType === "none" ? undefined : bodyTemplate,
        },
        token_extraction: {
          token_path: tokenPath,
          expires_in_path: expiresInPath.trim() || undefined,
          default_ttl_seconds: defaultTtlSeconds.trim() ? Number(defaultTtlSeconds) : undefined,
        },
        injection: { header: injectionHeader, value_template: injectionValueTemplate },
        health_check,
      };
    }
    if (mode === "basic") {
      return { mode, fields, injection: { header: injectionHeader, value_template: injectionValueTemplate }, health_check };
    }
    return { mode, fields, injection: { headers: customHeaders }, health_check };
  }

  const formState = JSON.stringify({ name, mode, fields, method, path, requestHeaders, bodyType, bodyTemplate, tokenPath, expiresInPath, defaultTtlSeconds, injectionHeader, injectionValueTemplate, customHeaders, healthEnabled, healthMethod, healthPath, healthExpectedStatus });
  const { dirty, reset } = useDirtySnapshot(formState, !isEdit || !!authMethod);
  const unsaved = useUnsavedChanges(dirty);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { name, definition: buildDefinition() };

    try {
      if (isEdit) {
        await updateAuthMethod.mutateAsync(payload);
        reset();
        toast.success(t("admin.authMethods.form.updateSuccess"));
      } else {
        const created = await createAuthMethod.mutateAsync(payload);
        toast.success(t("admin.authMethods.form.createSuccess"));
        unsaved.skip();
        navigate(`/admin/auth-methods/${created.id}`);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("admin.authMethods.form.saveFailed"));
    }
  }

  if (isEdit && isLoading) return <Skeleton className="h-96 w-full" />;

  const isSubmitting = createAuthMethod.isPending || updateAuthMethod.isPending;

  return (
    <div className="max-w-3xl space-y-6">
      {unsaved.dialog}
      <PageHeader title={isEdit ? t("admin.authMethods.form.titleEdit") : t("admin.authMethods.form.titleNew")} />

      <form className="space-y-6" onSubmit={onSubmit}>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("admin.authMethods.form.generalTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">{t("admin.authMethods.form.nameLabel")}</Label>
              <Input
                id="name"
                placeholder={t("admin.authMethods.form.namePlaceholder")}
                value={name}
                onChange={(e) => setNom(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mode">{t("admin.authMethods.form.modeLabel")}</Label>
              <SearchableSelect
                id="mode"
                value={mode}
                onValueChange={(v) => setMode(v as Mode)}
                className="w-full"
                options={MODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">{t("admin.authMethods.form.fieldsTitle")}</CardTitle>
            <Button type="button" size="sm" variant="outline" onClick={addChamp}>
              <Plus /> {t("admin.authMethods.form.addField")}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {fields.map((field, index) => (
              <div key={index} className="flex items-end gap-3 rounded-md border p-3">
                <div className="flex-1 space-y-2">
                  <Label>{t("admin.authMethods.form.fieldKeyLabel")}</Label>
                  <Input
                    placeholder={t("admin.authMethods.form.fieldKeyPlaceholder")}
                    value={field.key}
                    onChange={(e) => updateChamp(index, { key: e.target.value })}
                    required
                  />
                </div>
                <div className="flex-1 space-y-2">
                  <Label>{t("admin.authMethods.form.fieldLabelLabel")}</Label>
                  <Input
                    placeholder={t("admin.authMethods.form.fieldLabelPlaceholder")}
                    value={field.label}
                    onChange={(e) => updateChamp(index, { label: e.target.value })}
                    required
                  />
                </div>
                <div className="flex items-center gap-2 pb-2">
                  <Switch
                    checked={field.secret}
                    onCheckedChange={(secret) => updateChamp(index, { secret })}
                    id={`secret-${index}`}
                  />
                  <Label htmlFor={`secret-${index}`}>{t("admin.authMethods.form.secretLabel")}</Label>
                </div>
                <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeChamp(index)}
                  disabled={fields.length === 1}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        {mode === "token_request" && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("admin.authMethods.form.requestTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-3">
                <div className="w-32 space-y-2">
                  <Label>{t("admin.authMethods.form.methodLabel")}</Label>
                  <SearchableSelect aria-label={t("admin.authMethods.form.methodLabel")}
                    value={method}
                    onValueChange={(v) => setMethod(v as HttpMethod)}
                    className="w-full"
                    options={METHOD_OPTIONS.map((m) => ({ value: m, label: m }))}
                  />
                </div>
                <div className="flex-1 space-y-2">
                  <Label>{t("admin.authMethods.form.pathLabel")}</Label>
                  <Input
                    placeholder={t("admin.authMethods.form.pathPlaceholder")}
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>{t("admin.authMethods.form.additionalHeadersLabel")}</Label>
                  <Button type="button" size="sm" variant="outline" onClick={addRequestHeader}>
                    <Plus /> {t("admin.authMethods.form.addHeader")}
                  </Button>
                </div>
                {requestHeaders.map((header, index) => (
                  <div key={index} className="flex items-end gap-3 rounded-md border p-3">
                    <div className="flex-1 space-y-2">
                      <Label>{t("admin.authMethods.form.headerLabel")}</Label>
                      <Input
                        placeholder={t("admin.authMethods.form.headerPlaceholder")}
                        value={header.name}
                        onChange={(e) => updateRequestHeader(index, { name: e.target.value })}
                      />
                    </div>
                    <div className="flex-1 space-y-2">
                      <Label>{t("admin.authMethods.form.valueTemplateLabel")}</Label>
                      <Input
                        placeholder="{tenant_code}"
                        value={header.value_template}
                        onChange={(e) => updateRequestHeader(index, { value_template: e.target.value })}
                      />
                    </div>
                    <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")} type="button" variant="ghost" size="icon" onClick={() => removeRequestHeader(index)}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <Label>{t("admin.authMethods.form.bodyTypeLabel")}</Label>
                <SearchableSelect aria-label={t("admin.authMethods.form.bodyTypeLabel")}
                  value={bodyType}
                  onValueChange={(v) => setBodyType(v as BodyType)}
                  className="w-56"
                  options={BODY_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                />
              </div>

              {bodyType !== "none" && (
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.bodyContentLabel")}</Label>
                  <Textarea
                    className="font-mono text-sm"
                    rows={4}
                    placeholder={
                      bodyType === "json"
                        ? '{"username":"{username}","password":"{password}"}'
                        : "grant_type=client_credentials&client_id={client_id}&client_secret={client_secret}"
                    }
                    value={bodyTemplate}
                    onChange={(e) => setBodyTemplate(e.target.value)}
                    required
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {mode === "token_request" && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("admin.authMethods.form.extractionTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t("admin.authMethods.form.tokenPathLabel")}</Label>
                <Input
                  placeholder={t("admin.authMethods.form.tokenPathPlaceholder")}
                  value={tokenPath}
                  onChange={(e) => setTokenPath(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.expiresPathLabel")}</Label>
                  <Input
                    placeholder={t("admin.authMethods.form.expiresPathPlaceholder")}
                    value={expiresInPath}
                    onChange={(e) => setExpiresInPath(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.defaultTtlLabel")}</Label>
                  <Input
                    type="number"
                    min={1}
                    placeholder="3600"
                    value={defaultTtlSeconds}
                    onChange={(e) => setDefaultTtlSeconds(e.target.value)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("admin.authMethods.form.injectionTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {(mode === "token_request" || mode === "basic") && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.headerLabel")}</Label>
                  <Input
                    placeholder={t("admin.authMethods.form.injectionHeaderPlaceholder")}
                    value={injectionHeader}
                    onChange={(e) => setInjectionHeader(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.valueTemplateLabel")}</Label>
                  <Input
                    placeholder={mode === "basic" ? "Basic {{base64(username:password)}}" : "Bearer {access_token}"}
                    value={injectionValueTemplate}
                    onChange={(e) => setInjectionValueTemplate(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            {mode === "custom" && (
              <div className="space-y-3">
                {customHeaders.map((header, index) => (
                  <div key={index} className="flex items-end gap-3 rounded-md border p-3">
                    <div className="flex-1 space-y-2">
                      <Label>{t("admin.authMethods.form.headerLabel")}</Label>
                      <Input
                        placeholder={t("admin.authMethods.form.customHeaderPlaceholder")}
                        value={header.name}
                        onChange={(e) => updateCustomHeader(index, { name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="flex-1 space-y-2">
                      <Label>{t("admin.authMethods.form.valueTemplateLabel")}</Label>
                      <Input
                        placeholder="{api_key}"
                        value={header.value_template}
                        onChange={(e) => updateCustomHeader(index, { value_template: e.target.value })}
                        required
                      />
                    </div>
                    <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeCustomHeader(index)}
                      disabled={customHeaders.length === 1}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={addCustomHeader}>
                  <Plus /> {t("admin.authMethods.form.addHeader")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("admin.authMethods.form.healthCheck.title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <Switch id="health-enabled" checked={healthEnabled} onCheckedChange={setHealthEnabled} />
              <div className="space-y-1">
                <Label htmlFor="health-enabled">{t("admin.authMethods.form.healthCheck.enableLabel")}</Label>
                <p className="text-xs text-muted-foreground">{t("admin.authMethods.form.healthCheck.hint")}</p>
              </div>
            </div>
            {healthEnabled && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[8rem_1fr_8rem]">
                <div className="space-y-2">
                  <Label>{t("admin.authMethods.form.healthCheck.methodLabel")}</Label>
                  <SearchableSelect aria-label={t("admin.authMethods.form.healthCheck.methodLabel")}
                    value={healthMethod}
                    onValueChange={(v) => setHealthMethod(v as "GET" | "HEAD" | "POST")}
                    className="w-full"
                    options={["GET", "HEAD", "POST"].map((m) => ({ value: m, label: m }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="health-path">{t("admin.authMethods.form.healthCheck.pathLabel")}</Label>
                  <Input
                    id="health-path"
                    placeholder="/api/v5/health"
                    value={healthPath}
                    onChange={(e) => setHealthPath(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="health-status">{t("admin.authMethods.form.healthCheck.expectedStatusLabel")}</Label>
                  <Input
                    id="health-status"
                    inputMode="numeric"
                    placeholder="200"
                    value={healthExpectedStatus}
                    onChange={(e) => setHealthExpectedStatus(e.target.value)}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" disabled={isSubmitting}>
            {isEdit ? t("admin.authMethods.form.save") : t("admin.authMethods.form.create")}
          </Button>
        </div>
      </form>
    </div>
  );
}
