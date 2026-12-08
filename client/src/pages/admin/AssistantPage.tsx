import { SectionTabs } from "@/components/SectionTabs";
import { SETTINGS_TABS } from "@/lib/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Pencil, Plus, RefreshCw, Trash2, XCircle } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { KnowledgeDialog } from "@/components/assistant/KnowledgeDialog";
import {
  useActivity,
  useAssistantSettings,
  useAssistantStatus,
  useClearActivity,
  useDeleteKnowledge,
  useKnowledge,
  useUpdateAssistantSettings,
  useUpdateKnowledge,
} from "@/hooks/useAssistant";
import { ApiError } from "@/lib/api";
import type { AssistantKnowledge, AssistantSettings, AssistantStatus } from "@/lib/assistant";
import { cn } from "@/lib/utils";

/**
 * Administration de l'assistant : connexion au CLI Claude, réglages, base de connaissances
 * (ce que l'assistant « sait » des pratiques du configurateur) et journal d'activité.
 */
export function AssistantPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.settings"), href: "/admin/settings" }, { label: t("nav.assistant") }]);

  return (
    <div className="max-w-4xl">
      <SectionTabs entries={SETTINGS_TABS} label={t("nav.settings")} />
      <PageHeader title={t("assistant.admin.title")} description={t("assistant.admin.description")} />
      <Tabs defaultValue="connection">
        <TabsList>
          <TabsTrigger value="connection">{t("assistant.admin.tabConnection")}</TabsTrigger>
          <TabsTrigger value="knowledge">{t("assistant.admin.tabKnowledge")}</TabsTrigger>
          <TabsTrigger value="activity">{t("assistant.admin.tabActivity")}</TabsTrigger>
        </TabsList>
        <TabsContent value="connection" className="space-y-6 pt-4">
          <ConnectionCard />
          <SettingsCard />
        </TabsContent>
        <TabsContent value="knowledge" className="pt-4">
          <KnowledgeTab />
        </TabsContent>
        <TabsContent value="activity" className="pt-4">
          <ActivityTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ConnectionCard() {
  const { t } = useTranslation();
  const { data: settings } = useAssistantSettings();
  const update = useUpdateAssistantSettings();
  const { data: status, isFetching, refetch } = useAssistantStatus();
  const provider = settings?.fournisseur ?? "claude";

  async function choose(fournisseur: "claude" | "openai" | "codex") {
    if (fournisseur === provider) return;
    try {
      await update.mutateAsync({ fournisseur });
      await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("assistant.admin.saveFailed"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("assistant.admin.connectionTitle")}</CardTitle>
        <CardDescription>{t("assistant.admin.providerDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {/* Fournisseur du modèle (issue #1) : CLI Claude (abonnement) ou API OpenAI (clé). */}
        <fieldset>
          <legend className="sr-only">{t("assistant.admin.provider")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(["claude", "codex", "openai"] as const).map((p) => (
              <label
                key={p}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  provider === p ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50"
                )}
              >
                <input type="radio" name="as-provider" className="mt-0.5 accent-primary" checked={provider === p} disabled={!settings || update.isPending} onChange={() => choose(p)} />
                <span>
                  <span className="font-medium">{t(`assistant.admin.providers.${p}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`assistant.admin.providers.${p}Hint`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {!status || !settings ? (
          <Skeleton className="h-16 w-full" />
        ) : provider === "openai" ? (
          <OpenAISection settings={settings} status={status} />
        ) : provider === "codex" ? (
          <CodexSection settings={settings} status={status} />
        ) : (
          <div className="space-y-2">
            <StatusLine ok={status.installe} label={status.installe ? t("assistant.admin.cliInstalled", { version: status.version ?? "?" }) : t("assistant.admin.cliMissing")} />
            {status.installe && (
              <StatusLine
                ok={status.connecte}
                label={
                  status.connecte
                    ? t("assistant.admin.loggedIn", {
                        method: status.methode === "oauth_token" || status.methode === "claude.ai" ? t("assistant.admin.methodSubscription") : (status.methode ?? "?"),
                      })
                    : t("assistant.admin.notLoggedIn")
                }
              />
            )}
            {status.erreur && !status.installe && <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{status.erreur}</pre>}
          </div>
        )}
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? "animate-spin" : undefined} /> {t("assistant.admin.recheck")}
        </Button>

        {provider === "codex" ? (
          <div className="space-y-2 rounded-md bg-muted/50 p-3">
            <p className="font-medium">{t("assistant.admin.setupTitle")}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>
                {t("assistant.admin.codex.setupStep1")} <code className="rounded bg-muted px-1">npm install -g @openai/codex</code>
              </li>
              <li>
                {t("assistant.admin.codex.setupStep2")} <code className="rounded bg-muted px-1">codex login</code>
              </li>
              <li>{t("assistant.admin.codex.setupStep3")}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t("assistant.admin.codex.setupNote")}</p>
          </div>
        ) : provider === "claude" ? (
          <div className="space-y-2 rounded-md bg-muted/50 p-3">
            <p className="font-medium">{t("assistant.admin.setupTitle")}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>
                {t("assistant.admin.setupStep1")} <code className="rounded bg-muted px-1">npm install -g @anthropic-ai/claude-code</code>
              </li>
              <li>
                {t("assistant.admin.setupStep2")} <code className="rounded bg-muted px-1">claude auth login</code>
              </li>
              <li>{t("assistant.admin.setupStep3")}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t("assistant.admin.setupNote")}</p>
          </div>
        ) : (
          <div className="space-y-2 rounded-md bg-muted/50 p-3">
            <p className="font-medium">{t("assistant.admin.setupTitle")}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
              <li>{t("assistant.admin.openai.setupStep1")}</li>
              <li>{t("assistant.admin.openai.setupStep2")}</li>
              <li>{t("assistant.admin.openai.setupStep3")}</li>
            </ol>
            <p className="text-xs text-muted-foreground">{t("assistant.admin.openai.setupNote")}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** ChatGPT via le CLI Codex : statut d'installation et de connexion, modèle, chemin du CLI. */
function CodexSection({ settings, status }: { settings: AssistantSettings; status: AssistantStatus }) {
  const { t } = useTranslation();
  const update = useUpdateAssistantSettings();
  const { refetch } = useAssistantStatus();
  const [modele, setModele] = useState(settings.codexModele);
  const [chemin, setChemin] = useState(settings.cheminCodex);
  useEffect(() => {
    setModele(settings.codexModele);
    setChemin(settings.cheminCodex);
  }, [settings.codexModele, settings.cheminCodex]);
  async function save(data: Parameters<typeof update.mutateAsync>[0], recheck = false) {
    try {
      await update.mutateAsync(data);
      if (recheck) await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("assistant.admin.saveFailed"));
    }
  }
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <StatusLine ok={status.installe} label={status.installe ? t("assistant.admin.codex.installed", { version: status.version ?? "?" }) : t("assistant.admin.codex.missing")} />
        {status.installe && (
          <StatusLine
            ok={status.connecte && status.methode !== "api_key"}
            label={
              !status.connecte
                ? t("assistant.admin.codex.notLoggedIn")
                : status.methode === "api_key"
                  ? t("assistant.admin.codex.apiKeyLogin")
                  : t("assistant.admin.codex.chatgptLogin")
            }
          />
        )}
        {status.erreur && !status.installe && <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{status.erreur}</pre>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="as-codex-model">{t("assistant.admin.codex.model")}</Label>
          <Input id="as-codex-model" value={modele} placeholder={t("assistant.admin.codex.modelPlaceholder")} onChange={(e) => setModele(e.target.value)} onBlur={() => modele !== settings.codexModele && void save({ codexModele: modele })} aria-describedby="as-codex-model-hint" />
          <p id="as-codex-model-hint" className="text-xs text-muted-foreground">
            {t("assistant.admin.codex.modelHint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="as-codex-path">{t("assistant.admin.codex.path")}</Label>
          <Input id="as-codex-path" value={chemin} placeholder="codex" onChange={(e) => setChemin(e.target.value)} onBlur={() => chemin !== settings.cheminCodex && void save({ cheminCodex: chemin }, true)} aria-describedby="as-codex-path-hint" />
          <p id="as-codex-path-hint" className="text-xs text-muted-foreground">
            {t("assistant.admin.codex.pathHint")}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Réglages du fournisseur OpenAI : clé (jamais réaffichée), URL, style d'API, modèle. */
function OpenAISection({ settings, status }: { settings: AssistantSettings; status: AssistantStatus }) {
  const { t } = useTranslation();
  const update = useUpdateAssistantSettings();
  const { refetch } = useAssistantStatus();
  const [cle, setCle] = useState("");
  const [url, setUrl] = useState(settings.openaiUrl);
  const [modele, setModele] = useState(settings.openaiModele);
  useEffect(() => {
    setUrl(settings.openaiUrl);
    setModele(settings.openaiModele);
  }, [settings.openaiUrl, settings.openaiModele]);

  async function save(data: Parameters<typeof update.mutateAsync>[0], recheck = false) {
    try {
      await update.mutateAsync(data);
      if (recheck) await refetch();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("assistant.admin.saveFailed"));
      return false;
    }
  }

  const modeles = status.modeles ?? [];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <StatusLine ok={Boolean(status.cleDefinie)} label={status.cleDefinie ? t("assistant.admin.openai.keySaved") : t("assistant.admin.openai.keyMissing")} />
        {status.cleDefinie && (
          <StatusLine
            ok={status.connecte}
            label={status.connecte ? t("assistant.admin.openai.keyAccepted", { count: modeles.length }) : t("assistant.admin.openai.keyRejected")}
          />
        )}
        {status.connecte && settings.openaiModele && (
          <StatusLine
            ok={status.modeleDisponible !== false}
            label={status.modeleDisponible !== false ? t("assistant.admin.openai.modelOk", { model: settings.openaiModele }) : t("assistant.admin.openai.modelMissing", { model: settings.openaiModele })}
          />
        )}
        {status.connecte && !settings.openaiModele && <StatusLine ok={false} label={t("assistant.admin.openai.modelNone")} />}
        {status.erreur && <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{status.erreur}</pre>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="as-openai-key">{t("assistant.admin.openai.key")}</Label>
        <div className="flex gap-2">
          <Input
            id="as-openai-key"
            type="password"
            autoComplete="off"
            value={cle}
            placeholder={settings.openaiCleDefinie ? t("assistant.admin.openai.keyReplacePlaceholder") : "sk-…"}
            onChange={(e) => setCle(e.target.value)}
            aria-describedby="as-openai-key-hint"
          />
          <Button
            variant="outline"
            disabled={!cle.trim() || update.isPending}
            onClick={async () => {
              if (await save({ openaiCle: cle.trim() }, true)) {
                setCle("");
                toast.success(t("assistant.admin.openai.keyStored"));
              }
            }}
          >
            {t("common.save")}
          </Button>
          {settings.openaiCleDefinie && (
            <ConfirmDeleteButton
              title={t("assistant.admin.openai.keyRemoveTitle")}
              description={t("assistant.admin.openai.keyRemoveText")}
              onConfirm={() => void save({ openaiCle: null }, true)}
            />
          )}
        </div>
        <p id="as-openai-key-hint" className="text-xs text-muted-foreground">
          {t("assistant.admin.openai.keyHint")}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="as-openai-model">{t("assistant.admin.openai.model")}</Label>
        <Input
          id="as-openai-model"
          list="as-openai-models"
          value={modele}
          placeholder={modeles.length ? t("assistant.admin.openai.modelPick") : t("assistant.admin.openai.modelType")}
          onChange={(e) => setModele(e.target.value)}
          onBlur={() => modele !== settings.openaiModele && void save({ openaiModele: modele }, true)}
          aria-describedby="as-openai-model-hint"
        />
        <datalist id="as-openai-models">
          {modeles.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <p id="as-openai-model-hint" className="text-xs text-muted-foreground">
          {t("assistant.admin.openai.modelHint")}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="as-openai-url">{t("assistant.admin.openai.url")}</Label>
          <Input
            id="as-openai-url"
            value={url}
            placeholder="https://api.openai.com/v1"
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => url !== settings.openaiUrl && void save({ openaiUrl: url }, true)}
            aria-describedby="as-openai-url-hint"
          />
          <p id="as-openai-url-hint" className="text-xs text-muted-foreground">
            {t("assistant.admin.openai.urlHint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="as-openai-api">{t("assistant.admin.openai.api")}</Label>
          <select
            id="as-openai-api"
            className="h-8 w-full rounded-md border bg-background px-2 text-sm"
            value={settings.openaiApi}
            onChange={(e) => void save({ openaiApi: e.target.value as "responses" | "chat" })}
            aria-describedby="as-openai-api-hint"
          >
            <option value="responses">{t("assistant.admin.openai.apiResponses")}</option>
            <option value="chat">{t("assistant.admin.openai.apiChat")}</option>
          </select>
          <p id="as-openai-api-hint" className="text-xs text-muted-foreground">
            {t("assistant.admin.openai.apiHint")}
          </p>
        </div>
      </div>
    </div>
  );
}

function StatusLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      {ok ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-destructive" />}
      <span>{label}</span>
    </div>
  );
}

function SettingsCard() {
  const { t } = useTranslation();
  const { data: settings } = useAssistantSettings();
  const update = useUpdateAssistantSettings();
  const [modele, setModele] = useState("");
  const [cheminCli, setCheminCli] = useState("");
  const [consignes, setConsignes] = useState("");
  const [domainesWeb, setDomainesWeb] = useState("");

  useEffect(() => {
    if (!settings) return;
    setModele(settings.modele);
    setCheminCli(settings.cheminCli);
    setConsignes(settings.consignes);
    setDomainesWeb(settings.domainesWeb);
  }, [settings]);

  async function save(data: Partial<Omit<AssistantSettings, "id" | "updatedAt">>) {
    try {
      await update.mutateAsync(data);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("assistant.admin.saveFailed"));
    }
  }

  if (!settings) return <Skeleton className="h-64 w-full" />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("assistant.admin.settingsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <ToggleRow label={t("assistant.admin.enabled")} hint={t("assistant.admin.enabledHint")} checked={settings.actif} onChange={(v) => save({ actif: v })} />
        <ToggleRow
          label={t("assistant.admin.includeConfig")}
          hint={t("assistant.admin.includeConfigHint")}
          checked={settings.inclureConfiguration}
          onChange={(v) => save({ inclureConfiguration: v })}
        />
        <ToggleRow
          label={t("assistant.admin.actions")}
          hint={t("assistant.admin.actionsHint")}
          checked={settings.actionsActives}
          onChange={(v) => save({ actionsActives: v })}
        />
        {settings.actionsActives && (
          <div className="border-l-2 border-warning/60 pl-3">
            <ToggleRow
              label={t("assistant.admin.actionsAuto")}
              hint={t("assistant.admin.actionsAutoHint")}
              checked={settings.actionsAuto}
              onChange={(v) => save({ actionsAuto: v })}
            />
          </div>
        )}
        {settings.actionsActives && (
          <div className="border-l-2 border-destructive/60 pl-3">
            <ToggleRow
              label={t("assistant.admin.deletions")}
              hint={t("assistant.admin.deletionsHint")}
              checked={settings.suppressionsActives}
              onChange={(v) => save({ suppressionsActives: v })}
            />
          </div>
        )}
        <ToggleRow label={t("assistant.admin.web")} hint={t("assistant.admin.webHint")} checked={settings.accesWeb} onChange={(v) => save({ accesWeb: v })} />
        {settings.accesWeb && (
          <div className="space-y-1.5 pl-1">
            <Label htmlFor="as-domaines">{t("assistant.admin.webDomains")}</Label>
            <Textarea
              id="as-domaines"
              rows={4}
              value={domainesWeb}
              className="font-mono text-xs"
              onChange={(e) => setDomainesWeb(e.target.value)}
              onBlur={() => domainesWeb !== settings.domainesWeb && save({ domainesWeb })}
            />
            <p className="text-xs text-muted-foreground">{t("assistant.admin.webDomainsHint")}</p>
          </div>
        )}
        <ToggleRow label={t("assistant.admin.journal")} hint={t("assistant.admin.journalHint")} checked={settings.journalActif} onChange={(v) => save({ journalActif: v })} />

        {settings.fournisseur === "claude" && (
        <>
        <div className="space-y-1.5">
          <Label htmlFor="as-modele">{t("assistant.admin.model")}</Label>
          <Input
            id="as-modele"
            value={modele}
            placeholder={t("assistant.admin.modelPlaceholder")}
            onChange={(e) => setModele(e.target.value)}
            onBlur={() => modele !== settings.modele && save({ modele })}
          />
          <p className="text-xs text-muted-foreground">{t("assistant.admin.modelHint")}</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="as-cli">{t("assistant.admin.cliPath")}</Label>
          <Input
            id="as-cli"
            value={cheminCli}
            placeholder="claude"
            onChange={(e) => setCheminCli(e.target.value)}
            onBlur={() => cheminCli !== settings.cheminCli && save({ cheminCli })}
          />
          <p className="text-xs text-muted-foreground">{t("assistant.admin.cliPathHint")}</p>
        </div>
        </>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="as-consignes">{t("assistant.admin.instructions")}</Label>
          <Textarea
            id="as-consignes"
            rows={6}
            value={consignes}
            placeholder={t("assistant.admin.instructionsPlaceholder")}
            onChange={(e) => setConsignes(e.target.value)}
            onBlur={() => consignes !== settings.consignes && save({ consignes })}
          />
          <p className="text-xs text-muted-foreground">{t("assistant.admin.instructionsHint")}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function ToggleRow({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function KnowledgeTab() {
  const { t } = useTranslation();
  const { data: fiches, isLoading } = useKnowledge();
  const update = useUpdateKnowledge();
  const remove = useDeleteKnowledge();
  const [edition, setEdition] = useState<{ fiche: AssistantKnowledge | null } | null>(null);
  const [filtre, setFiltre] = useState("");

  const visibles = (fiches ?? []).filter((f) => {
    const q = filtre.trim().toLocaleLowerCase();
    return !q || f.titre.toLocaleLowerCase().includes(q) || f.contenu.toLocaleLowerCase().includes(q) || f.tags.some((tg) => tg.toLocaleLowerCase().includes(q));
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("assistant.knowledge.intro")}</p>
      <div className="flex items-center gap-2">
        <Input value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder={t("common.typeToFilter")} className="max-w-xs" />
        <Button className="ml-auto" onClick={() => setEdition({ fiche: null })}>
          <Plus /> {t("assistant.knowledge.add")}
        </Button>
      </div>
      {isLoading && <Skeleton className="h-32 w-full" />}
      {fiches && fiches.length === 0 && <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{t("assistant.knowledge.empty")}</p>}
      <div className="space-y-2">
        {visibles.map((f) => (
          <Card key={f.id} className={f.actif ? undefined : "opacity-60"}>
            <CardContent className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{f.titre}</span>
                  {f.tags.map((tg) => (
                    <Badge key={tg} variant="secondary">
                      {tg}
                    </Badge>
                  ))}
                </div>
                <p className="mt-1 line-clamp-2 text-xs whitespace-pre-wrap text-muted-foreground">{f.contenu}</p>
              </div>
              <Switch
                checked={f.actif}
                onCheckedChange={(actif) => update.mutate({ id: f.id, data: { actif } })}
                aria-label={t("assistant.knowledge.fieldActive")}
              />
              <Button variant="ghost" size="icon-sm" onClick={() => setEdition({ fiche: f })} aria-label={t("common.edit")}>
                <Pencil />
              </Button>
              <ConfirmDeleteButton
                title={t("assistant.knowledge.deleteTitle")}
                description={t("assistant.knowledge.deleteDescription", { name: f.titre })}
                onConfirm={() => remove.mutateAsync(f.id)}
              />
            </CardContent>
          </Card>
        ))}
      </div>
      <KnowledgeDialog open={edition !== null} onOpenChange={(o) => !o && setEdition(null)} fiche={edition?.fiche ?? null} />
    </div>
  );
}

function ActivityTab() {
  const { t } = useTranslation();
  const { data: lignes, isLoading, refetch, isFetching } = useActivity();
  const clear = useClearActivity();

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("assistant.activity.intro")}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw /> {t("assistant.activity.refresh")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => clear.mutate()} disabled={!lignes?.length || clear.isPending}>
          <Trash2 /> {t("assistant.activity.clear")}
        </Button>
      </div>
      {isLoading && <Skeleton className="h-32 w-full" />}
      {lignes && lignes.length === 0 && <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{t("assistant.activity.empty")}</p>}
      {lignes && lignes.length > 0 && (
        <div className="divide-y rounded-md border text-sm">
          {lignes.map((a) => (
            <div key={a.id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="w-36 shrink-0 text-xs text-muted-foreground tabular-nums">{new Date(a.createdAt).toLocaleString()}</span>
              <Badge variant="outline" className="w-16 justify-center font-mono text-[11px]">
                {a.methode}
              </Badge>
              <code className="min-w-0 truncate text-xs">{a.route}</code>
              {a.libelle && <span className="ml-auto truncate text-xs">« {a.libelle} »</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
