import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleSlash, Loader2, Pencil, Plus, Wand2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { applyMessageActions, getMessageActions, type ActionPreview, type ActionResult } from "@/lib/assistant";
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
          <Badge variant="secondary" className="shrink-0 gap-1">
            <Check className="size-3" /> {t("assistant.actions.done")}
          </Badge>
        ) : null}
      </div>

      <ul className="space-y-1.5">
        {(b.apercu ?? []).map((a) => (
          <LigneAction
            key={a.index}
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
          <Button size="sm" onClick={appliquer} disabled={enCours || erreurs.length > 0 || credentialsManquants}>
            {enCours ? <Loader2 className="animate-spin" /> : <Check />}
            {echec ? t("assistant.actions.retry") : t("assistant.actions.apply")}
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
  apercu: a,
  resultat,
  onNavigate,
  credentials,
  onCredentials,
}: {
  apercu: ActionPreview;
  resultat?: ActionResult;
  onNavigate?: () => void;
  credentials: Record<string, string>;
  onCredentials: (v: Record<string, string>) => void;
}) {
  const { t } = useTranslation();
  const [details, setDetails] = useState(false);
  const Icone = a.op === "create" ? Plus : Pencil;
  const fait = resultat?.statut === "ok";

  return (
    <li className={cn("rounded-md border px-2.5 py-1.5", a.erreurs.length && !fait && "border-destructive/50 bg-destructive/5")}>
      <div className="flex items-center gap-2">
        <Icone className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs text-muted-foreground">{a.typeLabel}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{a.nom ?? "—"}</span>
        {a.changements && (
          <button type="button" className="text-xs text-primary hover:underline" onClick={() => setDetails((d) => !d)}>
            {t("assistant.actions.changes", { count: a.changements.length })}
          </button>
        )}
        {resultat?.statut === "ok" &&
          (resultat.lien ? (
            <Link to={resultat.lien} onClick={onNavigate} className="flex shrink-0 items-center gap-1 text-xs text-emerald-600 hover:underline">
              <Check className="size-3.5" /> {t("assistant.actions.open")}
            </Link>
          ) : (
            <Check className="size-3.5 shrink-0 text-emerald-600" />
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
