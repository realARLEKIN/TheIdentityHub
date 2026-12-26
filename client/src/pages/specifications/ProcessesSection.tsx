import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ListChecks, Pencil, Plus, Workflow } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import type { SpecMatrix } from "@/lib/specifications/document";
import { newProcess, openInProcess, standardFor, standardProcesses } from "@/lib/specifications/processes";
import type { SpecForm, SpecFlow, SpecProcess, Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FlowWorkspace } from "./FlowWorkspace";
import { CommitField, PointEditor, RowsEditor, StatusChip } from "./fields";

const FACTS = ["startsFrom", "startedBy", "approvedBy", "concerns", "lifecycle"] as const;
type Change = (fn: (p: SpecProcess) => SpecProcess) => void;

/** Ce que les gens lancent eux-mêmes : un processus à la fois, avec son flux et ses formulaires. */
export function ProcessesSection({ spec, matrix, update, onRead }: { spec: Specification; matrix: SpecMatrix; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.processes.${key}`, params);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
  const { processes } = spec.content;
  const [pickedProcess, setProcess] = useState("");
  const [picked, setPicked] = useState("");
  // Annulation : le processus entier avant chaque modification, le temps que l'écran reste ouvert.
  const [past, setPast] = useState<SpecProcess[]>([]);
  const process = processes.find((p) => p.id === pickedProcess) ?? processes[0];

  const add = () => {
    const id = crypto.randomUUID();
    update((c) => ({ ...c, processes: [...c.processes, newProcess(id, documentT("specifications.processes.new"))] }));
    setProcess(id);
  };
  if (!process) {
    return (
      <EmptyState icon={ListChecks} title={w("empty")} description={w("emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => update((c) => ({ ...c, processes: standardProcesses(documentT) }))}>
            {w("useStandard")}
          </Button>
          <Button type="button" variant="outline" onClick={add}>
            <Plus /> {w("add")}
          </Button>
        </div>
      </EmptyState>
    );
  }

  const put = (next: SpecProcess) => update((c) => ({ ...c, processes: c.processes.map((p) => (p.id === next.id ? next : p)) }));
  const change: Change = (fn) =>
    update((c) => {
      const before = c.processes.find((p) => p.id === process.id);
      const next = before && fn(before);
      // Un champ quitté puis démonté enregistre deux fois la même valeur : rien à annuler.
      if (!before || !next || JSON.stringify(next) === JSON.stringify(before)) return c;
      setPast((p) => [...p, before].slice(-50));
      return { ...c, processes: c.processes.map((p) => (p.id === next.id ? next : p)) };
    });
  // On n'annule que ce que l'on voit : les modifications des autres processus attendent leur tour.
  const last = past.findLast((p) => p.id === process.id);
  const usual = standardFor(process, documentT);
  return (
    <div className="grid items-start gap-4 @min-[52rem]:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label={w("list")} className="space-y-1 rounded-lg border bg-card p-1.5">
        {processes.map((p) => {
          const count = openInProcess(p);
          return (
            <button
              key={p.id}
              type="button"
              aria-current={p === process ? "true" : undefined}
              onClick={() => setProcess(p.id)}
              className={cn("block w-full rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", p === process && "bg-muted")}
            >
              <span className="font-medium [overflow-wrap:anywhere]">{p.name}</span>
              <Marks process={p} />
              <span className={cn("block text-xs", count ? "text-warning" : "text-muted-foreground")}>{count ? t("specifications.openPoints", { count }) : t("specifications.noOpenPoint")}</span>
            </button>
          );
        })}
        <Button type="button" variant="outline" size="sm" className="mt-1 w-full" onClick={add}>
          <Plus /> {w("add")}
        </Button>
      </nav>

      <div className="@container min-w-0 space-y-4">
        <section aria-label={process.name} className="space-y-4 rounded-lg border bg-card p-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-medium [overflow-wrap:anywhere]">{process.name}</h2>
              <p className="text-sm text-muted-foreground">{process.description}</p>
              <Marks process={process} />
            </div>
            <StatusChip status={process.status} />
            <ProcessEditor process={process} platform={t(`specifications.platforms.${spec.platform}`)} change={change} />
            <ConfirmDeleteButton title={w("remove")} description={t("specifications.identity.removeAttributeDescription", { name: process.name })} onConfirm={() => update((c) => ({ ...c, processes: c.processes.filter((p) => p.id !== process.id) }))} />
          </div>
          <dl className="grid gap-4 border-t pt-4 text-sm @min-[30rem]:grid-cols-2 @min-[56rem]:grid-cols-3">
            {FACTS.map((f) => (
              <div key={f}>
                <dt className="text-muted-foreground">{w(f)}</dt>
                <dd className="font-medium whitespace-pre-line [overflow-wrap:anywhere]">{process[f] || "–"}</dd>
              </div>
            ))}
          </dl>
          {process.status === "toConfirm" && (process.question || process.owner) && (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm whitespace-pre-line [overflow-wrap:anywhere]">
              {process.question}
              {process.owner && <span className="block text-xs text-muted-foreground">{t("specifications.editor.owner")}: {process.owner}</span>}
            </div>
          )}
        </section>

        <FlowWorkspace
          id={process.id}
          flow={process.flow}
          picked={picked}
          setPicked={setPicked}
          platform={t(`specifications.platforms.${spec.platform}`)}
          systems={matrix.systems.map((s) => s.name)}
          change={(fn: (f: SpecFlow) => SpecFlow) => change((p) => ({ ...p, flow: fn(p.flow) }))}
          undo={
            last &&
            (() => {
              setPast(past.toSpliced(past.lastIndexOf(last), 1));
              put(last);
            })
          }
          empty={
            !process.flow.steps.length && (
              <EmptyState icon={Workflow} title={w("flowEmpty")} description={usual ? w("flowEmptyHint") : undefined}>
                {usual && (
                  <Button type="button" onClick={() => change(() => usual)}>
                    {w("useSteps")}
                  </Button>
                )}
              </EmptyState>
            )
          }
        >
          <h3 className="text-base font-medium">{w("happens")}</h3>
        </FlowWorkspace>

        <section className="overflow-hidden rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <h3 className="text-base font-medium">{w("form")}</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => change((p) => ({ ...p, forms: [...p.forms, { id: crypto.randomUUID(), name: "", rows: [["", "", ""]] }] }))}>
              <Plus /> {w("addForm")}
            </Button>
          </div>
          {!process.forms.length && <p className="border-t px-4 py-3 text-sm text-muted-foreground">{w("noForm")}</p>}
          {process.forms.map((f) => (
            <FormTable key={f.id} form={f} change={(fn) => change((p) => ({ ...p, forms: p.forms.flatMap((x) => (x.id === f.id ? (fn(x) ?? []) : x)) }))} />
          ))}
        </section>
      </div>
    </div>
  );
}

function Marks({ process }: { process: SpecProcess }) {
  const { t } = useTranslation();
  if (process.enabled && !process.missing) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {!process.enabled && <Badge variant="secondary">{t("specifications.processes.off")}</Badge>}
      {process.missing && <Badge variant="secondary">{t("specifications.processes.missing")}</Badge>}
    </span>
  );
}

function ProcessEditor({ process, platform, change }: { process: SpecProcess; platform: string; change: Change }) {
  const { t } = useTranslation();
  const w = (key: string) => t(`specifications.processes.${key}`);
  const patch = (value: Partial<SpecProcess>) => change((p) => ({ ...p, ...value }));
  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={w("edit")} title={w("edit")} />}>
        <Pencil />
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{w("edit")}</DialogTitle>
          <DialogDescription>{process.name}</DialogDescription>
        </DialogHeader>
        <PointEditor value={process} onChange={patch} />
        <CommitField required label={w("name")} value={process.name} onCommit={(name) => patch({ name })} />
        <CommitField label={w("about")} value={process.description} onCommit={(description) => patch({ description })} />
        <div className="grid gap-3 sm:grid-cols-2">
          {FACTS.map((f) => (
            <CommitField key={f} multiline label={w(f)} value={process[f]} onCommit={(value) => patch({ [f]: value })} />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Switch id={`enabled-${process.id}`} checked={process.enabled} onCheckedChange={(enabled) => patch({ enabled })} />
          <Label htmlFor={`enabled-${process.id}`}>{t("specifications.schedules.enabled")}</Label>
        </div>
        <CommitField multiline label={t("specifications.identity.platform", { platform })} hint={t("specifications.identity.platformHint")} value={process.platform} onCommit={(value) => patch({ platform: value })} />
      </DialogContent>
    </Dialog>
  );
}

/** `change` rend `null` pour retirer le formulaire. */
function FormTable({ form, change }: { form: SpecForm; change: (fn: (f: SpecForm) => SpecForm | null) => void }) {
  const { t } = useTranslation();
  const w = (key: string, params?: Record<string, string>) => t(`specifications.processes.${key}`, params);
  const name = form.name || w("form");
  const columns = [w("field"), t("specifications.contracts.columns.type"), t("specifications.contracts.columns.required")];
  return (
    <div className="border-t">
      <div className="flex items-center gap-2 px-4 py-2">
        <h4 className="flex-1 text-sm font-medium [overflow-wrap:anywhere]">{name}</h4>
        <Dialog>
          <DialogTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={w("editForm", { name })} />}>
            <Pencil />
          </DialogTrigger>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>{w("editForm", { name })}</DialogTitle>
              <DialogDescription>{w("form")}</DialogDescription>
            </DialogHeader>
            <CommitField label={w("formName")} value={form.name} onCommit={(value) => change((f) => ({ ...f, name: value }))} />
            <RowsEditor columns={columns} rows={form.rows} onChange={(fn) => change((f) => ({ ...f, rows: fn(f.rows) }))} />
          </DialogContent>
        </Dialog>
        <ConfirmDeleteButton title={w("removeForm")} description={t("specifications.identity.removeAttributeDescription", { name })} onConfirm={() => change(() => null)} />
      </div>
      <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c}>{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {form.rows.map((r, i) => (
            <TableRow key={i} className="align-top [&>td]:whitespace-normal [&>td]:[overflow-wrap:anywhere]">
              {columns.map((c, j) => (
                <TableCell key={c}>{r[j] || "–"}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
