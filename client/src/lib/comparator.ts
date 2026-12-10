import { ApiError } from "@/lib/api";
import { readNdjson } from "@/lib/ndjson";

/** Comparateur d'environnements : types et appels de l'API `/api/comparator`. */

export type WriteStatus = "supported" | "toVerify" | "unsupported";
export type UpdateMode = "jsonPatch" | "fullObject" | "changedFields";

export type ComparatorType = {
  id: string;
  solutionId: string;
  key: string;
  label: string;
  position: number;
  listCapability: string;
  detailCapability: string | null;
  matchPath: string;
  idPath: string;
  listKey: string;
  ignore: string[];
  resolve: { id: string; name: string }[];
  secrets: string[];
  protectedPaths: string[];
  updateCapability: string | null;
  updateMode: UpdateMode;
  writableFields: string[] | null;
  createCapability: string | null;
  /** Suppression sur la cible d'un objet absent de la source. */
  deleteCapability: string | null;
  /** Objets lus parent par parent (ex. états de cycle de vie sous un profil d'identité). */
  parent: { listCapability: string; param: string; matchPath: string; idPath: string; label: string } | null;
  /** Références (propriétaire, source…) rebranchées par leur nom sur la cible avant une écriture. */
  referenceLookup: {
    kinds: Record<string, { label: string; list?: string; find?: string; get?: string }>;
    keys: { key: string; kind: string; nameKey?: string }[];
  } | null;
  /** Listes écrites par ajouts / retraits (Saviynt `updatetype`). */
  listDeltas: { path: string; writeKey?: string; match: string[]; fields?: Record<string, string>; opKey?: string; add?: string; remove?: string }[];
  writeExtras: Record<string, unknown>;
  alwaysInclude: string[];
  writeStatus: WriteStatus;
  writeEnabled: boolean;
  note: string | null;
  missingCalls: string[];
  /** Pack d'origine (d'après ses appels), null pour un type créé à la main. */
  pack: "isc" | "saviynt" | null;
};

export type CompareOptions = { ignoreFormatting: boolean; ignoreListOrder: boolean };
export type InventoryStatus = "same" | "diff" | "onlyLeft" | "onlyRight";
export type ObjectRef = { id: string; name: string };
export type InventoryRow = {
  status: InventoryStatus;
  left: ObjectRef | null;
  right: ObjectRef | null;
  match?: "exact" | "loose" | "manual";
  changes?: string[];
  suggestion?: string;
};
export type InventoryType = {
  typeId: string;
  key: string;
  label: string;
  writeStatus: WriteStatus;
  writeEnabled: boolean;
  counts: Record<InventoryStatus, number>;
  rows: InventoryRow[];
  error?: { message: string; i18n?: { key: string; params?: Record<string, string | number> } };
  /** Lecture partielle : liste tronquée, détails illisibles. */
  warnings?: { side: "left" | "right"; message: string; i18n?: { key: string; params?: Record<string, string | number> } }[];
  /** Heure de lecture des objets de ce type (ISO). */
  readAt?: string;
  /** Annoncé, pas encore lu ni comparé (comparaison au fil de l'eau). */
  pending?: boolean;
};
export type Inventory = {
  environments: { left: string; right: string };
  types: InventoryType[];
  calls: number;
  durationMs: number;
  comparedAt: string;
};

export type FieldDiff = { path: string; left: unknown; right: unknown; kind: "changed" | "onlyLeft" | "onlyRight" };
export type ObjectDiff = {
  type: { id: string; label: string; writeStatus: WriteStatus; writeEnabled: boolean; updateMode: UpdateMode; canCreate: boolean; canUpdate: boolean; canDelete: boolean; protectedPaths: string[]; note: string | null };
  left: ObjectRef | null;
  right: ObjectRef | null;
  fields: FieldDiff[];
  ignoredCount: number;
  leftText: string;
  rightText: string;
};

