import { AsyncLocalStorage } from "node:async_hooks";
import { HttpError } from "../../../lib/httpError";
import { mapBounded } from "../../../lib/concurrency";
import { msg } from "../../../lib/i18nMessage";
import { runCapability } from "../../apiCatalog/capabilityResolver.service";
import { loadEnvironnementExecutionContext, type EnvironnementExecutionContext } from "../../apiCatalog/executor.service";
import { getSupervisionConcurrency } from "../../appSettings.service";
import { platformReason } from "../../comparator/failure";
import { lastLoad, type CapabilityStatus } from "./load.service";
import {
  aggregateScan,
  analyzeIdentity,
  driftRows,
  driftSummary,
  EXPORT_ROWS_MAX,
  prepareProfile,
  previewBody,
  referencedIdentities,
  referenceKey,
  readPreview,
  type AttributePreview,
  type DriftFilter,
  type AccountDoc,
  type IdentityAnalysis,
  type IdentityDoc,
  type PreparedProfile,
  type ProfileScan,
} from "./identityData";

/**
 * Onglet « Identités » : lecture des identités réelles et de leurs comptes, à la demande.
 *
 * Passe par les capabilities du catalogue (`isc.identities.search`, `isc.accounts.list`), comme
 * le reste du visualiseur. Les valeurs ne vont que dans la réponse : rien n'est mis en cache,
 * écrit en base ni journalisé (le journal d'activité ne voit que la route).
 */

type Row = Record<string, unknown>;
const SEARCH_KEY = "isc.identities.search";
const ACCOUNTS_KEY = "isc.accounts.list";
const PAGE_MAX = 250;
/** Taille des lots `identityId in (…)` : un filtre ISC reste court. */
const IDS_PER_FILTER = 50;
export const SCAN_MAX = 5000;

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);
const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);
const asRows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
/** Valeur placée entre guillemets dans une requête ou un filtre ISC. */
const quoted = (v: string) => `"${v.replace(/["\\]/g, "")}"`;

/*
 * Trace des appels (issue #3) : chaque appel au tenant fait par une requête de l'onglet Identités
 * est compté ici, par capability, puis renvoyé avec la réponse pour que la console du client le
 * journalise comme le chargement du modèle. AsyncLocalStorage : pas de traceur à passer de
 * fonction en fonction, et deux requêtes simultanées ne mélangent pas leurs traces.
 * Ni valeurs ni filtres dans la trace : des clés, des comptes, des durées, des statuts.
 */
const traceStore = new AsyncLocalStorage<Map<string, CapabilityStatus>>();

function record(key: string, patch: { ok: boolean; count?: number; durationMs: number; implementedBy?: string; message?: CapabilityStatus["message"]; status?: CapabilityStatus["status"] }) {
  const trace = traceStore.getStore();
  if (!trace) return;
  const cur = trace.get(key) ?? { key, status: "ok" as const, count: 0, calls: 0, durationMs: 0 };
  cur.calls++;
  cur.count += patch.count ?? 0;
  cur.durationMs += patch.durationMs;
  if (patch.implementedBy) cur.implementedBy = patch.implementedBy;
  if (!patch.ok) {
    cur.status = patch.status ?? "error";
    cur.message = patch.message;
  }
  trace.set(key, cur);
}

/** Exécute `fn` en traçant ses appels au tenant ; la trace accompagne le résultat. */
export async function withTrace<T>(fn: () => Promise<T>): Promise<{ value: T; trace: CapabilityStatus[] }> {
  const trace = new Map<string, CapabilityStatus>();
  const value = await traceStore.run(trace, fn);
  return { value, trace: [...trace.values()] };
}

