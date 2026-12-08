import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { runEnvHealthCheck, runGlobalHealthCheck } from "@/lib/api";
import { useApiErrorMessage, useI18nMessage } from "@/lib/i18nMessage";
import type { DashboardSource, HealthReport, HealthStatus } from "@/lib/types";

export type ConsoleLevel = "info" | "success" | "warn" | "error";

export type ConsoleEntry = {
  id: string;
  ts: number;
  level: ConsoleLevel;
  /** Contexte court, ex: nom du client / environnement. */
  source?: string;
  message: string;
  detail?: string;
};

const STATUS_LEVEL: Record<HealthStatus, ConsoleLevel> = {
  ok: "success",
  unverified: "warn",
  auth_failed: "error",
  unreachable: "error",
  error: "error",
};

type ConsoleContextValue = {
  entries: ConsoleEntry[];
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  unreadErrors: number;
  push: (entry: Omit<ConsoleEntry, "id" | "ts">) => void;
  /**
   * Journalise les SOURCES d'une exécution de dashboard/widget/supervision : une entrée par
   * capability réellement appelée (dédupliquée côté serveur), plus un résumé. C'est le point
   * de passage commun qui uniformise la traçabilité de tous les runners de l'app avec le
   * health check — sans lui, une exécution de dashboard n'apparaît nulle part dans la console.
   */
  logSources: (sources: DashboardSource[], groupLabel: string) => void;
  clear: () => void;
  /** Dernier rapport de santé par environnement : porte le résultat ET l'identité de l'environnement. */
  results: Record<string, HealthReport>;
  runningEnvIds: string[];
  isGlobalRunning: boolean;
  runEnvCheck: (environnementId: string) => Promise<HealthReport | null>;
  runGlobalCheck: (clientId?: string) => Promise<HealthReport[]>;
};

const ConsoleContext = createContext<ConsoleContextValue | null>(null);

const MAX_ENTRIES = 500;

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const apiErrorMessage = useApiErrorMessage();
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [unreadErrors, setUnreadErrors] = useState(0);
  const [results, setResults] = useState<Record<string, HealthReport>>({});
  const [runningEnvIds, setRunningEnvIds] = useState<string[]>([]);
  const [isGlobalRunning, setIsGlobalRunning] = useState(false);
  const counter = useRef(0);
  const openRef = useRef(isOpen);
  openRef.current = isOpen;

  const push = useCallback((entry: Omit<ConsoleEntry, "id" | "ts">) => {
    counter.current += 1;
    const full: ConsoleEntry = { ...entry, id: `${Date.now()}-${counter.current}`, ts: Date.now() };
    setEntries((prev) => {
      const next = [...prev, full];
      return next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next;
    });
    if (entry.level === "error" && !openRef.current) setUnreadErrors((prev) => prev + 1);
  }, []);

  const setOpen = useCallback((open: boolean) => {
    setIsOpen(open);
    if (open) setUnreadErrors(0);
  }, []);

  const clear = useCallback(() => {
    setEntries([]);
    setUnreadErrors(0);
  }, []);

  /** Journalise un rapport (étapes + résumé) et mémorise son résultat pour les badges. */
  const logReport = useCallback(
    (report: HealthReport) => {
      const source =
        [report.clientNom, report.solutionNom].filter(Boolean).join(" · ") +
        (report.classification ? ` (${report.classification})` : "");
      for (const step of report.result.steps) {
        push({
          level: step.ok ? "info" : "error",
          source,
          message: tMessage(step.label),
          detail: [step.detail ? tMessage(step.detail) : null, step.durationMs != null ? `${step.durationMs} ms` : null]
            .filter(Boolean)
            .join(" · "),
        });
      }
      push({
        level: STATUS_LEVEL[report.result.status],
        source,
        message: tMessage(report.result.message),
        detail: `${t(`healthCheck.status.${report.result.status}`)} · ${report.result.durationMs} ms`,
      });
      setResults((prev) => ({ ...prev, [report.environnementId]: report }));
    },
    [push, t, tMessage]
  );

  const logSources = useCallback(
    (sources: DashboardSource[], groupLabel: string) => {
      for (const source of sources) {
        if (!source.covered) {
          push({
            level: "warn",
            source: groupLabel,
            message: t("dashboards.console.uncovered", { key: source.capabilityKey }),
          });
          continue;
        }
        const level: ConsoleLevel =
          source.status === "ok" ? "success" : source.status === "confirmation_required" ? "warn" : "error";
        const detail = [
          source.itemCount !== undefined ? t("apiCatalog.runner.itemCount", { count: source.itemCount }) : null,
          source.itemErrors ? t("dashboards.console.itemErrors", { count: source.itemErrors }) : null,
          source.durationMs != null ? `${source.durationMs} ms` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        push({
          level,
          source: groupLabel,
          message: `${source.capabilityKey} — ${source.message ? tMessage(source.message) : source.status}`,
          detail: detail || undefined,
        });
      }
      const failures = sources.filter((s) => s.covered && s.status !== "ok" && s.status !== "confirmation_required").length;
      push({
        level: failures > 0 ? "error" : "success",
        source: groupLabel,
        message: t("dashboards.console.done", { total: sources.length, failures }),
      });
    },
    [push, t, tMessage]
  );

  const runEnvCheck = useCallback(
    async (environnementId: string): Promise<HealthReport | null> => {
      setRunningEnvIds((prev) => [...prev, environnementId]);
      try {
        const report = await runEnvHealthCheck(environnementId);
        logReport(report);
        return report;
      } catch (err) {
        const message = apiErrorMessage(err, "healthCheck.runFailed");
        push({ level: "error", message });
        toast.error(message);
        return null;
      } finally {
        setRunningEnvIds((prev) => prev.filter((id) => id !== environnementId));
      }
    },
    [apiErrorMessage, logReport, push, t]
  );

  const runGlobalCheck = useCallback(
    async (clientId?: string): Promise<HealthReport[]> => {
      setIsGlobalRunning(true);
      push({ level: "info", message: t("healthCheck.globalStart") });
      try {
        const reports = await runGlobalHealthCheck(clientId);
        if (reports.length === 0) {
          push({ level: "warn", message: t("healthCheck.noEnvironments") });
          return reports;
        }
        reports.forEach(logReport);
        const failures = reports.filter((r) => r.result.status !== "ok" && r.result.status !== "unverified").length;
        push({
          level: failures > 0 ? "error" : "success",
          message: t("healthCheck.globalDone", { total: reports.length, failures }),
        });
        if (failures > 0) toast.error(t("healthCheck.globalDone", { total: reports.length, failures }));
        else toast.success(t("healthCheck.globalAllOk", { total: reports.length }));
        return reports;
      } catch (err) {
        const message = apiErrorMessage(err, "healthCheck.runFailed");
        push({ level: "error", message });
        toast.error(message);
        return [];
      } finally {
        setIsGlobalRunning(false);
      }
    },
    [apiErrorMessage, logReport, push, t]
  );

  const value = useMemo(
    () => ({
      entries,
      isOpen,
      setOpen,
      unreadErrors,
      push,
      logSources,
      clear,
      results,
      runningEnvIds,
      isGlobalRunning,
      runEnvCheck,
      runGlobalCheck,
    }),
    [
      entries,
      isOpen,
      setOpen,
      unreadErrors,
      push,
      logSources,
      clear,
      results,
      runningEnvIds,
      isGlobalRunning,
      runEnvCheck,
      runGlobalCheck,
    ]
  );

  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole() {
  const ctx = useContext(ConsoleContext);
  if (!ctx) throw new Error("useConsole must be used within a ConsoleProvider");
  return ctx;
}
