import { cn } from "@/lib/utils";

/** Code d'une règle, les lectures reconnues surlignées (les appels non résolus en orange). */
export function RuleSourceView({
  source,
  inputs,
  dynamic,
  className,
}: {
  source: string;
  inputs: { span: [number, number] }[];
  dynamic: { span: [number, number] }[];
  className?: string;
}) {
  const marks = [...inputs.map((i) => ({ span: i.span, dyn: false })), ...dynamic.map((d) => ({ span: d.span, dyn: true }))]
    .filter((m) => Array.isArray(m.span))
    .sort((a, b) => a.span[0] - b.span[0]);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  for (const [k, m] of marks.entries()) {
    if (m.span[0] < pos) continue;
    parts.push(source.slice(pos, m.span[0]));
    parts.push(
      <mark key={k} className={cn("rounded px-0.5", m.dyn ? "bg-amber-200/70 dark:bg-amber-500/30" : "bg-primary/15 text-foreground")}>
        {source.slice(m.span[0], m.span[1])}
      </mark>
    );
    pos = m.span[1];
  }
  parts.push(source.slice(pos));
  return (
    <pre className={cn("max-h-80 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre", className)}>{parts}</pre>
  );
}
