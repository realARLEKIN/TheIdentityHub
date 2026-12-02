import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Plus, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { diffSideBySide } from "@/lib/toolbox/textDiff";
import {
  applyAlign,
  diffObjects,
  listObjects,
  listSnapshots,
  previewAlign,
  undoSnapshot,
  type AlignInput,
  type AlignPlan,
  type ComparatorType,
  type CompareOptions,
  type FieldDiff,
  type ObjectDiff,
  type Snapshot,
} from "@/lib/comparator";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/lib/focusRing";
import { SidePanel, Fold } from "@/pages/visualizers/isc/panels";
import { SideBySideDiff } from "@/pages/toolbox/components/SideBySideDiff";
import { WriteBadge } from "./InventoryView";

/** Objets à comparer : type, et référence (id ou nom) à gauche et à droite. */
export type CompareTarget = { typeId: string; left: string | null; right: string | null };

const show = (v: unknown) => (v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));

export function CompareView({
  leftId,
  rightId,
  leftLabel,
  rightLabel,
  leftProduction,
  rightProduction,
  types,
  options,
  target,
  onTarget,
  onWritten,
}: {
  leftId: string;
  rightId: string;
  leftLabel: string;
  rightLabel: string;
  leftProduction: boolean;
  rightProduction: boolean;
  types: ComparatorType[];
  options: CompareOptions;
  target: CompareTarget | null;
  onTarget: (t: CompareTarget) => void;
  onWritten: () => void;
}) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const typeId = target?.typeId ?? types[0]?.id ?? "";
  const leftRef = target?.left ?? null;
  const rightRef = target?.right ?? null;
  const set = (patch: Partial<CompareTarget>) => onTarget({ typeId, left: leftRef, right: rightRef, ...patch });

  const [view, setView] = useState<"fields" | "side">("fields");
  const [showIgnored, setShowIgnored] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const objects = useQuery({
    queryKey: ["comparator", "objects", leftId, rightId, typeId, refresh],
    queryFn: () => listObjects({ leftId, rightId, typeId }),
    enabled: Boolean(typeId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const diff = useQuery({
    queryKey: ["comparator", "diff", leftId, rightId, typeId, leftRef, rightRef, options, showIgnored, refresh],
    queryFn: () => diffObjects({ leftId, rightId, typeId, left: leftRef, right: rightRef, options: { ...options, showIgnored }, refresh: refresh > 0 }),
    enabled: Boolean(typeId && (leftRef || rightRef)),
    retry: false,
    refetchOnWindowFocus: false,
  });

  // Champs choisis pour l'alignement : une seule direction à la fois.
  const [direction, setDirection] = useState<"toRight" | "toLeft">("toRight");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => setPicked(new Set()), [typeId, leftRef, rightRef]);
  const pick = (path: string, dir: "toRight" | "toLeft") => {
    setPicked((prev) => {
      const next = dir === direction ? new Set(prev) : new Set<string>();
      if (next.has(path) && dir === direction) next.delete(path);
      else next.add(path);
      return next;
    });
    setDirection(dir);
  };

  const d = diff.data;
  const rows = useMemo(() => (d && view === "side" ? diffSideBySide(d.leftText, d.rightText) : []), [d, view]);
  const opt = (list: { id: string; name: string }[] | undefined) => (list ?? []).map((o) => ({ value: o.id || o.name, label: o.name }));

  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="grid shrink-0 grid-cols-1 items-center gap-2 border-b p-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Picker side="left" value={leftRef ?? ""} options={opt(objects.data?.left)} loading={objects.isLoading} onChange={(v) => set({ left: v || null })} placeholder={t("comparator.compare.pickObject")} />
          <span aria-hidden className="text-center text-xs text-muted-foreground">vs</span>
          <Picker side="right" value={rightRef ?? ""} options={opt(objects.data?.right)} loading={objects.isLoading} onChange={(v) => set({ right: v || null })} placeholder={t("comparator.compare.pickObject")} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5">
          <select
            id="cmp-type"
            aria-label={t("comparator.compare.type")}
            className="h-7 rounded-md border bg-background px-1.5 text-xs"
            value={typeId}
            onChange={(e) => onTarget({ typeId: e.target.value, left: null, right: null })}
          >
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          <span className="inline-flex overflow-hidden rounded-md border" role="group" aria-label={t("comparator.compare.view")}>
            {(["fields", "side"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-6 px-2 py-0.5 text-xs whitespace-nowrap", FOCUS_RING, view === v ? "bg-primary font-medium text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>
                {t(`comparator.compare.views.${v}`)}
              </button>
            ))}
          </span>
          <button
            type="button"
            aria-pressed={showIgnored}
            onClick={() => setShowIgnored((v) => !v)}
            title={t("comparator.compare.showIgnoredHint")}
            className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs", FOCUS_RING, showIgnored ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
          >
            {showIgnored ? <Eye aria-hidden className="size-3.5" /> : <EyeOff aria-hidden className="size-3.5" />}
            {t("comparator.compare.showIgnored")}
            {d && !showIgnored && d.ignoredCount > 0 && <span className="text-muted-foreground">({d.ignoredCount})</span>}
          </button>
          <span className="flex-1" />
          {d && (
            <span role="status" className="text-xs text-muted-foreground">
              {d.left && d.right ? t("comparator.compare.summary", { count: d.fields.length }) : t("comparator.compare.oneSide")}
            </span>
          )}
          <Button variant="ghost" size="icon-sm" onClick={() => setRefresh((n) => n + 1)} title={t("comparator.compare.reload")} aria-label={t("comparator.compare.reload")}>
            {diff.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto" aria-busy={diff.isFetching || undefined}>
          {!leftRef && !rightRef ? (
            <p className="p-6 text-sm text-muted-foreground">{t("comparator.compare.hint")}</p>
          ) : diff.isLoading ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : diff.error ? (
            <p role="alert" className="p-4 text-sm text-destructive">{apiError(diff.error, "comparator.errors.diffFailed")}</p>
          ) : d && view === "fields" ? (
            <FieldTable fields={d.fields} bothSides={Boolean(d.left && d.right)} canPick={Boolean(d.left && d.right && d.type.writeEnabled && d.type.canUpdate)} picked={picked} direction={direction} onPick={pick} protectedPaths={d.type.protectedPaths} />
          ) : d ? (
            <div className="p-2">
              <SideBySideDiff rows={rows} onlyDiffs leftText={d.leftText} rightText={d.rightText} />
            </div>
          ) : null}
        </div>
      </section>

      <SidePanel id="comparator-align" width={330} expandable={false} title={t("comparator.align.title")} railLabel={t("comparator.align.title")}>
        {d ? (
          <AlignPanel
            key={`${typeId}|${leftRef}|${rightRef}`}
            input={{ leftId, rightId, typeId, direction, action: d.left && d.right ? "update" : "create", left: leftRef, right: rightRef, paths: [...picked] }}
            diff={d}
            leftLabel={leftLabel}
            rightLabel={rightLabel}
            onDone={() => {
              setPicked(new Set());
              setRefresh((n) => n + 1);
              onWritten();
            }}
          />
        ) : (
          <p className="p-3 text-sm text-muted-foreground">{t("comparator.align.pickFirst")}</p>
        )}
        <RecentChanges
          envs={[
            { id: leftId, label: leftLabel, production: leftProduction },
            { id: rightId, label: rightLabel, production: rightProduction },
          ]}
          onUndone={() => {
            setRefresh((n) => n + 1);
            onWritten();
          }}
        />
      </SidePanel>
    </div>
  );
}

function Picker({ side, value, options, loading, onChange, placeholder }: { side: "left" | "right"; value: string; options: { value: string; label: string }[]; loading: boolean; onChange: (v: string) => void; placeholder: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5 rounded-md border border-l-4 pl-2", side === "left" ? "border-l-teal-600" : "border-l-indigo-600")}>
      <span aria-hidden className={cn("text-[11px] font-semibold tracking-wider uppercase", side === "left" ? "text-teal-700 dark:text-teal-400" : "text-indigo-700 dark:text-indigo-400")}>{t(`comparator.${side}`)}</span>
      <div className="min-w-0 flex-1">
        <SearchableSelect className="w-full border-0 font-mono text-xs shadow-none" aria-label={t(`comparator.compare.${side}Object`)} value={value} onValueChange={onChange} options={[{ value: "", label: t("comparator.compare.none") }, ...options]} placeholder={loading ? t("comparator.compare.loading") : placeholder} />
      </div>
    </div>
  );
}

function FieldTable({
  fields,
  bothSides,
  canPick,
  picked,
  direction,
  onPick,
  protectedPaths,
}: {
  fields: FieldDiff[];
  bothSides: boolean;
  canPick: boolean;
  picked: Set<string>;
  direction: "toRight" | "toLeft";
  onPick: (path: string, dir: "toRight" | "toLeft") => void;
  protectedPaths: string[];
}) {
  const { t } = useTranslation();
  if (bothSides && !fields.length)
    return (
      <p className="flex items-center gap-1.5 p-6 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 aria-hidden className="size-4" /> {t("comparator.compare.identical")}
      </p>
    );
  const isProtected = (p: string) => protectedPaths.some((x) => p === x || p.startsWith(`${x}.`) || p.startsWith(`${x}[`));
  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 z-10 bg-muted text-xs tracking-wide text-foreground/75 uppercase">
        <tr>
          <th className="px-3 py-2 text-left font-medium">{t("comparator.compare.field")}</th>
          <th className="px-3 py-2 text-left font-medium text-teal-700 dark:text-teal-400">{t("comparator.left")}</th>
          <th className="px-3 py-2 text-left font-medium text-indigo-700 dark:text-indigo-400">{t("comparator.right")}</th>
          {canPick && <th className="px-3 py-2 text-left font-medium">{t("comparator.compare.copy")}</th>}
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => {
          const locked = isProtected(f.path);
          return (
            <tr key={f.path} className="border-b align-top">
              <td className="px-3 py-1.5 font-mono text-xs break-all">{f.path}</td>
              <td className="px-3 py-1.5 font-mono text-xs break-all text-teal-800 dark:text-teal-300">{f.kind === "onlyRight" ? <span className="text-muted-foreground italic">{t("comparator.compare.absent")}</span> : show(f.left)}</td>
              <td className="px-3 py-1.5 font-mono text-xs break-all text-indigo-800 dark:text-indigo-300">{f.kind === "onlyLeft" ? <span className="text-muted-foreground italic">{t("comparator.compare.absent")}</span> : show(f.right)}</td>
              {canPick && (
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {locked ? (
                    <span className="text-xs text-muted-foreground" title={t("comparator.compare.protectedHint")}>
                      {t("comparator.compare.protected")}
                      <span className="sr-only"> — {t("comparator.compare.protectedHint")}</span>
                    </span>
                  ) : (
                    <span className="inline-flex rounded-md border" role="group" aria-label={f.path}>
                      <button type="button" aria-pressed={direction === "toRight" && picked.has(f.path)} onClick={() => onPick(f.path, "toRight")} title={t("comparator.compare.toRight")} aria-label={t("comparator.compare.toRightField", { field: f.path })} className={cn("inline-flex size-7 items-center justify-center rounded-l-md", FOCUS_RING, direction === "toRight" && picked.has(f.path) ? "bg-indigo-600 text-white dark:bg-indigo-500" : "text-muted-foreground hover:bg-muted")}>
                        <ArrowRight aria-hidden className="size-4" />
                      </button>
                      <button type="button" aria-pressed={direction === "toLeft" && picked.has(f.path)} onClick={() => onPick(f.path, "toLeft")} title={t("comparator.compare.toLeft")} aria-label={t("comparator.compare.toLeftField", { field: f.path })} className={cn("inline-flex size-7 items-center justify-center rounded-r-md border-l", FOCUS_RING, direction === "toLeft" && picked.has(f.path) ? "bg-teal-600 text-white dark:bg-teal-500" : "text-muted-foreground hover:bg-muted")}>
                        <ArrowLeft aria-hidden className="size-4" />
                      </button>
                    </span>
                  )}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AlignPanel({ input, diff, leftLabel, rightLabel, onDone }: { input: AlignInput; diff: ObjectDiff; leftLabel: string; rightLabel: string; onDone: () => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const [plan, setPlan] = useState<AlignPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const type = diff.type;
  // Objet présent d'un seul côté : le créer de l'autre côté, ou le supprimer de son côté.
  const oneSided = input.action !== "update";
  const [oneSideAction, setOneSideAction] = useState<"create" | "delete">(type.canCreate || !type.canDelete ? "create" : "delete");
  const create = oneSided && oneSideAction === "create";
  const del = oneSided && oneSideAction === "delete";
  // Création : copie vers le côté vide. Suppression : `toRight` supprime à droite (là où est l'objet).
  const createInput: AlignInput = create
    ? { ...input, action: "create", direction: diff.left ? "toRight" : "toLeft", paths: [] }
    : del
      ? { ...input, action: "delete", direction: diff.right ? "toRight" : "toLeft", paths: [] }
      : input;
  useEffect(() => setPlan(null), [input.paths.join("|"), input.direction, input.action, oneSideAction]); // eslint-disable-line react-hooks/exhaustive-deps

  if (type.writeStatus === "unsupported" || !type.writeEnabled) {
    return (
      <div className="space-y-2 p-3 text-sm">
        <WriteBadge status={type.writeStatus} enabled={type.writeEnabled} />
        <p className="text-muted-foreground">{t(type.writeStatus === "unsupported" ? "comparator.align.unsupported" : "comparator.align.disabled")}</p>
        {type.note && <p className="text-xs text-muted-foreground">{type.note}</p>}
      </div>
    );
  }

  async function preview() {
    setBusy(true);
    try {
      setPlan(await previewAlign(createInput));
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.previewFailed"));
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    setBusy(true);
    try {
      const r = await applyAlign({ ...createInput, confirmed: true });
      toast.success(t(create ? "comparator.align.created" : del ? "comparator.align.deleted" : "comparator.align.updated", { name: r.nom, target: r.target.label }));
      if (r.missingSecrets.length) toast.warning(t("comparator.align.secretsToSet", { fields: r.missingSecrets.join(", ") }));
      setPlan(null);
      onDone();
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.writeFailedGeneric"));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  const targetLabel = createInput.direction === "toRight" ? rightLabel : leftLabel;
  const count = input.paths.length;
  const objectName = (diff.left ?? diff.right)?.name;
  const canAct = create ? type.canCreate : del ? type.canDelete : count > 0;
  return (
    <div className="space-y-2 p-3 text-sm">
      <div className="flex items-center gap-2">
        <WriteBadge status={type.writeStatus} enabled={type.writeEnabled} />
        <span className="text-xs text-muted-foreground">{t(`comparator.updateModes.${type.updateMode}`)}</span>
      </div>
      {oneSided && type.canDelete && (
        <span className="inline-flex w-full overflow-hidden rounded-md border" role="group" aria-label={t("comparator.align.oneSideAction")}>
          {(["create", "delete"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={oneSideAction === a}
              onClick={() => setOneSideAction(a)}
              className={cn("min-h-7 flex-1 px-2 py-0.5 text-xs", FOCUS_RING, a === "delete" && "border-l", oneSideAction === a ? (a === "delete" ? "bg-destructive font-medium text-white" : "bg-primary font-medium text-primary-foreground") : "bg-card text-muted-foreground hover:bg-muted")}
            >
              {t(a === "create" ? "comparator.align.createOn" : "comparator.align.deleteFrom", { target: a === "create" ? (diff.left ? rightLabel : leftLabel) : diff.right ? rightLabel : leftLabel })}
            </button>
          ))}
        </span>
      )}
      {del ? (
        <p className="text-xs">{t("comparator.align.deleteHint", { name: objectName, target: targetLabel, source: diff.right ? leftLabel : rightLabel })}</p>
      ) : create ? (
        type.canCreate ? (
          <p className="text-xs">{t("comparator.align.createHint", { name: objectName, target: targetLabel })}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{t("comparator.align.noCreate")}</p>
        )
      ) : (
        <p className="text-xs" role="status">
          {count ? t("comparator.align.picked", { count, target: targetLabel }) : t("comparator.align.pickHint")}
        </p>
      )}
      {canAct && (
        <Button variant="outline" size="sm" onClick={preview} disabled={busy}>
          {busy && !plan ? <Loader2 className="animate-spin" /> : create ? <Plus /> : del ? <Trash2 /> : null} {t("comparator.align.preview")}
        </Button>
      )}
      {plan && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("comparator.align.requestTo", { target: plan.target.label })}</p>
          <pre tabIndex={0} aria-label={t("comparator.align.requestTo", { target: plan.target.label })} className={cn("max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all", FOCUS_RING)}>{plan.body === null ? `${plan.method} ${plan.url}` : `${plan.method} ${plan.url}\n\n${JSON.stringify(plan.body, null, 2)}`}</pre>
          {plan.missingSecrets.length > 0 && <p className="rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-xs">{t("comparator.align.secretsNotCopied", { fields: plan.missingSecrets.join(", ") })}</p>}
          <p className={cn("rounded-md border p-2 text-xs", plan.target.production || del ? "border-red-500/50 bg-red-500/10" : "border-emerald-500/40 bg-emerald-500/10")}>
            {del
              ? t(plan.target.production ? "comparator.align.deleteWarningProduction" : "comparator.align.deleteWarning", { name: plan.objectName, target: plan.target.label })
              : t(plan.target.production ? "comparator.align.productionWarning" : "comparator.align.savedFirst")}
          </p>
          <Button size="sm" variant={plan.target.production || del ? "destructive" : "default"} className="w-full" disabled={busy} onClick={() => (plan.requiresConfirmation || plan.target.production ? setConfirm(true) : apply())}>
            {busy ? <Loader2 className="animate-spin" /> : del ? <Trash2 /> : null}
            {t(create ? "comparator.align.applyCreate" : del ? "comparator.align.applyDelete" : "comparator.align.apply", { count, target: plan.target.label })}
          </Button>
        </div>
      )}
      {type.note && <p className="text-xs text-muted-foreground">{type.note}</p>}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(del ? "comparator.align.confirmDeleteTitle" : "comparator.align.confirmTitle", { target: plan?.target.label, name: plan?.objectName })}</AlertDialogTitle>
            <AlertDialogDescription>{t(del ? "comparator.align.confirmDeleteText" : "comparator.align.confirmText", { name: plan?.objectName, method: plan?.method })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={plan?.target.production || del ? "destructive" : "default"} onClick={apply}>
              {t(del ? "comparator.align.confirmDeleteAction" : "comparator.align.confirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
function RecentChanges({ envs, onUndone }: { envs: { id: string; label: string; production: boolean }[]; onUndone: () => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const envIds = envs.map((e) => e.id);
  const snaps = useQuery({ queryKey: ["comparator", "snapshots", envIds.join(",")], queryFn: () => listSnapshots(envIds), refetchOnWindowFocus: false });
  const [undoing, setUndoing] = useState<string | null>(null);
  // Annuler réécrit l'objet sur l'environnement : même confirmation qu'une écriture.
  const [asking, setAsking] = useState<Snapshot | null>(null);
  const askingEnv = envs.find((e) => e.id === asking?.environnementId);
  if (!snaps.data?.length) return null;
  async function undo(id: string) {
    setAsking(null);
    setUndoing(id);
    try {
      const r = await undoSnapshot(id, true);
      toast.success(t("comparator.align.undone", { name: r.nom }));
      await snaps.refetch();
      onUndone();
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.undoFailed"));
    } finally {
      setUndoing(null);
    }
  }
  return (
    <Fold title={t("comparator.align.recent")} count={snaps.data.length} defaultOpen={false}>
      <ul className="space-y-1.5 text-xs">
        {snaps.data.map((s) => (
          <li key={s.id} className="rounded-md border p-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">
                {s.typeLabel} · <span className="font-mono">{s.objectName}</span>
              </span>
              {s.canUndo ? (
                <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs" disabled={undoing === s.id} onClick={() => setAsking(s)} aria-label={t("comparator.align.undoNamed", { name: s.objectName })}>
                  {undoing === s.id ? <Loader2 className="animate-spin" /> : <Undo2 />} {t("comparator.align.undo")}
                </Button>
              ) : (
                <span className="text-muted-foreground">{s.undoneAt ? t("comparator.align.wasUndone") : s.action === "create" ? t("comparator.align.createdNoUndo") : s.action === "delete" ? t("comparator.align.deletedNoUndo") : ""}</span>
              )}
            </div>
            <div className="text-muted-foreground">
              {new Date(s.createdAt).toLocaleString()} · {s.action === "create" ? t("comparator.align.createdAction") : s.action === "delete" ? t("comparator.align.deletedAction") : t("comparator.align.fields", { count: s.paths.length })}
            </div>
          </li>
        ))}
      </ul>
      <AlertDialog open={Boolean(asking)} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("comparator.align.undoTitle", { name: asking?.objectName, target: askingEnv?.label ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking?.action === "create" || asking?.action === "delete"
                ? `${askingEnv?.production ? `${t("comparator.align.productionNote")} ` : ""}${t(asking.action === "create" ? "comparator.align.undoTextCreate" : "comparator.align.undoTextDelete", { name: asking.objectName })}`
                : t(askingEnv?.production ? "comparator.align.undoTextProduction" : "comparator.align.undoText", { count: asking?.paths.length ?? 0 })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={askingEnv?.production || asking?.action === "create" ? "destructive" : "default"} onClick={() => asking && undo(asking.id)}>
              {t("comparator.align.undo")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Fold>
  );
}
