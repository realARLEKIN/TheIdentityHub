import type { TFunction } from "i18next";
import type { IscDataStatus, IscDriftExport, IscDriftFilter, IscDriftRow } from "@/lib/visualizers";
import { buildXlsx, type Sheet } from "@/lib/xlsx";

/**
 * Fichier d'export des écarts d'identités (issue #2), construit dans le navigateur à partir des
 * lignes renvoyées par le serveur. Format stable : mêmes colonnes en CSV et dans la feuille
 * « Écarts » du classeur, libellés dans la langue de l'interface, statuts et mécanismes traduits
 * comme à l'écran.
 */

export type DriftFileContext = {
  environment: string;
  tenant: string;
  profile: string;
  /** « Les 500 premières identités », « Jane Doe »… */
  scopeLabel: string;
  filter: IscDriftFilter;
  /** Sources retenues, par nom (affichage). */
  sourceNames: string[] | null;
};

const STATUSES: IscDataStatus[] = ["ok", "bad", "drift", "calc", "none"];

const text = (v: unknown): string => {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(text).join(" | ");
  return JSON.stringify(v);
};

function columns(t: TFunction, withValues: boolean): { header: string; get: (r: IscDriftRow) => string }[] {
  const h = (k: string) => t(`visualizer.isc.data.export.col.${k}`);
  const all: { key: string; values?: boolean; get: (r: IscDriftRow) => string }[] = [
    { key: "identity", get: (r) => r.identityName },
    { key: "identityId", get: (r) => r.identityId },
    { key: "employeeNumber", values: true, get: (r) => r.employeeNumber ?? "" },
    { key: "email", values: true, get: (r) => r.email ?? "" },
    { key: "lifecycle", get: (r) => r.lifecycleState ?? "" },
    { key: "profile", get: (r) => r.profileName ?? "" },
    { key: "attribute", get: (r) => r.attr },
    { key: "displayName", get: (r) => r.displayName ?? "" },
    { key: "originSource", get: (r) => r.originSource ?? "" },
    { key: "originAttribute", get: (r) => r.originAttribute ?? "" },
    { key: "originValue", values: true, get: (r) => text(r.originValue) },
    { key: "transform", get: (r) => r.transform ?? "" },
    { key: "identityValue", values: true, get: (r) => text(r.identityValue) },
    { key: "targetSource", get: (r) => r.target?.sourceName ?? t("visualizer.isc.data.export.identityVsOrigin") },
    { key: "targetAttribute", get: (r) => r.target?.attribute ?? "" },
    { key: "mechanism", get: (r) => r.mechanisms.map((m) => t(`visualizer.isc.mech.${m}`)).join(", ") },
    { key: "account", get: (r) => r.account ?? "" },
    { key: "targetValue", values: true, get: (r) => (r.target ? text(r.targetValue) : "") },
    { key: "expected", values: true, get: (r) => text(r.expected) },
    { key: "status", get: (r) => t(`visualizer.isc.data.status.${r.status}`) },
    { key: "reason", values: true, get: (r) => (r.reason ? t(`visualizer.isc.data.reason.${r.reason.code}`, { ...r.reason.params, defaultValue: r.reason.code }) : "") },
  ];
  return all.filter((c) => withValues || !c.values).map((c) => ({ header: h(c.key), get: c.get }));
}

function rowsTable(t: TFunction, data: IscDriftExport, filter: IscDriftFilter): (string | number)[][] {
  const cols = columns(t, filter.includeValues);
  return [cols.map((c) => c.header), ...data.rows.map((r) => cols.map((c) => c.get(r)))];
}

