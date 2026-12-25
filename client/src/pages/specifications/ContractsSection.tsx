import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronRight, Pencil, Plug, Plus, Trash2 } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { newContract, openParts, PART_COLUMNS, partRows, REQUEST_FIELDS, standardContracts } from "@/lib/specifications/contracts";
import { CONTRACT_PARTS, type ContractPart, type ContractPartKey, type SpecContract, type Specification, type SpecRequest } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CommitField, PointEditor, StatusChip } from "./fields";

/** Un contrat par système connecté, toujours en huit parties ; chacune a son état et sa question. */
export function ContractsSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const documentT = i18n.getFixedT(spec.language);
  const { contracts } = spec.content;
  const [picked, setPicked] = useState("");
  const selected = contracts.find((c) => c.id === picked) ?? contracts[0];
  const change = (fn: (list: SpecContract[]) => SpecContract[]) => update((c) => ({ ...c, contracts: fn(c.contracts) }));
  const patch = (id: string, value: (c: SpecContract) => Partial<SpecContract>) => change((list) => list.map((c) => (c.id === id ? { ...c, ...value(c) } : c)));
  const add = () => {
    const id = crypto.randomUUID();
    change((list) => [...list, newContract(id, documentT("specifications.contracts.new"), documentT)]);
    setPicked(id);
  };

  if (!selected) {
    return (
      <EmptyState icon={Plug} title={t("specifications.contracts.empty")} description={t("specifications.contracts.emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardContracts(documentT))}>
            {t("specifications.contracts.useStandard")}
          </Button>
          <Button type="button" variant="outline" onClick={add}>
            <Plus /> {t("specifications.contracts.add")}
          </Button>
        </div>
      </EmptyState>
    );
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="overflow-hidden rounded-lg border bg-card lg:sticky lg:top-0">
        <ul aria-label={t("specifications.contracts.systems")} className="max-h-64 overflow-y-auto p-1 lg:max-h-[70vh]">
          {contracts.map((c) => {
            const open = openParts(c).length;
            return (
              <li key={c.id}>
                <button type="button" aria-current={c.id === selected.id ? "true" : undefined} onClick={() => setPicked(c.id)} className={cn("w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", c.id === selected.id && "bg-muted font-medium")}>
                  <span className="block [overflow-wrap:anywhere]">{c.name}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{c.type || "–"}</span>
                  <span className={cn("block text-xs font-normal", open ? "text-warning" : "text-muted-foreground")}>{open ? t("specifications.openPoints", { count: open }) : t("specifications.noOpenPoint")}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t p-2">
          <Button type="button" variant="outline" size="sm" className="w-full" onClick={add}>
            <Plus /> {t("specifications.contracts.add")}
          </Button>
        </div>
      </div>
      {/* `key` : un autre système est un autre formulaire. */}
      <div key={selected.id} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium [overflow-wrap:anywhere]">{selected.name}</h2>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" render={<Link to={`/specifications/${spec.id}?section=document`} />}>
              {t("specifications.contracts.seeDocument")} <ArrowRight />
            </Button>
            <ConfirmDeleteButton size="icon-sm" title={t("specifications.contracts.remove")} description={t("specifications.identity.removeAttributeDescription", { name: selected.name })} onConfirm={() => change((list) => list.filter((c) => c.id !== selected.id))} />
          </div>
        </div>
        {CONTRACT_PARTS.map((k) => (
          <PartCard key={k} contract={selected} part={k} platform={t(`specifications.platforms.${spec.platform}`)} documentT={documentT} onChange={(value) => patch(selected.id, value)} />
        ))}
      </div>
    </div>
  );
}

type Change = (value: (c: SpecContract) => Partial<SpecContract>) => void;

function PartCard({ contract, part: key, platform, documentT, onChange }: { contract: SpecContract; part: ContractPartKey; platform: string; documentT: ReturnType<ReturnType<typeof useTranslation>["i18n"]["getFixedT"]>; onChange: Change }) {
  const { t } = useTranslation();
  const part = contract.parts[key];
  const rows = partRows(contract, key, documentT);
  const requests = key === "settings" ? contract.requests : [];
  const title = t(`specifications.contracts.parts.${key}`);
  return (
    <section aria-label={title} className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-3 p-4">
        <h3 className="flex-1 text-base font-medium">{title}</h3>
        <StatusChip status={part.status} />
        <PartEditor contract={contract} part={key} title={title} platform={platform} onChange={onChange} />
      </div>
      {part.status === "toConfirm" && (part.question || part.owner) && (
        <div className="mx-4 mb-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm whitespace-pre-line [overflow-wrap:anywhere]">
          {part.question}
          {part.owner && <span className="block text-xs text-muted-foreground">{t("specifications.editor.owner")}: {part.owner}</span>}
        </div>
      )}
      {rows.length > 0 && (
        <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
          <TableHeader>
            <TableRow>
              {PART_COLUMNS[key].map((c) => (
                <TableHead key={c.key} style={{ width: `${c.width}%` }}>{t(`specifications.contracts.columns.${c.key}`)}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i} className="align-top">
                {PART_COLUMNS[key].map((c, j) => (
                  <TableCell key={c.key} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r[j]}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {requests.length > 0 && (
        <div className="border-t p-4">
          <h4 className="mb-2 text-sm font-medium">{t("specifications.contracts.requests")}</h4>
          <ul className="divide-y rounded-md border">
            {requests.map((r) => (
              <RequestRow key={r.id} request={r} />
            ))}
          </ul>
        </div>
      )}
      {part.note ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">{part.note}</p> : !rows.length && !requests.length && <p className="border-t px-4 py-3 text-sm text-muted-foreground">{t("specifications.document.undefined")}</p>}
    </section>
  );
}

function RequestRow({ request: r }: { request: SpecRequest }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        {open ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
        <span className="w-1/3 shrink-0 font-medium [overflow-wrap:anywhere]">{r.name}</span>
        <code className="min-w-0 [overflow-wrap:anywhere]">
          {r.method} {r.url}
        </code>
      </button>
      {open && (
        <dl className="grid gap-x-4 gap-y-2 px-3 pt-1 pb-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:pl-10">
          {REQUEST_FIELDS.filter((f) => r[f]).map((f) => (
            <div key={f} className="contents">
              <dt className="text-muted-foreground">{t(`specifications.contracts.fields.${f}`)}</dt>
              <dd className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", f !== "paging" && f !== "success" && "font-mono text-xs leading-5")}>{r[f]}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

function PartEditor({ contract, part: key, title, platform, onChange }: { contract: SpecContract; part: ContractPartKey; title: string; platform: string; onChange: Change }) {
  const { t } = useTranslation();
  const part = contract.parts[key];
  const w = (k: string, params?: Record<string, string | number>) => t(`specifications.contracts.${k}`, params);
  const setPart = (value: (p: ContractPart) => Partial<ContractPart>) => onChange((c) => ({ parts: { ...c.parts, [key]: { ...c.parts[key], ...value(c.parts[key]) } } }));
  const setRequest = (id: string, value: Partial<SpecRequest>) => onChange((c) => ({ requests: c.requests.map((r) => (r.id === id ? { ...r, ...value } : r)) }));
  const columns = PART_COLUMNS[key];
  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={w("edit", { part: title })} />}>
        <Pencil />
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{contract.name}</DialogDescription>
        </DialogHeader>
        <PointEditor value={part} onChange={(p) => setPart(() => p)} />
        {key === "base" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <CommitField required label={w("systemName")} value={contract.name} onCommit={(name) => onChange(() => ({ name }))} />
            <CommitField label={w("items.type")} value={contract.type} onCommit={(type) => onChange(() => ({ type }))} />
            <div className="space-y-1.5 sm:col-span-2">
              <Label>{w("items.direction")}</Label>
              <ToggleGroup size="sm" aria-label={w("items.direction")} value={contract.direction} onValueChange={(direction) => onChange(() => ({ direction }))}>
                {(["read", "readWrite"] as const).map((d) => (
                  <ToggleGroupItem key={d} value={d}>
                    {w(`directions.${d}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
        )}
        <div className="space-y-2">
          <div className="flex gap-2 pr-9 text-sm font-medium" aria-hidden>
            {columns.map((c) => (
              <span key={c.key} className="flex-1">{w(`columns.${c.key}`)}</span>
            ))}
          </div>
          {part.rows.map((row, i) => (
            <div key={i} className="flex items-start gap-2">
              {columns.map((c, j) => (
                <div key={c.key} className="min-w-0 flex-1">
                  <CommitField hideLabel multiline label={w("cell", { column: w(`columns.${c.key}`), row: i + 1 })} value={row[j] ?? ""} onCommit={(value) => setPart((p) => ({ rows: p.rows.map((r, n) => (n === i ? columns.map((_, m) => (m === j ? value : (r[m] ?? ""))) : r)) }))} />
                </div>
              ))}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={w("removeRow", { row: i + 1 })} onClick={() => setPart((p) => ({ rows: p.rows.filter((_, n) => n !== i) }))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setPart((p) => ({ rows: [...p.rows, columns.map(() => "")] }))}>
            <Plus /> {w("addRow")}
          </Button>
        </div>
        {key === "settings" && (
          <div className="space-y-3 border-t pt-4">
            <h4 className="text-sm font-medium">{w("requests")}</h4>
            <p className="text-xs text-muted-foreground">{w("requestsHint")}</p>
            {contract.requests.map((r) => (
              <div key={r.id} className="space-y-3 rounded-md border p-3">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <CommitField required label={w("columns.operation")} value={r.name} onCommit={(name) => setRequest(r.id, { name })} />
                  </div>
                  <ConfirmDeleteButton title={w("removeRequest")} description={t("specifications.identity.removeAttributeDescription", { name: r.name })} onConfirm={() => onChange((c) => ({ requests: c.requests.filter((x) => x.id !== r.id) }))} />
                </div>
                <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
                  <CommitField label={w("fields.method")} value={r.method} onCommit={(method) => setRequest(r.id, { method: method.slice(0, 20) })} />
                  <CommitField label={w("fields.url")} value={r.url} onCommit={(url) => setRequest(r.id, { url })} />
                </div>
                {REQUEST_FIELDS.map((f) => (
                  <CommitField key={f} multiline={f === "headers" || f === "body" || f === "response"} label={w(`fields.${f}`)} value={r[f]} onCommit={(value) => setRequest(r.id, { [f]: value })} />
                ))}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => onChange((c) => ({ requests: [...c.requests, { id: crypto.randomUUID(), name: w("newRequest"), method: "GET", url: "", headers: "", body: "", response: "", root: "", paging: "", success: "" }] }))}>
              <Plus /> {w("addRequest")}
            </Button>
          </div>
        )}
        <CommitField multiline label={w("note")} hint={w("noteHint")} value={part.note} onCommit={(note) => setPart(() => ({ note }))} />
        <CommitField multiline label={t("specifications.identity.platform", { platform })} hint={t("specifications.identity.platformHint")} value={part.platform} onCommit={(value) => setPart(() => ({ platform: value }))} />
      </DialogContent>
    </Dialog>
  );
}
