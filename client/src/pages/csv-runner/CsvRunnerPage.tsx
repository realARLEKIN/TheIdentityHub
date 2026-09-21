import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CircleAlert, Eye, FileUp, Play, Trash2 } from "lucide-react";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useSolutions } from "@/hooks/useSolutions";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useCancelCsvRun, useCsvFlows, useCsvRunProgress, useRunCsvFlow, useValidateCsvFlow } from "@/hooks/useCsvFlows";
import { PageHeader } from "@/components/PageHeader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getCsvRunRows } from "@/lib/api";
import { parseCsv } from "@/lib/toolbox/csv";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import type { CsvFlowPlan, CsvRowResult, Environnement } from "@/lib/types";
import { CsvRunConfirmDialog, type CsvRunConfirmation } from "./CsvRunConfirmDialog";
import { RunProgressPanel } from "./RunProgressPanel";

/** Un fichier plus gros que ça n'est plus un extrait métier : mieux vaut le découper. */
const MAX_LIGNES = 20000;

function libelleEnvironnement(env: Environnement): string {
  return [env.client?.nom, env.nomTenant, env.classification].filter(Boolean).join(" · ");
}

type Fichier = { nom: string; columns: string[]; rows: Record<string, string>[]; delimiter: string };

/**
 * Exécution en masse d'un flux depuis un fichier CSV.
 *
 * Le fichier est lu DANS LE NAVIGATEUR : il n'est jamais déposé sur le serveur, et seules les
 * lignes retenues partent au lancement. Une fois le lot terminé, elles sont relâchées ici aussi
 * — la reprise passe par le fichier des lignes en échec, pas par une copie conservée.
 */