export type AlignInput = {
  leftId: string;
  rightId: string;
  typeId: string;
  /** Suppression : `toRight` supprime l'objet à droite, `toLeft` à gauche. */
  direction: "toRight" | "toLeft";
  action: "update" | "create" | "delete";
  left: string | null;
  right: string | null;
  paths: string[];
};
export type AlignPlan = {
  target: { environmentId: string; label: string; production: boolean };
  objectName: string;
  objectId: string | null;
  method: string;
  url: string;
  body: unknown;
  requiresConfirmation: boolean;
  missingSecrets: string[];
};
export type Snapshot = {
  id: string;
  environmentId: string;
  typeLabel: string;
  objectName: string;
  action: "update" | "create" | "delete";
  paths: string[];
  createdAt: string;
  undoneAt: string | null;
  canUndo: boolean;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/comparator${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  return res.json() as Promise<T>;
}
const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const listComparatorTypes = (solutionId: string) => request<ComparatorType[]>(`/types?solutionId=${encodeURIComponent(solutionId)}`);
/** `refresh` : réapplique la dernière version du pack aux appels et types qu'il a déjà installés. */
export const installComparatorPack = (solutionId: string, pack: "isc" | "saviynt", refresh = false) =>
  post<{ calls: { key: string; outcome: string; message?: string }[]; types: { key: string; outcome: string }[]; list: ComparatorType[] }>("/types/install", { solutionId, pack, refresh });
/** Plateforme de la Solution (null : indéterminée, les deux packs restent proposés). */
export const getComparatorPlatform = (solutionId: string) => request<{ platform: "isc" | "saviynt" | null }>(`/platform?solutionId=${encodeURIComponent(solutionId)}`);
/** Retire les types et appels qu'un pack a installés (ceux de l'utilisateur ne sont jamais touchés). */
export const uninstallComparatorPack = (solutionId: string, pack: "isc" | "saviynt") =>
  post<{ removed: { types: string[]; calls: string[] }; list: ComparatorType[] }>("/types/uninstall", { solutionId, pack });
export const updateComparatorType = (id: string, data: Partial<ComparatorType>) => request<ComparatorType>(`/types/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteComparatorType = (id: string) => request<void>(`/types/${id}`, { method: "DELETE" });

export const runInventory = (b: { leftId: string; rightId: string; options: CompareOptions; pairs?: Record<string, Record<string, string>>; useCache?: boolean; typeIds?: string[] }) => post<Inventory>("/inventory", b);
export type InventoryEvent =
  | { type: "start"; environments: Inventory["environments"]; types: InventoryType[] }
  | { type: "type"; data: InventoryType }
  | { type: "done"; calls: number; durationMs: number; comparedAt: string }
  | { type: "error"; error: string; i18n?: { key: string; params?: Record<string, string | number> } };
/** Comparaison au fil de l'eau : chaque type arrive dès qu'il est lu et comparé. */
/** Applique un évènement du suivi : l'annonce pose les types en attente, chaque type prêt remplace le sien. */
export function applyInventoryEvent(cur: Inventory | null, evt: InventoryEvent): Inventory | null {
  if (evt.type === "start") return { environments: evt.environments, types: evt.types, calls: 0, durationMs: 0, comparedAt: new Date().toISOString() };
  if (!cur) return cur;
  if (evt.type === "type") return { ...cur, types: cur.types.map((x) => (x.typeId === evt.data.typeId ? evt.data : x)) };
  if (evt.type === "done") return { ...cur, calls: evt.calls, durationMs: evt.durationMs, comparedAt: evt.comparedAt };
  return cur;
}

export async function streamInventory(b: Parameters<typeof runInventory>[0], onEvent: (evt: InventoryEvent) => void): Promise<void> {
  const res = await fetch("/api/comparator/inventory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...b, stream: true }) });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Erreur inattendue", { i18n: body.i18n });
  }
  await readNdjson(res.body, onEvent);
}
export const listObjects = (b: { leftId: string; rightId: string; typeId: string }) => post<{ left: ObjectRef[]; right: ObjectRef[] }>("/objects", b);
export const diffObjects = (b: { leftId: string; rightId: string; typeId: string; left: string | null; right: string | null; options: CompareOptions & { showIgnored: boolean }; refresh?: boolean }) =>
  post<ObjectDiff>("/diff", b);
export const previewAlign = (b: AlignInput) => post<AlignPlan>("/align/preview", b);
export const applyAlign = (b: AlignInput & { confirmed: boolean }) => post<{ name: string; snapshotId: string; target: AlignPlan["target"]; missingSecrets: string[] }>("/align", b);
export const listSnapshots = (envIds: string[]) => request<Snapshot[]>(`/snapshots?environnementIds=${encodeURIComponent(envIds.join(","))}`);
export const undoSnapshot = (id: string, confirmed: boolean) => post<{ name: string; undone: boolean }>(`/snapshots/${id}/undo`, { confirmed });

/** Valeurs propres à chaque environnement (nom → valeur), par id d'environnement. */
export type EnvValues = Record<string, string>;
export const getEnvValues = (envIds: string[]) => request<Record<string, EnvValues>>(`/values?environnementIds=${encodeURIComponent(envIds.join(","))}`);
export const saveEnvValues = (envId: string, values: EnvValues) => request<EnvValues>(`/values/${envId}`, { method: "PUT", body: JSON.stringify({ values }) });

export const isProduction = (classification: string) => /^prod/i.test(classification);
