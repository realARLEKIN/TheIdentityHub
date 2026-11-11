import { memo, useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, ChevronRight, FileJson, Folder, Info, Upload } from "lucide-react";
import { useImportPostmanCollection } from "@/hooks/useApiCatalog";
import { useConsole } from "@/contexts/console-context";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { flattenFolderTree } from "@/lib/apiCatalog/folderTree";
import {
  buildImportPlan,
  parsePostmanCollection,
  POSTMAN_MAX_FILE_BYTES,
  readPostmanJson,
  selectableRequestKeys,
  summarizeTree,
  uniqueRequestName,
  type PostmanImportNode,
} from "@/lib/apiCatalog/postman";

function findRequestNode(nodes: PostmanImportNode[], key: string): Extract<PostmanImportNode, { kind: "request" }> | undefined {
  for (const node of nodes) {
    if (node.kind === "request" && node.key === key) return node;
    if (node.kind === "folder") {
      const found = findRequestNode(node.enfants, key);
      if (found) return found;
    }
  }
  return undefined;
}
import type { ApiMethod, ApiRequest, ApiRequestFolder, I18nMessage } from "@/lib/types";
import { MethodBadge } from "./MethodBadge";
import { CapabilityAttachStep, type ImportedRequest } from "./CapabilityAttachStep";

