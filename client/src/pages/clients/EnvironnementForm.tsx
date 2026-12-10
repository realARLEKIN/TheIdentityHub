import { useEffect, useMemo, useState } from "react";
import { useDirtySnapshot, useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Check, Loader2, TriangleAlert, X } from "lucide-react";
import { useI18nMessage } from "@/lib/i18nMessage";
import { useSolutions } from "@/hooks/useSolutions";
import { useCreateEnvironnement, useEnvironnement, useUpdateEnvironnement } from "@/hooks/useEnvironnements";
import { EntityAvatar } from "@/components/EntityAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, testEnvironnementConnection } from "@/lib/api";
import { resolveEnvUrl, supportsDemoPlaceholder } from "@/lib/tenantUrl";
import type { Champ, Environment, HealthResult } from "@/lib/types";

/**
 * Formulaire d'environnement, création comme édition.
 *
 * Extrait de `EnvironnementFormPage` pour être monté à deux endroits sans se dédoubler :
 * la création se fait désormais dans une fenêtre modale depuis la fiche client (on ne
 * quitte plus la page pour ajouter un environnement), l'édition garde sa page dédiée —
 * elle affiche davantage (état actif, secrets déjà enregistrés) et se partage par URL.
 *
 * Le composant ne navigue jamais de lui-même : c'est l'appelant qui décide de la suite
 * via `onCreated`, sans quoi le formulaire ne pourrait pas servir dans une modale.
 */
