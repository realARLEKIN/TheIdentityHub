import { cn } from "@/lib/utils";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, CircleAlert, Eye, FileUp, Paperclip, Play, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useClients } from "@/hooks/useClients";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useBulkRunProgress, useCancelBulkRun, usePlanBulkRun, useRunBulkScenario } from "@/hooks/useBulkOperations";
import { getBulkRunRows } from "@/lib/api";
import { calculerBesoins, selectionParDefaut } from "@/lib/bulk/besoins";
import type { CatalogueBulk } from "@/lib/bulk/target";
import { parseCsv } from "@/lib/toolbox/csv";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import type { BulkPlan, BulkRowResult, BulkScenario, Environment, FileInput } from "@/lib/types";
import { FILE_INPUT_MAX_BYTES, FILE_INPUTS_MAX_TOTAL_BYTES, fileInputSize, formatBytes, readFileAsInput } from "@/lib/fileInput";
import { BulkConfirmDialog, type BulkConfirmation } from "./BulkConfirmDialog";
import { RunProgressPanel } from "./RunProgressPanel";
import { ScenarioFlow } from "../designer/ScenarioFlow";
import { useDescribeStep } from "../designer/stepKinds";
import { etapeA } from "@/lib/bulk/tree";

/** Un fichier plus gros que ça n'est plus un extrait métier : mieux vaut le découper. */
const MAX_LIGNES = 20000;

type Fichier = { name: string; columns: string[]; rows: Record<string, string>[]; delimiter: string };

function libelleEnvironnement(env: Environment): string {
  return [env.tenantName, env.classification].filter(Boolean).join(" · ");
}

/**
 * Exécution guidée d'une opération en masse : client → scénario → environnements → aperçu des
 * étapes → fichier → garde-fous → lancement.
 *
 * L'ordre n'est pas décoratif. Le CLIENT vient en premier parce qu'il détermine ce qui est
 * exécutable : on ne propose que les scénarios que ses environnements peuvent servir. Le
 * SCÉNARIO vient avant le fichier parce que c'est lui qui dit de quel fichier on a besoin.
 * Tout ce qui peut être déduit l'est : une solution dont le client n'a qu'un environnement ne
 * pose aucune question.
 *
 * Le fichier est lu DANS LE NAVIGATEUR : il n'est jamais déposé sur le serveur, et les lignes
 * sont relâchées à la fin du lot — la reprise passe par le CSV des échecs.
 */
