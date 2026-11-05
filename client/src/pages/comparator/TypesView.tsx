import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Loader2, PackagePlus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { deleteComparatorType, installComparatorPack, updateComparatorType, type ComparatorType, type UpdateMode, type WriteStatus } from "@/lib/comparator";
import { cn } from "@/lib/utils";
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

  async function install(pack: "isc" | "saviynt") {
    setInstalling(pack);
    try {
      const r = await installComparatorPack(solutionId, pack);
      const created = r.calls.filter((c) => c.outcome === "created").length;
      const failed = r.calls.filter((c) => c.outcome === "error");
      const newTypes = r.types.filter((x) => x.outcome === "created").length;
      if (failed.length) toast.warning(t("comparator.types.installPartial", { count: failed.length, detail: failed.map((f) => f.cle).join(", ") }));
      else toast.success(t("comparator.types.installed", { calls: created, types: newTypes }));
      await qc.invalidateQueries({ queryKey: ["comparator", "types", solutionId] });
      for (const key of ["api-capabilities", "api-folders", "api-requests", "capability-implementers"]) void qc.invalidateQueries({ queryKey: [key] });
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.installFailed"));
    } finally {
      setInstalling(null);
    }
  }

  const missing = [...new Set(types.flatMap((x) => x.missingCalls))];
  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2 lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <header className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5">
          <h2 className="text-sm font-semibold">{t("comparator.types.title", { solution: solutionName })}</h2>
          <span className="flex-1" />
          {(["isc", "saviynt"] as const).map((p) => (
            <Button key={p} variant="outline" size="sm" className="h-7" disabled={Boolean(installing)} onClick={() => install(p)} title={t("comparator.types.packHint")}>
              {installing === p ? <Loader2 className="animate-spin" /> : <PackagePlus />} {t(`comparator.types.pack.${p}`)}
            </Button>
          ))}
        </header>
        {missing.length > 0 && (
          <p className="flex items-start gap-1.5 border-b bg-amber-500/10 px-3 py-1.5 text-xs">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" /> {t("comparator.types.missingCalls", { calls: missing.join(", ") })}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <Skeleton className="m-3 h-32" />
          ) : error ? (
            <p className="flex items-start gap-1.5 p-6 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {apiError(error, "comparator.errors.typesFailed")}
            </p>
          ) : !types.length ? (
            <p className="p-6 text-sm text-muted-foreground">{t("comparator.types.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted text-[11px] tracking-wide text-muted-foreground uppercase">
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
                    <td className="px-3 py-1.5 font-medium">{x.label}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">
                      {x.listCapability}
                      {x.missingCalls.length > 0 && <AlertTriangle className="ml-1 inline size-3.5 text-amber-600" aria-label={t("comparator.types.callsMissing")} />}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs">{x.matchPath}</td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">{x.ignore.length + x.resolve.length}</td>
                    <td className="px-3 py-1.5">
                      <WriteBadge status={x.writeStatus} enabled={x.writeEnabled} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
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
    try {
      extras = JSON.parse(f.writeExtras || "{}");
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
  async function remove() {
    try {
      await deleteComparatorType(type.id);
      toast.success(t("comparator.types.deleted", { name: type.label }));
      await qc.invalidateQueries({ queryKey: ["comparator", "types"] });
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.saveFailed"));
    }
  }

  const text = (k: "label" | "listCapability" | "detailCapability" | "matchPath" | "idPath" | "listKey" | "updateCapability" | "createCapability", mono = true) => (
    <Row label={t(`comparator.types.f.${k}`)} hint={t(`comparator.types.h.${k}`, { defaultValue: "" })}>
      <Input id={`ct-${k}`} value={f[k]} onChange={(e) => set(k, e.target.value)} className={cn("h-7 text-xs", mono && "font-mono")} />
    </Row>
  );
  const area = (k: "ignore" | "resolve" | "secrets" | "protectedPaths" | "writableFields" | "alwaysInclude" | "writeExtras") => (
    <Row label={t(`comparator.types.f.${k}`)} hint={t(`comparator.types.h.${k}`, { defaultValue: "" })}>
      <Textarea id={`ct-${k}`} rows={Math.min(6, Math.max(2, f[k].split("\n").length))} value={f[k]} onChange={(e) => set(k, e.target.value)} className="min-h-0 font-mono text-xs [field-sizing:fixed]" />
    </Row>
  );
  return (
    <div className="space-y-3 p-3">
      <Section title={t("comparator.types.sec.read")}>
        {text("label", false)}
        {text("listCapability")}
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
        <Row label={t("comparator.types.f.writeStatus")} hint={t("comparator.types.h.writeStatus")}>
          <select id="ct-writeStatus" className="h-7 w-full rounded-md border bg-background px-1.5 text-xs" value={f.writeStatus} onChange={(e) => set("writeStatus", e.target.value as WriteStatus)}>
            {(["supported", "toVerify", "unsupported"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`comparator.writeStatus.${s}`)}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t("comparator.types.f.writeEnabled")} hint={t("comparator.types.h.writeEnabled")}>
          <Switch id="ct-writeEnabled" checked={f.writeStatus !== "unsupported" && f.writeEnabled} disabled={f.writeStatus === "unsupported"} onCheckedChange={(v) => set("writeEnabled", v)} />
        </Row>
        {text("updateCapability")}
        <Row label={t("comparator.types.f.updateMode")} hint={t("comparator.types.h.updateMode")}>
          <select id="ct-updateMode" className="h-7 w-full rounded-md border bg-background px-1.5 text-xs" value={f.updateMode} onChange={(e) => set("updateMode", e.target.value as UpdateMode)}>
            {(["jsonPatch", "fullObject", "changedFields"] as const).map((m) => (
              <option key={m} value={m}>
                {t(`comparator.updateModes.${m}`)}
              </option>
            ))}
          </select>
        </Row>
        {area("protectedPaths")}
        {area("writableFields")}
        {area("alwaysInclude")}
        {area("writeExtras")}
        {text("createCapability")}
        <Row label={t("comparator.types.f.note")}>
          <Textarea id="ct-note" rows={3} value={f.note} onChange={(e) => set("note", e.target.value)} className="min-h-0 text-xs [field-sizing:fixed]" />
        </Row>
      </Section>
      <div className="flex items-center gap-2 border-t pt-3">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} {t("common.save")}
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" className="text-destructive" onClick={remove}>
          <Trash2 /> {t("comparator.types.delete")}
        </Button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium" title={hint || undefined}>
        {label}
      </span>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}