export function EnvironnementForm({
  clientId,
  environmentId,
  onCreated,
  onCancel,
  onDirtyChange,
}: {
  /** Requis en création : le client auquel rattacher l'environnement. */
  clientId?: string;
  /** Fourni : le formulaire passe en édition de cet environnement. */
  environmentId?: string;
  /** `result` porte l'issue du test d'authentification, ou null si l'on a créé sans tester. */
  onCreated?: (environment: Environment, result: HealthResult | null) => void;
  /** Fourni : un bouton « Annuler » apparaît (utile en modale, superflu sur une page). */
  onCancel?: () => void;
  /** Signale qu'une saisie est en cours et serait perdue à la fermeture. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const isEdit = !!environmentId;

  const { data: solutions, isLoading: solutionsLoading } = useSolutions();
  const { data: environment, isLoading: envLoading } = useEnvironnement(environmentId);

  const createEnvironnement = useCreateEnvironnement();
  const updateEnvironnement = useUpdateEnvironnement(environmentId ?? "");

  const [solutionId, setSolutionId] = useState("");
  const [classification, setClassification] = useState("");
  const [tenantName, setNomTenant] = useState("");
  const [active, setActif] = useState(true);
  const [demoTenant, setDemoTenant] = useState(false);
  const [testEnCours, setTestEnCours] = useState(false);
  const [echecTest, setEchecTest] = useState<HealthResult | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isEdit || !environment) return;
    setSolutionId(environment.solutionId);
    setClassification(environment.classification);
    setNomTenant(environment.tenantName);
    setActif(environment.active);
    setDemoTenant(environment.demoTenant);
    const nonSecretDefaults: Record<string, string> = {};
    const fields = environment.solution?.authMethod?.definition.fields ?? [];
    for (const field of fields) {
      if (!field.secret) nonSecretDefaults[field.key] = environment.credentials?.[field.key] ?? "";
    }
    setValues(nonSecretDefaults);
  }, [isEdit, environment]);

  /*
   * Ce formulaire n'utilise pas react-hook-form : sa notion de « saisie en cours » se
   * calcule à la main. En création, la référence est le formulaire VIDE — il n'y a pas
   * de valeur d'origine à laquelle se comparer. En édition, rien n'est signalé : le
   * formulaire vit alors dans une page, qu'aucun clic à côté ne peut faire disparaître.
   */
  const estModifie =
    !isEdit &&
    (solutionId !== "" ||
      classification.trim() !== "" ||
      tenantName.trim() !== "" ||
      demoTenant ||
      Object.values(values).some((v) => v.trim() !== ""));

  // `onDirtyChange` est souvent une lambda recréée à chaque rendu : l'effet se rejoue donc
  // souvent, mais il ne repousse qu'un booléen — React abandonne le rendu quand la valeur
  // est identique, il n'y a pas de boucle.
  useEffect(() => {
    onDirtyChange?.(estModifie);
  }, [estModifie, onDirtyChange]);

  // En édition (page), quitter par le menu ou la recherche perdait la saisie sans prévenir :
  // garde « modifications non enregistrées », comparée à l'environnement chargé.
  const editState = JSON.stringify({ classification, tenantName, active, demoTenant, values });
  const { dirty: editDirty, reset: resetEdit } = useDirtySnapshot(editState, isEdit && !!environment);
  const unsaved = useUnsavedChanges(isEdit && editDirty);

  const selectedSolution = useMemo(
    () => (isEdit ? environment?.solution : solutions?.find((s) => s.id === solutionId)),
    [isEdit, environment, solutions, solutionId]
  );
  const fields: Champ[] = selectedSolution?.authMethod?.definition.fields ?? [];

  // La Solution accepte-t-elle un tenant de démo ? Cela se lit dans ses formats d'URL :
  // c'est là qu'est déclaré l'emplacement du suffixe, jamais deviné par l'application.
  const supporteDemo = supportsDemoPlaceholder(
    selectedSolution?.formatUrlApi ?? "",
    selectedSolution?.formatUrlTenant ?? ""
  );
  const urlResolue =
    supporteDemo && selectedSolution && tenantName.trim()
      ? resolveEnvUrl(selectedSolution.formatUrlApi, tenantName.trim(), demoTenant)
      : "";

  const maskedValues = environment?.credentials ?? {};

  function setFieldValue(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (isEdit) {
      try {
        await updateEnvironnement.mutateAsync({
          classification,
          tenantName,
          active,
          demoTenant,
          credentials: values,
        });
        resetEdit();
        toast.success(t("environnementForm.updateSuccess"));
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : t("environnementForm.updateFailed"));
      }
      return;
    }

    await creer({ testerAvant: true });
  }

  /**
   * Création, précédée par défaut d'un test d'authentification.
   *
   * L'ordre compte : on TESTE d'abord, on crée ensuite. En cas d'échec, rien n'a été écrit —
   * l'utilisateur corrige sa saisie dans le formulaire encore ouvert, plutôt que de devoir
   * aller retrouver puis réparer un environnement à moitié configuré.
   *
   * `testerAvant: false` est la porte de sortie : une cible momentanément injoignable, ou des
   * identifiants pas encore délivrés, ne doivent pas empêcher d'enregistrer le travail déjà
   * saisi. Le test reste le chemin par défaut, pas une obligation.
   */
  async function creer({ testerAvant }: { testerAvant: boolean }) {
    setEchecTest(null);

    if (testerAvant) {
      setTestEnCours(true);
      try {
        const result = await testEnvironnementConnection({ solutionId, tenantName, demoTenant, credentials: values });
        // `unverified` = credentials acceptés mais aucune sonde à appeler : il n'y a rien à
        // reprocher à la saisie, on poursuit (la modale de succès le nuance).
        if (result.status !== "ok" && result.status !== "unverified") {
          setEchecTest(result);
          return;
        }
        await finaliserCreation(result);
      } catch (err) {
        // Un refus du serveur (champ obligatoire manquant, solution inconnue) n'est pas un
        // échec d'authentification : il se dit tel quel, sans le déguiser en panne réseau.
        toast.error(err instanceof ApiError ? err.message : t("environnementForm.testFailed"));
      } finally {
        setTestEnCours(false);
      }
      return;
    }

    await finaliserCreation(null);
  }

  async function finaliserCreation(result: HealthResult | null) {
    try {
      const created = await createEnvironnement.mutateAsync({
        clientId: clientId!,
        solutionId,
        classification,
        tenantName,
        demoTenant,
        credentials: values,
      });
      toast.success(t("environnementForm.createSuccess"));
      onCreated?.(created, result);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("environnementForm.createFailed"));
    }
  }

  if (isEdit && envLoading) return <Skeleton className="h-96 w-full" />;

  const isSubmitting = createEnvironnement.isPending || updateEnvironnement.isPending;

  return (
    <form className="space-y-5" onSubmit={onSubmit}>
      {unsaved.dialog}
      <div className="space-y-2">
        <Label htmlFor="solution">{t("environnementForm.solutionLabel")}</Label>
        {isEdit ? (
          <div className="flex h-9 items-center gap-2 rounded-md border bg-muted/30 px-3 text-sm">
            <EntityAvatar logo={environment?.solution?.logo} name={environment?.solution?.name ?? "?"} size="sm" />
            {environment?.solution?.name}
          </div>
        ) : (
          <SearchableSelect
            id="solution"
            value={solutionId}
            onValueChange={setSolutionId}
            disabled={solutionsLoading}
            className="w-full"
            placeholder={t("environnementForm.solutionPlaceholder")}
            options={(solutions ?? []).map((s) => ({
              value: s.id,
              label: s.name,
              render: (
                <>
                  <EntityAvatar logo={s.logo} name={s.name} size="sm" />
                  {s.name}
                </>
              ),
            }))}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="classification">{t("environnementForm.classificationLabel")}</Label>
          <Input
            id="classification"
            placeholder={t("environnementForm.classificationPlaceholder")}
            value={classification}
            onChange={(e) => setClassification(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tenantName">{t("environnementForm.tenantLabel")}</Label>
          <Input
            id="tenantName"
            value={tenantName}
            onChange={(e) => setNomTenant(e.target.value)}
            required
          />
        </div>
      </div>

      {/*
       * Tenant de démonstration.
       *
       * La case n'apparaît QUE si la Solution retenue déclare le marqueur {demo} dans ses
       * URL. Sur une solution qui ne l'utilise pas, la cocher ne changerait rien : mieux
       * vaut ne rien proposer que proposer un réglage sans effet. Elle reste visible en
       * édition, pour qu'un tenant bascule d'une nature à l'autre sans le recréer.
       */}
      {supporteDemo && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox
              id="demoTenant"
              className="mt-0.5"
              checked={demoTenant}
              onCheckedChange={(v) => setDemoTenant(v === true)}
            />
            <span>
              <span className="font-medium">{t("environnementForm.demoTenantLabel")}</span>
              <span className="block text-xs text-muted-foreground">
                {t("environnementForm.demoTenantHint")}
              </span>
            </span>
          </label>
          {/* L'URL réellement appelée, résolue sous les yeux de l'utilisateur : c'est la
              seule façon de vérifier d'un coup d'œil que la case produit bien l'effet voulu. */}
          {urlResolue && (
            <p className="truncate pl-6 font-mono text-xs text-muted-foreground" title={urlResolue}>
              {urlResolue}
            </p>
          )}
        </div>
      )}

      {isEdit && (
        <div className="flex items-center gap-2 border-y py-3">
          <Switch checked={active} onCheckedChange={setActif} id="active" />
          <Label htmlFor="active">{t("environnementForm.activeLabel")}</Label>
        </div>
      )}

      {fields.length > 0 && (
        <div className="space-y-4 border-t pt-4">
          <p className="text-sm font-medium">{t("environnementForm.credentialsTitle")}</p>
          {fields.map((field) => (
            <div key={field.key} className="space-y-2">
              <Label htmlFor={field.key}>{field.label}</Label>
              <Input
                id={field.key}
                type={field.secret ? "password" : "text"}
                value={values[field.key] ?? ""}
                onChange={(e) => setFieldValue(field.key, e.target.value)}
                placeholder={
                  isEdit && field.secret
                    ? t("environnementForm.keepValuePlaceholder", { masked: maskedValues[field.key] ?? "••••" })
                    : undefined
                }
                required={!isEdit}
              />
            </div>
          ))}
        </div>
      )}

      {/* Échec du test : le formulaire RESTE ouvert et garde la saisie — c'est elle qu'on
          vient corriger. Les étapes de la vérification sont reprises telles quelles : savoir
          que c'est le jeton qui a été refusé, et non le réseau, désigne le champ fautif. */}
      {echecTest && (
        <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
          <p className="flex items-center gap-2 text-sm font-medium text-destructive">
            <TriangleAlert className="size-4 shrink-0" />
            {t("environnementForm.testFailedTitle")}
          </p>
          <p className="text-sm text-destructive/90">{tMessage(echecTest.message)}</p>
          <ul className="space-y-0.5">
            {echecTest.steps.map((step, index) => (
              <li key={index} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                {/* Même vert que HealthStatusBadge : il n'existe pas de jeton « success »
                    dans ce thème, la convention du projet est emerald + variante sombre. */}
                <span className={step.ok ? "text-success" : "text-destructive"}>
                  {step.ok ? <Check aria-hidden className="size-4" /> : <X aria-hidden className="size-4" />}
                  <span className="sr-only">{t(step.ok ? "a11y.passed" : "a11y.failed")}</span>
                </span>
                <span className="min-w-0">
                  {tMessage(step.label)}
                  {step.detail && <span className="block opacity-80">{tMessage(step.detail)}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("environnementForm.testFailedHint")}</p>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        {/* Proposé seulement APRÈS un échec : tant que rien n'a échoué, offrir de « créer sans
            tester » ne ferait qu'inviter à contourner le test. */}
        {echecTest && !isEdit && (
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => creer({ testerAvant: false })}>
            {t("environnementForm.createAnyway")}
          </Button>
        )}
        <Button type="submit" disabled={isSubmitting || testEnCours || (!isEdit && !solutionId)}>
          {testEnCours && <Loader2 className="animate-spin" />}
          {isEdit
            ? t("environnementForm.save")
            : testEnCours
              ? t("environnementForm.testing")
              : t("environnementForm.createAndTest")}
        </Button>
      </div>
    </form>
  );
}
