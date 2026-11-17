import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useConsole, type ConsoleLevel } from "@/contexts/console-context";
import { useIscEnvironments } from "@/hooks/useVisualizers";
import { useI18nMessage } from "@/lib/i18nMessage";
import type { IscCapabilityStatus } from "@/lib/visualizers";

const LEVEL: Record<IscCapabilityStatus["status"], ConsoleLevel> = { ok: "info", partial: "warn", missing: "warn", confirmation: "warn", notRun: "info", error: "error" };

/**
 * Journal des appels du visualiseur ISC dans la console (issue #3) : une entrée par appel au
 * tenant (capability, requête qui l'implémente, éléments lus, nombre d'appels, durée, erreur),
 * puis un résumé — la même forme que la supervision et les dashboards.
 */
export function useIscCallLog(environnementId: string) {
  const { t } = useTranslation();
  const tMessage = useI18nMessage();
  const { push } = useConsole();
  const { data: envs } = useIscEnvironments();
  const env = envs?.find((e) => e.id === environnementId);
  const source = env ? `${env.clientNom} · ${env.classification} (${env.nomTenant}) · ${t("nav.iscIdentity")}` : t("nav.iscIdentity");
  const text = useCallback((m: IscCapabilityStatus["message"]) => (m === undefined ? "" : typeof m === "string" ? m : tMessage(m)), [tMessage]);

  /** `what` : l'action (« Chargement du modèle », « Balayage du profil Employees »…). */
  const logCalls = useCallback(
    (what: string, trace: IscCapabilityStatus[] | undefined, summary?: string) => {
      // « Non exécuté » : appel que ce chargement n'a pas eu à faire — ce n'est pas un appel, rien à journaliser.
      for (const s of (trace ?? []).filter((x) => x.status !== "notRun")) {
        const failures = (s.failures ?? []).map((f) => `${f.sourceName}: ${text(f.message)}${f.httpStatus ? ` (HTTP ${f.httpStatus})` : ""}`);
        push({
          level: LEVEL[s.status] ?? "info",
          source,
          message: `${what} — ${s.cle}${s.implementedBy ? ` (${s.implementedBy})` : ""}${s.status !== "ok" ? ` — ${text(s.message) || t(`visualizer.isc.console.status.${s.status}`)}` : ""}`,
          detail:
            [
              t("visualizer.isc.console.calls", { count: s.calls }),
              s.status === "ok" || s.count ? t("apiCatalog.runner.itemCount", { count: s.count }) : null,
              s.truncated ? t("visualizer.isc.console.truncated") : null,
              `${s.durationMs} ms`,
              ...failures,
            ]
              .filter(Boolean)
              .join(" · ") || undefined,
        });
      }
      const failed = (trace ?? []).filter((s) => s.status === "error" || s.status === "partial").length;
      push({
        level: failed ? "warn" : "success",
        source,
        message: summary ?? t("visualizer.isc.console.done", { what, count: (trace ?? []).reduce((n, s) => n + s.calls, 0) }),
        detail: failed ? t("visualizer.isc.console.failed", { count: failed }) : undefined,
      });
    },
    [push, source, t, text]
  );

  /** Échec d'une action entière (erreur renvoyée par Identity Hub) : une entrée d'erreur. */
  const logFailure = useCallback((what: string, message: string) => push({ level: "error", source, message: `${what} — ${message}` }), [push, source]);

  return { logCalls, logFailure };
}

/** Réponses déjà journalisées (clé + instant de la réponse) : un remontage ne les rejournalise pas. */
const logged = new Set<string>();
export function logOnce(key: string, at: number, fn: () => void) {
  if (!at) return;
  const k = `${key}@${at}`;
  if (logged.has(k)) return;
  logged.add(k);
  if (logged.size > 2000) logged.clear();
  fn();
}
