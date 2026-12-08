import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { Pause, Play, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FocusMode } from "./useWorkspace";

/**
 * Bandeau de focus, posé en haut du canevas pendant une sélection : ce qui est sélectionné,
 * « Estomper / Masquer les autres », combien d'éléments forment le lignage, et effacer.
 * Raccourcis : H bascule le mode, Échap efface.
 */
export function FocusBar({
  name,
  mode,
  kept,
  total,
  onMode,
  onClear,
  animate,
  onAnimate,
}: {
  name: string;
  mode: FocusMode;
  kept: number;
  total: number;
  onMode: (m: FocusMode) => void;
  onClear: () => void;
  animate: boolean;
  onAnimate: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-2">
      <div role="toolbar" aria-label={t("visualizer.isc.focus.label")} className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-full border bg-card py-1 pr-1 pl-3 text-sm shadow-lg">
        <span>
          {t("visualizer.isc.focus.on")} <b className="font-mono">{name}</b>
        </span>
        <ToggleGroup size="sm" className="rounded-full" value={mode} onValueChange={onMode} aria-label={t("visualizer.isc.focus.others")}>
          {(["dim", "hide"] as const).map((m) => (
            <ToggleGroupItem key={m} value={m} className="rounded-full px-3">
              {t(`visualizer.isc.focus.${m}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <span className="text-xs text-muted-foreground">
          {t(mode === "hide" ? "visualizer.isc.focus.countHide" : "visualizer.isc.focus.countDim", { kept, total })}
          <kbd className="ml-1.5 rounded border border-b-2 px-1 font-mono text-[11px]">H</kbd>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-pressed={animate}
          onClick={() => onAnimate(!animate)}
          title={t(animate ? "visualizer.isc.focus.stopFlow" : "visualizer.isc.focus.animateFlow")}
          aria-label={t(animate ? "visualizer.isc.focus.stopFlow" : "visualizer.isc.focus.animateFlow")}
          className={cn("rounded-full", animate ? "text-primary" : "text-muted-foreground")}
        >
          {animate ? <Pause className="size-4" /> : <Play className="size-4" />}
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onClear} title={t("visualizer.isc.focus.clear")} aria-label={t("visualizer.isc.focus.clear")} className="rounded-full text-muted-foreground">
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
