import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleSlash, Copy, Loader2, Pencil, Play, Plus, ScanSearch, Trash2, Wand2, X, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { useAssistantSettings } from "@/hooks/useAssistant";
import { addDiscoveredFields, applyMessageActions, getMessageActions, type ActionPreview, type ActionResult, type Dependency, type DiscoveryResult } from "@/lib/assistant";
import { cn } from "@/lib/utils";

/**
 * Carte d'un bloc d'actions proposé par l'assistant : ce qui sera créé ou modifié, les erreurs
 * de validation éventuelles, puis « Appliquer ». Rien n'est écrit avant ce clic, et l'écriture
 * passe par l'API de l'application (mêmes contrôles que les formulaires).
 */
export function ActionCard({
  messageId,
  bloc,
  onNavigate,
  onAskFix,
}: {
  messageId: string;
  bloc: number;
  onNavigate?: () => void;
  onAskFix?: (texte: string) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["assistant", "actions", messageId],
    queryFn: () => getMessageActions(messageId),
  });
  const [credentials, setCredentials] = useState<Record<string, Record<string, string>>>({});
  const [enCours, setEnCours] = useState(false);
  const [json, setJson] = useState(false);

  if (isLoading) return <Cadre><p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("assistant.actions.loading")}</p></Cadre>;
  if (error) return <Cadre><p className="text-destructive">{error instanceof Error ? error.message : String(error)}</p></Cadre>;

  const b = data?.blocks[bloc];
  if (!b) return null;

  if (!b.batch) {
    return (
      <Cadre>
        <p className="flex items-center gap-2 font-medium text-destructive">
          <AlertTriangle className="size-4" /> {t("assistant.actions.invalidBlock")}
        </p>
        <p className="text-xs text-muted-foreground">{b.error}</p>
        {onAskFix && (
          <Button variant="outline" size="sm" onClick={() => onAskFix(t("assistant.actions.fixPrompt", { errors: b.error }))}>
            <Wand2 /> {t("assistant.actions.askFix")}
          </Button>
        )}
      </Cadre>
    );
  }

  const lot = b.batch;
  const results = b.state?.results ?? [];
  const resultat = (i: number): ActionResult | undefined => results.find((r) => r.index === i);
  const toutApplique = results.length > 0 && results.every((r) => r.status === "ok");
  const echec = results.some((r) => r.status === "error");
  // Une action déjà appliquée ne bloque plus, même si son aperçu a changé depuis.
  const errors = (b.preview ?? []).filter((a) => a.errors.length && resultat(a.index)?.status !== "ok");
  // Un lot fait uniquement de découvertes n'écrit rien : « Lancer » plutôt qu'« Appliquer ».
  const queDecouvertes = lot.actions.every((a) => a.op === "discover");
  // Un lot qui supprime : bouton rouge « Supprimer », jamais un simple « Appliquer ».
  const supprime = lot.actions.some((a) => a.op === "delete");
  const credentialsManquants = (b.preview ?? []).some(
    (a) => resultat(a.index)?.status !== "ok" && a.credentials?.some((c) => !credentials[String(a.index)]?.[c.key]?.trim())
  );

  async function appliquer() {
    setEnCours(true);
    try {
      const { results: r } = await applyMessageActions(messageId, bloc, credentials);
      const ok = r.filter((x) => x.status === "ok").length;
      if (r.some((x) => x.status === "error")) toast.error(t("assistant.actions.partial", { ok, total: r.length }));
      else toast.success(t("assistant.actions.applied", { count: ok }));
      // Les écrans de l'application (listes, catalogue…) doivent refléter les nouveaux objets.
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError || err instanceof Error ? err.message : String(err));
      await qc.invalidateQueries({ queryKey: ["assistant", "actions", messageId] });
    } finally {
      setEnCours(false);
    }
  }

  function demanderCorrection() {
    const details = [
      ...errors.map((a) => `- action ${a.index + 1} (${a.op} ${a.type}${a.name ? ` « ${a.name} »` : ""}) : ${a.errors.join(" ; ")}`),
      ...results.filter((r) => r.status === "error").map((r) => `- action ${r.index + 1} : ${r.error}`),
    ].join("\n");
    onAskFix?.(t("assistant.actions.fixPrompt", { errors: details }));
  }

  return (
    <Cadre>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{lot.title || t("assistant.actions.defaultTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("assistant.actions.count", { count: lot.actions.length })}</p>
        </div>
        {toutApplique ? (
          <Badge variant="secondary" className={cn("shrink-0 gap-1", b.state?.auto && "bg-warning/15 text-warning")}>
            {b.state?.auto ? <Zap className="size-3" /> : <Check className="size-3" />} {t(b.state?.auto ? "assistant.actions.autoDone" : "assistant.actions.done")}
          </Badge>
        ) : null}
      </div>
      {b.state?.autoIgnore && !results.length && (
        <p className="flex items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {t("assistant.actions.autoSkipped", { reason: t(`assistant.actions.autoSkip_${b.state.autoIgnore}`) })}
        </p>
      )}

      <ul className="space-y-1.5">
        {(b.preview ?? []).map((a) => (
          <LigneAction
            key={a.index}
            messageId={messageId}
            bloc={bloc}
            apercu={a}
            resultat={resultat(a.index)}
            onNavigate={onNavigate}
            credentials={credentials[String(a.index)] ?? {}}
            onCredentials={(v) => setCredentials((c) => ({ ...c, [String(a.index)]: v }))}
          />
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {!toutApplique && (
          <Button
            size="sm"
            variant={supprime ? "destructive" : "default"}
            onClick={appliquer}
            disabled={enCours || errors.length > 0 || credentialsManquants}
          >
            {enCours ? <Loader2 className="animate-spin" /> : supprime ? <Trash2 /> : queDecouvertes ? <Play /> : <Check />}
            {echec
              ? t("assistant.actions.retry")
              : supprime
                ? t("assistant.actions.delete")
                : queDecouvertes
                  ? t("assistant.actions.run")
                  : t("assistant.actions.apply")}
          </Button>
        )}
        {(errors.length > 0 || echec) && onAskFix && (
          <Button variant="outline" size="sm" onClick={demanderCorrection}>
            <Wand2 /> {t("assistant.actions.askFix")}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setJson((j) => !j)}>
          {json ? <ChevronDown /> : <ChevronRight />} JSON
        </Button>
      </div>
      {credentialsManquants && !toutApplique && <p className="text-xs text-muted-foreground">{t("assistant.actions.credentialsNeeded")}</p>}
      {json && <pre className="max-h-72 overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(lot, null, 2)}</pre>}
    </Cadre>
  );
}

function Cadre({ children }: { children: React.ReactNode }) {
  return <div className="space-y-2 rounded-lg border bg-card p-3 text-sm shadow-xs">{children}</div>;
}

function court(v: unknown): string {
  if (v === undefined) return "—";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
}

function LigneAction({
  messageId,
  bloc,
  apercu: a,
  resultat,
  onNavigate,
  credentials,
  onCredentials,
}: {
  messageId: string;
  bloc: number;
  apercu: ActionPreview;
  resultat?: ActionResult;
  onNavigate?: () => void;
  credentials: Record<string, string>;
  onCredentials: (v: Record<string, string>) => void;
}) {
  const { t } = useTranslation();
  const [details, setDetails] = useState(false);
  const Icone = a.op === "create" ? Plus : a.op === "duplicate" ? Copy : a.op === "discover" ? ScanSearch : a.op === "delete" ? Trash2 : Pencil;
  const { data: settings } = useAssistantSettings();
  const fait = resultat?.status === "ok";

  return (
    <li
      className={cn(
        "rounded-md border px-2.5 py-1.5",
        ((a.errors.length && !fait) || a.op === "delete") && "border-destructive/50 bg-destructive/5"
      )}
    >
      <div className="flex items-center gap-2">
        <Icone className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs text-muted-foreground">{t(`assistant.actions.types.${a.type}`, { defaultValue: a.typeLabel })}</span>
        <span className="min-w-0 flex-1 truncate font-medium">
          {a.op === "duplicate" && !fait ? t("assistant.actions.copyOf", { name: a.name ?? "—" }) : (a.name ?? resultat?.name ?? "—")}
        </span>
        {a.changes && (
          <Button type="button" variant="link" size="inline" className="text-xs" onClick={() => setDetails((d) => !d)}>
            {t("assistant.actions.changes", { count: a.changes.length })}
          </Button>
        )}
        {resultat?.status === "ok" && a.op === "delete" ? (
          <span className="flex shrink-0 items-center gap-1 text-xs text-destructive">
            <Trash2 className="size-3.5" /> {t("assistant.actions.deletedDone")}
          </span>
        ) : resultat?.status === "ok" &&
          (resultat.link ? (
            <Link to={resultat.link} onClick={onNavigate} className="flex shrink-0 items-center gap-1 text-xs text-success hover:underline">
              <Check className="size-3.5" /> {t("assistant.actions.open")}
            </Link>
          ) : (
            <Check className="size-3.5 shrink-0 text-success" />
          ))}
        {resultat?.status === "error" && <X className="size-3.5 shrink-0 text-destructive" />}
        {resultat?.status === "ignore" && <CircleSlash className="size-3.5 shrink-0 text-muted-foreground" />}
      </div>

      {a.errors.length > 0 && !fait && (
        <ul className="mt-1 list-disc pl-5 text-xs text-destructive">
          {a.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {resultat?.status === "error" && <p className="mt-1 text-xs text-destructive">{resultat.error}</p>}

      {a.op === "delete" && !fait && settings && !settings.deletionsEnabled && (
        <p className="mt-1 text-xs">
          {t("assistant.actions.deletionsOff")}{" "}
          <Link to="/admin/assistant" onClick={onNavigate} className="text-primary hover:underline">
            {t("assistant.actions.enableDeletions")}
          </Link>
        </p>
      )}
      {a.op === "delete" && (fait || !a.errors.length) && <Dependances liste={resultat?.dependencies ?? a.dependencies ?? []} />}
      {a.warnings && !fait && (
        <div className="mt-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs">
          <p className="font-medium text-warning">{t("assistant.actions.similarTitle")}</p>
          <ul className="list-disc pl-4">
            {a.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {a.impacts && !fait && (
        <div className={cn("mt-1.5 rounded-md border px-2 py-1.5 text-xs", a.critical ? "border-warning/40 bg-warning/10" : "border-border")}>
          <p className={cn("font-medium", a.critical && "text-warning")}>{t(a.critical ? "assistant.actions.impactCritical" : "assistant.actions.impactTitle")}</p>
          <ul className="space-y-0.5 pl-3">
            {a.impacts.map((i) => (
              <li key={i.kind}>
                <span className="font-medium">{t(`assistant.actions.impact_${i.kind}`)}</span>
                <span className="text-muted-foreground"> — {i.names.join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {a.discovery && !resultat?.discovery && (
        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          <p>
            {t("assistant.actions.discoverRuns", {
              call: a.discovery.call ? `${a.discovery.implementer} (${a.discovery.call})` : a.discovery.implementer,
              environment: a.discovery.environment,
            })}
          </p>
          {a.discovery.confirmation && (
            <p className="flex items-center gap-1 text-warning">
              <AlertTriangle className="size-3" /> {t("assistant.actions.discoverConfirm")}
            </p>
          )}
        </div>
      )}
      {resultat?.discovery && <ResultatDecouverte messageId={messageId} bloc={bloc} index={a.index} d={resultat.discovery} />}

      {details && a.changes && (
        <table className="mt-1.5 w-full table-fixed text-xs">
          <tbody>
            {a.changes.map((c) => (
              <tr key={c.field} className="align-top">
                <td className="w-1/4 truncate py-0.5 pr-2 font-mono text-muted-foreground" title={c.field}>{c.field}</td>
                <td className="w-3/8 py-0.5 pr-2 break-all text-muted-foreground line-through">{court(c.before)}</td>
                <td className="w-3/8 py-0.5 break-all">{court(c.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {a.credentials && !fait && (
        <div className="mt-2 space-y-1.5">
          <p className="text-xs text-muted-foreground">{t("assistant.actions.credentialsHint")}</p>
          {a.credentials.map((c) => (
            <Input
              key={c.key}
              type={c.secret ? "password" : "text"}
              autoComplete="off"
              placeholder={c.label}
              aria-label={c.label}
              value={credentials[c.key] ?? ""}
              onChange={(e) => onCredentials({ ...credentials, [c.key]: e.target.value })}
              className="h-7 text-xs"
            />
          ))}
        </div>
      )}
    </li>
  );
}

/**
 * Résultat d'une découverte : nouveaux champs à cocher, champs du contrat absents de
 * l'échantillon, et l'ajout au contrat en un clic (rien n'est écrit avant ce clic).
 */
function ResultatDecouverte({ messageId, bloc, index, d }: { messageId: string; bloc: number; index: number; d: DiscoveryResult }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const addedFields = new Set(d.addedFields ?? []);
  // Après un ajout partiel (mode automatique : premier niveau seulement), le reste reste à cocher.
  const restants = d.newFields.filter((f) => !addedFields.has(f.key));
  const [selection, setSelection] = useState<Set<string>>(() => new Set(addedFields.size ? [] : restants.map((f) => f.key)));
  const [enCours, setEnCours] = useState(false);

  async function ajouter() {
    setEnCours(true);
    try {
      const { addedFields: r } = await addDiscoveredFields(messageId, bloc, index, [...selection].filter((c) => !addedFields.has(c)));
      toast.success(t("assistant.actions.discoverAdded", { count: r.length }));
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("assistant.actions.discoverAddFailed"));
    } finally {
      setEnCours(false);
    }
  }

  function basculer(key: string) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="mt-1.5 space-y-1.5 text-xs">
      <p className="text-muted-foreground">
        {d.implementerName} · {d.environment} · {t("assistant.actions.discoverSampled", { count: d.sampledItems })}
      </p>
      {d.newFields.length === 0 ? (
        <p className="flex items-center gap-1 text-success">
          <Check className="size-3.5" /> {t("assistant.actions.discoverNone")}
        </p>
      ) : (
        <>
          <p className="font-medium">{t("assistant.actions.discoverNew", { count: d.newFields.length })}</p>
          <ul className="space-y-0.5">
            {d.newFields.map((f) => (
              <li key={f.key}>
                <label className="flex items-center gap-2">
                  {addedFields.has(f.key) ? (
                    <Check className="size-3.5 text-success" />
                  ) : (
                    <input type="checkbox" className="size-3.5 accent-primary" checked={selection.has(f.key)} onChange={() => basculer(f.key)} />
                  )}
                  <span className="font-mono">{f.key}</span>
                  <Badge variant="outline" className="h-5 px-1 text-[11px]">{f.type}</Badge>
                  {f.presentInAll && <span className="text-muted-foreground">{t("assistant.actions.discoverAlways")}</span>}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.missingFields.length > 0 && (
        <p className="text-muted-foreground">
          {t("assistant.actions.discoverMissing")} <span className="font-mono">{d.missingFields.join(", ")}</span>
        </p>
      )}
      {addedFields.size > 0 && (
        <Badge variant="secondary" className="gap-1">
          <Check className="size-3" /> {t("assistant.actions.discoverAdded", { count: addedFields.size })}
        </Badge>
      )}
      {restants.length > 0 && (
        <div className="space-y-1">
          <Button size="sm" variant="outline" onClick={ajouter} disabled={enCours || selection.size === 0}>
            {enCours ? <Loader2 className="animate-spin" /> : <Plus />}
            {t("assistant.actions.discoverAdd", { count: selection.size })}
          </Button>
          {d.implementerType === "request" && (
            <p className="text-muted-foreground">{t("assistant.actions.discoverAddHint", { name: d.implementerName })}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Plan d'une suppression : ce qui part avec l'objet, ce qui reste détaché, ce qui pointera dans le vide. */
function Dependances({ liste }: { liste: Dependency[] }) {
  const { t } = useTranslation();
  if (!liste.length) return <p className="mt-1 text-xs text-muted-foreground">{t("assistant.actions.depNone")}</p>;
  const groupes = [
    { effect: "deleted", title: t("assistant.actions.depDeleted"), classe: "text-destructive" },
    { effect: "detached", title: t("assistant.actions.depUnlinked"), classe: "text-muted-foreground" },
    { effect: "broken", title: t("assistant.actions.depBroken"), classe: "text-warning" },
  ] as const;
  return (
    <div className="mt-1.5 space-y-1 text-xs">
      {groupes.map(({ effect, title, classe }) => {
        const deps = liste.filter((d) => d.effect === effect);
        if (!deps.length) return null;
        return (
          <div key={effect}>
            <p className={cn("font-medium", classe)}>{title}</p>
            <ul className="space-y-0.5 pl-3">
              {deps.map((d) => (
                <li key={d.type}>
                  <span className="font-medium">
                    {d.total} × {t(`assistant.actions.types.${d.type}`, { defaultValue: d.type })}
                  </span>
                  {d.names.length > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      — {d.names.join(", ")}
                      {d.total > d.names.length ? "…" : ""}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
