import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Point, PointStatus } from "@/lib/specifications/types";

const STATUS_CLASS: Record<PointStatus, string> = {
  toConfirm: "bg-warning/10 text-warning",
  confirmed: "bg-success/10 text-success",
  read: "bg-muted text-muted-foreground",
};

export function StatusChip({ status }: { status: PointStatus }) {
  const { t } = useTranslation();
  return (
    <Badge variant="secondary" className={STATUS_CLASS[status]}>
      {t(`specifications.status.${status}`)}
    </Badge>
  );
}

/**
 * Champ enregistré quand on le quitte, y compris si l'écran se ferme entre-temps (bulle refermée,
 * changement de section). `required` : une valeur vide n'est pas enregistrée, l'ancienne revient.
 */
export function CommitField({
  label,
  hideLabel,
  hint,
  value,
  onCommit,
  multiline,
  required,
  placeholder,
}: {
  label: string;
  /** Dans une grille : le libellé ne sert qu'aux lecteurs d'écran. */
  hideLabel?: boolean;
  hint?: string;
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const commit = () => {
    const next = text.trim();
    if (next === value) return setText(value);
    if (required && !next) return setText(value);
    onCommit(next);
  };
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => () => latest.current(), []);
  const props = {
    id,
    value: text,
    placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value),
    onBlur: commit,
    "aria-describedby": hint ? `${id}-hint` : undefined,
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      {multiline ? <Textarea rows={2} {...props} /> : <Input {...props} />}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** État d'un élément, question en suspens et personne qui peut y répondre. */
export function PointEditor({ value, onChange }: { value: Point; onChange: (patch: Partial<Point>) => void }) {
  const { t } = useTranslation();
  const open = value.status === "toConfirm";
  return (
    <div className="space-y-3">
      <ToggleGroup size="sm" className="w-full" aria-label={t("specifications.editor.status")} value={value.status} onValueChange={(status) => onChange({ status })}>
        {(["toConfirm", "read", "confirmed"] as const).map((s) => (
          <ToggleGroupItem key={s} value={s} className="px-1.5">
            {t(`specifications.status.${s}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {open && (
        <div className="space-y-3 rounded-md border border-warning/40 bg-warning/10 p-3">
          <CommitField multiline label={t("specifications.editor.question")} placeholder={t("specifications.editor.questionPlaceholder")} value={value.question} onCommit={(question) => onChange({ question })} />
          <CommitField label={t("specifications.editor.owner")} value={value.owner} onCommit={(owner) => onChange({ owner })} />
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ status: "confirmed" })}>
            <Check /> {t("specifications.editor.confirm")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Un petit tableau à saisir : une ligne par élément, des colonnes fixes. */
export function RowsEditor({ columns, rows, onChange }: { columns: string[]; rows: string[][]; onChange: (fn: (rows: string[][]) => string[][]) => void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex gap-2 pr-9 text-sm font-medium" aria-hidden>
        {columns.map((c) => (
          <span key={c} className="flex-1">{c}</span>
        ))}
      </div>
      {rows.map((row, i) => (
        <div key={i} className="flex items-start gap-2">
          {columns.map((c, j) => (
            <div key={c} className="min-w-0 flex-1">
              <CommitField hideLabel multiline label={t("specifications.contracts.cell", { column: c, row: i + 1 })} value={row[j] ?? ""} onCommit={(value) => onChange((all) => all.map((r, n) => (n === i ? columns.map((_, m) => (m === j ? value : (r[m] ?? ""))) : r)))} />
            </div>
          ))}
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("specifications.contracts.removeRow", { row: i + 1 })} onClick={() => onChange((all) => all.filter((_, n) => n !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange((all) => [...all, columns.map(() => "")])}>
        <Plus /> {t("specifications.contracts.addRow")}
      </Button>
    </div>
  );
}