async function run(environmentId: string, key: string, inputs: Row, ctx: EnvironnementExecutionContext, confirmed = false): Promise<unknown> {
  const started = Date.now();
  const outcome = await runCapability(environmentId, key, inputs, ctx, { confirmed });
  const durationMs = Date.now() - started;
  if (!outcome.covered) {
    const m = msg("visualizer.isc.data.errors.missingCall", { key: key });
    record(key, { ok: false, status: "missing", durationMs, message: m });
    throw new HttpError(409, `Capability ${key} non implémentée`, m);
  }
  if (outcome.confirmationRequired) {
    const m = msg("visualizer.isc.data.errors.confirmation", { key: key });
    record(key, { ok: false, status: "confirmation", durationMs, implementedBy: outcome.request.name, message: m });
    throw new HttpError(409, `Confirmation requise pour ${key}`, m);
  }
  const r = outcome.result;
  if (r.status !== "ok") {
    // Raison donnée par ISC (`messages[].text`, trackingId) : « HTTP 404 » seul ne dit pas quoi corriger.
    const reason = platformReason(r.rawBody);
    const m = reason
      ? msg("visualizer.isc.data.errors.callFailedReason", { key: key, status: r.httpStatus ?? "—", reason })
      : msg("visualizer.isc.data.errors.callFailed", { key: key, status: r.httpStatus ?? "—" });
    record(key, { ok: false, durationMs, implementedBy: outcome.request.name, message: m });
    throw new HttpError(502, `Échec de ${key}`, m);
  }
  record(key, { ok: true, count: Array.isArray(r.extracted) ? r.extracted.length : r.extracted ? 1 : 0, durationMs, implementedBy: outcome.request.name });
  return r.extracted;
}

