import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp, Terminal, Trash2, X } from "lucide-react";
import { useConsole, type ConsoleLevel } from "@/contexts/console-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const LEVEL_DOT: Record<ConsoleLevel, string> = {
  info: "bg-muted-foreground",
  success: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-destructive",
};

const LEVEL_TEXT: Record<ConsoleLevel, string> = {
  info: "text-foreground",
  success: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-500",
  error: "text-destructive",
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString();
}

export function ConsoleFooter() {
  const { t } = useTranslation();
  const { entries, isOpen, setOpen, unreadErrors, clear } = useConsole();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll vers le bas à chaque nouvelle entrée quand la console est ouverte.
  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, isOpen]);

  return (
    <div className="shrink-0 border-t bg-card">
      <div className="flex h-9 items-center gap-2 px-3">
        <button
          type="button"
          onClick={() => setOpen(!isOpen)}
          aria-expanded={isOpen}
          className="flex flex-1 items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Terminal aria-hidden className="size-4 text-muted-foreground" />
          <span>{t("console.title")}</span>
          {entries.length > 0 && (
            <span className="rounded-full bg-muted px-1.5 text-xs text-muted-foreground">{entries.length}</span>
          )}
          {!isOpen && unreadErrors > 0 && (
            <span className="rounded-full bg-destructive px-1.5 text-xs font-semibold text-white">{unreadErrors}</span>
          )}
        </button>
        {entries.length > 0 && (
          <Button type="button" variant="ghost" size="icon-xs" onClick={clear} title={t("console.clear")} aria-label={t("console.clear")}>
            <Trash2 />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => setOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-label={t(isOpen ? "console.collapse" : "console.expand")}
          title={t(isOpen ? "console.collapse" : "console.expand")}
        >
          {isOpen ? <ChevronDown /> : <ChevronUp />}
        </Button>
      </div>

      {isOpen && (
        <div className="relative">
          <div ref={scrollRef} className="h-56 overflow-y-auto border-t bg-background/60 px-3 py-2 font-mono text-xs">
            {entries.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">{t("console.empty")}</p>
            ) : (
              <ul className="space-y-0.5">
                {entries.map((e) => (
                  <li key={e.id} className="flex items-start gap-2 leading-relaxed">
                    <span className={cn("mt-1.5 block size-1.5 shrink-0 rounded-full", LEVEL_DOT[e.level])} aria-hidden />
                    <span className="shrink-0 text-muted-foreground/70 tabular-nums">{formatTime(e.ts)}</span>
                    {e.source && <span className="shrink-0 text-muted-foreground">[{e.source}]</span>}
                    <span className={cn("min-w-0 break-words", LEVEL_TEXT[e.level])}>
                      {e.message}
                      {e.detail && <span className="text-muted-foreground"> — {e.detail}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="absolute right-2 top-2"
            onClick={() => setOpen(false)}
            title={t("console.close")}
          >
            <X />
          </Button>
        </div>
      )}
    </div>
  );
}