const ROOT = "__root__";
const API_METHODS: readonly string[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

/** `https://{tenant}.api.x.com` → motif d'origine, pour repérer un préfixe d'un autre domaine. */
function originPattern(formatUrlApi: string): RegExp | null {
  const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+/i.exec(formatUrlApi.trim())?.[0];
  if (!origin) return null;
  const escaped = origin
    .split(/\{[^}]*\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
  return new RegExp(`^${escaped}$`, "i");
}

/**
 * Import d'une collection Postman dans le catalogue de la Solution sélectionnée.
 *
 * Le fichier est lu et converti DANS LE NAVIGATEUR (module `postman.ts`) : il n'est jamais
 * téléversé. Seules les définitions converties et sélectionnées partent au serveur, qui les
 * revalide intégralement.
 */
export function PostmanImportDialog({
  solutionId,
  solutionApiUrl,
  folders,
  requests,
  onImported,
}: {
  solutionId: string;
  solutionApiUrl: string;
  folders: ApiRequestFolder[];
  requests: ApiRequest[];
  onImported: (arrivalFolderId: string | null) => void;
}) {
  const { t } = useTranslation();
  const { push } = useConsole();
  const importMutation = useImportPostmanCollection(solutionId);
  const fileInput = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [json, setJson] = useState<unknown>(null);
  const [prefix, setPrefix] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [destination, setDestination] = useState<string>(ROOT);
  const [wrap, setWrap] = useState(true);
  // Après l'import : requêtes créées, proposées au rattachement à des capabilities (lot E).
  const [imported, setImported] = useState<ImportedRequest[] | null>(null);

  const tm = (message: I18nMessage) => t(message.key, message.params ?? {});

  function reset() {
    setDragOver(false);
    setFileError(null);
    setFileName(null);
    setJson(null);
    setPrefix("");
    setSelected(new Set());
    setCollapsed(new Set());
    setDestination(ROOT);
    setWrap(true);
    setImported(null);
    setOnlyIssues(false);
  }

  // Le préfixe modifié reconvertit l'arbre en direct : les clés de sélection sont stables.
  const parsed = useMemo(() => (json === null ? null : parsePostmanCollection(json, { basePrefix: prefix })), [json, prefix]);
  const result = parsed?.ok ? parsed : null;

  async function loadFile(files: FileList | null) {
    setFileError(null);
    if (!files || files.length === 0) return;
    if (files.length > 1) return setFileError(t("apiCatalog.postmanImport.oneFile"));
    const file = files[0];
    // Contrôle de l'extension au dépôt : un glisser-déposer ignore l'attribut `accept`.
    if (!/\.json$/i.test(file.name)) return setFileError(t("apiCatalog.postmanImport.notJson", { name: file.name }));
    if (file.size > POSTMAN_MAX_FILE_BYTES) {
      return setFileError(t("apiCatalog.postmanImport.tooLarge", { size: Math.round(POSTMAN_MAX_FILE_BYTES / 1024 / 1024) }));
    }
    const read = readPostmanJson(await file.text());
    if (!read.ok) return setFileError(tm(read.error));
    const first = parsePostmanCollection(read.json, { basePrefix: null });
    if (!first.ok) return setFileError(tm(first.error));
    setFileName(file.name);
    setJson(read.json);
    setPrefix(first.basePrefix);
    // Par défaut, seul ce qui se convertit fidèlement est coché ; une requête partielle se
    // coche explicitement, en connaissance de ses motifs.
    const keys = new Set<string>();
    const visit = (nodes: PostmanImportNode[]) =>
      nodes.forEach((n) => (n.kind === "folder" ? visit(n.enfants) : n.status === "importable" && keys.add(n.key)));
    visit(first.tree);
    setSelected(keys);
  }

  const summary = useMemo(() => (result ? summarizeTree(result.tree) : null), [result]);

  // Avertissements : ce qui ne sera PAS repris à l'identique, regroupé par motif (avec des
  // exemples de requêtes), pour que l'utilisateur le sache avant d'importer.
  const warnings = useMemo(() => {
    const groups = new Map<string, { status: "partial" | "unsupported"; names: string[] }>();
    const issueKeys = new Set<string>();
    const visit = (nodes: PostmanImportNode[]) =>
      nodes.forEach((n) => {
        if (n.kind === "folder") return visit(n.enfants);
        if (n.status === "importable") return;
        issueKeys.add(n.key);
        for (const reason of n.reasons) {
          const motif = reason.key.split(".").pop()!;
          const group = groups.get(motif) ?? { status: n.status, names: [] };
          if (n.status === "unsupported") group.status = "unsupported";
          if (!group.names.includes(n.nom)) group.names.push(n.nom);
          groups.set(motif, group);
        }
      });
    if (result) visit(result.tree);
    // Non importables d'abord, puis par nombre de requêtes touchées.
    const list = [...groups.entries()].sort(
      (a, b) => (a[1].status === b[1].status ? b[1].names.length - a[1].names.length : a[1].status === "unsupported" ? -1 : 1)
    );
    return { list, issueKeys };
  }, [result]);
  const [onlyIssues, setOnlyIssues] = useState(false);

  // Sélection effective : une requête devenue non importable (préfixe modifié) sort d'office.
  const effective = useMemo(() => {
    if (!result) return new Set<string>();
    const allowed = new Set(selectableRequestKeys(result.tree));
    return new Set([...selected].filter((k) => allowed.has(k)));
  }, [result, selected]);

  const destinationId = destination === ROOT ? null : destination;
  const plan = useMemo(
    () => (result ? buildImportPlan(result.tree, effective, wrap ? result.collectionNom : null) : null),
    [result, effective, wrap]
  );

  // Conflits ANNONCÉS avant d'importer : dossiers réutilisés (même chemin) et noms de requête
  // déjà pris (décision D2). Le serveur refait le même calcul au moment de créer.
  const preview = useMemo(() => {
    const reusedFolders = new Set<string>();
    const renamed = new Map<string, string>();
    if (!plan) return { reusedFolders, renamed };
    // Id réel de chaque dossier du plan s'il existe déjà ; `undefined` = nouveau (ses enfants
    // le seront donc aussi).
    const realOf = new Map<string, string | undefined>();
    for (const f of plan.folders) {
      const parentReal = f.parentTempId ? realOf.get(f.parentTempId) : destinationId;
      const existing =
        parentReal === undefined ? undefined : folders.find((x) => (x.parentId ?? null) === parentReal && x.nom === f.nom);
      realOf.set(f.tempId, existing?.id);
      if (existing) reusedFolders.add(f.tempId);
    }
    const taken = new Set(requests.map((r) => r.nom));
    const folderNom = new Map(plan.folders.map((f) => [f.tempId, f.nom]));
    for (const r of plan.requests) {
      const nom = uniqueRequestName(r.definition.nom, r.folderTempId ? folderNom.get(r.folderTempId)! : null, taken);
      taken.add(nom);
      if (nom !== r.definition.nom) renamed.set(r.key, nom);
    }
    return { reusedFolders, renamed };
  }, [plan, folders, requests, destinationId]);

  // Préfixe comparé à l'URL API de la Solution : l'URL elle-même, ou la valeur de la variable
  // de préfixe (`{{baseUrl}}` = `https://{tenant}.api…`) quand la collection la définit.
  const prefixValue = result?.basePrefix === prefix ? result.basePrefixValue : null;
  const prefixWarning = useMemo(() => {
    const compared = prefixValue ?? prefix;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(compared)) return false;
    const pattern = originPattern(solutionApiUrl);
    const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+/i.exec(compared)?.[0];
    return !!pattern && !!origin && !pattern.test(origin);
  }, [prefix, prefixValue, solutionApiUrl]);

  const toggleKeys = useCallback((keys: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  // Calculs par arbre, pas par rendu : une collection de plusieurs centaines de requêtes doit
  // rester fluide à chaque case cochée.
  const folderKeys = useMemo(() => {
    const map = new Map<string, string[]>();
    const visit = (nodes: PostmanImportNode[]) =>
      nodes.forEach((n) => {
        if (n.kind !== "folder") return;
        map.set(n.key, selectableRequestKeys(n.enfants));
        visit(n.enfants);
      });
    if (result) visit(result.tree);
    return map;
  }, [result]);
  const tooltips = useMemo(() => {
    const map = new Map<string, string>();
    const visit = (nodes: PostmanImportNode[]) =>
      nodes.forEach((n) => (n.kind === "folder" ? visit(n.enfants) : map.set(n.key, [...n.reasons, ...n.notes].map(tm).join("\n"))));
    if (result) visit(result.tree);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, t]);

  async function onImport() {
    if (!plan || plan.requests.length === 0) return;
    try {
      const res = await importMutation.mutateAsync({
        solutionId,
        destinationFolderId: destinationId,
        folders: plan.folders,
        requests: plan.requests.map((r) => ({ folderTempId: r.folderTempId, definition: r.definition })),
      });
      toast.success(t("apiCatalog.postmanImport.success", { count: res.requestsCreated }));
      push({
        level: "success",
        source: result?.collectionNom,
        message: t("apiCatalog.postmanImport.consoleDone", {
          requests: res.requestsCreated,
          created: res.foldersCreated,
          reused: res.foldersReused,
          renamed: res.renamed.length,
        }),
        detail: res.renamed.length > 0 ? res.renamed.map((r) => `${r.from} → ${r.to}`).join("\n") : undefined,
      });
      // Ce qui est importé SANS être fidèle à l'original reste visible après coup, dans la console.
      const partial = plan.requests
        .map((r, i) => ({ node: findRequestNode(result!.tree, r.key), nom: res.requests[i]?.nom ?? r.definition.nom }))
        .filter((x) => x.node?.status === "partial");
      if (partial.length > 0) {
        push({
          level: "warn",
          source: result?.collectionNom,
          message: t("apiCatalog.postmanImport.consolePartial", { count: partial.length }),
          detail: partial.map((x) => `${x.nom} : ${x.node!.reasons.map(tm).join(" ; ")}`).join("\n"),
        });
      }
      onImported(res.arrivalFolderId);
      // Les exemples de réponse ne servent qu'ici : proposer un contrat de capability.
      const examples = plan.requests.map((r) => findRequestNode(result!.tree, r.key)?.example);
      const next = res.requests.map((r, i) => ({ id: r.id, nom: r.nom, method: plan.requests[i].definition.method, example: examples[i] }));
      if (next.some((r) => r.example !== undefined)) {
        setImported(next);
      } else {
        setOpen(false);
        reset();
      }
    } catch (err) {
      const i18n = err instanceof ApiError ? err.i18n : undefined;
      const detail = i18n ? t(i18n.key, i18n.params ?? {}) : err instanceof ApiError ? err.message : t("apiCatalog.postmanImport.failed");
      const requestNom = i18n?.params?.requestNom;
      toast.error(requestNom && !i18n?.key.startsWith("apiCatalog.errors.postman") ? t("apiCatalog.postmanImport.rejected", { name: requestNom, detail }) : detail);
    }
  }

  function hasIssue(node: PostmanImportNode): boolean {
    return node.kind === "folder" ? node.enfants.some(hasIssue) : warnings.issueKeys.has(node.key);
  }

  function renderNodes(nodes: PostmanImportNode[], depth: number): React.ReactNode {
    return (onlyIssues ? nodes.filter(hasIssue) : nodes).map((node) => {
      if (node.kind === "folder") {
        const keys = folderKeys.get(node.key) ?? [];
        const count = keys.filter((k) => effective.has(k)).length;
        const isCollapsed = collapsed.has(node.key);
        const reused = preview.reusedFolders.has(`f:${node.key}`);
        return (
          <div key={node.key}>
            <div className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-muted/40" style={{ paddingLeft: depth * 16 + 4 }}>
              <button
                type="button"
                className="text-muted-foreground"
                aria-label={isCollapsed ? t("apiCatalog.postmanImport.expand") : t("apiCatalog.postmanImport.collapse")}
                onClick={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(node.key)) next.delete(node.key);
                    else next.add(node.key);
                    return next;
                  })
                }
              >
                {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              </button>
              <Checkbox
                checked={keys.length > 0 && count === keys.length}
                indeterminate={count > 0 && count < keys.length}
                disabled={keys.length === 0}
                onCheckedChange={() => toggleKeys(keys, count < keys.length)}
                aria-label={node.nom}
              />
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-medium" title={node.description}>
                {node.nom}
              </span>
              {reused && (
                <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground" title={t("apiCatalog.postmanImport.mergedTooltip")}>
                  {t("apiCatalog.postmanImport.merged")}
                  <span className="sr-only"> — {t("apiCatalog.postmanImport.mergedTooltip")}</span>
                </span>
              )}
            </div>
            {!isCollapsed && renderNodes(node.enfants, depth + 1)}
          </div>
        );
      }

      const checked = effective.has(node.key);
      return (
        <RequestRow
          key={node.key}
          node={node}
          depth={depth}
          checked={checked}
          renamedTo={checked ? preview.renamed.get(node.key) : undefined}
          tooltip={tooltips.get(node.key) ?? ""}
          onToggle={toggleKeys}
        />
      );
    });
  }

  const count = plan?.requests.length ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 basis-full">
            <Upload /> {t("apiCatalog.postmanImport.button")}
          </Button>
        }
      />
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("apiCatalog.postmanImport.title")}</DialogTitle>
          <DialogDescription>{t("apiCatalog.postmanImport.description")}</DialogDescription>
        </DialogHeader>

        {imported ? (
          <CapabilityAttachStep
            solutionId={solutionId}
            imported={imported}
            onDone={() => {
              setOpen(false);
              reset();
            }}
          />
        ) : !result ? (
          <div className="space-y-2">
            {/* Zone de dépôt : c'est un bouton (atteignable au clavier), qui accepte aussi un glisser. */}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void loadFile(e.dataTransfer.files);
              }}
              className={cn(
                "flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50",
                dragOver && "border-primary bg-primary/5"
              )}
            >
              <FileJson className="size-8 text-muted-foreground" />
              <span className="text-sm font-medium">{t("apiCatalog.postmanImport.dropTitle")}</span>
              <span className="text-xs text-muted-foreground">{t("apiCatalog.postmanImport.dropHint")}</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void loadFile(e.target.files);
                e.target.value = "";
              }}
            />
            {fileError && (
              <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {fileError}
              </p>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="max-h-36 shrink-0 space-y-1 overflow-y-auto rounded-md border bg-muted/30 p-2.5 text-sm">
              <p className="font-medium">
                {fileName} —{" "}
                {[
                  t("apiCatalog.postmanImport.summaryFolders", { count: summary!.folders }),
                  t("apiCatalog.postmanImport.summaryRequests", { count: summary!.requests }),
                  summary!.partial > 0 ? t("apiCatalog.postmanImport.summaryPartial", { count: summary!.partial }) : null,
                  summary!.unsupported > 0 ? t("apiCatalog.postmanImport.summaryUnsupported", { count: summary!.unsupported }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {result.notices.map((notice) => (
                <p key={notice.key} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Info className="mt-0.5 size-3.5 shrink-0" /> {tm(notice)}
                </p>
              ))}
            </div>

            {warnings.list.length > 0 && (
              <div
                role="status"
                className="max-h-36 shrink-0 space-y-1 overflow-y-auto rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-sm text-amber-900 dark:text-amber-200"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="size-4 shrink-0" />
                    {t("apiCatalog.postmanImport.warningsTitle", { count: warnings.issueKeys.size })}
                  </p>
                  <button
                    type="button"
                    className="shrink-0 text-xs underline-offset-2 hover:underline"
                    onClick={() => setOnlyIssues((v) => !v)}
                  >
                    {onlyIssues ? t("apiCatalog.postmanImport.showAll") : t("apiCatalog.postmanImport.showIssues")}
                  </button>
                </div>
                {warnings.list.map(([motif, group]) => (
                  <p key={motif} className="text-xs">
                    <span className={cn("font-medium", group.status === "unsupported" && "text-destructive")}>
                      {t(`apiCatalog.postmanImport.warnings.${motif}`, { count: group.names.length })}
                    </span>{" "}
                    <span className="opacity-80">
                      — {group.names.slice(0, 3).join(", ")}
                      {group.names.length > 3 ? t("apiCatalog.postmanImport.andMore", { count: group.names.length - 3 }) : ""}
                    </span>
                  </p>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="postman-prefix">{t("apiCatalog.postmanImport.prefixLabel")}</Label>
                <Input
                  id="postman-prefix"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  list="postman-prefixes"
                  className="font-mono text-xs"
                />
                <datalist id="postman-prefixes">
                  {result.detectedPrefixes.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
                {prefixValue && (
                  <p className="truncate font-mono text-xs text-muted-foreground" title={prefixValue}>
                    {prefix} = {prefixValue}
                  </p>
                )}
                <p className={cn("text-xs", prefixWarning ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                  {prefixWarning
                    ? t("apiCatalog.postmanImport.prefixOtherDomain", { url: solutionApiUrl })
                    : t("apiCatalog.postmanImport.prefixHint", { url: solutionApiUrl })}
                </p>
              </div>
              <div className="space-y-1">
                <Label>{t("apiCatalog.postmanImport.destinationLabel")}</Label>
                <SearchableSelect aria-label={t("apiCatalog.postmanImport.destinationLabel")}
                  value={destination}
                  onValueChange={setDestination}
                  className="w-full"
                  options={[
                    { value: ROOT, label: t("apiCatalog.postmanImport.destinationRoot") },
                    ...flattenFolderTree(folders).map(({ folder, path }) => ({ value: folder.id, label: path })),
                  ]}
                />
                <label className="flex items-center gap-2 pt-1 text-sm">
                  <Checkbox checked={wrap} onCheckedChange={(v) => setWrap(!!v)} />
                  <span className="min-w-0 truncate">{t("apiCatalog.postmanImport.wrap", { name: result.collectionNom })}</span>
                  {wrap && preview.reusedFolders.has("wrapper") && (
                    <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{t("apiCatalog.postmanImport.merged")}</span>
                  )}
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t("apiCatalog.postmanImport.treeHint")}</span>
              <span className="flex gap-2">
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => setSelected(new Set(selectableRequestKeys(result.tree)))}>
                  {t("apiCatalog.postmanImport.selectAll")}
                </button>
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => setSelected(new Set())}>
                  {t("apiCatalog.postmanImport.selectNone")}
                </button>
              </span>
            </div>
            <div className="min-h-40 flex-1 overflow-y-auto rounded-md border p-1">{renderNodes(result.tree, 0)}</div>
          </div>
        )}

        {!imported && (
          <DialogFooter>
            {result && (
              <Button type="button" variant="ghost" onClick={reset}>
                {t("apiCatalog.postmanImport.otherFile")}
              </Button>
            )}
            <Button type="button" disabled={!result || count === 0 || importMutation.isPending} onClick={onImport}>
              {t("apiCatalog.postmanImport.submit", { count })}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Ligne de requête de l'arbre d'import — mémoïsée : seule la ligne cochée se re-rend. */
const RequestRow = memo(function RequestRow({
  node,
  depth,
  checked,
  renamedTo,
  tooltip,
  onToggle,
}: {
  node: Extract<PostmanImportNode, { kind: "request" }>;
  depth: number;
  checked: boolean;
  renamedTo: string | undefined;
  tooltip: string;
  onToggle: (keys: string[], on: boolean) => void;
}) {
  const { t } = useTranslation();
  const unsupported = node.status === "unsupported";
  return (
    <label
      className={cn("flex items-center gap-1.5 rounded px-1 py-0.5 text-sm hover:bg-muted/40", unsupported && "opacity-60")}
      style={{ paddingLeft: depth * 16 + 22 }}
      title={tooltip || undefined}
    >
      <Checkbox checked={checked} disabled={unsupported} onCheckedChange={(v) => onToggle([node.key], !!v)} />
      {API_METHODS.includes(node.method) ? (
        <MethodBadge method={node.method as ApiMethod} />
      ) : (
        <span className="rounded border px-1 font-mono text-[11px] text-muted-foreground">{node.method}</span>
      )}
      <span className="min-w-24 truncate">{node.nom}</span>
      {/* Le nouveau nom cède la place en premier : le nom d'origine reste lisible. */}
      {renamedTo && (
        <span className="min-w-0 shrink-[3] truncate text-xs text-muted-foreground" title={renamedTo}>
          → {renamedTo}
        </span>
      )}
      {node.status === "partial" && (
        <>
          <span className="shrink-0 rounded bg-amber-500/15 px-1.5 text-[11px] text-amber-700 dark:text-amber-400">
            {t("apiCatalog.postmanImport.partial")}
          </span>
          {/* Le premier motif, lisible sans survol ; les autres restent dans l'info-bulle. */}
          <span className="min-w-0 shrink truncate text-xs text-amber-700 dark:text-amber-400">{tooltip.split("\n")[0]}</span>
        </>
      )}
      {unsupported && (
        <span className="min-w-0 shrink truncate text-xs text-destructive">{tooltip.split("\n")[0]}</span>
      )}
    </label>
  );
});