/** CSV RFC 4180, séparateur virgule, UTF-8 avec BOM (Excel ouvre correctement les accents). */
export function driftCsv(t: TFunction, data: IscDriftExport, filter: IscDriftFilter): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rowsTable(t, data, filter).map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Classeur : Synthèse (contexte, filtres, taux), Écarts (une ligne par écart), Par cible (pour un tableau croisé). */
export function driftWorkbook(t: TFunction, data: IscDriftExport, ctx: DriftFileContext): Uint8Array {
  const e = (k: string, o?: Record<string, unknown>) => t(`visualizer.isc.data.export.${k}`, o);
  const st = (s: IscDataStatus) => t(`visualizer.isc.data.status.${s}`);
  const yesNo = (b: boolean) => (b ? e("yes") : e("no"));
  const compared = (c: { counts: Record<IscDataStatus, number> }) => c.counts.ok + c.counts.bad + c.counts.drift;
  const rate = (c: { counts: Record<IscDataStatus, number> }) => (compared(c) ? Math.round((c.counts.ok / compared(c)) * 1000) / 10 : "");

  const summary: Sheet = {
    name: e("sheets.summary"),
    rows: [
      [e("field"), e("value")],
      [e("sum.environment"), ctx.environment],
      [e("sum.tenant"), ctx.tenant],
      [e("sum.profile"), ctx.profile],
      [e("sum.scope"), ctx.scopeLabel],
      [e("sum.generatedAt"), new Date(data.meta.generatedAt).toLocaleString()],
      [e("sum.identities"), data.meta.identities],
      [e("sum.accounts"), data.meta.accounts],
      [e("sum.content"), ctx.filter.scope === "drifts" ? e("scopeDrifts") : e("scopeAll")],
      [e("sum.targets"), ctx.sourceNames ? ctx.sourceNames.join(", ") : e("allTargets")],
      [e("sum.identityColumn"), yesNo(ctx.filter.includeIdentity)],
      [e("sum.values"), yesNo(ctx.filter.includeValues)],
      [e("sum.rows"), data.rows.length],
      ...(data.meta.rowsTruncated ? [[e("sum.rowsTruncated"), e("rowsTruncated", { max: data.meta.rowsMax })]] : []),
      ...(data.meta.sampleTruncated ? [[e("sum.sampleTruncated"), e("sampleTruncated")]] : []),
      [],
      [e("col.attribute"), e("col.displayName"), e("col.targetSource"), e("col.targetAttribute"), e("compared"), ...STATUSES.map(st), e("matchRate")],
      ...data.summary.map((c) => [
        c.attr,
        c.displayName ?? "",
        c.sourceName ?? e("identityVsOrigin"),
        c.sourceName ? c.label.slice(c.sourceName.length + 1) : "",
        compared(c),
        ...STATUSES.map((s) => c.counts[s]),
        rate(c),
      ]),
    ],
  };

  // Par cible : agrégé par source × attribut cible, prêt pour un tableau croisé.
  const byTarget = new Map<string, { source: string; attribute: string; counts: Record<IscDataStatus, number> }>();
  for (const c of data.summary) {
    const source = c.sourceName ?? e("identityVsOrigin");
    const attribute = c.sourceName ? c.label.slice(c.sourceName.length + 1) : c.attr;
    const key = `${source}\u0000${attribute}`;
    if (!byTarget.has(key)) byTarget.set(key, { source, attribute, counts: { ok: 0, bad: 0, drift: 0, calc: 0, none: 0 } });
    const agg = byTarget.get(key)!;
    for (const s of STATUSES) agg.counts[s] += c.counts[s];
  }
  const targets: Sheet = {
    name: e("sheets.byTarget"),
    rows: [
      [e("col.targetSource"), e("col.targetAttribute"), e("compared"), ...STATUSES.map(st), e("matchRate")],
      ...[...byTarget.values()].sort((a, b) => a.source.localeCompare(b.source) || a.attribute.localeCompare(b.attribute)).map((x) => [x.source, x.attribute, compared(x), ...STATUSES.map((s) => x.counts[s]), rate(x)]),
    ],
  };

  return buildXlsx([summary, { name: ctx.filter.scope === "drifts" ? e("sheets.drifts") : e("sheets.all"), rows: rowsTable(t, data, ctx.filter) }, targets]);
}

/** Nom de fichier : identity-drifts_<tenant>_<profil>_<date>.<ext>, sans caractères gênants. */
export function driftFileName(ctx: Pick<DriftFileContext, "tenant" | "profile">, ext: "xlsx" | "csv", extra?: string): string {
  const slug = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const date = new Date().toISOString().slice(0, 10);
  return [`identity-drifts`, slug(ctx.tenant), slug(ctx.profile), extra ? slug(extra) : null, date].filter(Boolean).join("_") + `.${ext}`;
}

/** Téléchargement d'un contenu (classeur ou texte). */
export function downloadFile(fileName: string, content: Uint8Array | string, type: string) {
  const blob = new Blob([content as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