/** Texte libre → termes préfixés, sans syntaxe de requête (pas d'injection dans la recherche). */
export function textQuery(text: string): string {
  const terms = text
    .replace(/[^\p{L}\p{N}@._\- ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
  return terms.map((t) => `${t}*`).join(" AND ");
}

export function profileQuery(profileId: string, text = ""): string {
  const t = textQuery(text);
  return `identityProfile.id:${quoted(profileId)}${t ? ` AND (${t})` : ""}`;
}

function toIdentityDoc(r: Row): IdentityDoc {
  const raw = obj(r.raw) ?? r;
  const attributes = obj(r.attributes) ?? obj(raw.attributes) ?? {};
  return {
    id: String(r.id ?? raw.id ?? ""),
    name: String(r.displayName ?? r.name ?? raw.name ?? r.id ?? ""),
    uid: str(raw.name) ?? str(r.name),
    managerId: str(obj(raw.manager)?.id),
    attributes,
    email: str(r.email) ?? str(attributes.email),
    employeeNumber: str(r.employeeNumber),
    lifecycleState: str(r.lifecycleState) ?? str(attributes.cloudLifecycleState),
    profileId: str(r.profileId) ?? str(obj(raw.identityProfile)?.id),
    profileName: str(r.profileName) ?? str(obj(raw.identityProfile)?.name),
    modified: str(r.modified),
  };
}

function toAccountDoc(r: Row): AccountDoc | null {
  const raw = obj(r.raw) ?? r;
  const sourceId = str(r.sourceId) ?? str(raw.sourceId);
  if (!sourceId) return null;
  return {
    id: String(r.id ?? raw.id ?? ""),
    name: str(r.name) ?? str(r.nativeIdentity),
    sourceId,
    sourceName: str(r.sourceName),
    disabled: r.disabled === true,
    attributes: obj(r.attributes) ?? obj(raw.attributes) ?? {},
  };
}

export type IdentitySummary = {
  id: string;
  name: string;
  email?: string;
  employeeNumber?: string;
  lifecycleState?: string;
  accounts: number;
  /** Mismatch + Drift de cette identité (quand le modèle est chargé), pour repérer les cas à revoir. */
  issues: number | null;
};

export async function searchIdentities(environmentId: string, profileId: string, text: string, offset: number, limit: number) {
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const n = Math.min(Math.max(limit, 1), PAGE_MAX);
  const rows = asRows(await run(environmentId, SEARCH_KEY, { query: profileQuery(profileId, text), limit: n, offset: Math.max(offset, 0) }, ctx));
  const docs = rows.map(toIdentityDoc);

  // Un seul appel de comptes pour la page entière, puis l'analyse de chaque identité : le compteur
  // d'écarts de la liste. Sans modèle chargé (ou si l'appel échoue), la liste reste utilisable.
  const issues = new Map<string, number>();
  const loaded = lastLoad(environmentId);
  if (loaded && docs.length) {
    try {
      const prep = prepareProfile(loaded.data, profileId);
      const byIdentity = new Map<string, AccountDoc[]>();
      for (let i = 0; i < docs.length; i += IDS_PER_FILTER) {
        for (const acc of await accountsOf(environmentId, docs.slice(i, i + IDS_PER_FILTER).map((d) => d.id), ctx)) {
          const owner = (acc as AccountDoc & { identityId?: string }).identityId;
          if (owner) byIdentity.set(owner, [...(byIdentity.get(owner) ?? []), acc]);
        }
      }
      const references = await loadReferences(environmentId, prep, docs, ctx);
      for (const d of docs) {
        const c = analyzeIdentity(prep, d, byIdentity.get(d.id) ?? [], { references: references.get(d.id) }).counts;
        issues.set(d.id, c.bad + c.drift);
      }
    } catch {
      issues.clear();
    }
  }

  const items: IdentitySummary[] = rows.map((r, i) => {
    const d = docs[i];
    return {
      id: d.id,
      name: d.name,
      email: d.email,
      employeeNumber: d.employeeNumber,
      lifecycleState: d.lifecycleState,
      accounts: asRows(r.accounts ?? obj(r.raw)?.accounts).length,
      issues: issues.get(d.id) ?? null,
    };
  });
  return { items, hasMore: rows.length >= n };
}

/**
 * Identités référencées par getReferenceIdentityAttribute (manager, uid nommés), lues par lots
 * avec la recherche d'identités, seulement si un transform du profil en a besoin.
 * Rend, par identité analysée, la table `manager` / `uid:<nom>` → attributs (null si absente).
 */
async function loadReferences(environmentId: string, prep: PreparedProfile, docs: IdentityDoc[], ctx: EnvironnementExecutionContext): Promise<Map<string, Map<string, Row | null>>> {
  const out = new Map<string, Map<string, Row | null>>();
  const need = referencedIdentities(prep);
  if (!need.manager && !need.uids.length) return out;
  const byQuery = async (clauses: string[]) => {
    const found: IdentityDoc[] = [];
    for (let i = 0; i < clauses.length; i += IDS_PER_FILTER) {
      const part = clauses.slice(i, i + IDS_PER_FILTER);
      found.push(...asRows(await run(environmentId, SEARCH_KEY, { query: part.join(" OR "), limit: part.length, offset: 0 }, ctx)).map(toIdentityDoc));
    }
    return found;
  };
  const managerIds = need.manager ? [...new Set(docs.map((d) => d.managerId).filter((x): x is string => Boolean(x)))] : [];
  const managers = new Map((await byQuery(managerIds.map((id) => `id:${quoted(id)}`))).map((d) => [d.id, d.attributes]));
  const named = new Map((await byQuery(need.uids.map((u) => `name:${quoted(u)}`))).map((d) => [d.uid ?? "", d.attributes]));
  const shared = new Map<string, Row | null>(need.uids.map((u) => [referenceKey(u), named.get(u) ?? null]));
  for (const d of docs) {
    const refs = new Map(shared);
    if (need.manager) refs.set("manager", d.managerId ? (managers.get(d.managerId) ?? null) : null);
    out.set(d.id, refs);
  }
  return out;
}

function preparedFor(environmentId: string, profileId: string) {
  const loaded = lastLoad(environmentId);
  if (!loaded) throw new HttpError(409, "Modèle non chargé", msg("visualizer.isc.data.errors.loadModelFirst"));
  const prep = prepareProfile(loaded.data, profileId);
  if (!prep.profile) throw new HttpError(404, "Profil inconnu", msg("visualizer.isc.data.errors.unknownProfile"));
  return prep;
}

async function accountsOf(environmentId: string, ids: string[], ctx: EnvironnementExecutionContext): Promise<AccountDoc[]> {
  const filters = ids.length === 1 ? `identityId eq ${quoted(ids[0])}` : `identityId in (${ids.map(quoted).join(",")})`;
  return asRows(await run(environmentId, ACCOUNTS_KEY, { filters }, ctx))
    .map((r) => ({ doc: toAccountDoc(r), identityId: str(r.identityId) }))
    .filter((x): x is { doc: AccountDoc; identityId: string | undefined } => Boolean(x.doc))
    .map((x) => Object.assign(x.doc, { identityId: x.identityId }));
}

/** Une identité : ses attributs, ses comptes, et chaque valeur le long du lignage. */
export async function analyzeOne(environmentId: string, identityId: string, profileId?: string): Promise<IdentityAnalysis> {
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const hits = asRows(await run(environmentId, SEARCH_KEY, { query: `id:${quoted(identityId)}`, limit: 1, offset: 0 }, ctx));
  if (!hits.length) throw new HttpError(404, "Identité introuvable", msg("visualizer.isc.data.errors.identityNotFound"));
  const identity = toIdentityDoc(hits[0]);
  const prep = preparedFor(environmentId, profileId ?? identity.profileId ?? "");
  const accounts = await accountsOf(environmentId, [identity.id], ctx);
  const references = (await loadReferences(environmentId, prep, [identity], ctx)).get(identity.id);
  return analyzeIdentity(prep, identity, accounts, { trace: true, references });
}

/** Les N premières identités d'un profil, leurs comptes par lots, et leur analyse (rien n'est gardé). */
async function readSample(environmentId: string, profileId: string, sample: number) {
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const prep = preparedFor(environmentId, profileId);
  const wanted = Math.min(Math.max(sample, 1), SCAN_MAX);

  const identities: IdentityDoc[] = [];
  for (let offset = 0; identities.length < wanted; offset += PAGE_MAX) {
    const n = Math.min(PAGE_MAX, wanted - identities.length);
    const rows = asRows(await run(environmentId, SEARCH_KEY, { query: profileQuery(profileId), limit: n, offset }, ctx));
    identities.push(...rows.map(toIdentityDoc));
    if (rows.length < n) break;
  }

  const byIdentity = new Map<string, AccountDoc[]>();
  const chunks: string[][] = [];
  for (let i = 0; i < identities.length; i += IDS_PER_FILTER) chunks.push(identities.slice(i, i + IDS_PER_FILTER).map((d) => d.id));
  let accountsCount = 0;
  await mapBounded(chunks, await getSupervisionConcurrency(), async (ids) => {
    for (const acc of await accountsOf(environmentId, ids, ctx)) {
      const owner = (acc as AccountDoc & { identityId?: string }).identityId;
      if (!owner) continue;
      if (!byIdentity.has(owner)) byIdentity.set(owner, []);
      byIdentity.get(owner)!.push(acc);
      accountsCount++;
    }
  });

  const references = await loadReferences(environmentId, prep, identities, ctx);
  const analyses = identities.map((d) => analyzeIdentity(prep, d, byIdentity.get(d.id) ?? [], { references: references.get(d.id) }));
  return { analyses, accountsCount, truncated: identities.length >= wanted };
}

/** Balayage d'un profil : les N premières identités, leurs comptes par lots, puis les taux. */
export async function scanProfile(environmentId: string, profileId: string, sample: number): Promise<ProfileScan & { durationMs: number; truncated: boolean }> {
  const started = Date.now();
  const { analyses, accountsCount, truncated } = await readSample(environmentId, profileId, sample);
  return { ...aggregateScan(analyses, accountsCount), durationMs: Date.now() - started, truncated };
}

/**
 * Export des écarts (issue #2) : d'une identité, ou d'un balayage de profil (au besoin d'une seule
 * cellule). Les valeurs sont RELUES sur le tenant pour ce fichier et rendues aussitôt : rien n'est
 * gardé côté serveur, et l'écran du balayage continue de ne montrer que des comptes et des noms.
 */
export async function exportDrifts(
  environmentId: string,
  target: { identityId: string; profileId?: string } | { profileId: string; sample: number },
  filter: DriftFilter
) {
  const started = Date.now();
  const read =
    "identityId" in target
      ? { analyses: [await analyzeOne(environmentId, target.identityId, target.profileId)], accountsCount: -1, truncated: false }
      : await readSample(environmentId, target.profileId, target.sample);
  const accounts = read.accountsCount >= 0 ? read.accountsCount : read.analyses[0].accounts.length;
  const { rows, truncated: rowsTruncated } = driftRows(read.analyses, filter);
  return {
    meta: {
      identities: read.analyses.length,
      accounts,
      sampleTruncated: read.truncated,
      rowsTruncated,
      rowsMax: EXPORT_ROWS_MAX,
      durationMs: Date.now() - started,
      generatedAt: new Date().toISOString(),
      profileName: read.analyses[0]?.identity.profileName ?? null,
    },
    rows,
    summary: driftSummary(read.analyses, filter),
  };
}

/* ─── Synchronisation des attributs ─── */

const SYNC_KEY = "isc.identities.synchronizeAttributes";
export const SYNC_MAX = SCAN_MAX;
export type SyncResult = { identityId: string; ok: boolean; jobId?: string; status?: string; error?: { message: string; i18n?: ReturnType<typeof msg> } };

/**
 * Lance la synchronisation des attributs, une identité par appel (l'API ISC n'a pas de lot).
 * Écrit dans le tenant : la route exige la confirmation de l'utilisateur. Un échec n'arrête pas
 * les autres identités ; chacune a son résultat.
 */
export async function syncIdentities(environmentId: string, identityIds: string[]): Promise<{ results: SyncResult[]; durationMs: number }> {
  const started = Date.now();
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const concurrency = await getSupervisionConcurrency();
  const ids = [...new Set(identityIds)];
  const results: SyncResult[] = new Array(ids.length);
  await mapBounded(ids, concurrency, async (identityId, i) => {
    try {
      const job = obj(await run(environmentId, SYNC_KEY, { identityId }, ctx, true));
      results[i] = { identityId, ok: true, jobId: str(job?.id), status: str(job?.status) };
    } catch (err) {
      // Appel absent du catalogue (409) : même erreur pour toutes, on s'arrête et on le dit.
      if (err instanceof HttpError && err.status === 409) throw err;
      results[i] = { identityId, ok: false, error: err instanceof HttpError ? { message: err.message, i18n: err.i18n } : { message: String(err) } };
    }
  });
  return { results, durationMs: Date.now() - started };
}

/* ─── Vérification par ISC ─── */

const PREVIEW_KEY = "isc.identityProfiles.identityPreview";

/**
 * « Vérifier avec ISC » : ISC calcule lui-même les attributs d'une identité avec les correspondances
 * de son profil (aperçu non enregistré), confrontés à notre recalcul et à la valeur de l'identité.
 */
export async function previewOne(environmentId: string, identityId: string, profileId?: string): Promise<{ attributes: AttributePreview[] }> {
  const analysis = await analyzeOne(environmentId, identityId, profileId);
  const prep = preparedFor(environmentId, profileId ?? analysis.identity.profileId ?? "");
  const ctx = await loadEnvironnementExecutionContext(environmentId);
  const response = await run(environmentId, PREVIEW_KEY, { body: previewBody(prep, analysis.identity.id) }, ctx);
  return { attributes: readPreview(prep, analysis, response) };
}
