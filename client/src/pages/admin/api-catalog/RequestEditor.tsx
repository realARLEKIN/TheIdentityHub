import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import {
  useCreateApiRequest,
  useDeleteApiRequest,
  useDuplicateApiRequest,
  useUpdateApiRequest,
} from "@/hooks/useApiCatalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { DuplicateButton } from "@/components/DuplicateButton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { flattenFolderTree } from "@/lib/apiCatalog/folderTree";
import { cn } from "@/lib/utils";
import type {
  ApiBodyType,
  ApiCapability,
  ApiMethod,
  ApiPagination,
  ApiParamType,
  ApiRequest,
  ApiRequestDraft,
  ApiRequestFolder,
  ApiRequestHeader,
  ApiRequestParam,
  ApiRequestQueryParam,
  CapabilityImplementer,
  Environment,
} from "@/lib/types";
import { buildFormTemplate, parseFormTemplate, type FormPair } from "@/lib/formUrlEncoded";
import { useSettings } from "@/hooks/useSettings";
import { CapabilityPicker } from "../api-capabilities/CapabilityPicker";
import { MethodBadge } from "./MethodBadge";
import { RequestRunner } from "./RequestRunner";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChanges";
import { SaveButton } from "@/components/SaveButton";

const METHODS: ApiMethod[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
const BODY_TYPES: ApiBodyType[] = ["none", "json", "form_urlencoded", "multipart"];

/** Corps édités en paires clé/valeur (même format stocké pour les deux). */
function isPairBody(bodyType: ApiBodyType): boolean {
  return bodyType === "form_urlencoded" || bodyType === "multipart";
}
const PARAM_TYPES: ApiParamType[] = ["string", "number", "boolean", "file", "json"];
const PAGINATION_MODES: ApiPagination["mode"][] = ["none", "offset_limit", "next_link"];
const NONE = "__none__";

type FreeRow = { key: string; value: string };

type DraftState = {
  name: string;
  description: string;
  folderId: string | null;
  capabilityId: string | null;
  method: ApiMethod;
  pathTemplate: string;
  expectedStatus: string;
  /** "" = suivre la config globale, "always" / "never" = surcharge explicite. */
  confirmMode: "inherit" | "always" | "never";
  headers: ApiRequestHeader[];
  queryParams: ApiRequestQueryParam[];
  bodyType: ApiBodyType;
  /** Corps JSON brut. Pour form_urlencoded, c'est `formPairs` qui fait foi. */
  bodyTemplate: string;
  /** Corps form_urlencoded, édité en paires pour empêcher tout caractère parasite. */
  formPairs: FormPair[];
  params: ApiRequestParam[];
  pagination: ApiPagination;
  rootPath: string;
  mapping: Record<string, string>;
  freeRows: FreeRow[];
};

function confirmModeToValue(mode: DraftState["confirmMode"]): boolean | null {
  if (mode === "inherit") return null;
  return mode === "always";
}

/**
 * Changement de type de corps. On récupère la saisie existante au lieu de la perdre :
 * un corps `a=b&c=d` tapé en texte libre se relit en paires, et inversement les paires
 * se re-sérialisent si l'on repasse en JSON — l'utilisateur garde la main sur son contenu.
 */
function switchBodyType(draft: DraftState, bodyType: ApiBodyType): Partial<DraftState> {
  if (bodyType === draft.bodyType) return { bodyType };
  // D'un corps en paires à l'autre (urlencoded ↔ multipart), les paires restent telles quelles.
  if (isPairBody(bodyType) && isPairBody(draft.bodyType)) return { bodyType };
  if (isPairBody(bodyType)) {
    return { bodyType, formPairs: parseFormTemplate(draft.bodyTemplate), bodyTemplate: "" };
  }
  if (isPairBody(draft.bodyType)) {
    return { bodyType, bodyTemplate: buildFormTemplate(draft.formPairs), formPairs: [] };
  }
  return { bodyType };
}

function initialDraft(request: ApiRequest | null): DraftState {
  if (!request) {
    return {
      name: "",
      description: "",
      folderId: null,
      capabilityId: null,
      method: "GET",
      pathTemplate: "",
      expectedStatus: "",
      confirmMode: "inherit",
      headers: [],
      queryParams: [],
      bodyType: "none",
      bodyTemplate: "",
      formPairs: [],
      params: [],
      pagination: { mode: "none" },
      rootPath: "",
      mapping: {},
      freeRows: [],
    };
  }
  return {
    name: request.name,
    description: request.description ?? "",
    folderId: request.folderId,
    capabilityId: request.capabilityId,
    method: request.method,
    pathTemplate: request.pathTemplate,
    expectedStatus: request.expectedStatus != null ? String(request.expectedStatus) : "",
    confirmMode:
      request.requiresConfirmation === null || request.requiresConfirmation === undefined
        ? "inherit"
        : request.requiresConfirmation
          ? "always"
          : "never",
    headers: request.headers.map((h) => ({ ...h })),
    queryParams: request.queryParams.map((q) => ({ ...q })),
    bodyType: request.bodyType,
    bodyTemplate: isPairBody(request.bodyType) ? "" : (request.bodyTemplate ?? ""),
    formPairs: isPairBody(request.bodyType) ? parseFormTemplate(request.bodyTemplate ?? "") : [],
    params: request.params.map((p) => ({ ...p })),
    pagination: request.pagination,
    rootPath: request.extraction.rootPath,
    mapping: { ...request.extraction.mapping },
    freeRows: Object.entries(request.extraction.mapping).map(([key, value]) => ({ key, value })),
  };
}

function joinUrl(base: string, path: string): string {
  if (!base && !path) return "";
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function defaultPagination(mode: ApiPagination["mode"]): ApiPagination {
  if (mode === "offset_limit") {
    return { mode, offsetParam: "offset", limitParam: "limit", pageSize: 250, startOffset: 0 };
  }
  if (mode === "next_link") return { mode, nextPath: "" };
  return { mode: "none" };
}

export function RequestEditor({
  solutionId,
  solutionApiUrl,
  solutionName,
  request,
  folders,
  capabilities,
  environments,
  onSaved,
  onDeleted,
}: {
  solutionId: string;
  solutionApiUrl: string;
  solutionName: string;
  request: ApiRequest | null;
  folders: ApiRequestFolder[];
  capabilities: ApiCapability[];
  environments: Environment[];
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const getErrorMessage = useApiErrorMessage();
  const isEdit = !!request;
  const [draft, setDraft] = useState<DraftState>(() => initialDraft(request));
  const [runnerOpen, setRunnerOpen] = useState(true);
  const initialSnapshot = useRef(JSON.stringify(initialDraft(request)));

  const createRequest = useCreateApiRequest(solutionId);
  const updateRequest = useUpdateApiRequest(solutionId);
  const deleteRequest = useDeleteApiRequest(solutionId);
  const duplicateRequest = useDuplicateApiRequest(solutionId);

  const dirty = JSON.stringify(draft) !== initialSnapshot.current;

  function patch(p: Partial<DraftState>) {
    setDraft((prev) => ({ ...prev, ...p }));
  }

  const selectedCapability = useMemo(
    () => capabilities.find((c) => c.id === draft.capabilityId) ?? null,
    [capabilities, draft.capabilityId]
  );

  /**
   * Cette requête, proposée à la détection de contrat depuis la boîte « capability ».
   *
   * Seulement une fois ENREGISTRÉE et sans modification en attente : l'échantillonnage
   * rejoue la requête telle qu'elle est en base, pas le brouillon à l'écran. La proposer
   * pendant l'édition ferait détecter le contrat d'une version que l'utilisateur ne voit
   * plus.
   */
  const candidatDetection: CapabilityImplementer | undefined =
    isEdit && request && !dirty
      ? {
          id: request.id,
          name: request.name,
          type: "request",
          method: request.method,
          solutionId,
          solutionName,
        }
      : undefined;

  const missingRequired = useMemo(() => {
    if (!selectedCapability) return [];
    return selectedCapability.contract.fields
      .filter((f) => f.required)
      .filter((f) => !draft.mapping[f.key]?.trim())
      .map((f) => f.key);
  }, [selectedCapability, draft.mapping]);

  const urlPreview = joinUrl(solutionApiUrl, draft.pathTemplate);

  function buildMapping(): Record<string, string> {
    if (draft.capabilityId) {
      const out: Record<string, string> = {};
      for (const [key, value] of Object.entries(draft.mapping)) {
        if (value.trim()) out[key] = value.trim();
      }
      return out;
    }
    const out: Record<string, string> = {};
    for (const row of draft.freeRows) {
      if (row.key.trim()) out[row.key.trim()] = row.value;
    }
    return out;
  }

  /** Définition exécutable de l'état courant, envoyée au runner en mode brouillon. */
  function buildDraft(): ApiRequestDraft {
    return {
      method: draft.method,
      pathTemplate: draft.pathTemplate.trim(),
      headers: draft.headers.filter((h) => h.name.trim()),
      queryParams: draft.queryParams.filter((q) => q.key.trim()),
      bodyType: draft.bodyType,
      // form_urlencoded est sérialisé depuis les paires : c'est ce qui garantit un corps
      // canonique, sans le moindre caractère parasite hérité d'une saisie libre.
      bodyTemplate:
        draft.bodyType === "none"
          ? null
          : isPairBody(draft.bodyType)
            ? buildFormTemplate(draft.formPairs)
            : draft.bodyTemplate,
      params: draft.params
        .filter((p) => p.key.trim())
        .map((p) => ({ ...p, defaultValue: p.defaultValue?.trim() ? p.defaultValue : undefined })),
      pagination: draft.pagination,
      extraction: { rootPath: draft.rootPath.trim(), mapping: buildMapping() },
      expectedStatus: draft.expectedStatus.trim() ? Number(draft.expectedStatus) : null,
      requiresConfirmation: confirmModeToValue(draft.confirmMode),
      capabilityId: draft.capabilityId,
    };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      ...buildDraft(),
      folderId: draft.folderId,
      name: draft.name.trim(),
      description: draft.description.trim() || null,
    };

    try {
      if (isEdit) {
        const updated = await updateRequest.mutateAsync({ id: request!.id, data: payload });
        toast.success(t("apiCatalog.request.saveSuccess"));
        initialSnapshot.current = JSON.stringify(draft);
        onSaved(updated.id);
      } else {
        const created = await createRequest.mutateAsync(payload);
        toast.success(t("apiCatalog.request.createSuccess"));
        onSaved(created.id);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCatalog.request.saveFailed"));
    }
  }

  async function onDelete() {
    try {
      await deleteRequest.mutateAsync(request!.id);
      toast.success(t("apiCatalog.request.deleteSuccess"));
      onDeleted();
    } catch (err) {
      toast.error(getErrorMessage(err, "apiCatalog.request.deleteFailed"));
    }
  }

  async function onDuplicate() {
    try {
      const copie = await duplicateRequest.mutateAsync({ id: request!.id, suffix: t("common.copySuffix") });
      // La copie n'implémente aucune capability : on le signale quand l'original en implémentait une,
      // sans quoi l'utilisateur supposerait la copie déjà branchée.
      toast.success(
        request!.capabilityId
          ? t("common.duplicateUnbound", { name: copie.name })
          : t("common.duplicateSuccess", { name: copie.name })
      );
      onSaved(copie.id);
    } catch (err) {
      toast.error(getErrorMessage(err, "common.duplicateFailed"));
    }
  }

  const isSaving = createRequest.isPending || updateRequest.isPending;

  // Même règle que côté serveur (resolveRequiresConfirmation) : la surcharge de la requête
  // l'emporte, sinon on suit la config globale des méthodes.
  const confirmMethods = settings?.confirmMethods ?? [];
  const effectiveConfirmation =
    draft.confirmMode === "inherit" ? confirmMethods.includes(draft.method) : draft.confirmMode === "always";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <UnsavedChangesGuard dirty={dirty} />
      {/* En-tête d'édition */}
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <MethodBadge method={draft.method} />
        <span className="min-w-0 flex-1 truncate font-medium">
          {draft.name.trim() || t("apiCatalog.request.newTitle")}
        </span>
        {draft.capabilityId && selectedCapability && <Badge variant="outline">{selectedCapability.key}</Badge>}
        {/* Statut effectif, pas la surcharge brute : c'est ce qui se passera réellement à
            l'exécution, config globale comprise. */}
        {effectiveConfirmation && <Badge variant="destructive">{t("apiCatalog.confirmBadge")}</Badge>}
        {dirty && <span className="text-xs text-warning">{t("apiCatalog.unsavedChanges")}</span>}
        <SaveButton saved={updateRequest.isSuccess} type="submit" form="request-form" size="sm" disabled={isSaving}>
          {isEdit ? t("common.save") : t("common.create")}
        </SaveButton>
        {isEdit && <DuplicateButton dirty={dirty} onDuplicate={onDuplicate} />}
        {isEdit && (
          <ConfirmDeleteButton
            size="icon-sm"
            title={t("apiCatalog.request.deleteTitle", { name: request!.name })}
            description={t("apiCatalog.request.deleteDescription")}
            onConfirm={onDelete}
          />
        )}
      </div>

      {/* `@container` : les grilles internes se réorganisent selon la largeur RÉELLE du
          panneau d'édition, pas celle de la fenêtre — c'est un panneau redimensionnable
          à côté de la liste, donc les breakpoints viewport ne veulent rien dire ici. */}
      <div className="@container min-h-0 flex-1 overflow-y-auto p-4">
        <form id="request-form" onSubmit={onSubmit}>
          <Tabs defaultValue="general">
            {/* Passe à la ligne au lieu de déborder : le panneau peut être étroit
                selon la largeur de la fenêtre, et une barre de défilement horizontale
                masquerait les derniers onglets. */}
            <TabsList className="group-data-horizontal/tabs:h-auto flex-wrap">
              <TabsTrigger value="general">{t("apiCatalog.tabs.general")}</TabsTrigger>
              <TabsTrigger value="params">{t("apiCatalog.tabs.params")}</TabsTrigger>
              <TabsTrigger value="headers">{t("apiCatalog.tabs.headers")}</TabsTrigger>
              <TabsTrigger value="body">{t("apiCatalog.tabs.body")}</TabsTrigger>
              <TabsTrigger value="pagination">{t("apiCatalog.tabs.pagination")}</TabsTrigger>
              <TabsTrigger value="extraction">{t("apiCatalog.tabs.extraction")}</TabsTrigger>
            </TabsList>

            {/* Général */}
            <TabsContent value="general" className="space-y-4 pt-4">
              <div className="space-y-2">
                <Label htmlFor="req-nom">{t("apiCatalog.request.nameLabel")}</Label>
                <Input
                  id="req-nom"
                  value={draft.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder={t("apiCatalog.request.namePlaceholder")}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="req-description">{t("apiCatalog.general.descriptionLabel")}</Label>
                <Textarea
                  id="req-description"
                  rows={2}
                  value={draft.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t("apiCatalog.general.folderLabel")}</Label>
                  <SearchableSelect aria-label={t("apiCatalog.general.folderLabel")}
                    value={draft.folderId ?? NONE}
                    onValueChange={(v) => patch({ folderId: v === NONE ? null : v })}
                    className="w-full"
                    options={[
                      { value: NONE, label: t("apiCatalog.general.noFolder") },
                      ...flattenFolderTree(folders).map(({ folder, path }) => ({ value: folder.id, label: path })),
                    ]}
                  />
                </div>
                <CapabilityPicker
                  capabilities={capabilities}
                  value={draft.capabilityId}
                  onChange={(capabilityId) => patch({ capabilityId })}
                  nomSuggere={draft.name}
                  candidat={candidatDetection}
                  avertirEnregistrer={!candidatDetection}
                  onMappingApplied={({ implementerId, rootPath, mapping }) => {
                    // La détection vient de réécrire l'extraction de CETTE requête en base :
                    // le brouillon doit adopter la même, sinon l'enregistrement repartirait
                    // avec l'ancien mapping et serait refusé — le contrat exige désormais les
                    // champs qu'on vient de détecter.
                    if (implementerId !== request?.id) return;
                    patch({
                      rootPath,
                      mapping,
                      freeRows: Object.entries(mapping).map(([key, value]) => ({ key, value })),
                    });
                  }}
                />
              </div>
              <div className="grid grid-cols-[8rem_1fr] gap-4">
                <div className="space-y-2">
                  <Label>{t("apiCatalog.general.methodLabel")}</Label>
                  <SearchableSelect aria-label={t("apiCatalog.general.methodLabel")}
                    value={draft.method}
                    onValueChange={(v) => patch({ method: v as ApiMethod })}
                    className="w-full"
                    options={METHODS.map((m) => ({ value: m, label: m }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="req-path">{t("apiCatalog.general.pathLabel")}</Label>
                  <Input
                    id="req-path"
                    className="font-mono"
                    value={draft.pathTemplate}
                    onChange={(e) => patch({ pathTemplate: e.target.value })}
                    placeholder={t("apiCatalog.general.pathPlaceholder")}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("apiCatalog.general.urlPreviewLabel")}</Label>
                <p className="break-all rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs">
                  {urlPreview || "—"}
                </p>
                <p className="text-xs text-muted-foreground">{t("apiCatalog.general.urlPreviewHint")}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="req-expected-status">{t("apiCatalog.general.expectedStatusLabel")}</Label>
                <Input
                  id="req-expected-status"
                  className="w-40"
                  inputMode="numeric"
                  value={draft.expectedStatus}
                  onChange={(e) => patch({ expectedStatus: e.target.value })}
                  placeholder={t("apiCatalog.general.expectedStatusPlaceholder")}
                />
                <p className="text-xs text-muted-foreground">{t("apiCatalog.general.expectedStatusHint")}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="req-confirm-mode">{t("apiCatalog.general.confirmModeLabel")}</Label>
                <SearchableSelect
                  id="req-confirm-mode"
                  className="w-72"
                  value={draft.confirmMode}
                  onValueChange={(value) => patch({ confirmMode: value as DraftState["confirmMode"] })}
                  options={[
                    {
                      value: "inherit",
                      label: t("apiCatalog.general.confirmModeInherit", {
                        methods: confirmMethods.join(", ") || t("apiCatalog.general.confirmModeNone"),
                      }),
                    },
                    { value: "always", label: t("apiCatalog.general.confirmModeAlways") },
                    { value: "never", label: t("apiCatalog.general.confirmModeNever") },
                  ]}
                />
                <p className="text-xs text-muted-foreground">
                  {effectiveConfirmation
                    ? t("apiCatalog.general.confirmModeEffectiveYes")
                    : t("apiCatalog.general.confirmModeEffectiveNo")}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">{t("apiCatalog.general.templateHint")}</p>
            </TabsContent>

            {/* Params */}
            <TabsContent value="params" className="space-y-3 pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <Label>{t("apiCatalog.params.title")}</Label>
                  <p className="text-xs text-muted-foreground">{t("apiCatalog.params.hint")}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    patch({
                      params: [...draft.params, { key: "", label: "", type: "string", required: false }],
                    })
                  }
                >
                  <Plus /> {t("apiCatalog.params.add")}
                </Button>
              </div>
              {draft.params.length === 0 && (
                <p className="px-1 text-xs text-muted-foreground">{t("apiCatalog.params.empty")}</p>
              )}
              {draft.params.map((param, index) => (
                <div key={index} className="flex items-end gap-2 rounded-md border p-2">
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">{t("apiCatalog.params.keyLabel")}</Label>
                    <Input
                      className="font-mono"
                      value={param.key}
                      placeholder={t("apiCatalog.params.keyPlaceholder")}
                      onChange={(e) =>
                        patch({ params: draft.params.map((p, i) => (i === index ? { ...p, key: e.target.value } : p)) })
                      }
                    />
                  </div>
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">{t("apiCatalog.params.labelLabel")}</Label>
                    <Input
                      value={param.label}
                      onChange={(e) =>
                        patch({ params: draft.params.map((p, i) => (i === index ? { ...p, label: e.target.value } : p)) })
                      }
                    />
                  </div>
                  <div className="w-28 space-y-1">
                    <Label className="text-xs">{t("apiCatalog.params.typeLabel")}</Label>
                    <SearchableSelect aria-label={t("apiCatalog.params.typeLabel")}
                      value={param.type}
                      onValueChange={(v) =>
                        patch({
                          params: draft.params.map((p, i) => (i === index ? { ...p, type: v as ApiParamType } : p)),
                        })
                      }
                      className="w-full"
                      options={PARAM_TYPES.map((ty) => ({ value: ty, label: t(`apiCatalog.params.types.${ty}`) }))}
                    />
                  </div>
                  <div className="w-28 space-y-1">
                    <Label className="text-xs">{t("apiCatalog.params.defaultLabel")}</Label>
                    <Input
                      value={param.defaultValue ?? ""}
                      onChange={(e) =>
                        patch({
                          params: draft.params.map((p, i) => (i === index ? { ...p, defaultValue: e.target.value } : p)),
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center gap-1.5 pb-2">
                    <Switch
                      checked={param.required}
                      onCheckedChange={(required) =>
                        patch({ params: draft.params.map((p, i) => (i === index ? { ...p, required } : p)) })
                      }
                      id={`param-req-${index}`}
                    />
                    <Label htmlFor={`param-req-${index}`} className="text-xs">
                      {t("apiCatalog.params.requiredLabel")}
                    </Label>
                  </div>
                  <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => patch({ params: draft.params.filter((_, i) => i !== index) })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </TabsContent>

            {/* Headers / Query */}
            <TabsContent value="headers" className="space-y-6 pt-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>{t("apiCatalog.headers.title")}</Label>
                    <p className="text-xs text-muted-foreground">{t("apiCatalog.headers.hint")}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => patch({ headers: [...draft.headers, { name: "", valueTemplate: "" }] })}
                  >
                    <Plus /> {t("apiCatalog.headers.add")}
                  </Button>
                </div>
                {draft.headers.length === 0 && (
                  <p className="px-1 text-xs text-muted-foreground">{t("apiCatalog.headers.empty")}</p>
                )}
                {draft.headers.map((header, index) => (
                  <div key={index} className="flex items-end gap-2 rounded-md border p-2">
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs">{t("apiCatalog.headers.nameLabel")}</Label>
                      <Input
                        value={header.name}
                        placeholder={t("apiCatalog.headers.namePlaceholder")}
                        onChange={(e) =>
                          patch({
                            headers: draft.headers.map((h, i) => (i === index ? { ...h, name: e.target.value } : h)),
                          })
                        }
                      />
                    </div>
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs">{t("apiCatalog.headers.valueLabel")}</Label>
                      <Input
                        className="font-mono"
                        value={header.valueTemplate}
                        onChange={(e) =>
                          patch({
                            headers: draft.headers.map((h, i) =>
                              i === index ? { ...h, valueTemplate: e.target.value } : h
                            ),
                          })
                        }
                      />
                    </div>
                    <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => patch({ headers: draft.headers.filter((_, i) => i !== index) })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>{t("apiCatalog.query.title")}</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => patch({ queryParams: [...draft.queryParams, { key: "", valueTemplate: "" }] })}
                  >
                    <Plus /> {t("apiCatalog.query.add")}
                  </Button>
                </div>
                {draft.queryParams.length === 0 && (
                  <p className="px-1 text-xs text-muted-foreground">{t("apiCatalog.query.empty")}</p>
                )}
                {draft.queryParams.map((qp, index) => (
                  <div key={index} className="flex items-end gap-2 rounded-md border p-2">
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs">{t("apiCatalog.query.keyLabel")}</Label>
                      <Input
                        className="font-mono"
                        value={qp.key}
                        onChange={(e) =>
                          patch({
                            queryParams: draft.queryParams.map((q, i) =>
                              i === index ? { ...q, key: e.target.value } : q
                            ),
                          })
                        }
                      />
                    </div>
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs">{t("apiCatalog.query.valueLabel")}</Label>
                      <Input
                        className="font-mono"
                        value={qp.valueTemplate}
                        onChange={(e) =>
                          patch({
                            queryParams: draft.queryParams.map((q, i) =>
                              i === index ? { ...q, valueTemplate: e.target.value } : q
                            ),
                          })
                        }
                      />
                    </div>
                    <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => patch({ queryParams: draft.queryParams.filter((_, i) => i !== index) })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            </TabsContent>

            {/* Body */}
            <TabsContent value="body" className="space-y-4 pt-4">
              <div className="w-56 space-y-2">
                <Label>{t("apiCatalog.body.typeLabel")}</Label>
                <SearchableSelect aria-label={t("apiCatalog.body.typeLabel")}
                  value={draft.bodyType}
                  onValueChange={(v) => patch(switchBodyType(draft, v as ApiBodyType))}
                  className="w-full"
                  options={BODY_TYPES.map((b) => ({ value: b, label: t(`apiCatalog.body.types.${b}`) }))}
                />
              </div>
              {draft.bodyType === "none" && (
                <p className="text-xs text-muted-foreground">{t("apiCatalog.body.noneHint")}</p>
              )}

              {draft.bodyType === "json" && (
                <div className="space-y-2">
                  <Label htmlFor="req-body">{t("apiCatalog.body.templateLabel")}</Label>
                  <Textarea
                    id="req-body"
                    className="font-mono text-sm"
                    rows={8}
                    value={draft.bodyTemplate}
                    placeholder={t("apiCatalog.body.templatePlaceholder")}
                    onChange={(e) => patch({ bodyTemplate: e.target.value })}
                  />
                </div>
              )}

              {/* Saisie en paires, jamais en texte libre : en form-urlencoded un saut de
                  ligne ou un espace autour du `=` deviendrait une valeur de paramètre.
                  L'encodage des caractères spéciaux est fait à la sérialisation. */}
              {isPairBody(draft.bodyType) && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label>{t("apiCatalog.body.formTitle")}</Label>
                      <p className="text-xs text-muted-foreground">
                        {t(draft.bodyType === "multipart" ? "apiCatalog.body.multipartHint" : "apiCatalog.body.formHint")}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => patch({ formPairs: [...draft.formPairs, { key: "", value: "" }] })}
                    >
                      <Plus /> {t("apiCatalog.body.formAdd")}
                    </Button>
                  </div>
                  {draft.formPairs.length === 0 && (
                    <p className="px-1 text-xs text-muted-foreground">{t("apiCatalog.body.formEmpty")}</p>
                  )}
                  {draft.formPairs.map((pair, index) => (
                    <div key={index} className="flex items-end gap-2 rounded-md border p-2">
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs">{t("apiCatalog.body.formKeyLabel")}</Label>
                        <Input
                          className="font-mono"
                          value={pair.key}
                          placeholder={t("apiCatalog.body.formKeyPlaceholder")}
                          onChange={(e) =>
                            patch({
                              formPairs: draft.formPairs.map((p, i) =>
                                i === index ? { ...p, key: e.target.value } : p
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs">{t("apiCatalog.body.formValueLabel")}</Label>
                        <Input
                          className="font-mono"
                          value={pair.value}
                          placeholder={t("apiCatalog.body.formValuePlaceholder")}
                          onChange={(e) =>
                            patch({
                              formPairs: draft.formPairs.map((p, i) =>
                                i === index ? { ...p, value: e.target.value } : p
                              ),
                            })
                          }
                        />
                      </div>
                      <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => patch({ formPairs: draft.formPairs.filter((_, i) => i !== index) })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                  <div className="space-y-1">
                    <Label className="text-xs">{t("apiCatalog.body.formPreviewLabel")}</Label>
                    {draft.bodyType === "multipart" ? (
                      // Aperçu des parties : le corps réel porte une frontière tirée à chaque envoi.
                      <pre className="rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all">
                        {draft.formPairs.filter((p) => p.key.trim()).length === 0
                          ? "—"
                          : draft.formPairs
                              .filter((p) => p.key.trim())
                              .map((p) => `Content-Disposition: form-data; name="${p.key.trim()}"\n${p.value}`)
                              .join("\n--\n")}
                      </pre>
                    ) : (
                      <p className="break-all rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs">
                        {buildFormTemplate(draft.formPairs) || "—"}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </TabsContent>

            {/* Pagination */}
            <TabsContent value="pagination" className="space-y-4 pt-4">
              <div className="w-64 space-y-2">
                <Label>{t("apiCatalog.pagination.modeLabel")}</Label>
                <SearchableSelect aria-label={t("apiCatalog.pagination.modeLabel")}
                  value={draft.pagination.mode}
                  onValueChange={(v) => patch({ pagination: defaultPagination(v as ApiPagination["mode"]) })}
                  className="w-full"
                  options={PAGINATION_MODES.map((m) => ({ value: m, label: t(`apiCatalog.pagination.modes.${m}`) }))}
                />
              </div>

              {draft.pagination.mode === "offset_limit" && (
                <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("apiCatalog.pagination.offsetParamLabel")}</Label>
                    <Input
                      className="font-mono"
                      value={draft.pagination.offsetParam}
                      onChange={(e) =>
                        patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "offset_limit" }>), offsetParam: e.target.value } })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("apiCatalog.pagination.limitParamLabel")}</Label>
                    <Input
                      className="font-mono"
                      value={draft.pagination.limitParam}
                      onChange={(e) =>
                        patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "offset_limit" }>), limitParam: e.target.value } })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("apiCatalog.pagination.pageSizeLabel")}</Label>
                    <Input
                      type="number"
                      min={1}
                      max={1000}
                      value={draft.pagination.pageSize}
                      onChange={(e) =>
                        patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "offset_limit" }>), pageSize: Number(e.target.value) } })
                      }
                    />
                  </div>
                  <div className="space-y-2 @md:col-span-2">
                    <Label htmlFor="pagination-location">{t("apiCatalog.pagination.locationLabel")}</Label>
                    <select
                      id="pagination-location"
                      aria-describedby="pagination-location-hint"
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={draft.pagination.location ?? "query"}
                      onChange={(e) =>
                        patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "offset_limit" }>), location: e.target.value === "body" ? "body" : undefined } })
                      }
                    >
                      <option value="query">{t("apiCatalog.pagination.locations.query")}</option>
                      <option value="body">{t("apiCatalog.pagination.locations.body")}</option>
                    </select>
                    <p id="pagination-location-hint" className="text-xs text-muted-foreground">
                      {t("apiCatalog.pagination.locationHint")}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("apiCatalog.pagination.startOffsetLabel")}</Label>
                    <Input
                      type="number"
                      min={0}
                      value={draft.pagination.startOffset}
                      onChange={(e) =>
                        patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "offset_limit" }>), startOffset: Number(e.target.value) } })
                      }
                    />
                  </div>
                </div>
              )}

              {draft.pagination.mode === "next_link" && (
                <div className="space-y-2">
                  <Label>{t("apiCatalog.pagination.nextPathLabel")}</Label>
                  <Input
                    className="font-mono"
                    value={draft.pagination.nextPath}
                    placeholder={t("apiCatalog.pagination.nextPathPlaceholder")}
                    onChange={(e) => patch({ pagination: { ...draft.pagination, mode: "next_link", nextPath: e.target.value } })}
                  />
                  <Label>{t("apiCatalog.pagination.nextParamLabel")}</Label>
                  <Input
                    className="font-mono"
                    value={draft.pagination.nextParam ?? ""}
                    placeholder={t("apiCatalog.pagination.nextParamPlaceholder")}
                    onChange={(e) => patch({ pagination: { ...(draft.pagination as Extract<ApiPagination, { mode: "next_link" }>), nextParam: e.target.value.trim() || undefined } })}
                  />
                  <p className="text-xs text-muted-foreground">{t("apiCatalog.pagination.nextParamHint")}</p>
                </div>
              )}

              <p className="text-xs text-muted-foreground">{t("apiCatalog.pagination.capHint")}</p>
            </TabsContent>

            {/* Extraction */}
            <TabsContent value="extraction" className="space-y-4 pt-4">
              <div className="space-y-2">
                <Label htmlFor="req-rootpath">{t("apiCatalog.extraction.rootPathLabel")}</Label>
                <Input
                  id="req-rootpath"
                  className="font-mono"
                  value={draft.rootPath}
                  placeholder={t("apiCatalog.extraction.rootPathPlaceholder")}
                  onChange={(e) => patch({ rootPath: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">{t("apiCatalog.extraction.rootPathHint")}</p>
              </div>

              <div className="space-y-2">
                <Label>{t("apiCatalog.extraction.mappingTitle")}</Label>

                {selectedCapability ? (
                  <>
                    <p className="text-xs text-muted-foreground">{t("apiCatalog.extraction.contractHint")}</p>
                    {missingRequired.length > 0 && (
                      <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        {t("apiCatalog.extraction.missingRequired", { fields: missingRequired.join(", ") })}
                      </p>
                    )}
                    <div className="space-y-2">
                      {selectedCapability.contract.fields.map((field) => (
                        <div key={field.key} className="grid grid-cols-[1fr_2fr] items-center gap-3">
                          <Label className="text-sm font-normal">
                            <span className="font-mono">{field.key}</span>
                            {field.required && (
                              <span className="ml-1 text-xs text-destructive">
                                {t("apiCatalog.extraction.requiredMark")}
                              </span>
                            )}
                          </Label>
                          <Input
                            className={cn("font-mono", field.required && !draft.mapping[field.key]?.trim() && "border-destructive")}
                            value={draft.mapping[field.key] ?? ""}
                            placeholder={t("apiCatalog.extraction.pathColumn")}
                            onChange={(e) => patch({ mapping: { ...draft.mapping, [field.key]: e.target.value } })}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">{t("apiCatalog.extraction.freeHint")}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => patch({ freeRows: [...draft.freeRows, { key: "", value: "" }] })}
                      >
                        <Plus /> {t("apiCatalog.extraction.add")}
                      </Button>
                    </div>
                    {draft.freeRows.length === 0 && (
                      <p className="px-1 text-xs text-muted-foreground">{t("apiCatalog.extraction.empty")}</p>
                    )}
                    {draft.freeRows.map((row, index) => (
                      <div key={index} className="flex items-end gap-2">
                        <div className="flex-1 space-y-1">
                          <Label className="text-xs">{t("apiCatalog.extraction.fieldColumn")}</Label>
                          <Input
                            className="font-mono"
                            value={row.key}
                            onChange={(e) =>
                              patch({
                                freeRows: draft.freeRows.map((r, i) => (i === index ? { ...r, key: e.target.value } : r)),
                              })
                            }
                          />
                        </div>
                        <div className="flex-1 space-y-1">
                          <Label className="text-xs">{t("apiCatalog.extraction.pathColumn")}</Label>
                          <Input
                            className="font-mono"
                            value={row.value}
                            onChange={(e) =>
                              patch({
                                freeRows: draft.freeRows.map((r, i) =>
                                  i === index ? { ...r, value: e.target.value } : r
                                ),
                              })
                            }
                          />
                        </div>
                        <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => patch({ freeRows: draft.freeRows.filter((_, i) => i !== index) })}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </form>

        {/* Runner : disponible seulement pour une requête enregistrée */}
        {isEdit && (
          <Card size="sm" className="mt-6">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm">{t("apiCatalog.runner.title")}</CardTitle>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setRunnerOpen((o) => !o)}>
                {runnerOpen ? <ChevronUp /> : <ChevronDown />}
              </Button>
            </CardHeader>
            {runnerOpen && (
              <CardContent>
                <RequestRunner
                  request={request!}
                  draft={buildDraft()}
                  environments={environments}
                  dirty={dirty}
                />
              </CardContent>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
