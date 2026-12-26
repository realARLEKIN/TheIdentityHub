import { useState } from "react";
import { useTranslation } from "react-i18next";
import { platformT } from "@/lib/specifications/platform";
import { standardStates } from "@/lib/specifications/lifecycle";
import { ArrowDown, ArrowRight, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { point, type SpecAttribute, type Specification, type SpecState } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommitField, PointEditor, StatusChip } from "./fields";

export function IdentityModelSection({ spec, update }: { spec: Specification; update: SpecificationUpdate }) {
  const { t, i18n } = useTranslation();
  const { types, attributes, states } = spec.content.identityModel;
  const [picked, setPicked] = useState("");
  const selected = attributes.find((a) => a.id === picked) ?? attributes[0];

  const change = (fn: (m: Specification["content"]["identityModel"]) => Specification["content"]["identityModel"]) => update((c) => ({ ...c, identityModel: fn(c.identityModel) }));
  const patch = (id: string, value: (a: SpecAttribute) => Partial<SpecAttribute>) => change((m) => ({ ...m, attributes: m.attributes.map((a) => (a.id === id ? { ...a, ...value(a) } : a)) }));

  function addAttribute() {
    const id = crypto.randomUUID();
    change((m) => ({ ...m, attributes: [...m.attributes, { id, name: t("specifications.identity.newAttribute"), values: {}, sources: {}, rule: "", example: "", platform: "", ...point("toConfirm") }] }));
    setPicked(id);
  }

  const patchState = (id: string, value: Partial<SpecState>) => change((m) => ({ ...m, states: m.states.map((s) => (s.id === id ? { ...s, ...value } : s)) }));
  const moveState = (i: number, by: 1 | -1) =>
    change((m) => {
      const list = [...m.states];
      [list[i], list[i + by]] = [list[i + by], list[i]];
      return { ...m, states: list };
    });
  const platform = t(`specifications.platforms.${spec.platform}`);
  /** Une règle existe pour ce type, son attribut manque, alors qu'un autre type a le sien. */
  const sourceMissing = (a: SpecAttribute, typeId: string) => Boolean(a.values[typeId] && !a.sources[typeId] && a.status === "toConfirm" && types.some((x) => a.sources[x.id]));

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("specifications.identity.attribute")}</TableHead>
                {types.map((type) => (
                  <TableHead key={type.id}>
                    <Popover>
                      <PopoverTrigger render={<Button type="button" variant="link" size="inline" />}>{type.name}</PopoverTrigger>
                      <PopoverContent align="start" className="w-72 space-y-3">
                        <CommitField required label={t("specifications.identity.typeName")} value={type.name} onCommit={(name) => change((m) => ({ ...m, types: m.types.map((x) => (x.id === type.id ? { ...x, name } : x)) }))} />
                        <ConfirmDeleteButton
                          title={t("specifications.identity.removeType")}
                          description={t("specifications.identity.removeTypeDescription", { name: type.name })}
                          onConfirm={() =>
                            change((m) => ({
                              ...m,
                              types: m.types.filter((x) => x.id !== type.id),
                              attributes: m.attributes.map((a) => ({ ...a, values: Object.fromEntries(Object.entries(a.values).filter(([id]) => id !== type.id)), sources: Object.fromEntries(Object.entries(a.sources).filter(([id]) => id !== type.id)) })),
                            }))
                          }
                        />
                      </PopoverContent>
                    </Popover>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {attributes.map((a) => (
                <TableRow key={a.id} className={cn("cursor-pointer align-top [&>td]:whitespace-normal", a.id === selected?.id && "bg-muted/60")} onClick={() => setPicked(a.id)}>
                  <TableCell>
                    <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" aria-pressed={a.id === selected?.id}>
                      {a.name}
                    </Button>
                    <div className="mt-1">
                      <StatusChip status={a.status} />
                    </div>
                  </TableCell>
                  {types.map((type) => (
                    <TableCell key={type.id} className="min-w-44 [overflow-wrap:anywhere]">
                      {a.values[type.id] || "–"}
                      {a.sources[type.id] && a.sources[type.id] !== a.values[type.id] && <span className="block text-xs whitespace-pre-line text-muted-foreground">{a.sources[type.id]}</span>}
                      {sourceMissing(a, type.id) && <span className="block text-xs text-warning">{t("specifications.identity.sourceMissing")}</span>}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!attributes.length && <p className="p-4 text-sm text-muted-foreground">{t("specifications.identity.empty")}</p>}
          <div className="flex flex-wrap gap-2 border-t p-3">
            <Button type="button" variant="outline" size="sm" onClick={addAttribute}>
              <Plus /> {t("specifications.identity.addAttribute")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => change((m) => ({ ...m, types: [...m.types, { id: crypto.randomUUID(), name: t("specifications.identity.newType") }] }))}>
              <Plus /> {t("specifications.identity.addType")}
            </Button>
          </div>
        </div>
        {selected && (
          // `key` : un autre attribut est un autre formulaire, le champ en cours est enregistré sur le bon.
          <section key={selected.id} aria-label={selected.name} className="space-y-4 rounded-lg border bg-card p-4 xl:sticky xl:top-0">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-medium [overflow-wrap:anywhere]">{selected.name}</h2>
              <ConfirmDeleteButton
                title={t("specifications.identity.removeAttribute")}
                description={t("specifications.identity.removeAttributeDescription", { name: selected.name })}
                onConfirm={() => change((m) => ({ ...m, attributes: m.attributes.filter((a) => a.id !== selected.id) }))}
                trigger={
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.identity.removeAttribute")}>
                    <Trash2 />
                  </Button>
                }
              />
            </div>
            <PointEditor value={selected} onChange={(p) => patch(selected.id, () => p)} />
            <CommitField required label={t("specifications.identity.name")} value={selected.name} onCommit={(name) => patch(selected.id, () => ({ name }))} />
            {types.map((type) => (
              <div key={type.id} className="space-y-3 border-t pt-3">
                <CommitField multiline label={type.name} value={selected.values[type.id] ?? ""} onCommit={(v) => patch(selected.id, (a) => ({ values: { ...a.values, [type.id]: v } }))} />
                <CommitField multiline label={t("specifications.identity.source", { type: type.name })} hint={t("specifications.identity.sourceHint")} placeholder={t("specifications.identity.sourcePlaceholder")} value={selected.sources[type.id] ?? ""} onCommit={(v) => patch(selected.id, (a) => ({ sources: { ...a.sources, [type.id]: v } }))} />
              </div>
            ))}
            <CommitField multiline label={t("specifications.identity.rule")} hint={t("specifications.identity.ruleHint")} value={selected.rule} onCommit={(rule) => patch(selected.id, () => ({ rule }))} />
            <CommitField multiline label={t("specifications.identity.example")} value={selected.example} onCommit={(example) => patch(selected.id, () => ({ example }))} />
            <CommitField
              multiline
              label={t("specifications.identity.platform", { platform })}
              hint={t("specifications.identity.platformHint")}
              value={selected.platform}
              onCommit={(platform) => patch(selected.id, () => ({ platform }))}
            />
          </section>
        )}
      </div>

      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-medium">{t("specifications.states.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("specifications.states.hint")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!states.length && (
              <Button type="button" variant="outline" size="sm" onClick={() => change((m) => ({ ...m, states: standardStates(platformT(i18n.getFixedT(spec.language), spec.platform)) }))}>
                {t("specifications.states.useStandard")}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => change((m) => ({ ...m, states: [...m.states, { id: crypto.randomUUID(), name: t("specifications.states.new"), from: "", access: "", platform: "", ...point("toConfirm") }] }))}>
              <Plus /> {t("specifications.states.add")}
            </Button>
          </div>
        </div>
        {!states.length && <p className="p-4 pt-0 text-sm text-muted-foreground">{t("specifications.states.empty")}</p>}
        {states.length > 0 && (
          <>
            <ol className="flex flex-wrap items-center gap-2 px-4 pb-4 text-sm">
              {states.map((s, i) => (
                <li key={s.id} className="flex items-center gap-2">
                  {i > 0 && <ArrowRight className="size-4 text-muted-foreground" aria-hidden />}
                  <span className="rounded-md border bg-muted/50 px-3 py-1.5 font-medium">{s.name}</span>
                </li>
              ))}
            </ol>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("specifications.states.state")}</TableHead>
                  <TableHead>{t("specifications.states.from")}</TableHead>
                  <TableHead>{t("specifications.states.access")}</TableHead>
                  <TableHead>{t("specifications.states.platform", { platform })}</TableHead>
                  <TableHead>{t("specifications.architecture.status")}</TableHead>
                  <TableHead className="sr-only">{t("specifications.architecture.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {states.map((s, i) => (
                  <TableRow key={s.id} className="align-top [&>td]:whitespace-pre-line">
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell>{s.from || "–"}</TableCell>
                    <TableCell>{s.access || "–"}</TableCell>
                    <TableCell>{s.platform || "–"}</TableCell>
                    <TableCell>
                      <StatusChip status={s.status} />
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap!">
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.states.earlier", { name: s.name })} title={t("specifications.states.earlier", { name: s.name })} disabled={i === 0} onClick={() => moveState(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.states.later", { name: s.name })} title={t("specifications.states.later", { name: s.name })} disabled={i === states.length - 1} onClick={() => moveState(i, 1)}>
                        <ArrowDown />
                      </Button>
                      <Popover>
                        <PopoverTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.states.edit", { name: s.name })} />}>
                          <Pencil />
                        </PopoverTrigger>
                        <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-3 overflow-y-auto">
                          <PointEditor value={s} onChange={(p) => patchState(s.id, p)} />
                          <CommitField required label={t("specifications.identity.name")} value={s.name} onCommit={(name) => patchState(s.id, { name })} />
                          <CommitField multiline label={t("specifications.states.from")} value={s.from} onCommit={(from) => patchState(s.id, { from })} />
                          <CommitField multiline label={t("specifications.states.access")} value={s.access} onCommit={(access) => patchState(s.id, { access })} />
                          <CommitField label={t("specifications.states.platform", { platform })} hint={t("specifications.identity.platformHint")} value={s.platform} onCommit={(value) => patchState(s.id, { platform: value })} />
                          <ConfirmDeleteButton title={t("specifications.states.remove")} description={t("specifications.identity.removeAttributeDescription", { name: s.name })} onConfirm={() => change((m) => ({ ...m, states: m.states.filter((x) => x.id !== s.id) }))} />
                        </PopoverContent>
                      </Popover>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </section>
    </div>
  );
}
