import { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { useAttachCapabilities, useCapabilities } from "@/hooks/useApiCatalog";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { cn } from "@/lib/utils";
import {
  CAPABILITY_KEY,
  matchCapability,
  proposeCapability,
  uniqueCapabilityKey,
  type CapabilityProposal,
} from "@/lib/apiCatalog/capabilityProposal";
import type { ApiCapability, ApiMethod } from "@/lib/types";
import { cleSuggeree } from "../api-capabilities/CapabilityDialog";
import { MethodBadge } from "./MethodBadge";

/** Requête tout juste importée, avec l'exemple de réponse que portait la collection. */
export type ImportedRequest = { id: string; nom: string; method: ApiMethod; example?: unknown };

const NONE = "";
const NEW = "__new__";

type Row = { request: ImportedRequest; proposal: CapabilityProposal };
type Choice = { value: string; cle: string };

/**
 * Étape facultative qui suit un import Postman : rattacher les requêtes importées à des
 * capabilities. Pour chaque requête dont la collection portait un exemple de réponse JSON, la
 * détection de champs (dans le navigateur, sans appeler le tenant) propose un contrat ; on peut
 * créer la capability correspondante ou rattacher une capability existante dont l'exemple
 * couvre les champs obligatoires.
 *
 * Rien n'est rattaché par défaut : créer une capability est un choix, pas un effet de l'import.
 */
export function CapabilityAttachStep({
  solutionId,
  imported,
  onDone,
}: {
  solutionId: string;
  imported: ImportedRequest[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const apiErrorMessage = useApiErrorMessage();
  const { data: capabilities = [] } = useCapabilities();
  const attach = useAttachCapabilities(solutionId);

  const rows = useMemo<Row[]>(
    () =>
      imported.flatMap((request) => {
        const proposal = request.example === undefined ? null : proposeCapability(request.example);
        return proposal ? [{ request, proposal }] : [];
      }),
    [imported]
  );
  const withoutExample = imported.length - rows.length;

  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const setChoice = useCallback((id: string, choice: Choice) => setChoices((prev) => ({ ...prev, [id]: choice })), []);

  const existingKeys = useMemo(() => new Set(capabilities.map((c) => c.cle)), [capabilities]);
  const capabilityById = useMemo(() => new Map(capabilities.map((c) => [c.id, c])), [capabilities]);

  /** Clé suggérée unique, compte tenu des capabilities existantes ET des autres lignes. */
  function suggestKey(row: Row, taken: Set<string>) {
    return uniqueCapabilityKey(cleSuggeree(row.request.nom), taken);
  }

  // Validation de chaque ligne choisie : clé valide et libre, ou capability couverte par l'exemple.
  const status = useMemo(() => {
    const out = new Map<string, { ok: boolean; message?: string; missing?: string[] }>();
    const newKeys = new Map<string, number>();
    for (const choice of Object.values(choices)) if (choice.value === NEW) newKeys.set(choice.cle, (newKeys.get(choice.cle) ?? 0) + 1);
    for (const row of rows) {
      const choice = choices[row.request.id];
      if (!choice || choice.value === NONE) continue;
      if (choice.value === NEW) {
        if (!CAPABILITY_KEY.test(choice.cle)) out.set(row.request.id, { ok: false, message: t("apiCatalog.capabilityAttach.keyInvalid") });
        else if (existingKeys.has(choice.cle) || (newKeys.get(choice.cle) ?? 0) > 1)
          out.set(row.request.id, { ok: false, message: t("apiCatalog.capabilityAttach.keyTaken") });
        else out.set(row.request.id, { ok: true });
      } else {
        const capability = capabilityById.get(choice.value);
        const missing = capability ? matchCapability(capability, row.proposal).missing : [];
        out.set(row.request.id, missing.length > 0 ? { ok: false, missing } : { ok: true });
      }
    }
    return out;
  }, [choices, rows, existingKeys, capabilityById, t]);

  const ready = rows.filter((row) => status.get(row.request.id)?.ok);

  function proposeAll() {
    const taken = new Set(existingKeys);
    const next: Record<string, Choice> = {};
    for (const row of rows) {
      const cle = suggestKey(row, taken);
      taken.add(cle);
      next[row.request.id] = { value: NEW, cle };
    }
    setChoices(next);
  }

  async function onAttach() {
    try {
      const res = await attach.mutateAsync({
        solutionId,
        items: ready.map((row) => {
          const choice = choices[row.request.id];
          if (choice.value === NEW) {
            return {
              requestId: row.request.id,
              create: { cle: choice.cle, label: row.request.nom, kind: row.proposal.kind, contract: { fields: row.proposal.fields } },
              extraction: row.proposal.extraction,
            };
          }
          const capability = capabilityById.get(choice.value)!;
          return { requestId: row.request.id, capabilityId: capability.id, extraction: matchCapability(capability, row.proposal).extraction };
        }),
      });
      toast.success(t("apiCatalog.capabilityAttach.success", { count: res.attached, created: res.created }));
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, "apiCatalog.capabilityAttach.failed"));
    }
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="space-y-1 rounded-md border bg-muted/30 p-2.5 text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <Sparkles className="size-4 text-primary" /> {t("apiCatalog.capabilityAttach.title")}
          </p>
          <p className="text-xs text-muted-foreground">{t("apiCatalog.capabilityAttach.description")}</p>
          {withoutExample > 0 && (
            <p className="text-xs text-muted-foreground">{t("apiCatalog.capabilityAttach.withoutExample", { count: withoutExample })}</p>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("apiCatalog.capabilityAttach.none")}</p>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t("apiCatalog.capabilityAttach.count", { count: rows.length })}</span>
              <span className="flex gap-2">
                <button type="button" className="underline-offset-2 hover:underline" onClick={proposeAll}>
                  {t("apiCatalog.capabilityAttach.proposeAll")}
                </button>
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => setChoices({})}>
                  {t("apiCatalog.capabilityAttach.clear")}
                </button>
              </span>
            </div>
            <div className="min-h-40 flex-1 divide-y overflow-y-auto rounded-md border">
              {rows.map((row) => (
                <AttachRow
                  key={row.request.id}
                  row={row}
                  choice={choices[row.request.id]}
                  status={status.get(row.request.id)}
                  capabilities={capabilities}
                  onChange={setChoice}
                  suggest={() => {
                    const taken = new Set([...existingKeys, ...Object.values(choices).filter((c) => c.value === NEW).map((c) => c.cle)]);
                    return suggestKey(row, taken);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("apiCatalog.capabilityAttach.skip")}
        </Button>
        <Button type="button" disabled={ready.length === 0 || attach.isPending} onClick={onAttach}>
          {t("apiCatalog.capabilityAttach.submit", { count: ready.length })}
        </Button>
      </DialogFooter>
    </>
  );
}

const AttachRow = memo(function AttachRow({
  row,
  choice,
  status,
  capabilities,
  onChange,
  suggest,
}: {
  row: Row;
  choice: Choice | undefined;
  status: { ok: boolean; message?: string; missing?: string[] } | undefined;
  capabilities: ApiCapability[];
  onChange: (id: string, choice: Choice) => void;
  suggest: () => string;
}) {
  const { t } = useTranslation();
  const { request, proposal } = row;
  const value = choice?.value ?? NONE;
  const shape = proposal.kind === "collection" ? t("apiCatalog.capabilityAttach.shapeList") : t("apiCatalog.capabilityAttach.shapeObject");

  return (
    <div className="space-y-1 px-2 py-1.5">
      <div className="flex items-center gap-2 text-sm">
        <MethodBadge method={request.method} />
        <span className="min-w-0 flex-1 truncate" title={request.nom}>
          {request.nom}
        </span>
        <span
          className="shrink-0 text-xs text-muted-foreground"
          title={proposal.fields.map((f) => `${f.cle} (${f.type})`).join(", ")}
        >
          {t("apiCatalog.capabilityAttach.detected", { count: proposal.fields.length, shape })}
          {proposal.extraction.rootPath && <code className="ml-1">{proposal.extraction.rootPath}</code>}
        </span>
        <select
          aria-label={t("apiCatalog.capabilityAttach.choiceLabel", { name: request.nom })}
          value={value}
          onChange={(e) => onChange(request.id, { value: e.target.value, cle: e.target.value === NEW ? (choice?.cle || suggest()) : "" })}
          className="h-7 w-52 shrink-0 rounded-md border border-input bg-transparent px-1.5 text-xs dark:bg-input/30"
        >
          <option value={NONE}>{t("apiCatalog.capabilityAttach.noCapability")}</option>
          <option value={NEW}>{t("apiCatalog.capabilityAttach.newCapability")}</option>
          {capabilities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({c.cle})
            </option>
          ))}
        </select>
      </div>
      {value === NEW && (
        <div className="flex items-center gap-2 pl-12">
          <span className="shrink-0 text-xs text-muted-foreground">{t("apiCatalog.capabilityAttach.keyLabel")}</span>
          <Input
            value={choice?.cle ?? ""}
            onChange={(e) => onChange(request.id, { value: NEW, cle: e.target.value.trim() })}
            className={cn("h-7 max-w-xs font-mono text-xs", status && !status.ok && "border-destructive")}
          />
          {status?.message && <span className="text-xs text-destructive">{status.message}</span>}
        </div>
      )}
      {status?.missing && (
        <p className="pl-12 text-xs text-destructive">{t("apiCatalog.capabilityAttach.missing", { fields: status.missing.join(", ") })}</p>
      )}
    </div>
  );
});
