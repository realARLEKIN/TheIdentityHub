import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { getEnvValues, saveEnvValues, type EnvValues } from "@/lib/comparator";
import { cn } from "@/lib/utils";

/**
 * Valeurs propres à chaque environnement, saisies côte à côte pour la paire comparée : un nom, sa
 * valeur à gauche et à droite (ex. apiHost = api-dev.domain.com / api.domain.com). Le serveur les
 * remplace par `{{nom}}` à la comparaison et les traduit à l'alignement.
 */

type Line = { key: number; name: string; left: string; right: string };
let seq = 0;
const toLines = (l: EnvValues, r: EnvValues): Line[] =>
  [...new Set([...Object.keys(l), ...Object.keys(r)])].sort((a, b) => a.localeCompare(b)).map((name) => ({ key: seq++, name, left: l[name] ?? "", right: r[name] ?? "" }));
const fromLines = (lines: Line[], side: "left" | "right"): EnvValues =>
  Object.fromEntries(lines.filter((x) => x.name.trim() && x[side].trim()).map((x) => [x.name.trim(), x[side].trim()]));

export function ValuesView({ leftId, rightId, leftLabel, rightLabel, onSaved }: { leftId: string; rightId: string; leftLabel: string; rightLabel: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const qc = useQueryClient();
  const ids = [leftId, rightId].filter(Boolean);
  const query = useQuery({ queryKey: ["comparator", "values", ...ids], queryFn: () => getEnvValues(ids), enabled: ids.length === 2 });
  const [lines, setLines] = useState<Line[]>([]);
  useEffect(() => {
    if (query.data) setLines(toLines(query.data[leftId] ?? {}, query.data[rightId] ?? {}));
  }, [query.data, leftId, rightId]);
  const [saving, setSaving] = useState(false);
  const edit = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function save() {
    setSaving(true);
    try {
      await Promise.all([saveEnvValues(leftId, fromLines(lines, "left")), saveEnvValues(rightId, fromLines(lines, "right"))]);
      await qc.invalidateQueries({ queryKey: ["comparator", "values"] });
      toast.success(t("comparator.values.saved"));
      onSaved();
    } catch (err) {
      toast.error(apiError(err, "comparator.errors.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  if (ids.length < 2) return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t("comparator.values.pickBoth")}</p>;
  return (
    <div className="max-w-5xl space-y-3 overflow-auto rounded-lg border bg-card p-3">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">{t("comparator.values.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("comparator.values.intro")}</p>
      </div>
      {query.isLoading ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
      ) : query.error ? (
        <p className="text-sm text-destructive">{apiError(query.error, "comparator.values.loadFailed")}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="w-44 py-1 pr-2 font-medium">{t("comparator.values.name")}</th>
                  <Side side="left" label={leftLabel} />
                  <Side side="right" label={rightLabel} />
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-3 text-muted-foreground">
                      {t("comparator.values.empty")}
                    </td>
                  </tr>
                )}
                {lines.map((x) => (
                  <tr key={x.key}>
                    <td className="py-1 pr-2">
                      <Input aria-label={t("comparator.values.name")} placeholder={t("comparator.values.namePlaceholder")} value={x.name} onChange={(e) => edit(x.key, { name: e.target.value })} className="h-7 font-mono text-xs" />
                    </td>
                    <td className="py-1 pr-2">
                      <Input aria-label={`${x.name} — ${leftLabel}`} placeholder={t("comparator.values.valuePlaceholder")} value={x.left} onChange={(e) => edit(x.key, { left: e.target.value })} className="h-7 font-mono text-xs" />
                    </td>
                    <td className="py-1 pr-2">
                      <Input aria-label={`${x.name} — ${rightLabel}`} placeholder={t("comparator.values.valuePlaceholder")} value={x.right} onChange={(e) => edit(x.key, { right: e.target.value })} className="h-7 font-mono text-xs" />
                    </td>
                    <td>
                      <Button variant="ghost" size="icon-sm" aria-label={t("comparator.values.remove", { name: x.name })} onClick={() => setLines((ls) => ls.filter((y) => y.key !== x.key))}>
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{t("comparator.values.hint")}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { key: seq++, name: "", left: "", right: "" }])}>
              <Plus /> {t("comparator.values.add")}
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} {t("comparator.values.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Side({ side, label }: { side: "left" | "right"; label: string }) {
  const { t } = useTranslation();
  return (
    <th className="py-1 pr-2 font-medium">
      <span className={cn("mr-1 text-[11px] font-semibold tracking-wider uppercase", side === "left" ? "text-teal-700 dark:text-teal-400" : "text-indigo-700 dark:text-indigo-400")}>{t(`comparator.${side}`)}</span>
      <span className="text-muted-foreground">{label}</span>
    </th>
  );
}
