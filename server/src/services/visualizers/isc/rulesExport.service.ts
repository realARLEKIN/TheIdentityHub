import { runCapability } from "../../apiCatalog/capabilityResolver.service";
import type { EnvironnementExecutionContext } from "../../apiCatalog/executor.service";
import type { CapabilityStatus } from "./load.service";

/**
 * Export SP-Config des règles cloud : job asynchrone côté ISC.
 *
 *   1. isc.spConfig.exportStart    → jobId
 *   2. isc.spConfig.exportStatus   → interrogé toutes les 2 s jusqu'à COMPLETE (délai max 120 s)
 *   3. isc.spConfig.exportDownload → objets RULE avec leur code
 *
 * Les trois appels sont des capabilities du catalogue (modifiables là-bas). Un échec n'est
 * jamais bloquant : les règles restent affichées par leur nom.
 */

export const EXPORT_POLL_MS = 2_000;
export const EXPORT_TIMEOUT_MS = 120_000;

export const START = "isc.spConfig.exportStart";
export const STATUS = "isc.spConfig.exportStatus";
export const DOWNLOAD = "isc.spConfig.exportDownload";

export type ExportedRule = { name: string; type?: string; script?: string | null; origin: "cloud" };
type Row = Record<string, unknown>;

const obj = (v: unknown): Row | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : null);
const status = (key: string, s: Partial<CapabilityStatus>): CapabilityStatus => ({ key, status: "ok", count: 0, calls: 0, durationMs: 0, ...s });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function exportCloudRules(
  environmentId: string,
  ctx: EnvironnementExecutionContext,
  options: { pollMs?: number; timeoutMs?: number } = {}
): Promise<{ rules: ExportedRule[]; exported: boolean; statuses: CapabilityStatus[] }> {
  const pollMs = options.pollMs ?? EXPORT_POLL_MS;
  const timeoutMs = options.timeoutMs ?? EXPORT_TIMEOUT_MS;
  const t0 = Date.now();
  const fail = (s: CapabilityStatus[]) => {
    const keys = new Set(s.map((x) => x.key));
    for (const key of [START, STATUS, DOWNLOAD]) if (!keys.has(key)) s.push(status(key, { status: "notRun" }));
    return { rules: [], exported: false, statuses: s };
  };

  // 1. Démarrage
  const start = await runCapability(environmentId, START, {}, ctx);
  if (!start.covered) return fail([status(START, { status: "missing" })]);
  if (start.confirmationRequired) return fail([status(START, { status: "confirmation", implementedBy: start.request.name })]);
  if (start.result.status !== "ok") return fail([status(START, { status: "error", calls: 1, implementedBy: start.request.name, message: start.result.message })]);
  const jobId = String(obj(start.result.extracted)?.jobId ?? "");
  if (!jobId) return fail([status(START, { status: "error", calls: 1, implementedBy: start.request.name, message: { key: "visualizer.isc.load.exportNoJob" } })]);
  const startStatus = status(START, { count: 1, calls: 1, durationMs: Date.now() - t0, implementedBy: start.request.name });

  // 2. Suivi
  const t1 = Date.now();
  let polls = 0;
  let last = "";
  let pollBy: string | undefined;
  for (;;) {
    if (Date.now() - t1 > timeoutMs) {
      return fail([startStatus, status(STATUS, { status: "error", calls: polls, durationMs: Date.now() - t1, implementedBy: pollBy, message: { key: "visualizer.isc.load.exportTimeout", params: { seconds: Math.round(timeoutMs / 1000) } } })]);
    }
    const st = await runCapability(environmentId, STATUS, { jobId }, ctx);
    polls++;
    if (!st.covered) return fail([startStatus, status(STATUS, { status: "missing" })]);
    if (st.confirmationRequired) return fail([startStatus, status(STATUS, { status: "confirmation", implementedBy: st.request.name })]);
    pollBy = st.request.name;
    if (st.result.status !== "ok") return fail([startStatus, status(STATUS, { status: "error", calls: polls, implementedBy: pollBy, message: st.result.message })]);
    last = String(obj(st.result.extracted)?.status ?? "").toUpperCase();
    if (last === "COMPLETE") break;
    if (["FAILED", "CANCELLED", "ERROR"].includes(last)) {
      return fail([startStatus, status(STATUS, { status: "error", calls: polls, implementedBy: pollBy, message: { key: "visualizer.isc.load.exportFailed", params: { status: last } } })]);
    }
    await sleep(pollMs);
  }
  const pollStatus = status(STATUS, { count: 1, calls: polls, durationMs: Date.now() - t1, implementedBy: pollBy });

  // 3. Téléchargement
  const t2 = Date.now();
  const dl = await runCapability(environmentId, DOWNLOAD, { jobId }, ctx);
  if (!dl.covered) return fail([startStatus, pollStatus, status(DOWNLOAD, { status: "missing" })]);
  if (dl.confirmationRequired) return fail([startStatus, pollStatus, status(DOWNLOAD, { status: "confirmation", implementedBy: dl.request.name })]);
  if (dl.result.status !== "ok") return fail([startStatus, pollStatus, status(DOWNLOAD, { status: "error", calls: 1, implementedBy: dl.request.name, message: dl.result.message })]);
  const objects = (obj(dl.result.extracted)?.objects ?? []) as unknown[];
  const rules: ExportedRule[] = [];
  for (const entry of Array.isArray(objects) ? objects : []) {
    const e = obj(entry);
    const self = obj(e?.self) ?? {};
    const o = obj(e?.object) ?? {};
    if (String(self.type ?? o.type ?? "").toUpperCase() !== "RULE" && !obj(o.sourceCode)) continue;
    const name = String(o.name ?? self.name ?? "");
    if (!name) continue;
    rules.push({ name, type: typeof o.type === "string" ? o.type : undefined, script: String(obj(o.sourceCode)?.script ?? "") || null, origin: "cloud" });
  }
  return {
    rules,
    exported: true,
    statuses: [startStatus, pollStatus, status(DOWNLOAD, { count: rules.length, calls: 1, durationMs: Date.now() - t2, implementedBy: dl.request.name })],
  };
}
