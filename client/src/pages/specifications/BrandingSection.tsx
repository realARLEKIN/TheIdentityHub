import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Palette, Plus, Upload } from "lucide-react";
import type { SpecificationUpdate } from "@/hooks/useSpecifications";
import { readFileAsInput } from "@/lib/fileInput";
import { platformT } from "@/lib/specifications/platform";
import { elementOf, hexOf, isDefaultBrand, isHardToRead, logoProblem, LOOKS, newBrand, previewColours, standardBranding, WORDS } from "@/lib/specifications/branding";
import type { BrandElement, SpecBrand, SpecBrandElement, Specification } from "@/lib/specifications/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CommitField, PointEditor, StatusChip } from "./fields";

type Mode = "light" | "dark";
const MODES: Mode[] = ["light", "dark"];

/** Le nom, le logo et les couleurs du client dans la plateforme, marque par marque. */
export function BrandingSection({ spec, update, onRead }: { spec: Specification; update: SpecificationUpdate; onRead: () => void }) {
  const { t: base, i18n } = useTranslation();
  const t = platformT(base, spec.platform);
  const w = (key: string, params?: Record<string, string | number>) => t(`specifications.branding.${key}`, params);
  const documentT = platformT(i18n.getFixedT(spec.language), spec.platform);
  const { branding } = spec.content;
  const [brandId, setBrandId] = useState("");
  const [mode, setMode] = useState<Mode>("light");
  // "brand" : la ligne de la marque elle-même, sinon un de ses éléments.
  const [picked, setPicked] = useState<BrandElement | "brand">();
  const change = (fn: (b: SpecBrand[]) => SpecBrand[]) => update((c) => ({ ...c, branding: fn(c.branding) }));

  if (!branding.length) {
    return (
      <EmptyState icon={Palette} title={w("empty")} description={w("emptyHint")}>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={onRead}>
            {t("specifications.lifecycle.read")}
          </Button>
          <Button type="button" variant="outline" onClick={() => change(() => standardBranding(documentT))}>
            {t("specifications.access.useStandard")}
          </Button>
        </div>
      </EmptyState>
    );
  }
  const several = branding.length > 1;
  const brand = branding.find((b) => b.id === brandId) ?? branding[0];
  const patchBrand = (fn: (b: SpecBrand) => Partial<SpecBrand>) => change((all) => all.map((b) => (b.id === brand.id ? { ...b, ...fn(b) } : b)));
  const patch = (key: BrandElement, value: Partial<SpecBrandElement>) => patchBrand((b) => ({ elements: b.elements.map((e) => (e.key === key ? { ...e, ...value } : e)) }));
  const element = (picked !== "brand" && picked && elementOf(brand, picked)) || (picked === "brand" && several ? undefined : (brand.elements.find((e) => e.status === "toConfirm") ?? brand.elements[0]));
  const add = () => {
    const id = crypto.randomUUID();
    change((all) => [...all, newBrand(id, documentT("specifications.branding.new"), documentT)]);
    setBrandId(id);
    setPicked("brand");
  };
  const card = "overflow-hidden rounded-lg border bg-card";
  const heading = (id: string, title: string, hint: string, side?: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h2 id={id} className="text-base font-medium">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {side}
    </div>
  );
  const table = (keys: BrandElement[], columns: Mode[]) => (
    <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
      <TableHeader>
        <TableRow>
          <TableHead>{w("element")}</TableHead>
          {columns.map((m) => (
            <TableHead key={m}>{w(columns.length > 1 ? `modes.${m}` : "value")}</TableHead>
          ))}
          <TableHead>{t("specifications.architecture.status")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {keys.map((key) => {
          const e = elementOf(brand, key);
          if (!e) return null;
          return (
            <TableRow key={key} className={cn("cursor-pointer align-top [&>td]:whitespace-pre-line [&>td]:[overflow-wrap:anywhere]", e === element && "bg-muted/60")} onClick={() => setPicked(key)}>
              <TableCell>
                <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" aria-pressed={e === element}>
                  {w(`elements.${key}`)}
                </Button>
                <span className="block text-xs text-muted-foreground">{w(`where.${key}`)}</span>
              </TableCell>
              {columns.map((m) => (
                <TableCell key={m}>
                  <span className={cn("flex items-center gap-2", hexOf(e[m]) && "whitespace-nowrap")}>
                    {hexOf(e[m]) && <Swatch color={hexOf(e[m])} className="size-5" />}
                    {e[m] || (columns.length > 1 ? w("notSet") : "–")}
                  </span>
                  {isHardToRead(key, e[m]) && <span className="block text-xs text-warning">{w("hardToRead")}</span>}
                </TableCell>
              ))}
              <TableCell>
                <StatusChip status={e.status} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {several && (
          <ToggleGroup className="max-w-full flex-wrap" aria-label={w("brand")} value={brand.id} onValueChange={(id) => { setBrandId(id); setPicked(undefined); }}>
            {branding.map((b) => (
              <ToggleGroupItem key={b.id} value={b.id}>
                {b.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {several && <span className="text-sm text-muted-foreground">{brand.who}</span>}
        <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={add}>
          <Plus /> {w("add")}
        </Button>
      </div>
      <div className="grid items-start gap-4 @min-[60rem]:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <section aria-labelledby="branding-preview" className={card}>
            {heading("branding-preview", w("preview.title"), w("preview.hint"), (
              <ToggleGroup size="sm" aria-label={w("mode")} value={mode} onValueChange={setMode}>
                {MODES.map((m) => (
                  <ToggleGroupItem key={m} value={m}>
                    {w(`modes.${m}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ))}
            <Preview brand={brand} mode={mode} />
          </section>
          <section aria-labelledby="branding-looks" className={card}>
            {heading("branding-looks", w("looks.title"), w("looks.hint", { platform: t(`specifications.platforms.${spec.platform}`) }))}
            {table(LOOKS, MODES)}
          </section>
          <section aria-labelledby="branding-words" className={card}>
            {heading("branding-words", w("words.title"), w("words.hint"))}
            {table(WORDS, ["light"])}
          </section>
          {several && (
            <section aria-labelledby="branding-brands" className={card}>
              {heading("branding-brands", w("brands.title"), w("brands.hint"))}
              <Table className="[&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
                <TableHeader>
                  <TableRow>
                    <TableHead>{w("brand")}</TableHead>
                    <TableHead>{w("who")}</TableHead>
                    <TableHead>{w("address")}</TableHead>
                    <TableHead>{t("specifications.architecture.status")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {branding.map((b) => {
                    const on = picked === "brand" && b === brand;
                    return (
                      <TableRow key={b.id} className={cn("cursor-pointer align-top [&>td]:whitespace-pre-line [&>td]:[overflow-wrap:anywhere]", on && "bg-muted/60")} onClick={() => { setBrandId(b.id); setPicked("brand"); }}>
                        <TableCell>
                          <Button type="button" variant="link" size="inline" className="text-left whitespace-normal" aria-pressed={on}>
                            {b.name}
                          </Button>
                        </TableCell>
                        <TableCell>{b.who || "–"}</TableCell>
                        <TableCell>{b.address || "–"}</TableCell>
                        <TableCell>
                          <StatusChip status={b.status} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </section>
          )}
        </div>
        <section key={brand.id + (element?.key ?? "brand")} aria-label={element ? w(`elements.${element.key}`) : brand.name} className="space-y-4 rounded-lg border bg-card p-4 @min-[60rem]:sticky @min-[60rem]:top-0">
          {element ? (
            <>
              <h2 className="text-base font-medium">{w(`elements.${element.key}`)}</h2>
              <PointEditor value={element} onChange={(p) => patch(element.key, p)} />
              {element.key === "logo" ? (
                <>
                  {MODES.map((m) => (
                    <LogoField key={m} label={w(`modes.${m}`)} file={element[m]} image={brand.logos[m]} onChange={(file, image) => patchBrand((b) => ({ logos: { ...b.logos, [m]: image }, elements: b.elements.map((e) => (e.key === "logo" ? { ...e, [m]: file } : e)) }))} />
                  ))}
                  <p className="text-xs text-muted-foreground">{w("logoRules")}</p>
                </>
              ) : LOOKS.includes(element.key) ? (
                MODES.map((m) => (
                  <div key={m} className="flex items-end gap-2">
                    <Swatch color={hexOf(element[m])} className="size-9" />
                    <div className="flex-1">
                      <CommitField label={w(`modes.${m}`)} placeholder="#0074D9" value={element[m]} onCommit={(value) => patch(element.key, { [m]: hexOf(value) || value })} />
                    </div>
                  </div>
                ))
              ) : (
                <CommitField multiline label={w("value")} value={element.light} onCommit={(light) => patch(element.key, { light })} />
              )}
              <CommitField multiline label={t("specifications.identity.platform", { platform: t(`specifications.platforms.${spec.platform}`) })} hint={t("specifications.identity.platformHint")} value={element.platform} onCommit={(platform) => patch(element.key, { platform })} />
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-medium [overflow-wrap:anywhere]">{brand.name}</h2>
                {!isDefaultBrand(brand) && <ConfirmDeleteButton title={w("remove")} description={t("specifications.identity.removeAttributeDescription", { name: brand.name })} onConfirm={() => { change((all) => all.filter((b) => b.id !== brand.id)); setBrandId(""); setPicked(undefined); }} />}
              </div>
              <PointEditor value={brand} onChange={(p) => patchBrand(() => p)} />
              <CommitField required label={w("brand")} value={brand.name} onCommit={(name) => patchBrand(() => ({ name }))} />
              <CommitField multiline label={w("who")} value={brand.who} onCommit={(who) => patchBrand(() => ({ who }))} />
              <CommitField label={w("address")} value={brand.address} onCommit={(address) => patchBrand(() => ({ address }))} />
              <CommitField multiline label={t("specifications.identity.platform", { platform: t(`specifications.platforms.${spec.platform}`) })} hint={t("specifications.identity.platformHint")} value={brand.platform} onCommit={(platform) => patchBrand(() => ({ platform }))} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("shrink-0 rounded-md border border-foreground/25", !color && "border-dashed", className)} style={{ backgroundColor: color || undefined }} />;
}

/** Un fichier de logo, gardé avec la spécification. */
function LogoField({ label, file, image, onChange }: { label: string; file: string; image: string; onChange: (file: string, image: string) => void }) {
  const { t } = useTranslation();
  const w = (key: string, params?: Record<string, string>) => t(`specifications.branding.${key}`, params);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!f) return;
    const { base64 } = await readFileAsInput(f).catch(() => ({ base64: "" }));
    const picture = `data:image/png;base64,${base64}`;
    const problem = logoProblem(picture, f.size);
    if (problem) return void toast.error(w(`logoProblem.${problem}`));
    onChange(f.name, picture);
  };
  return (
    <div className="space-y-1.5">
      <p id={id} className="text-sm font-medium">{label}</p>
      {/* Gris moyen : un logo blanc ou sombre se voit dans les deux thèmes. */}
      {image && <img src={image} alt={file} className="h-14 max-w-full rounded-md border bg-neutral-400 object-contain p-2" />}
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{file || w("notSet")}{file && !image && `. ${w("noFile")}`}</p>
      <input ref={input} type="file" accept="image/png" className="hidden" aria-labelledby={id} onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" aria-label={`${w(image ? "replaceFile" : "addFile")}, ${label}`} onClick={() => input.current?.click()}>
          <Upload /> {w(image ? "replaceFile" : "addFile")}
        </Button>
        {(file || image) && (
          <Button type="button" variant="ghost" size="sm" aria-label={`${w("removeFile")}, ${label}`} onClick={() => onChange("", "")}>
            {w("removeFile")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Un dessin, pas une copie de l'écran : où vont le logo, les mots et chaque couleur. */
function Preview({ brand, mode }: { brand: SpecBrand; mode: Mode }) {
  const { t } = useTranslation();
  const w = (key: string, params?: Record<string, string>) => t(`specifications.branding.preview.${key}`, params);
  const c = previewColours(brand, mode);
  const word = (key: BrandElement) => elementOf(brand, key)?.light ?? "";
  const product = word("product") || w("noName");
  const page = { backgroundColor: c.page, color: c.ink };
  const logo = c.logo ? (
    <span className="flex rounded-md px-2 py-1" style={{ backgroundColor: c.plate }}>
      <img src={c.logo} alt={w("logo", { name: brand.name })} className="h-7 max-w-44 object-contain" />
    </span>
  ) : (
    <span className="rounded-md border border-dashed border-current px-2 py-1 text-xs">{w("noLogo")}</span>
  );
  const button = (label: string) => (
    <span className={cn("rounded-md px-3.5 py-1.5 text-center font-semibold", !c.button && "border border-dashed border-current")} style={c.button ? { backgroundColor: c.button, color: "#ffffff" } : undefined}>
      {label}
      {!c.button && ` (${w("noColour")})`}
    </span>
  );
  const link = (label: string) => <span className="underline" style={{ color: c.link || undefined }}>{label}</span>;
  return (
    <div className="space-y-2 px-4 pb-4 text-[13px]">
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col items-center gap-3 rounded-lg border p-5" style={page}>
          {logo}
          <span className="text-[15px] font-semibold">{product}</span>
          {word("message") && <span className="text-center whitespace-pre-line [overflow-wrap:anywhere]">{word("message")}</span>}
          <span className="self-stretch rounded-md border border-current/50 px-2.5 py-1.5 text-xs">{w("username")}</span>
          <span className="flex flex-col self-stretch">{button(w("signIn"))}</span>
          {link(w("forgot"))}
        </div>
        <div className="flex min-w-0 flex-[2_1_20rem] flex-col overflow-hidden rounded-lg border" style={page}>
          <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2", !c.navigation && "border-b border-dashed border-current")} style={c.navigation ? { backgroundColor: c.navigation, color: "#ffffff" } : undefined}>
            {logo}
            <span>{w("home")}</span>
            <span>{w("requests")}</span>
            {word("badge") && <span className="ml-auto rounded border border-current px-1.5 text-xs">{word("badge")}</span>}
            {!c.navigation && <span className="ml-auto text-xs">({w("noColour")})</span>}
          </div>
          <div className="flex flex-col items-start gap-3 p-4">
            <span className="text-[15px] font-semibold">{w("yourAccess")}</span>
            <span>
              {w("items")} {link(w("seeAll"))}
            </span>
            {button(w("request"))}
          </div>
          <div className="mt-auto border-t border-current/30 px-4 py-2.5 [overflow-wrap:anywhere]">
            <span className="block">{w("emailFrom", { address: word("sender") || "?" })}</span>
            <span className="font-semibold">{w("emailSubject", { name: product })}</span>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{w("note")}</p>
    </div>
  );
}
