import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell, ChevronDown, ChevronRight, Pencil, Plus } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { platformT } from "@/lib/specifications/platform";
import { describeStandard, localeName, messageName, newNotification, removeNotification, standardNotifications } from "@/lib/specifications/notifications";
import { point, type Specification, type SpecificationContent, type SpecMessage, type SpecNotification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CommitField, PointEditor, StatusChip } from "./fields";

type Notifications = SpecificationContent["notifications"];

/** Qui est prévenu, quand et par quel texte. Ce qui garde le texte de la plateforme n'est que compté. */
export function NotificationsSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.notifications.${key}`, params);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
  const { notifications } = spec.content;
  const { sender, items, standard } = notifications;
  const [picked, setPicked] = useState("");
  const [shown, setShown] = useState(false);
  const selected = items.find((x) => x.id === picked) ?? items[0];
  const change = (fn: (n: Notifications) => Notifications) => update((c) => ({ ...c, notifications: fn(c.notifications) }));
  const patch = (id: string, fn: (x: SpecNotification) => Partial<SpecNotification>) => change((n) => ({ ...n, items: n.items.map((x) => (x.id === id ? { ...x, ...fn(x) } : x)) }));
  const add = () => {
    const id = crypto.randomUUID();
    change((n) => ({ ...n, items: [...n.items, newNotification(id, documentT("specifications.notifications.new"))] }));
    setPicked(id);
  };

  if (!items.length && !standard.length) {
    return (
      <EmptyState icon={Bell} title={w("empty")} description={w("emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardNotifications(documentT))}>
            {w("useStandard")}
          </Button>
          <Button type="button" variant="outline" onClick={add}>
            <Plus /> {w("add")}
          </Button>
        </div>
      </EmptyState>
    );
  }
  const locales = [...new Set(items.flatMap((x) => x.messages.map((m) => m.locale)).filter(Boolean))];
  const editSender = (p: Partial<NonNullable<Notifications["sender"]>>) => change((n) => ({ ...n, sender: { ...(n.sender ?? { address: "", ...point("toConfirm") }), ...p } }));
  return (
    <div className="space-y-4">
      <dl className="grid gap-4 rounded-lg border bg-card p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{w("sender")}</dt>
          <dd className="flex flex-wrap items-center gap-2 font-medium [overflow-wrap:anywhere]">
            {sender?.address || "–"}
            {sender && <StatusChip status={sender.status} />}
            <Popover>
              <PopoverTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={w("editSender")} />}>
                <Pencil />
              </PopoverTrigger>
              <PopoverContent className="w-80 space-y-3">
                <PointEditor value={sender ?? point("toConfirm")} onChange={editSender} />
                <CommitField label={w("sender")} placeholder="identity@example.com" value={sender?.address ?? ""} onCommit={(address) => editSender({ address })} />
              </PopoverContent>
            </Popover>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{w("languages")}</dt>
          <dd className="font-medium">{locales.map((l) => localeName(l, i18n.language)).join(", ") || "–"}</dd>
        </div>
      </dl>

      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="text-base font-medium">{w("count", { count: items.length })}</h2>
          <Button type="button" variant="outline" size="sm" onClick={add}>
            <Plus /> {w("add")}
          </Button>
        </div>
        {items.length > 0 && (
          <div className="max-h-[28rem] overflow-y-auto">
            <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
              <TableHeader>
                <TableRow>
                  {["name", "when", "to", "channels", "sentBy"].map((c) => (
                    <TableHead key={c}>{w(c)}</TableHead>
                  ))}
                  <TableHead>{t("specifications.architecture.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((x) => (
                  <TableRow key={x.id} className={cn("align-top [&>td]:whitespace-normal [&>td]:[overflow-wrap:anywhere]", x.id === selected?.id && "bg-muted")}>
                    <TableCell>
                      <Button type="button" variant="link" size="inline" aria-current={x.id === selected?.id ? "true" : undefined} className="text-left whitespace-normal" onClick={() => setPicked(x.id)}>
                        {x.name}
                      </Button>
                      {!x.enabled && <span className="block text-xs text-muted-foreground">{w("off")}</span>}
                    </TableCell>
                    <TableCell>{x.when || "–"}</TableCell>
                    <TableCell>
                      {x.to || "–"}
                      {x.cc && <span className="block text-xs text-muted-foreground">{w("copy", { names: x.cc })}</span>}
                    </TableCell>
                    <TableCell>{x.channels || "–"}</TableCell>
                    <TableCell>{x.sentBy || "–"}</TableCell>
                    <TableCell>
                      <StatusChip status={x.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {standard.length > 0 && (
          <div className="border-t p-4 text-sm">
            <Button type="button" variant="ghost" size="sm" aria-expanded={shown} onClick={() => setShown(!shown)}>
              {shown ? <ChevronDown /> : <ChevronRight />} {w("others", { count: standard.length })}
            </Button>
            <p className="mt-1 px-2.5 text-xs text-muted-foreground">{w("othersHint")}</p>
            {shown && (
              <ul className="mt-3 grid max-h-80 gap-x-6 gap-y-1 overflow-y-auto px-2.5 sm:grid-cols-2">
                {standard.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{s.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={w("describeOne", { name: s.name })}
                      onClick={() => {
                        const next = describeStandard(notifications, s.key, documentT);
                        change((n) => describeStandard(n, s.key, documentT));
                        setPicked(next.items.at(-1)!.id);
                      }}
                    >
                      {w("describe")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* `key` : une autre notification est un autre formulaire. */}
      {selected && <Detail key={selected.id} item={selected} platform={t(`specifications.platforms.${spec.platform}`)} onChange={(fn) => patch(selected.id, fn)} onRemove={() => change((n) => removeNotification(n, selected.id))} />}
    </div>
  );
}

function Detail({ item, platform, onChange, onRemove }: { item: SpecNotification; platform: string; onChange: (fn: (x: SpecNotification) => Partial<SpecNotification>) => void; onRemove: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.notifications.${key}`, params);
  const [messageId, setMessageId] = useState("");
  const message = item.messages.find((m) => m.id === messageId) ?? item.messages.find((m) => m.locale.split(/[-_]/)[0] === i18n.language.slice(0, 2)) ?? item.messages[0];
  const setMessage = (id: string, value: Partial<SpecMessage>) => onChange((x) => ({ messages: x.messages.map((m) => (m.id === id ? { ...m, ...value } : m)) }));
  const missing = (["en", "fr"] as const).filter((l) => !item.messages.some((m) => m.medium === "EMAIL" && m.locale.split(/[-_]/)[0] === l));
  return (
    <section aria-label={item.name} className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium [overflow-wrap:anywhere]">{item.name}</h2>
        <ConfirmDeleteButton title={w("remove")} description={t("specifications.identity.removeAttributeDescription", { name: item.name })} onConfirm={onRemove} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <PointEditor value={item} onChange={(p) => onChange(() => p)} />
          <CommitField required label={w("name")} value={item.name} onCommit={(name) => onChange(() => ({ name }))} />
          {(["when", "to", "cc", "channels", "from", "sentBy"] as const).map((f) => (
            <CommitField key={f} multiline={f === "when"} label={w(f)} hint={f === "from" ? w("fromHint") : undefined} value={item[f]} onCommit={(value) => onChange(() => ({ [f]: value }))} />
          ))}
          <div className="flex items-center gap-2">
            <Switch id={`enabled-${item.id}`} checked={item.enabled} onCheckedChange={(enabled) => onChange(() => ({ enabled }))} />
            <Label htmlFor={`enabled-${item.id}`}>{t("specifications.schedules.enabled")}</Label>
          </div>
          <CommitField multiline label={t("specifications.identity.platform", { platform })} hint={t("specifications.identity.platformHint")} value={item.platform} onCommit={(value) => onChange(() => ({ platform: value }))} />
        </div>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex-1 text-sm font-medium">{w("message")}</h3>
            {item.messages.length > 1 && (
              <ToggleGroup size="sm" className="flex-wrap" aria-label={w("message")} value={message!.id} onValueChange={setMessageId}>
                {item.messages.map((m) => (
                  <ToggleGroupItem key={m.id} value={m.id}>
                    {messageName(m, t, i18n.language)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            {!item.messages.some((m) => !m.locale) &&
              missing.map((locale) => (
                <Button
                  key={locale}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const id = crypto.randomUUID();
                    onChange((x) => ({ messages: [...x.messages, { id, medium: "EMAIL", locale, subject: "", body: "", platform: "" }] }));
                    setMessageId(id);
                  }}
                >
                  <Plus /> {w("addText", { language: localeName(locale, i18n.language) })}
                </Button>
              ))}
          </div>
          {message ? <Message key={message.id} message={message} platform={platform} onChange={(v) => setMessage(message.id, v)} onRemove={() => onChange((x) => ({ messages: x.messages.filter((m) => m.id !== message.id) }))} /> : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{w("noText")}</p>}
        </div>
      </div>
    </section>
  );
}

function Message({ message: m, platform, onChange, onRemove }: { message: SpecMessage; platform: string; onChange: (value: Partial<SpecMessage>) => void; onRemove: () => void }) {
  const { t, i18n } = useTranslation();
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.notifications.${key}`, params);
  const [mode, setMode] = useState<"preview" | "edit" | "exact">(m.subject || m.body ? "preview" : "edit");
  return (
    <div className="space-y-3">
      <ToggleGroup size="sm" aria-label={w("view")} value={mode} onValueChange={setMode}>
        {(["preview", "edit", "exact"] as const).map((x) => (
          <ToggleGroupItem key={x} value={x}>
            {w(`modes.${x}`, { platform })}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {mode === "edit" ? (
        <div className="space-y-3">
          <CommitField label={w("subject")} value={m.subject} onCommit={(subject) => onChange({ subject })} />
          <CommitField multiline label={w("text")} hint={w("wordsHint")} value={m.body} onCommit={(body) => onChange({ body })} />
          <ConfirmDeleteButton title={w("removeText")} description={t("specifications.identity.removeAttributeDescription", { name: messageName(m, t, i18n.language) })} onConfirm={onRemove} />
        </div>
      ) : mode === "exact" ? (
        <>
          <pre className="rounded-md border bg-muted/40 p-4 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.platform || "–"}</pre>
          <p className="text-xs text-muted-foreground">{w("exactHint")}</p>
        </>
      ) : (
        <>
          <div className="space-y-3 rounded-md border p-4 text-sm [overflow-wrap:anywhere]">
            <p className="border-b pb-3 font-medium">
              <Words text={m.subject || "–"} />
            </p>
            <p className="leading-relaxed whitespace-pre-wrap">
              <Words text={m.body || "–"} />
            </p>
          </div>
          <p className="text-xs text-muted-foreground">{w("previewHint")}</p>
        </>
      )}
    </div>
  );
}

/** Ce qui est rempli à chaque envoi ressort du texte. */
const Words = ({ text }: { text: string }) =>
  text.split(/(\[[^\]\n]+\])/).map((part, i) => (i % 2 ? <span key={i} className="rounded bg-primary/10 px-1 text-primary">{part.slice(1, -1)}</span> : part));