export function CsvRunnerPage() {
  const { t } = useTranslation();
  useSetBreadcrumb([{ label: t("nav.csvRunner") }]);
  const getErrorMessage = useApiErrorMessage();
  const tMessage = useI18nMessage();

  const { data: solutions } = useSolutions();
  const { data: environnements } = useEnvironnements();
  const [solutionId, setSolutionId] = useState("");
  const [flowId, setFlowId] = useState("");
  const { data: flows } = useCsvFlows(solutionId || undefined);

  const [fichier, setFichier] = useState<Fichier | null>(null);
  const [plan, setPlan] = useState<CsvFlowPlan | null>(null);
  const [envIds, setEnvIds] = useState<string[]>([]);
  const [pilotRows, setPilotRows] = useState("");
  const [coupeCircuit, setCoupeCircuit] = useState("");
  const [runId, setRunId] = useState<string | null>(null);
  const [apercu, setApercu] = useState<CsvRowResult[] | null>(null);
  const [confirmation, setConfirmation] = useState<CsvRunConfirmation | null>(null);
  const [fichierRelache, setFichierRelache] = useState(false);
  const inputFichier = useRef<HTMLInputElement>(null);
  /** Ce qui attend la confirmation : rejoué à l'identique, une fois validé. */
  const enAttente = useRef<{ simulate: boolean } | null>(null);

  const valider = useValidateCsvFlow();
  const lancer = useRunCsvFlow();
  const annuler = useCancelCsvRun();
  const progress = useCsvRunProgress(runId);

  const solutionEnvs = useMemo(
    () => (environnements ?? []).filter((e) => e.solutionId === solutionId && e.actif),
    [environnements, solutionId]
  );

  /**
   * Validation des en-têtes : à chaque changement de flux ou de fichier, jamais au lancement
   * seul. L'utilisateur doit savoir AVANT de cliquer si son fichier convient.
   */
  useEffect(() => {
    if (!flowId || !fichier) {
      setPlan(null);
      return;
    }
    let vivant = true;
    valider
      .mutateAsync({ flowId, columns: fichier.columns })
      .then((p) => {
        if (vivant) setPlan(p);
      })
      .catch(() => {
        if (vivant) setPlan(null);
      });
    return () => {
      vivant = false;
    };
    // `valider` est une mutation stable de react-query ; la relister relancerait la validation en boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowId, fichier]);

  /*
   * Fin d'un lot réel : les lignes sont relâchées. Le fichier déposé ne reste pas en mémoire
   * après le traitement — c'est une contrainte de l'outil, pas une commodité. La reprise se fait
   * par le CSV des lignes en échec, téléchargeable tant que le run est en mémoire du serveur.
   */
  useEffect(() => {
    if (!progress || progress.status === "running" || progress.simulate) return;
    setFichier(null);
    setPlan(null);
    setFichierRelache(true);
    if (inputFichier.current) inputFichier.current.value = "";
    // Volontairement indexé sur le seul STATUT : `progress` change à chaque ligne traitée, et
    // dépendre de l'objet entier relancerait ce nettoyage des dizaines de fois par seconde.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress?.status, progress?.simulate]);

  async function onFichier(file: File | undefined) {
    if (!file) return;
    const texte = await file.text();
    const { columns, rows, delimiter } = parseCsv(texte, true);
    if (rows.length === 0) {
      toast.error(t("csvFlow.run.emptyFile"));
      return;
    }
    if (rows.length > MAX_LIGNES) {
      toast.error(t("csvFlow.run.tooManyRows", { max: MAX_LIGNES }));
      return;
    }
    setFichier({ nom: file.name, columns, rows, delimiter });
    setFichierRelache(false);
    setApercu(null);
    setRunId(null);
  }

  async function executer(simulate: boolean, confirmed = false) {
    if (!fichier || !flowId || envIds.length === 0) return;
    enAttente.current = { simulate };
    try {
      const issue = await lancer.mutateAsync({
        flowId,
        environnementIds: envIds,
        rows: fichier.rows,
        simulate,
        confirmed,
        pilotRows: pilotRows.trim() ? Number(pilotRows) : null,
        stopAfterConsecutiveErrors: coupeCircuit.trim() ? Number(coupeCircuit) : null,
      });

      if (issue.kind === "blocked") {
        // Le serveur a le dernier mot sur « ce fichier convient-il » : on réaffiche SON plan.
        setPlan(issue.plan);
        toast.error(t("csvFlow.run.blocked"));
        return;
      }
      if (issue.kind === "confirm") {
        setConfirmation({
          methods: issue.methods,
          rows: issue.rows,
          environnements: issue.environnements,
          productionTenants: solutionEnvs
            .filter((e) => envIds.includes(e.id) && e.classification.toLowerCase() === "production")
            .map((e) => e.nomTenant),
        });
        return;
      }

      setConfirmation(null);
      setApercu(null);
      setRunId(issue.runId);
    } catch (err) {
      toast.error(getErrorMessage(err, "csvFlow.run.failed"));
    }
  }

  /** Aperçu : le run de simulation terminé, on lit les appels résolus ligne par ligne. */
  useEffect(() => {
    if (!runId || !progress || progress.status === "running" || !progress.simulate) return;
    getCsvRunRows(runId)
      .then((r) => setApercu(r.rows))
      .catch(() => setApercu(null));
    // Même raison que ci-dessus : on ne lit les lignes qu'au passage à un état terminal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, progress?.status, progress?.simulate]);

  const flowOptions = useMemo(() => (flows ?? []).map((f) => ({ value: f.id, label: f.nom })), [flows]);
  const pret = !!fichier && !!flowId && envIds.length > 0 && !!plan?.runnable;
  const lignesRetenues = fichier ? (pilotRows.trim() ? Math.min(Number(pilotRows), fichier.rows.length) : fichier.rows.length) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title={t("csvFlow.run.title")} description={t("csvFlow.run.description")} />

      <div className="flex min-h-0 flex-1 gap-4">
        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {/* 1. Quoi exécuter */}
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-medium">{t("csvFlow.run.step1")}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{t("apiCatalog.solutionLabel")}</Label>
                <SearchableSelect
                  value={solutionId}
                  onValueChange={(v) => {
                    setSolutionId(v);
                    setFlowId("");
                    setEnvIds([]);
                    setPlan(null);
                    setRunId(null);
                  }}
                  className="w-full"
                  placeholder={t("apiCatalog.solutionPlaceholder")}
                  options={(solutions ?? []).map((s) => ({ value: s.id, label: s.nom }))}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("csvFlow.run.flowLabel")}</Label>
                <SearchableSelect
                  value={flowId}
                  onValueChange={(v) => {
                    setFlowId(v);
                    setRunId(null);
                    setApercu(null);
                  }}
                  className="w-full"
                  disabled={!solutionId}
                  placeholder={t("csvFlow.run.flowPlaceholder")}
                  options={flowOptions}
                />
              </div>
            </div>
          </section>

          {/* 2. Le fichier */}
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-medium">{t("csvFlow.run.step2")}</h2>
            <p className="text-xs text-muted-foreground">{t("csvFlow.run.fileHint")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputFichier}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => onFichier(e.target.files?.[0])}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => inputFichier.current?.click()}>
                <FileUp /> {t("csvFlow.run.pickFile")}
              </Button>
              {fichier && (
                <>
                  <Badge variant="secondary">{fichier.nom}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {t("csvFlow.run.fileSummary", {
                      rows: fichier.rows.length,
                      columns: fichier.columns.length,
                      delimiter: fichier.delimiter === ";" ? ";" : fichier.delimiter,
                    })}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setFichier(null);
                      setPlan(null);
                      if (inputFichier.current) inputFichier.current.value = "";
                    }}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
            {fichierRelache && <p className="text-xs text-muted-foreground">{t("csvFlow.run.fileReleased")}</p>}
          </section>

          {/* 3. En-têtes attendus — bloquant */}
          {plan && (
            <section className="space-y-3 rounded-lg border p-4">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium">{t("csvFlow.run.step3")}</h2>
                <Badge variant={plan.runnable ? "secondary" : "destructive"}>
                  {plan.runnable ? t("csvFlow.run.planOk") : t("csvFlow.run.planBlocked")}
                </Badge>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium">{t("csvFlow.run.requiredColumns")}</p>
                <div className="flex flex-wrap gap-1">
                  {plan.requiredColumns.length === 0 && (
                    <span className="text-xs text-muted-foreground">{t("csvFlow.run.noRequiredColumns")}</span>
                  )}
                  {plan.requiredColumns.map((c) => {
                    const presente = fichier?.columns.includes(c) ?? false;
                    return (
                      <Badge key={c} variant={presente ? "secondary" : "destructive"} className="font-mono text-[11px]">
                        {c}
                      </Badge>
                    );
                  })}
                </div>
              </div>

              <ul className="space-y-2">
                {plan.steps.map((step) => (
                  <li key={step.index} className="rounded-md border p-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{step.index + 1}</Badge>
                      {step.method && <span className="font-mono text-[10px] text-muted-foreground">{step.method}</span>}
                      <span className="min-w-0 flex-1 truncate font-medium">{step.label}</span>
                      {step.requiresConfirmation && <Badge variant="outline">{t("csvFlow.run.mutating")}</Badge>}
                    </div>
                    {!step.resolved && (
                      <p className="mt-1 flex items-center gap-1 text-destructive">
                        <CircleAlert className="size-3.5 shrink-0" /> {t("csvFlow.run.stepUnresolved")}
                      </p>
                    )}
                    {step.missing.length > 0 && (
                      <p className="mt-1 text-destructive">
                        {t("csvFlow.run.missingParams", {
                          params: step.missing.map((m) => `${m.label} (${m.cle})`).join(", "),
                        })}
                      </p>
                    )}
                    {step.unknownColumns.length > 0 && (
                      <p className="mt-1 text-destructive">
                        {t("csvFlow.run.unknownColumns", { columns: step.unknownColumns.join(", ") })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 4. Où exécuter, et comment */}
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-medium">{t("csvFlow.run.step4")}</h2>
            {solutionEnvs.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("csvFlow.run.noEnvironment")}</p>
            ) : (
              <div className="space-y-1">
                {solutionEnvs.map((env) => (
                  <Label key={env.id} className="flex items-center gap-2 text-sm font-normal">
                    <Checkbox
                      checked={envIds.includes(env.id)}
                      onCheckedChange={(checked) =>
                        setEnvIds((prev) => (checked ? [...prev, env.id] : prev.filter((id) => id !== env.id)))
                      }
                    />
                    <span className="min-w-0 truncate">{libelleEnvironnement(env)}</span>
                    {env.classification.toLowerCase() === "production" && (
                      <Badge variant="destructive" className="shrink-0">
                        {env.classification}
                      </Badge>
                    )}
                  </Label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="csv-pilot">{t("csvFlow.run.pilotLabel")}</Label>
                <Input
                  id="csv-pilot"
                  value={pilotRows}
                  inputMode="numeric"
                  placeholder={t("csvFlow.run.pilotPlaceholder")}
                  onChange={(e) => setPilotRows(e.target.value.replace(/\D/g, ""))}
                />
                <p className="text-xs text-muted-foreground">{t("csvFlow.run.pilotHint")}</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="csv-breaker">{t("csvFlow.run.breakerLabel")}</Label>
                <Input
                  id="csv-breaker"
                  value={coupeCircuit}
                  inputMode="numeric"
                  placeholder={t("csvFlow.run.breakerPlaceholder")}
                  onChange={(e) => setCoupeCircuit(e.target.value.replace(/\D/g, ""))}
                />
                <p className="text-xs text-muted-foreground">{t("csvFlow.run.breakerHint")}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button type="button" variant="outline" disabled={!pret || lancer.isPending} onClick={() => executer(true)}>
                <Eye /> {t("csvFlow.run.preview")}
              </Button>
              <Button type="button" disabled={!pret || lancer.isPending} onClick={() => executer(false)}>
                <Play /> {t("csvFlow.run.launch", { count: lignesRetenues * Math.max(1, envIds.length) })}
              </Button>
            </div>
          </section>

          {/* Aperçu : les appels tels qu'ils partiraient, sans rien envoyer. */}
          {apercu && (
            <section className="space-y-2 rounded-lg border p-4">
              <h2 className="text-sm font-medium">{t("csvFlow.run.previewTitle")}</h2>
              <p className="text-xs text-muted-foreground">{t("csvFlow.run.previewHint")}</p>
              <ul className="space-y-2">
                {apercu.slice(0, 20).map((ligne) => (
                  <li key={`${ligne.row}-${ligne.environnementId}`} className="rounded-md border p-2 text-xs">
                    <p className="font-medium">{t("csvFlow.run.rowNumber", { row: ligne.row })}</p>
                    <ol className="mt-1 space-y-1">
                      {(ligne.simulated ?? []).map((appel, i) => (
                        <li key={i} className="break-all">
                          <span className="font-mono font-semibold">{appel.method}</span>{" "}
                          <span className="font-mono">{appel.url}</span>
                          {appel.body && <div className="mt-0.5 font-mono text-muted-foreground">{appel.body}</div>}
                        </li>
                      ))}
                    </ol>
                    {ligne.failure && (
                      <p className="mt-1 text-destructive">
                        {ligne.failure.i18n ? tMessage(ligne.failure.i18n) : ligne.failure.message}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Barre latérale de suivi : présente dès qu'un lot tourne, sur toute la hauteur. */}
        {progress && (
          <aside className="w-72 shrink-0 overflow-hidden rounded-lg border p-3 xl:w-80">
            <RunProgressPanel
              progress={progress}
              environnements={environnements ?? []}
              isCancelling={annuler.isPending}
              onCancel={() => runId && annuler.mutate(runId)}
            />
          </aside>
        )}
      </div>

      <CsvRunConfirmDialog
        confirmation={confirmation}
        isRunning={lancer.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => executer(enAttente.current?.simulate ?? false, true)}
      />
    </div>
  );
}