export function BulkRunner({
  initialScenarioId,
  scenarios,
  catalogue,
  clientId,
  onClientChange,
}: {
  /** Scénario présélectionné (lancé depuis la bibliothèque ou le concepteur). */
  initialScenarioId?: string | null;
  scenarios: BulkScenario[];
  catalogue: CatalogueBulk;
  clientId: string;
  onClientChange: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const getErrorMessage = useApiErrorMessage();
  const tMessage = useI18nMessage();

  const { data: clients } = useClients();
  const { data: tousEnvironnements } = useEnvironnements();

  const [scenarioId, setScenarioId] = useState(initialScenarioId ?? "");
  const [arbitrages, setArbitrages] = useState<Record<number, string>>({});
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [fichier, setFichier] = useState<Fichier | null>(null);
  // Fichiers à téléverser (paramètres `file`), désignés par leur nom depuis le CSV ou une valeur fixe.
  const [joints, setJoints] = useState<FileInput[]>([]);
  const inputJoints = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  // Étape cliquée dans la revue : la liste des échecs se limite à elle (et à ses étapes imbriquées).
  const [filtreEtape, setFiltreEtape] = useState<string | null>(null);
  const describe = useDescribeStep(catalogue);
  const libelleEtape = (path: string) => {
    const etape = scenario ? etapeA(scenario.steps, path) : undefined;
    return etape ? describe(etape).title : null;
  };
  const [pilotRows, setPilotRows] = useState("");
  const [coupeCircuit, setCoupeCircuit] = useState("");
  const [optionsOuvertes, setOptionsOuvertes] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [apercu, setApercu] = useState<BulkRowResult[] | null>(null);
  const [confirmation, setConfirmation] = useState<BulkConfirmation | null>(null);
  const [fichierRelache, setFichierRelache] = useState(false);
  const inputFichier = useRef<HTMLInputElement>(null);
  /** Ce qui attend la confirmation : rejoué à l'identique, une fois validé. */
  const enAttente = useRef<{ simulate: boolean } | null>(null);

  const planifier = usePlanBulkRun();
  const lancer = useRunBulkScenario();
  const annuler = useCancelBulkRun();
  const progress = useBulkRunProgress(runId);

  // Client actif changé (barre du haut ou champ ci-dessous) : on repart de zéro, aucun plan ni
  // environnement d'un autre client ne survit.
  const clientPrecedent = useRef(clientId);
  useEffect(() => {
    if (clientPrecedent.current === clientId) return;
    clientPrecedent.current = clientId;
    setScenarioId("");
    setPlan(null);
    setRunId(null);
    setSelection({});
    setArbitrages({});
  }, [clientId]);

  const environnementsDuClient = useMemo(
    () => (tousEnvironnements ?? []).filter((e) => e.clientId === clientId && e.active),
    [tousEnvironnements, clientId]
  );

  const scenario = useMemo(() => scenarios.find((s) => s.id === scenarioId) ?? null, [scenarios, scenarioId]);

  const besoins = useMemo(
    () => (scenario ? calculerBesoins(scenario, catalogue, environnementsDuClient, arbitrages) : null),
    [scenario, catalogue, environnementsDuClient, arbitrages]
  );

  // Un seul environnement pour une solution ? Il est retenu sans rien demander.
  useEffect(() => {
    if (!besoins) return;
    setSelection((precedente) => selectionParDefaut(besoins, precedente));
  }, [besoins]);

  const environmentIds = useMemo(
    () => (besoins ? besoins.solutions.map((s) => selection[s.id]).filter(Boolean) : []),
    [besoins, selection]
  );

  const pret = !!besoins && besoins.choix.length === 0 && besoins.manquantes.length === 0 &&
    (environmentIds.length > 0 || besoins.solutions.length === 0);

  /**
   * Le plan est redemandé au serveur à chaque changement d'assiette : c'est LUI qui fait foi,
   * l'écran ne fait que l'afficher. Sans fichier, il décrit les étapes ; avec, il valide les
   * en-têtes.
   */
  useEffect(() => {
    if (!scenarioId || !pret) {
      setPlan(null);
      return;
    }
    let vivant = true;
    planifier
      .mutateAsync({ scenarioId, environmentIds, columns: fichier?.columns ?? [] })
      .then((p) => vivant && setPlan(p))
      .catch(() => vivant && setPlan(null));
    return () => {
      vivant = false;
    };
    // `planifier` est une mutation stable de react-query ; la lister relancerait la boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenarioId, pret, environmentIds.join(","), fichier]);

  /*
   * Fin d'un lot réel : les lignes sont relâchées. Le fichier déposé ne reste pas en mémoire
   * après le traitement — c'est une contrainte de l'outil, pas une commodité.
   */
  useEffect(() => {
    if (!progress || progress.status === "running" || progress.simulate) return;
    // « Fichier relâché » seulement s'il y en avait un : un lot lancé sans fichier n'a rien relâché.
    if (fichier) setFichierRelache(true);
    setFichier(null);
    if (inputFichier.current) inputFichier.current.value = "";
    // Volontairement indexé sur le seul STATUT : `progress` change à chaque ligne traitée, et
    // dépendre de l'objet entier relancerait ce nettoyage des dizaines de fois par seconde.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress?.status, progress?.simulate]);

  /** Aperçu : le run de simulation terminé, on lit les appels résolus ligne par ligne. */
  useEffect(() => {
    if (!runId || !progress || progress.status === "running" || !progress.simulate) return;
    getBulkRunRows(runId)
      .then((r) => setApercu(r.rows))
      .catch(() => setApercu(null));
    // Même raison que ci-dessus : on ne lit les lignes qu'au passage à un état terminal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, progress?.status, progress?.simulate]);

  async function onFichier(file: File | undefined) {
    if (!file) return;
    const texte = await file.text();
    const { columns, rows, delimiter } = parseCsv(texte, true);
    if (rows.length === 0) return toast.error(t("bulk.run.emptyFile"));
    if (rows.length > MAX_LIGNES) return toast.error(t("bulk.run.tooManyRows", { max: MAX_LIGNES }));
    setFichier({ name: file.name, columns, rows, delimiter });
    setFichierRelache(false);
    setApercu(null);
    setRunId(null);
  }

  async function executer(simulate: boolean, confirmed = false) {
    if (!scenarioId || !pret) return;
    // Sans fichier, rien à lancer si le scénario lit des colonnes, et pas d'aperçu du tout.
    if (!fichier && (besoinFichier || simulate)) return;
    enAttente.current = { simulate };
    try {
      const issue = await lancer.mutateAsync({
        scenarioId,
        environmentIds,
        // Aucune ligne = une seule exécution du scénario (le serveur l'accepte s'il ne lit aucune colonne).
        rows: fichier?.rows ?? [],
        files: joints,
        simulate,
        confirmed,
        pilotRows: pilotRows.trim() ? Number(pilotRows) : null,
        stopAfterConsecutiveErrors: coupeCircuit.trim() ? Number(coupeCircuit) : null,
      });

      if (issue.kind === "blocked") {
        // Le serveur a le dernier mot sur « ce lot peut-il partir » : on réaffiche SON plan.
        setPlan(issue.plan);
        toast.error(t("bulk.run.blocked"));
        return;
      }
      if (issue.kind === "confirm") {
        setConfirmation({ methods: issue.methods, rows: issue.rows, environments: issue.environments });
        return;
      }

      setConfirmation(null);
      setApercu(null);
      setRunId(issue.runId);
    } catch (err) {
      toast.error(getErrorMessage(err, "bulk.run.failed"));
    }
  }

  const scenarioOptions = useMemo(
    () =>
      scenarios.map((s) => ({
        value: s.id,
        label: s.availability && !s.availability.runnable ? `${s.name} — ${t("bulk.run.notAvailable")}` : s.name,
      })),
    [scenarios, t]
  );

  const lignesRetenues = fichier
    ? pilotRows.trim()
      ? Math.min(Number(pilotRows), fichier.rows.length)
      : fichier.rows.length
    : 0;
  /*
   * Le fichier n'est nécessaire que si le scénario LIT des colonnes. Un scénario dont la première
   * étape liste elle-même les éléments à traiter (puis les suivantes opèrent dessus) n'en a pas
   * besoin : il se lance tel quel, et s'exécute une fois. C'est le plan du serveur qui le dit.
   */
  const besoinFichier = (plan?.requiredColumns.length ?? 0) > 0;

  /*
   * Paramètres `file` du scénario et noms de fichiers qu'ils réclament : les valeurs de la
   * colonne qui les alimente (un fichier par ligne) ou la valeur fixe (le même pour toutes).
   * Vérifié AVANT de lancer, comme les colonnes : un nom introuvable bloque le lot.
   */
  const fichiersRequis = useMemo(() => {
    const names = new Set<string>();
    let parametres = 0;
    for (const step of plan?.steps ?? []) {
      for (const param of step.params) {
        if (param.type !== "file" || !param.fedBy) continue;
        parametres++;
        if (param.fedBy.kind === "constant" && param.fedBy.value?.trim()) names.add(param.fedBy.value.trim());
        if (param.fedBy.kind === "column") {
          const colonne = param.fedBy.name;
          for (const row of fichier?.rows ?? []) if (row[colonne]?.trim()) names.add(row[colonne].trim());
        }
      }
    }
    return { parametres, names };
  }, [plan, fichier]);
  const nomsJoints = useMemo(() => new Set(joints.map((j) => j.name)), [joints]);
  const fichiersManquants = [...fichiersRequis.names].filter((n) => !nomsJoints.has(n));
  const totalJoints = joints.reduce((n, j) => n + fileInputSize(j), 0);

  async function onJoints(files: FileList | null) {
    if (!files) return;
    const ajout: FileInput[] = [];
    for (const file of Array.from(files)) {
      if (file.size > FILE_INPUT_MAX_BYTES) {
        toast.error(t("bulk.run.attachTooLarge", { name: file.name, max: FILE_INPUT_MAX_BYTES / 1024 / 1024 }));
        continue;
      }
      ajout.push(await readFileAsInput(file));
    }
    // Un nom désigne UN fichier : un second dépôt du même nom remplace le premier.
    const suivants = [...joints.filter((j) => !ajout.some((a) => a.name === j.name)), ...ajout];
    if (suivants.reduce((n, j) => n + fileInputSize(j), 0) > FILE_INPUTS_MAX_TOTAL_BYTES) {
      toast.error(t("bulk.run.attachTotalTooLarge", { max: FILE_INPUTS_MAX_TOTAL_BYTES / 1024 / 1024 }));
      return;
    }
    setJoints(suivants);
  }

  const peutLancer = pret && !!plan?.runnable && (!!fichier || !besoinFichier) && fichiersManquants.length === 0;
  // L'aperçu montre les appels LIGNE PAR LIGNE : il n'a de sens qu'avec un fichier.
  const peutApercu = peutLancer && !!fichier;
  // Plan à juger : avec un fichier, ou sans quand le scénario n'en demande pas.
  const planAJuger = !!fichier || !besoinFichier;

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {/* Revue d'exécution : le schéma du scénario, avec les passages et échecs de chaque étape. */}
        {progress && scenario && (
          <section className="space-y-2 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-medium">{t("bulk.flow.reviewTitle")}</h2>
              <span className="text-xs text-muted-foreground">{t("bulk.flow.reviewHint")}</span>
            </div>
            <div className="max-h-[60vh] overflow-auto rounded-md border bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:16px_16px] p-2">
              <ScenarioFlow
                steps={scenario.steps}
                describe={describe}
                startLabel={t("bulk.flow.start")}
                endLabel={t("bulk.flow.end")}
                selected={filtreEtape}
                onSelect={(p) => setFiltreEtape(filtreEtape === p ? null : p)}
                stats={progress.stepStats}
              />
            </div>
          </section>
        )}

        {/* 1. Pour qui, et quoi */}
        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="text-sm font-medium">{t("bulk.run.step1")}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{t("bulk.run.clientLabel")}</Label>
              <SearchableSelect aria-label={t("bulk.run.clientLabel")}
                value={clientId}
                onValueChange={onClientChange}
                className="w-full"
                placeholder={t("bulk.run.clientPlaceholder")}
                options={(clients ?? []).map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("bulk.run.scenarioLabel")}</Label>
              <SearchableSelect aria-label={t("bulk.run.scenarioLabel")}
                value={scenarioId}
                onValueChange={(v) => {
                  setScenarioId(v);
                  setArbitrages({});
                  setRunId(null);
                  setApercu(null);
                }}
                className="w-full"
                disabled={!clientId}
                placeholder={t("bulk.run.scenarioPlaceholder")}
                options={scenarioOptions}
              />
              {/* Un scénario que ce client ne peut pas servir reste visible, mais dit pourquoi :
                  le masquer laisserait l'utilisateur chercher un scénario qu'il sait exister. */}
              {scenario?.availability && !scenario.availability.runnable && (
                <p className="text-xs text-destructive">
                  {t("bulk.run.unavailableReason", {
                    reason: [...scenario.availability.missingSolutions, ...scenario.availability.missingCapabilities].join(
                      ", "
                    ),
                  })}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Aucun scénario choisi : la liste sous les yeux plutôt qu'un écran vide. */}
        {clientId && !scenario && scenarios.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-medium">{t("bulk.run.quickPick")}</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {scenarios.map((s) => {
                const indisponible = !!s.availability && !s.availability.runnable;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setScenarioId(s.id)}
                    className="flex min-h-16 flex-col items-start gap-0.5 rounded-lg border bg-card px-3 py-2.5 text-left hover:border-primary hover:bg-muted/40"
                  >
                    <span className="w-full truncate text-sm font-medium">{s.name}</span>
                    <span className="w-full truncate text-xs text-muted-foreground">
                      {s.description || t("bulk.designer.noDescription")}
                    </span>
                    <span className={cn("text-xs", indisponible ? "text-destructive" : "text-muted-foreground")}>
                      {indisponible ? t("bulk.run.notAvailable") : t("bulk.designer.stepsCount", { count: s.steps.length })}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 2. Où — réduit au strict nécessaire */}
        {scenario && besoins && besoins.solutions.length + besoins.choix.length + besoins.manquantes.length > 0 && (
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-medium">{t("bulk.run.step2")}</h2>

            {besoins.manquantes.length > 0 && (
              <p className="flex items-start gap-1 text-xs text-destructive">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                {t("bulk.run.unavailableReason", { reason: besoins.manquantes.join(", ") })}
              </p>
            )}

            {/* Ambiguïtés : une capability que plusieurs solutions du client savent servir. */}
            {besoins.choix.map((choix) => (
              <div key={choix.stepIndex} className="space-y-1">
                <Label className="text-xs">
                  {t("bulk.run.pickServingSolution", { step: choix.stepIndex + 1, key: choix.key })}
                </Label>
                <SearchableSelect aria-label={t("bulk.run.pickServingSolution", { step: choix.stepIndex + 1, key: choix.key })}
                  value={arbitrages[choix.stepIndex] ?? ""}
                  onValueChange={(v) => setArbitrages((prev) => ({ ...prev, [choix.stepIndex]: v }))}
                  className="w-full"
                  placeholder={t("bulk.run.pickSolutionPlaceholder")}
                  options={choix.candidates.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
            ))}

            {besoins.solutions.map((solution) => (
              <div key={solution.id} className="flex flex-wrap items-center gap-2">
                <span className="w-40 shrink-0 truncate text-sm" title={solution.name}>
                  {solution.name}
                </span>
                {solution.environments.length === 1 ? (
                  // Un seul environnement : rien à demander, on l'annonce simplement.
                  <Badge variant="secondary">{libelleEnvironnement(solution.environments[0])}</Badge>
                ) : (
                  <div className="min-w-48 flex-1">
                    <SearchableSelect aria-label={t("a11y.environmentFor", { name: solution.name })}
                      value={selection[solution.id] ?? ""}
                      onValueChange={(v) => setSelection((prev) => ({ ...prev, [solution.id]: v }))}
                      className="w-full"
                      options={solution.environments.map((e) => ({ value: e.id, label: libelleEnvironnement(e) }))}
                    />
                  </div>
                )}
                {solution.environments.find((e) => e.id === selection[solution.id])?.classification.toLowerCase() ===
                  "production" && <Badge variant="destructive">production</Badge>}
              </div>
            ))}
          </section>
        )}

        {/* 3. Ce qui va se passer — affiché AVANT de demander le fichier */}
        {plan && (
          <section className="space-y-2 rounded-lg border p-4">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-medium">{t("bulk.run.step3")}</h2>
              {planAJuger && (
                <Badge variant={plan.runnable ? "secondary" : "destructive"}>
                  {plan.runnable
                    ? fichier
                      ? t("bulk.run.planOk")
                      : t("bulk.run.planReady")
                    : t("bulk.run.planBlocked")}
                </Badge>
              )}
            </div>

            <ol className="space-y-2">
              {plan.steps.map((step) => (
                // Indentation = imbrication dans une condition ou une boucle.
                <li key={step.path} className="rounded-md border p-2 text-xs" style={{ marginLeft: step.depth * 16 }}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{step.index + 1}</Badge>
                    {step.method && <span className="font-mono text-[11px] text-muted-foreground">{step.method}</span>}
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {step.label || libelleEtape(step.path)}
                    </span>
                    {step.solution && <Badge variant="outline">{step.solution.name}</Badge>}
                    {step.requiresConfirmation && <Badge variant="outline">{t("bulk.run.mutating")}</Badge>}
                  </div>
                  {step.missingSolution && (
                    <p className="mt-1 text-destructive">
                      {t("bulk.run.stepMissingSolution", { name: step.missingSolution.name })}
                    </p>
                  )}
                  {step.ambiguousSolutions && (
                    <p className="mt-1 text-destructive">
                      {t("bulk.run.stepAmbiguous", {
                        solutions: step.ambiguousSolutions.map((s) => s.name).join(", "),
                      })}
                    </p>
                  )}
                  {!step.resolved && !step.missingSolution && !step.ambiguousSolutions && (
                    <p className="mt-1 text-destructive">{t("bulk.run.stepUnresolved")}</p>
                  )}
                  {step.missing.length > 0 && planAJuger && (
                    <p className="mt-1 text-destructive">
                      {t("bulk.run.missingParams", {
                        params: step.missing.map((m) => `${m.label} (${m.key})`).join(", "),
                      })}
                    </p>
                  )}
                  {step.unknownColumns.length > 0 && (
                    <p className="mt-1 text-destructive">
                      {t("bulk.run.unknownColumns", { columns: step.unknownColumns.join(", ") })}
                    </p>
                  )}
                </li>
              ))}
            </ol>

            <div>
              <p className="text-xs font-medium">{t("bulk.run.requiredColumns")}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {plan.requiredColumns.length === 0 && (
                  <span className="text-xs text-muted-foreground">{t("bulk.run.noRequiredColumns")}</span>
                )}
                {plan.requiredColumns.map((c) => {
                  const presente = fichier?.columns.includes(c);
                  return (
                    <Badge
                      key={c}
                      variant={!fichier ? "outline" : presente ? "secondary" : "destructive"}
                      className="font-mono text-[11px]"
                    >
                      {c}
                    </Badge>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 4. Le fichier — facultatif quand le scénario ne lit aucune colonne */}
        {pret && (
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="text-sm font-medium">
              {t("bulk.run.step4")}
              {plan && !besoinFichier && (
                <span className="ml-1.5 font-normal text-muted-foreground">{t("bulk.run.fileOptional")}</span>
              )}
            </h2>
            <p className="text-xs text-muted-foreground">
              {plan && !besoinFichier ? t("bulk.run.fileOptionalHint") : t("bulk.run.fileHint")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputFichier}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => onFichier(e.target.files?.[0])}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => inputFichier.current?.click()}>
                <FileUp /> {t("bulk.run.pickFile")}
              </Button>
              {fichier && (
                <>
                  <Badge variant="secondary">{fichier.name}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {t("bulk.run.fileSummary", {
                      rows: fichier.rows.length,
                      columns: fichier.columns.length,
                      delimiter: fichier.delimiter,
                    })}
                  </span>
                  <Button aria-label={t("a11y.removeRow")} title={t("a11y.removeRow")}
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setFichier(null);
                      if (inputFichier.current) inputFichier.current.value = "";
                    }}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
            {fichierRelache && <p className="text-xs text-muted-foreground">{t("bulk.run.fileReleased")}</p>}

            {/* Fichiers à téléverser : seulement si une étape attend un paramètre `file`. */}
            {fichiersRequis.parametres > 0 && (
              <div className="space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{t("bulk.run.attachTitle")}</p>
                    <p className="text-xs text-muted-foreground">{t("bulk.run.attachHint")}</p>
                  </div>
                  <input
                    ref={inputJoints}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void onJoints(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={() => inputJoints.current?.click()}>
                    <Paperclip /> {t("bulk.run.attachPick")}
                  </Button>
                </div>
                {joints.length > 0 && (
                  <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
                    {joints.map((j) => (
                      <li key={j.name} className="flex items-center gap-2">
                        <span className="min-w-0 truncate font-mono">{j.name}</span>
                        <span className="shrink-0 text-muted-foreground">{formatBytes(fileInputSize(j), i18n.language)}</span>
                        {!fichiersRequis.names.has(j.name) && (
                          <span className="shrink-0 text-muted-foreground">{t("bulk.run.attachUnused")}</span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("bulk.run.attachRemove")}
                          onClick={() => setJoints(joints.filter((x) => x.name !== j.name))}
                        >
                          <Trash2 />
                        </Button>
                      </li>
                    ))}
                    <li className="pt-1 text-muted-foreground">{t("bulk.run.attachTotal", { count: joints.length, size: formatBytes(totalJoints, i18n.language) })}</li>
                  </ul>
                )}
                {fichiersManquants.length > 0 && (
                  <p className="flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                    {t("bulk.run.attachMissing", {
                      count: fichiersManquants.length,
                      names: fichiersManquants.slice(0, 5).join(", ") + (fichiersManquants.length > 5 ? "…" : ""),
                    })}
                  </p>
                )}
              </div>
            )}

            {/* Garde-fous : repliés, parce qu'ils sont facultatifs — mais toujours à portée. Ils
                portent sur les LIGNES (N premières, N échecs consécutifs) : sans fichier, le
                scénario s'exécute une fois et ils n'ont rien à limiter. */}
            {fichier && (
            <div className="rounded-md border">
              <button
                type="button"
                onClick={() => setOptionsOuvertes(!optionsOuvertes)}
                className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium"
              >
                {optionsOuvertes ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                {t("bulk.run.optionsTitle")}
                {(pilotRows || coupeCircuit) && <Badge variant="secondary">{t("bulk.run.optionsActive")}</Badge>}
              </button>
              {optionsOuvertes && (
                <div className="grid grid-cols-1 gap-3 border-t p-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="bulk-pilot" className="text-xs">
                      {t("bulk.run.pilotLabel")}
                    </Label>
                    <Input
                      id="bulk-pilot"
                      value={pilotRows}
                      inputMode="numeric"
                      placeholder={t("bulk.run.pilotPlaceholder")}
                      onChange={(e) => setPilotRows(e.target.value.replace(/\D/g, ""))}
                    />
                    <p className="text-xs text-muted-foreground">{t("bulk.run.pilotHint")}</p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="bulk-breaker" className="text-xs">
                      {t("bulk.run.breakerLabel")}
                    </Label>
                    <Input
                      id="bulk-breaker"
                      value={coupeCircuit}
                      inputMode="numeric"
                      placeholder={t("bulk.run.breakerPlaceholder")}
                      onChange={(e) => setCoupeCircuit(e.target.value.replace(/\D/g, ""))}
                    />
                    <p className="text-xs text-muted-foreground">{t("bulk.run.breakerHint")}</p>
                  </div>
                </div>
              )}
            </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {/* L'aperçu reste visible sans fichier, mais inactif avec sa raison : un bouton qui
                  disparaît laisse croire que la fonction n'existe pas. */}
              <span className="inline-flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!peutApercu || lancer.isPending}
                  onClick={() => executer(true)}
                  aria-describedby={peutLancer && !fichier ? "bulk-preview-reason" : undefined}
                >
                  <Eye /> {t("bulk.run.preview")}
                </Button>
                {/* Raison visible (et non une infobulle sur un bouton inactif, que ni le clavier ni le toucher n'atteignent). */}
                {peutLancer && !fichier && (
                  <span id="bulk-preview-reason" className="text-xs text-muted-foreground">
                    {t("bulk.run.previewNeedsFile")}
                  </span>
                )}
              </span>
              <Button type="button" disabled={!peutLancer || lancer.isPending} onClick={() => executer(false)}>
                <Play />{" "}
                {fichier ? t("bulk.run.launch", { count: lignesRetenues }) : t("bulk.run.launchOnce")}
              </Button>
            </div>
          </section>
        )}

        {/* Aperçu : les appels tels qu'ils partiraient, sans rien envoyer. */}
        {apercu && (
          <section className="space-y-2 rounded-lg border p-4">
            <h2 className="text-sm font-medium">{t("bulk.run.previewTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("bulk.run.previewHint")}</p>
            <ul className="space-y-2">
              {apercu.slice(0, 20).map((ligne) => (
                <li key={ligne.row} className="rounded-md border p-2 text-xs">
                  <p className="font-medium">{t("bulk.run.rowNumber", { row: ligne.row })}</p>
                  <ol className="mt-1 space-y-1">
                    {(ligne.simulated ?? []).map((call, i) => (
                      <li key={i} className="break-all">
                        <span className="font-mono font-semibold">{call.method}</span>{" "}
                        <span className="font-mono">{call.url}</span>
                        {call.body && <div className="mt-0.5 font-mono text-muted-foreground">{call.body}</div>}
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
            stepFilter={filtreEtape}
            stepFilterLabel={filtreEtape ? libelleEtape(filtreEtape) : null}
            labelOf={libelleEtape}
            onClearFilter={() => setFiltreEtape(null)}
            isCancelling={annuler.isPending}
            onCancel={() => runId && annuler.mutate(runId)}
          />
        </aside>
      )}

      <BulkConfirmDialog
        confirmation={confirmation}
        isRunning={lancer.isPending}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => executer(enAttente.current?.simulate ?? false, true)}
      />
    </div>
  );
}
