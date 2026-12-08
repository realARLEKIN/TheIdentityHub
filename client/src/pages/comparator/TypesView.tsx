import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Loader2, PackagePlus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { deleteComparatorType, getComparatorPlatform, installComparatorPack, uninstallComparatorPack, updateComparatorType, type ComparatorType, type UpdateMode, type WriteStatus } from "@/lib/comparator";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/lib/focusRing";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { SidePanel } from "@/pages/visualizers/isc/panels";
import { WriteBadge } from "./InventoryView";

/**
 * Types d'objets comparables de la Solution : starter packs, puis réglage de chaque type —
 * appels du catalogue, appariement, champs ignorés, ids remplacés par des noms, et écriture.
 */
export function TypesView({ solutionId, solutionName, types, loading, error }: { solutionId: string; solutionName: string; types: ComparatorType[]; loading: boolean; error?: unknown }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const apiError = useApiErrorMessage();
  const [selected, setSelected] = useState<string | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);
  const current = types.find((x) => x.id === selected) ?? types[0];

  const [confirmPack, setConfirmPack] = useState<"isc" | "saviynt" | null>(null);
  async function install(pack: "isc" | "saviynt", refresh = false) {
    setConfirmPack(null);
    setInstalling(pack);
    try {
      const r = await installComparatorPack(solutionId, pack, refresh);
      const created = r.calls.filter((c) => c.outcome === "created").length;
      const failed = r.calls.filter((c) => c.outcome === "error");
      const newTypes = r.types.filter((x) => x.outcome === "created").length;
      const updated = r.calls.filter((c) => c.outcome === "updated").length + r.types.filter((x) => x.outcome === "updated").length;
      const removed = r.types.filter((x) => x.outcome === "removed").map((x) => x.cle);
      if (failed.length) toast.warning(t("comparator.types.installPartial", { count: failed.length, detail: failed.map((f) => f.cle).join(", ") }));
      else if (refresh) toast.success(t("comparator.types.packUpdated", { created: created + newTypes, updated, removed: removed.length ? removed.join(", ") : "—" }));
      else toast.success(t("comparator.types.installed", { calls: created, types: newTypes }));
      await qc.invalidateQueries({ queryKey: ["comparator", "types", solutionId] });
      for (const key of ["api-capabilities", "api-folders", "api-requests", "capability-implementers"]) void qc.invalidateQueries({ queryKey: [key] });
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.installFailed"));
    } finally {
      setInstalling(null);
    }
  }

  // Plateforme de la Solution : seul son pack est proposé ; les types d'un autre pack sont signalés.
  const platformQ = useQuery({ queryKey: ["comparator", "platform", solutionId], queryFn: () => getComparatorPlatform(solutionId), enabled: Boolean(solutionId) });
  const platform = platformQ.data?.platform ?? null;
  const packs = (["isc", "saviynt"] as const).filter((p) => !platform || p === platform);
  const foreignTypes = platform ? types.filter((x) => x.pack && x.pack !== platform) : [];
  const foreignPack = foreignTypes[0]?.pack ?? null;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  async function removeForeign() {
    if (!foreignPack) return;
    setConfirmRemove(false);
    setRemoving(true);
    try {
      const r = await uninstallComparatorPack(solutionId, foreignPack);
      toast.success(t("comparator.types.removedPack", { pack: t(`comparator.types.pack.${foreignPack}`), types: r.removed.types.length, calls: r.removed.calls.length }));
      await qc.invalidateQueries({ queryKey: ["comparator", "types", solutionId] });
      for (const key of ["api-capabilities", "api-folders", "api-requests", "capability-implementers"]) void qc.invalidateQueries({ queryKey: [key] });
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.saveFailed"));
    } finally {
      setRemoving(false);
    }
  }

  const missing = [...new Set(types.filter((x) => !foreignTypes.includes(x)).flatMap((x) => x.missingCalls))];
  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <header className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5">
          <h2 className="text-sm font-semibold">{t("comparator.types.title", { solution: solutionName })}</h2>
          <span className="flex-1" />
          {packs.map((p) => (
            <Button key={p} variant="outline" size="sm" className="h-7" disabled={Boolean(installing)} onClick={() => (types.length ? setConfirmPack(p) : install(p))} title={t("comparator.types.packHint")}>
              {installing === p ? <Loader2 className="animate-spin" /> : <PackagePlus />} {t(`comparator.types.pack.${p}`)}
            </Button>
          ))}
        </header>
        {foreignTypes.length > 0 && foreignPack && platform && (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-b bg-amber-500/10 px-3 py-1.5 text-xs">
            <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
            <span className="min-w-0 flex-1">
              {t("comparator.types.foreign", { types: foreignTypes.map((x) => x.label).join(", "), pack: t(`comparator.types.pack.${foreignPack}`), platform: t(`comparator.types.platform.${platform}`) })}
            </span>
            <Button variant="outline" size="sm" className="h-7" disabled={removing} onClick={() => setConfirmRemove(true)}>
              {removing ? <Loader2 className="animate-spin" /> : <Trash2 />} {t("comparator.types.removeForeign")}
            </Button>
          </div>
        )}
        {missing.length > 0 && (
          <p className="flex items-start gap-1.5 border-b bg-amber-500/10 px-3 py-1.5 text-xs">
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-400" /> {t("comparator.types.missingCalls", { calls: missing.join(", ") })}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <Skeleton className="m-3 h-32" />
          ) : error ? (
            <p role="alert" className="flex items-start gap-1.5 p-6 text-sm text-destructive">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" /> {apiError(error, "comparator.errors.typesFailed")}
            </p>
          ) : !types.length ? (
            <p className="p-6 text-sm text-muted-foreground">{platform ? t("comparator.types.emptyFor", { pack: t(`comparator.types.pack.${platform}`) }) : t("comparator.types.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted text-xs tracking-wide text-foreground/75 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.types.col.type")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.types.col.list")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.types.col.match")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.types.col.ignored")}</th>
                  <th className="px-3 py-2 text-left font-medium">{t("comparator.types.col.align")}</th>
                </tr>
              </thead>
              <tbody>
                {types.map((x) => (
                  <tr key={x.id} onClick={() => setSelected(x.id)} className={cn("cursor-pointer border-b hover:bg-muted/40", x.id === current?.id && "bg-primary/5")}>
                    <td className="px-3 py-1 font-medium">
                      {/* Bouton : la ligne cliquable seule n'était pas atteignable au clavier. */}
                      <button type="button" aria-current={x.id === current?.id ? "true" : undefined} onClick={() => setSelected(x.id)} className={cn("min-h-6 rounded-sm text-left", FOCUS_RING)}>
                        {x.label}
                      </button>
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs">
                      {x.listCapability}
                      {x.missingCalls.length > 0 && (
                        <>
                          <AlertTriangle aria-hidden className="ml-1 inline size-3.5 text-amber-700 dark:text-amber-400" />
                          <span className="sr-only"> — {t("comparator.types.callsMissing")}</span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs">{x.matchPath}</td>
                    <td className="px-3 py-1.5 text-xs text-foreground/70">{x.ignore.length + x.resolve.length}</td>
                    <td className="px-3 py-1.5">
                      {foreignTypes.includes(x) && x.pack ? (
                        <span className="rounded border border-amber-600 px-1 text-[11px] font-semibold whitespace-nowrap text-amber-800 dark:text-amber-400">{t(`comparator.types.pack.${x.pack}`)}</span>
                      ) : (
                        <WriteBadge status={x.writeStatus} enabled={x.writeEnabled} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("comparator.types.removeTitle", { pack: foreignPack ? t(`comparator.types.pack.${foreignPack}`) : "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("comparator.types.removeText", { types: foreignTypes.map((x) => x.label).join(", ") })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={removeForeign}>
              {t("comparator.types.removeForeign")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(confirmPack)} onOpenChange={(o) => !o && setConfirmPack(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("comparator.types.updateTitle", { pack: confirmPack ? t(`comparator.types.pack.${confirmPack}`) : "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("comparator.types.updateText")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <Button variant="outline" onClick={() => confirmPack && install(confirmPack, false)}>
              {t("comparator.types.addMissingOnly")}
            </Button>
            <AlertDialogAction onClick={() => confirmPack && install(confirmPack, true)}>{t("comparator.types.updateAction")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <SidePanel id="comparator-type" width={380} expandable={false} title={current?.label ?? t("comparator.types.edit")} railLabel={t("comparator.types.edit")}>
        {current ? <TypeForm key={current.id} type={current} onSaved={() => qc.invalidateQueries({ queryKey: ["comparator", "types", solutionId] })} /> : <p className="p-3 text-sm text-muted-foreground">{t("comparator.types.pick")}</p>}
      </SidePanel>
    </div>
  );
}

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function TypeForm({ type, onSaved }: { type: ComparatorType; onSaved: () => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const init = () => ({
    label: type.label,
    listCapability: type.listCapability,
    detailCapability: type.detailCapability ?? "",
    matchPath: type.matchPath,
    idPath: type.idPath,
    listKey: type.listKey,
    ignore: type.ignore.join("\n"),
    resolve: type.resolve.map((r) => `${r.id} → ${r.name}`).join("\n"),
    secrets: type.secrets.join("\n"),
    protectedPaths: type.protectedPaths.join("\n"),
    updateCapability: type.updateCapability ?? "",
    updateMode: type.updateMode,
    writableFields: (type.writableFields ?? []).join("\n"),
    createCapability: type.createCapability ?? "",
    deleteCapability: type.deleteCapability ?? "",
    parent: type.parent ? JSON.stringify(type.parent, null, 2) : "",
    referenceLookup: type.referenceLookup ? JSON.stringify(type.referenceLookup, null, 2) : "",
    listDeltas: type.listDeltas?.length ? JSON.stringify(type.listDeltas, null, 2) : "",
    writeExtras: JSON.stringify(type.writeExtras),
    alwaysInclude: type.alwaysInclude.join("\n"),
    writeStatus: type.writeStatus,
    writeEnabled: type.writeEnabled,
    note: type.note ?? "",
  });
  const [f, setF] = useState(init);
  useEffect(() => setF(init()), [type]); // eslint-disable-line react-hooks/exhaustive-deps
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    let extras: Record<string, unknown>;
    let parent: ComparatorType["parent"];
    let referenceLookup: ComparatorType["referenceLookup"];
    let listDeltas: ComparatorType["listDeltas"];
    try {
      extras = JSON.parse(f.writeExtras || "{}");
      parent = f.parent.trim() ? JSON.parse(f.parent) : null;
      referenceLookup = f.referenceLookup.trim() ? JSON.parse(f.referenceLookup) : null;
      listDeltas = f.listDeltas.trim() ? JSON.parse(f.listDeltas) : [];
      if (!Array.isArray(listDeltas)) throw new Error("listDeltas");
    } catch {
      toast.error(t("comparator.types.badJson"));
      return;
    }
    setSaving(true);
    try {
      await updateComparatorType(type.id, {
        label: f.label,
        listCapability: f.listCapability,
        detailCapability: f.detailCapability || null,
        matchPath: f.matchPath,
        idPath: f.idPath,
        listKey: f.listKey,
        ignore: lines(f.ignore),
        resolve: lines(f.resolve)
          .map((l) => l.split(/\s*(?:→|->)\s*/))
          .filter((p) => p.length === 2)
          .map(([id, name]) => ({ id, name })),
        secrets: lines(f.secrets),
        protectedPaths: lines(f.protectedPaths),
        updateCapability: f.updateCapability || null,
        updateMode: f.updateMode,
        writableFields: lines(f.writableFields).length ? lines(f.writableFields) : null,
        createCapability: f.createCapability || null,
        deleteCapability: f.deleteCapability || null,
        parent,
        referenceLookup,
        listDeltas,
        writeExtras: extras,
        alwaysInclude: lines(f.alwaysInclude),
        writeStatus: f.writeStatus,
        writeEnabled: f.writeStatus !== "unsupported" && f.writeEnabled,
        note: f.note || null,
      });
      toast.success(t("comparator.types.saved", { name: f.label }));
      onSaved();
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.saveFailed"));
    } finally {
      setSaving(false);
    }
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  async function remove() {
    setConfirmDelete(false);
    try {
      await deleteComparatorType(type.id);
      toast.success(t("comparator.types.deleted", { name: type.label }));
      await qc.invalidateQueries({ queryKey: ["comparator", "types"] });
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.saveFailed"));
    }
  }

  const text = (k: "label" | "listCapability" | "detailCapability" | "matchPath" | "idPath" | "listKey" | "updateCapability" | "createCapability" | "deleteCapability", mono = true) => (
    <Row htmlFor={`ct-${k}`} label={t(`comparator.types.f.${k}`)} hint={t(`comparator.types.h.${k}`, { defaultValue: "" })}>
      <Input id={`ct-${k}`} aria-describedby={t(`comparator.types.h.${k}`, { defaultValue: "" }) ? `ct-${k}-hint` : undefined} value={f[k]} onChange={(e) => set(k, e.target.value)} className={cn("h-7 text-xs", mono && "font-mono")} />
    </Row>
  );
  const area = (k: "ignore" | "resolve" | "secrets" | "protectedPaths" | "writableFields" | "alwaysInclude" | "writeExtras" | "parent" | "referenceLookup" | "listDeltas") => (
    <Row htmlFor={`ct-${k}`} label={t(`comparator.types.f.${k}`)} hint={t(`comparator.types.h.${k}`, { defaultValue: "" })}>
      <Textarea id={`ct-${k}`} aria-describedby={t(`comparator.types.h.${k}`, { defaultValue: "" }) ? `ct-${k}-hint` : undefined} rows={Math.min(6, Math.max(2, f[k].split("\n").length))} value={f[k]} onChange={(e) => set(k, e.target.value)} className="min-h-0 font-mono text-xs [field-sizing:fixed]" />
    </Row>
  );
  return (
    <div className="space-y-3 p-3">
      <Section title={t("comparator.types.sec.read")}>
        {text("label", false)}
        {text("listCapability")}
        {area("parent")}
        {text("detailCapability")}
      </Section>
      <Section title={t("comparator.types.sec.compare")}>
        {text("matchPath")}
        {text("idPath")}
        {text("listKey")}
        {area("ignore")}
        {area("resolve")}
        {area("secrets")}
      </Section>
      <Section title={t("comparator.types.sec.write")}>
        <Row htmlFor="ct-writeStatus" label={t("comparator.types.f.writeStatus")} hint={t("comparator.types.h.writeStatus")}>
          <select id="ct-writeStatus" aria-describedby="ct-writeStatus-hint" className="h-7 w-full rounded-md border bg-background px-1.5 text-xs" value={f.writeStatus} onChange={(e) => set("writeStatus", e.target.value as WriteStatus)}>
            {(["supported", "toVerify", "unsupported"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`comparator.writeStatus.${s}`)}
              </option>
            ))}
          </select>
        </Row>
        <Row htmlFor="ct-writeEnabled" label={t("comparator.types.f.writeEnabled")} hint={t("comparator.types.h.writeEnabled")}>
          <Switch id="ct-writeEnabled" aria-describedby="ct-writeEnabled-hint" checked={f.writeStatus !== "unsupported" && f.writeEnabled} disabled={f.writeStatus === "unsupported"} onCheckedChange={(v) => set("writeEnabled", v)} />
        </Row>
        {text("updateCapability")}
        <Row htmlFor="ct-updateMode" label={t("comparator.types.f.updateMode")} hint={t("comparator.types.h.updateMode")}>
          <select id="ct-updateMode" aria-describedby="ct-updateMode-hint" className="h-7 w-full rounded-md border bg-background px-1.5 text-xs" value={f.updateMode} onChange={(e) => set("updateMode", e.target.value as UpdateMode)}>
            {(["jsonPatch", "fullObject", "changedFields"] as const).map((m) => (
              <option key={m} value={m}>
                {t(`comparator.updateModes.${m}`)}
              </option>
            ))}
          </select>
        </Row>
        {area("protectedPaths")}
        {area("referenceLookup")}
        {area("writableFields")}
        {area("listDeltas")}
        {area("alwaysInclude")}
        {area("writeExtras")}
        {text("createCapability")}
        {text("deleteCapability")}
        <Row htmlFor="ct-note" label={t("comparator.types.f.note")}>
          <Textarea id="ct-note" rows={3} value={f.note} onChange={(e) => set("note", e.target.value)} className="min-h-0 text-xs [field-sizing:fixed]" />
        </Row>
      </Section>
      <div className="flex items-center gap-2 border-t pt-3">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} {t("common.save")}
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmDelete(true)}>
          <Trash2 /> {t("comparator.types.delete")}
        </Button>
      </div>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("comparator.types.deleteTitle", { name: type.label })}</AlertDialogTitle>
            <AlertDialogDescription>{t("comparator.types.deleteText")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              {t("comparator.types.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Libellé VISIBLE relié à son champ (htmlFor), indice relié par aria-describedby (`<id>-hint`). */
function Row({ htmlFor, label, hint, children }: { htmlFor: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <span id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      )}
    </div>
  );
}
