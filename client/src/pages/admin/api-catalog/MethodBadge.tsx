import { cn } from "@/lib/utils";
import type { ApiMethod } from "@/lib/types";

/** Couleur par méthode HTTP, alignée sur les conventions Postman (GET vert, POST bleu, DELETE rouge…). */
const METHOD_CLASSES: Record<ApiMethod, string> = {
  GET: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  HEAD: "bg-slate-500/10 text-slate-600 dark:text-slate-400",
  POST: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  PUT: "bg-amber-500/10 text-amber-700 dark:text-amber-500",
  PATCH: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  DELETE: "bg-red-500/10 text-red-700 dark:text-red-400",
};

export function MethodBadge({ method, className }: { method: ApiMethod; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded px-1.5 py-0.5 font-mono text-[0.65rem] font-semibold leading-none",
        METHOD_CLASSES[method],
        className
      )}
    >
      {method}
    </span>
  );
}
