import type { ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
// Lanceur partagé avec le CLI Claude, chargé à l'usage : ce module reste importable sans la
// configuration du serveur (tests des fonctions pures ci-dessous).
const pont = () => import("./claudeCli.service");
import { ClaudeCliError, type ClaudeErrorCode, type ClaudeTurn } from "./providerTypes";

/**
 * Pont vers le CLI Codex d'OpenAI (`codex`), pour utiliser un abonnement ChatGPT (Plus, Pro,
 * Team…) SANS clé d'API : `codex login` → « Sign in with ChatGPT », et chaque message consomme
 * l'usage Codex inclus dans l'abonnement — exactement comme le CLI Claude avec un compte Claude.
 *
 * Codex est un agent de code : il est lancé ici en mode le plus fermé possible, pour ne servir
 * QUE de modèle de langage :
 *  - `--sandbox read-only`, dossier de travail vide propre à l'application (`-C`),
 *    `--ignore-user-config` (ni MCP, ni profils, ni réglages de l'utilisateur), `--ephemeral`
 *    (rien d'écrit dans l'historique de Codex), `project_doc_max_bytes=0` (aucun AGENTS.md lu) ;
 *  - outils coupés : shell (`features.shell_tool`, `features.unified_exec`), images, génération
 *    d'images, sous-agents, mémoires, plan ; recherche web seulement si l'accès web est activé ;
 *  - `model_instructions_file` : le prompt système de l'assistant REMPLACE les instructions
 *    d'agent de code de Codex.
 * Le format JSONL de `codex exec --json` a changé au fil des versions : la lecture accepte la
 * forme « item.* » actuelle et la forme « msg » plus ancienne.
 */

const DELAI_MAX_MS = 5 * 60_000;

/** Réglages qui ferment Codex (exportés pour les tests et la documentation). */
export function argumentsCodex(o: { fichierSysteme: string; dossierTravail: string; modele: string; web: boolean }): string[] {
  const c = (kv: string) => ["-c", kv];
  return [
    "exec",
    "--json",
    "--ephemeral",
    "--ignore-user-config",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "-C",
    o.dossierTravail,
    ...c(`model_instructions_file=${JSON.stringify(o.fichierSysteme)}`),
    ...c("features.shell_tool=false"),
    ...c("features.unified_exec=false"),
    ...c("features.view_image=false"),
    ...c("features.image_generation=false"),
    ...c("features.multi_agent=false"),
    ...c("features.memories=false"),
    ...c("tools.update_plan.enabled=false"),
    ...c("project_doc_max_bytes=0"),
    ...c(`web_search=${o.web ? '"live"' : '"disabled"'}`),
    ...(o.modele.trim() ? ["-m", o.modele.trim()] : []),
    "-", // la conversation arrive sur l'entrée standard (trop longue pour une ligne de commande)
  ];
}

export function classerErreurCodex(texte: string): ClaudeErrorCode {
  const t = texte.toLowerCase();
  if (/not logged in|please log in|codex login|unauthori[sz]ed|401|invalid api key|token.*(expired|invalid)|sign in/.test(t)) return "not_logged_in";
  if (/usage limit|rate limit|limit reached|429|quota/.test(t)) return "rate_limited";
  return "failed";
}

/** Lecture d'un événement JSONL de `codex exec --json` (formes actuelle et ancienne). */
export function lireEvenementCodex(
  evt: Record<string, unknown>,
  etat: { texte: string; parItem: Map<string, string> },
  cb: { onDelta: (t: string) => void; onTool?: (tool: { name: string; detail: string }) => void }
): { erreur?: string } {
  const ajouter = (t: string) => {
    if (!t) return;
    // Nouveau message après une recherche : séparé du texte déjà reçu.
    if (etat.texte.trim() && !etat.texte.endsWith("\n\n") && !etat.parItem.size) {
      const sep = etat.texte.endsWith("\n") ? "\n" : "\n\n";
      etat.texte += sep;
      cb.onDelta(sep);
    }
    etat.texte += t;
    cb.onDelta(t);
  };
  const type = String(evt.type ?? "");
  const item = evt.item as Record<string, unknown> | undefined;

  // Forme actuelle : thread.started / turn.started / item.(started|updated|completed) / turn.(completed|failed) / error
  if (item && /^item\./.test(type)) {
    const itype = String(item.type ?? "");
    const id = String(item.id ?? "");
    if (itype === "agent_message" || itype === "assistant_message") {
      const text = typeof item.text === "string" ? item.text : "";
      // Texte cumulé (item.updated puis item.completed) : seul le nouveau morceau est relayé.
      const deja = etat.parItem.get(id) ?? "";
      if (text.startsWith(deja) && text.length > deja.length) {
        if (!deja) {
          const before = etat.parItem.size;
          etat.parItem.set(id, "");
          if (before === 0 && etat.texte.trim()) {
            const sep = etat.texte.endsWith("\n") ? "\n" : "\n\n";
            etat.texte += sep;
            cb.onDelta(sep);
          }
        }
        const nouveau = text.slice(deja.length);
        etat.texte += nouveau;
        cb.onDelta(nouveau);
        etat.parItem.set(id, text);
      }
      if (type === "item.completed") etat.parItem.delete(id);
    } else if (itype === "web_search" && type !== "item.completed") {
      const q = typeof item.query === "string" ? item.query : "";
      if (q) cb.onTool?.({ name: "WebSearch", detail: q });
    } else if (itype === "error" && typeof item.message === "string") {
      return { erreur: item.message };
    }
    return {};
  }
  if (type === "turn.failed") {
    const e = evt.error as Record<string, unknown> | undefined;
    return { erreur: typeof e?.message === "string" ? e.message : "Échec du tour Codex" };
  }
  if (type === "error") return { erreur: typeof evt.message === "string" ? evt.message : "Erreur Codex" };

  // Forme ancienne : { id, msg: { type, … } }
  const msg = evt.msg as Record<string, unknown> | undefined;
  if (msg) {
    const mtype = String(msg.type ?? "");
    if (mtype === "agent_message_delta" && typeof msg.delta === "string") {
      etat.parItem.set("legacy", (etat.parItem.get("legacy") ?? "") + msg.delta);
      etat.texte += msg.delta;
      cb.onDelta(msg.delta);
    } else if (mtype === "agent_message" && typeof msg.message === "string") {
      // Message complet : relayé seulement s'il n'a pas déjà été reçu en morceaux.
      const recu = etat.parItem.get("legacy") ?? "";
      if (!recu) ajouter(msg.message);
      else if (msg.message.startsWith(recu) && msg.message.length > recu.length) {
        const reste = msg.message.slice(recu.length);
        etat.texte += reste;
        cb.onDelta(reste);
      }
      etat.parItem.delete("legacy");
    } else if (mtype === "web_search_begin" || mtype === "web_search_end") {
      const q = typeof msg.query === "string" ? msg.query : "";
      if (q && mtype === "web_search_begin") cb.onTool?.({ name: "WebSearch", detail: q });
    } else if (mtype === "error" || mtype === "stream_error") {
      return { erreur: typeof msg.message === "string" ? msg.message : "Erreur Codex" };
    }
  }
  return {};
}

export type CodexStreamOptions = {
  cheminCli: string;
  modele: string;
  systemPrompt: string;
  tours: ClaudeTurn[];
  onDelta: (texte: string) => void;
  web?: { domains: string[] } | null;
  onTool?: (tool: { name: string; detail: string }) => void;
  signal?: AbortSignal;
};

const executable = (chemin: string) => chemin.trim() || "codex";

/** Envoie la conversation au CLI Codex et relaie la réponse. Résout avec le texte complet. */
export async function streamCodex(opts: CodexStreamOptions): Promise<string> {
  const { composerMessage, dossierAssistant, lancer } = await pont();
  const dir = dossierAssistant();
  // Dossier de travail VIDE, réservé à Codex : rien à lire, même en lecture seule.
  const travail = path.join(dir, "codex-workdir");
  fs.mkdirSync(travail, { recursive: true });
  const fichierSysteme = path.join(dir, `codex-system-${crypto.randomUUID()}.md`);
  fs.writeFileSync(fichierSysteme, opts.systemPrompt, "utf8");
  const args = argumentsCodex({ fichierSysteme, dossierTravail: travail, modele: opts.modele, web: Boolean(opts.web) });

  try {
    return await new Promise<string>((resolve, reject) => {
      let enfant: ChildProcess;
      try {
        enfant = lancer(executable(opts.cheminCli), args, travail);
      } catch (err) {
        reject(new ClaudeCliError("cli_not_found", err instanceof Error ? err.message : String(err)));
        return;
      }
      let termine = false;
      const finir = (fn: () => void) => {
        if (termine) return;
        termine = true;
        clearTimeout(minuteur);
        opts.signal?.removeEventListener("abort", surAbandon);
        fn();
      };
      const surAbandon = () => {
        enfant.kill();
        finir(() => reject(new ClaudeCliError("aborted", "Génération interrompue")));
      };
      const minuteur = setTimeout(() => {
        enfant.kill();
        finir(() => reject(new ClaudeCliError("timeout", "Le CLI Codex n'a pas répondu à temps")));
      }, DELAI_MAX_MS);
      if (opts.signal?.aborted) return surAbandon();
      opts.signal?.addEventListener("abort", surAbandon);

      const etat = { texte: "", parItem: new Map<string, string>() };
      let erreur: string | null = null;
      let tampon = "";
      let stderr = "";
      const ligne = (l: string) => {
        if (!l.trim()) return;
        try {
          const r = lireEvenementCodex(JSON.parse(l), etat, opts);
          if (r.erreur) erreur = r.erreur;
        } catch {
          /* ligne de diagnostic hors JSON */
        }
      };
      enfant.stdout?.setEncoding("utf8");
      enfant.stdout?.on("data", (m: string) => {
        tampon += m;
        let i: number;
        while ((i = tampon.indexOf("\n")) >= 0) {
          ligne(tampon.slice(0, i));
          tampon = tampon.slice(i + 1);
        }
      });
      enfant.stderr?.on("data", (d) => (stderr += d));
      enfant.on("error", (err: NodeJS.ErrnoException) =>
        finir(() => reject(new ClaudeCliError(err.code === "ENOENT" ? "cli_not_found" : "failed", err.code === "ENOENT" ? "CLI Codex introuvable" : err.message)))
      );
      enfant.on("close", (code) => {
        ligne(tampon);
        finir(() => {
          if (erreur && !etat.texte.trim()) return reject(new ClaudeCliError(classerErreurCodex(erreur), erreur));
          if (code === 0 || etat.texte.trim()) return resolve(etat.texte);
          const message = stderr.trim() || erreur || `Le CLI Codex s'est arrêté (code ${code})`;
          if (/not recognized|n'est pas reconnu|not found|introuvable/i.test(message)) return reject(new ClaudeCliError("cli_not_found", message));
          reject(new ClaudeCliError(classerErreurCodex(message), message));
        });
      });
      enfant.stdin?.end(composerMessage(opts.tours), "utf8");
    });
  } finally {
    fs.rm(fichierSysteme, { force: true }, () => undefined);
  }
}

export type CodexStatus = { installe: boolean; version: string | null; connecte: boolean; methode: string | null; erreur: string | null };

/** Interprète `codex login status` (« Logged in using ChatGPT », « … an API key », « Not logged in »). */
export function lireStatutLogin(sortie: string): { connecte: boolean; methode: string | null } {
  const t = sortie.toLowerCase();
  if (/not logged in|no credentials|not signed in/.test(t)) return { connecte: false, methode: null };
  if (/chatgpt/.test(t)) return { connecte: true, methode: "chatgpt" };
  if (/api key/.test(t)) return { connecte: true, methode: "api_key" };
  if (/logged in/.test(t)) return { connecte: true, methode: null };
  return { connecte: false, methode: null };
}

async function executerCourt(chemin: string, args: string[], delaiMs = 20_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { lancer } = await pont();
  return new Promise((resolve, reject) => {
    let enfant: ChildProcess;
    try {
      enfant = lancer(executable(chemin), args);
    } catch (err) {
      reject(err);
      return;
    }
    let stdout = "";
    let stderr = "";
    const minuteur = setTimeout(() => enfant.kill(), delaiMs);
    enfant.stdout?.on("data", (d) => (stdout += d));
    enfant.stderr?.on("data", (d) => (stderr += d));
    enfant.stdin?.end();
    enfant.on("error", (err) => {
      clearTimeout(minuteur);
      reject(err);
    });
    enfant.on("close", (code) => {
      clearTimeout(minuteur);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Le CLI Codex répond-il, et est-il connecté (de préférence avec ChatGPT) ? */
export async function statutCodex(cheminCli: string): Promise<CodexStatus> {
  let version: string | null = null;
  try {
    const v = await executerCourt(cheminCli, ["--version"]);
    if (v.code !== 0) return { installe: false, version: null, connecte: false, methode: null, erreur: (v.stderr || v.stdout).trim() || null };
    version = v.stdout.trim().split(/\r?\n/)[0] || null;
  } catch (err) {
    return { installe: false, version: null, connecte: false, methode: null, erreur: err instanceof Error ? err.message : String(err) };
  }
  try {
    const s = await executerCourt(cheminCli, ["login", "status"]);
    const { connecte, methode } = lireStatutLogin(`${s.stdout}\n${s.stderr}`);
    return { installe: true, version, connecte, methode, erreur: null };
  } catch (err) {
    return { installe: true, version, connecte: false, methode: null, erreur: err instanceof Error ? err.message : String(err) };
  }
}
