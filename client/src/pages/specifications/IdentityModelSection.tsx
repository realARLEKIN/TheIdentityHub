import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { point, type SpecAttribute, type Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommitField, PointEditor, StatusChip } from "./fields";

export function IdentityModelSection({ spec, update }: { spec: Specification; update: SpecificationUpdate }) {
  const { t } = useTranslation();
  const { types, attributes } = spec.content.identityModel;
  const [picked, setPicked] = useState("");
  const selected = attributes.find((a) => a.id === picked) ?? attributes[0];

  const change = (fn: (m: Specification["content"]["identityModel"]) => Specification["content"]["identityModel"]) => update((c) => ({ ...c, identityModel: fn(c.identityModel) }));
  const patch = (id: string, value: (a: SpecAttribute) => Partial<SpecAttribute>) => change((m) => ({ ...m, attributes: m.attributes.map((a) => (a.id === id ? { ...a, ...value(a) } : a)) }));

  function addAttribute() {
    const id = crypto.randomUUID();
    change((m) => ({ ...m, attributes: [...m.attributes, { id, name: t("specifications.identity.newAttribute"), values: {}, rule: "", example: "", platform: "", ...point("toConfirm") }] }));
    setPicked(id);
  }

  return (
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
                            types: m.types.filter((x) => x.id !== type.id),
                            attributes: m.attributes.map((a) => ({ ...a, values: Object.fromEntries(Object.entries(a.values).filter(([id]) => id !== type.id)) })),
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
            <CommitField key={type.id} multiline label={type.name} value={selected.values[type.id] ?? ""} onCommit={(v) => patch(selected.id, (a) => ({ values: { ...a.values, [type.id]: v } }))} />
          ))}
          <CommitField multiline label={t("specifications.identity.rule")} hint={t("specifications.identity.ruleHint")} value={selected.rule} onCommit={(rule) => patch(selected.id, () => ({ rule }))} />
          <CommitField multiline label={t("specifications.identity.example")} value={selected.example} onCommit={(example) => patch(selected.id, () => ({ example }))} />
          <CommitField
            multiline
            label={t("specifications.identity.platform", { platform: t(`specifications.platforms.${spec.platform}`) })}
            hint={t("specifications.identity.platformHint")}
            value={selected.platform}
            onCommit={(platform) => patch(selected.id, () => ({ platform }))}
          />
        </section>
      )}
    </div>
  );
}
