import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleSlash, Loader2, Pencil, Play, Plus, ScanSearch, Trash2, Wand2, X, Zap } from "lucide-react";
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

  const b = data?.blocs[bloc];
  if (!b) return null;

  if (!b.lot) {
    return (
      <Cadre>
        <p className="flex items-center gap-2 font-medium text-destructive">
          <AlertTriangle className="size-4" /> {t("assistant.actions.invalidBlock")}
        </p>
        <p className="text-xs text-muted-foreground">{b.erreur}</p>
        {onAskFix && (
          <Button variant="outline" size="sm" onClick={() => onAskFix(t("assistant.actions.fixPrompt", { errors: b.erreur }))}>
            <Wand2 /> {t("assistant.actions.askFix")}
          </Button>
        )}
      </Cadre>
    );
  }

  const lot = b.lot;
  const resultats = b.etat?.resultats ?? [];
  const resultat = (i: number): ActionResult | undefined => resultats.find((r) => r.index === i);
  const toutApplique = resultats.length > 0 && resultats.every((r) => r.statut === "ok");
  const echec = resultats.some((r) => r.statut === "erreur");
  // Une action déjà appliquée ne bloque plus, même si son aperçu a changé depuis.
  const erreurs = (b.apercu ?? []).filter((a) => a.erreurs.length && resultat(a.index)?.statut !== "ok");
  // Un lot fait uniquement de découvertes n'écrit rien : « Lancer » plutôt qu'« Appliquer ».
  const queDecouvertes = lot.actions.every((a) => a.op === "discover");
  // Un lot qui supprime : bouton rouge « Supprimer », jamais un simple « Appliquer ».
  const supprime = lot.actions.some((a) => a.op === "delete");
  const credentialsManquants = (b.apercu ?? []).some(
    (a) => resultat(a.index)?.statut !== "ok" && a.credentials?.some((c) => !credentials[String(a.index)]?.[c.cle]?.trim())
  );

  async function appliquer() {
    setEnCours(true);
    try {
      const { resultats: r } = await applyMessageActions(messageId, bloc, credentials);
      const ok = r.filter((x) => x.statut === "ok").length;
      if (r.some((x) => x.statut === "erreur")) toast.error(t("assistant.actions.partial", { ok, total: r.length }));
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
      ...erreurs.map((a) => `- action ${a.index + 1} (${a.op} ${a.type}${a.nom ? ` « ${a.nom} »` : ""}) : ${a.erreurs.join(" ; ")}`),
      ...resultats.filter((r) => r.statut === "erreur").map((r) => `- action ${r.index + 1} : ${r.erreur}`),
    ].join("\n");
    onAskFix?.(t("assistant.actions.fixPrompt", { errors: details }));
  }

  return (
    <Cadre>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{lot.titre || t("assistant.actions.defaultTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("assistant.actions.count", { count: lot.actions.length })}</p>
        </div>
        {toutApplique ? (
          <Badge variant="secondary" className={cn("shrink-0 gap-1", b.etat?.auto && "bg-warning/15 text-warning")}>
            {b.etat?.auto ? <Zap className="size-3" /> : <Check className="size-3" />} {t(b.etat?.auto ? "assistant.actions.autoDone" : "assistant.actions.done")}
          </Badge>
        ) : null}
      </div>
      {b.etat?.autoIgnore && !resultats.length && (
        <p className="flex items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {t("assistant.actions.autoSkipped", { reason: t(`assistant.actions.autoSkip_${b.etat.autoIgnore}`) })}
        </p>
      )}

      <ul className="space-y-1.5">
        {(b.apercu ?? []).map((a) => (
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
            disabled={enCours || erreurs.length > 0 || credentialsManquants}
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
        {(erreurs.length > 0 || echec) && onAskFix && (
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
  const Icone = a.op === "create" ? Plus : a.op === "discover" ? ScanSearch : a.op === "delete" ? Trash2 : Pencil;
  const { data: settings } = useAssistantSettings();
  const fait = resultat?.statut === "ok";

  return (
    <li
      className={cn(
        "rounded-md border px-2.5 py-1.5",
        ((a.erreurs.length && !fait) || a.op === "delete") && "border-destructive/50 bg-destructive/5"
      )}
    >
      <div className="flex items-center gap-2">
        <Icone className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs text-muted-foreground">{t(`assistant.actions.types.${a.type}`, { defaultValue: a.typeLabel })}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{a.nom ?? resultat?.nom ?? "—"}</span>
        {a.changements && (
          <Button type="button" variant="link" size="inline" className="text-xs" onClick={() => setDetails((d) => !d)}>
            {t("assistant.actions.changes", { count: a.changements.length })}
          </Button>
        )}
        {resultat?.statut === "ok" && a.op === "delete" ? (
          <span className="flex shrink-0 items-center gap-1 text-xs text-destructive">
            <Trash2 className="size-3.5" /> {t("assistant.actions.deletedDone")}
          </span>
        ) : resultat?.statut === "ok" &&
          (resultat.lien ? (
            <Link to={resultat.lien} onClick={onNavigate} className="flex shrink-0 items-center gap-1 text-xs text-success hover:underline">
              <Check className="size-3.5" /> {t("assistant.actions.open")}
            </Link>
          ) : (
            <Check className="size-3.5 shrink-0 text-success" />
          ))}
        {resultat?.statut === "erreur" && <X className="size-3.5 shrink-0 text-destructive" />}
        {resultat?.statut === "ignore" && <CircleSlash className="size-3.5 shrink-0 text-muted-foreground" />}
      </div>

      {a.erreurs.length > 0 && !fait && (
        <ul className="mt-1 list-disc pl-5 text-xs text-destructive">
          {a.erreurs.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {resultat?.statut === "erreur" && <p className="mt-1 text-xs text-destructive">{resultat.erreur}</p>}

      {a.op === "delete" && !fait && settings && !settings.suppressionsActives && (
        <p className="mt-1 text-xs">
          {t("assistant.actions.deletionsOff")}{" "}
          <Link to="/admin/assistant" onClick={onNavigate} className="text-primary hover:underline">
            {t("assistant.actions.enableDeletions")}
          </Link>
        </p>
      )}
      {a.op === "delete" && (fait || !a.erreurs.length) && <Dependances liste={resultat?.dependances ?? a.dependances ?? []} />}
      {a.impacts && !fait && (
        <div className={cn("mt-1.5 rounded-md border px-2 py-1.5 text-xs", a.critique ? "border-warning/40 bg-warning/10" : "border-border")}>
          <p className={cn("font-medium", a.critique && "text-warning")}>{t(a.critique ? "assistant.actions.impactCritical" : "assistant.actions.impactTitle")}</p>
          <ul className="space-y-0.5 pl-3">
            {a.impacts.map((i) => (
              <li key={i.kind}>
                <span className="font-medium">{t(`assistant.actions.impact_${i.kind}`)}</span>
                <span className="text-muted-foreground"> — {i.noms.join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {a.decouverte && !resultat?.decouverte && (
        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          <p>
            {t("assistant.actions.discoverRuns", {
              call: a.decouverte.appel ? `${a.decouverte.implementeur} (${a.decouverte.appel})` : a.decouverte.implementeur,
              environment: a.decouverte.environnement,
            })}
          </p>
          {a.decouverte.confirmation && (
            <p className="flex items-center gap-1 text-warning">
              <AlertTriangle className="size-3" /> {t("assistant.actions.discoverConfirm")}
            </p>
          )}
        </div>
      )}
      {resultat?.decouverte && <ResultatDecouverte messageId={messageId} bloc={bloc} index={a.index} d={resultat.decouverte} />}

      {details && a.changements && (
        <table className="mt-1.5 w-full table-fixed text-xs">
          <tbody>
            {a.changements.map((c) => (
              <tr key={c.champ} className="align-top">
                <td className="w-1/4 truncate py-0.5 pr-2 font-mono text-muted-foreground" title={c.champ}>{c.champ}</td>
                <td className="w-3/8 py-0.5 pr-2 break-all text-muted-foreground line-through">{court(c.avant)}</td>
                <td className="w-3/8 py-0.5 break-all">{court(c.apres)}</td>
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
              key={c.cle}
              type={c.secret ? "password" : "text"}
              autoComplete="off"
              placeholder={c.label}
              aria-label={c.label}
              value={credentials[c.cle] ?? ""}
              onChange={(e) => onCredentials({ ...credentials, [c.cle]: e.target.value })}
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
  const ajoutes = new Set(d.ajoutes ?? []);
  // Après un ajout partiel (mode automatique : premier niveau seulement), le reste reste à cocher.
  const restants = d.nouveaux.filter((f) => !ajoutes.has(f.cle));
  const [selection, setSelection] = useState<Set<string>>(() => new Set(ajoutes.size ? [] : restants.map((f) => f.cle)));
  const [enCours, setEnCours] = useState(false);

  async function ajouter() {
    setEnCours(true);
    try {
      const { ajoutes: r } = await addDiscoveredFields(messageId, bloc, index, [...selection].filter((c) => !ajoutes.has(c)));
      toast.success(t("assistant.actions.discoverAdded", { count: r.length }));
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("assistant.actions.discoverAddFailed"));
    } finally {
      setEnCours(false);
    }
  }

  function basculer(cle: string) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(cle)) next.delete(cle);
      else next.add(cle);
      return next;
    });
  }

  return (
    <div className="mt-1.5 space-y-1.5 text-xs">
      <p className="text-muted-foreground">
        {d.implementeurNom} · {d.environnement} · {t("assistant.actions.discoverSampled", { count: d.sampledItems })}
      </p>
      {d.nouveaux.length === 0 ? (
        <p className="flex items-center gap-1 text-success">
          <Check className="size-3.5" /> {t("assistant.actions.discoverNone")}
        </p>
      ) : (
        <>
          <p className="font-medium">{t("assistant.actions.discoverNew", { count: d.nouveaux.length })}</p>
          <ul className="space-y-0.5">
            {d.nouveaux.map((f) => (
              <li key={f.cle}>
                <label className="flex items-center gap-2">
                  {ajoutes.has(f.cle) ? (
                    <Check className="size-3.5 text-success" />
                  ) : (
                    <input type="checkbox" className="size-3.5 accent-primary" checked={selection.has(f.cle)} onChange={() => basculer(f.cle)} />
                  )}
                  <span className="font-mono">{f.cle}</span>
                  <Badge variant="outline" className="h-5 px-1 text-[11px]">{f.type}</Badge>
                  {f.presentInAll && <span className="text-muted-foreground">{t("assistant.actions.discoverAlways")}</span>}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.absents.length > 0 && (
        <p className="text-muted-foreground">
          {t("assistant.actions.discoverMissing")} <span className="font-mono">{d.absents.join(", ")}</span>
        </p>
      )}
      {ajoutes.size > 0 && (
        <Badge variant="secondary" className="gap-1">
          <Check className="size-3" /> {t("assistant.actions.discoverAdded", { count: ajoutes.size })}
        </Badge>
      )}
      {restants.length > 0 && (
        <div className="space-y-1">
          <Button size="sm" variant="outline" onClick={ajouter} disabled={enCours || selection.size === 0}>
            {enCours ? <Loader2 className="animate-spin" /> : <Plus />}
            {t("assistant.actions.discoverAdd", { count: selection.size })}
          </Button>
          {d.implementeurType === "request" && (
            <p className="text-muted-foreground">{t("assistant.actions.discoverAddHint", { name: d.implementeurNom })}</p>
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
    { effet: "supprime", titre: t("assistant.actions.depDeleted"), classe: "text-destructive" },
    { effet: "detache", titre: t("assistant.actions.depUnlinked"), classe: "text-muted-foreground" },
    { effet: "casse", titre: t("assistant.actions.depBroken"), classe: "text-warning" },
  ] as const;
  return (
    <div className="mt-1.5 space-y-1 text-xs">
      {groupes.map(({ effet, titre, classe }) => {
        const deps = liste.filter((d) => d.effet === effet);
        if (!deps.length) return null;
        return (
          <div key={effet}>
            <p className={cn("font-medium", classe)}>{titre}</p>
            <ul className="space-y-0.5 pl-3">
              {deps.map((d) => (
                <li key={d.type}>
                  <span className="font-medium">
                    {d.total} × {t(`assistant.actions.types.${d.type}`, { defaultValue: d.type })}
                  </span>
                  {d.noms.length > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      — {d.noms.join(", ")}
                      {d.total > d.noms.length ? "…" : ""}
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
