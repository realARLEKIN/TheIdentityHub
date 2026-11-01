import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { env } from "../../config/env";

/**
 * Pont vers le CLI Claude Code (`claude`), installé sur le poste du configurateur.
 *
 * Pourquoi le CLI plutôt que l'API Anthropic : c'est lui qui porte l'authentification. Une fois
 * `claude auth login` fait avec un compte Claude personnel (Pro / Max), chaque appel consomme
 * l'abonnement — aucune clé d'API à saisir ni à stocker ici. Si une clé est fournie plus tard
 * (`ANTHROPIC_API_KEY` dans l'environnement du poste), le CLI la prend d'office, sans rien changer
 * à ce code.
 *
 * Le CLI est lancé en mode le plus fermé possible : il ne sert QUE de modèle de langage.
 *  - `--tools` : aucun outil local — il ne peut ni lire de fichier, ni lancer de commande. Tout ce
 *    qu'il sait de l'application lui est donné dans le prompt système. Seule exception, quand
 *    l'accès web est activé (réglage) : WebSearch et WebFetch, ce dernier limité aux domaines
 *    autorisés — pour vérifier la documentation d'un éditeur, en lecture seule.
 *  - `--strict-mcp-config`, `--setting-sources ""`, `--disable-slash-commands` : il ignore les
 *    serveurs MCP, réglages et commandes de l'utilisateur, pour un comportement identique d'un
 *    poste à l'autre.
 *  - `--no-session-persistence` : rien n'est écrit dans l'historique de Claude Code ; la
 *    conversation est conservée par l'application, qui la rejoue à chaque tour.
 */

export type ClaudeErrorCode = "cli_not_found" | "not_logged_in" | "rate_limited" | "timeout" | "aborted" | "failed";

export class ClaudeCliError extends Error {
  constructor(
    public code: ClaudeErrorCode,
    message: string
  ) {
    super(message);
    this.name = "ClaudeCliError";
  }
}

/** Une réponse longue reste possible ; un CLI bloqué ne doit pas retenir le serveur indéfiniment. */
const DELAI_MAX_MS = 5 * 60_000;

/** Dossier de travail du CLI : vide et propre à l'application (aucun CLAUDE.md parasite). */
export function dossierAssistant(): string {
  const dir = path.join(path.dirname(path.resolve(env.UPLOAD_DIR)), "assistant");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Environnement transmis au CLI : celui du serveur, MOINS ses propres secrets. Le CLI n'a aucun
 * outil pour les lire, mais il n'a pas non plus de raison de les recevoir.
 */
function environnementEnfant(): NodeJS.ProcessEnv {
  const e = { ...process.env };
  for (const cle of ["MASTER_KEY", "ACCESS_TOKEN", "DATABASE_URL"]) delete e[cle];
  return e;
}

/** Guillemets pour `cmd.exe` — nos arguments sont des options et des chemins, sans guillemet. */
function citer(arg: string): string {
  return `"${arg.replace(/"/g, "")}"`;
}

/**
 * Lance l'exécutable. Sous Windows, une installation par npm fournit `claude.cmd`, que Node
 * refuse de lancer sans passer par `cmd.exe` ; l'installeur natif fournit `claude.exe`.
 */
function lancer(executable: string, args: string[]): ChildProcess {
  const options = { cwd: dossierAssistant(), env: environnementEnfant(), windowsHide: true };
  if (process.platform === "win32" && !/\.exe$/i.test(executable)) {
    const ligne = [executable, ...args].map(citer).join(" ");
    return spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${ligne}"`], {
      ...options,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(executable, args, options);
}

function executable(cheminCli: string): string {
  return cheminCli.trim() || "claude";
}

/** Exécution courte (version, statut d'authentification), sortie complète en retour. */
function executerCourt(cheminCli: string, args: string[], delaiMs = 20_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let enfant: ChildProcess;
    try {
      enfant = lancer(executable(cheminCli), args);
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

export type ClaudeStatus = {
  installe: boolean;
  version: string | null;
  connecte: boolean;
  /** "oauth_token" (abonnement Claude), "api_key"… tel que rapporté par le CLI. */
  methode: string | null;
  erreur: string | null;
};

/** Le CLI répond-il, et est-il connecté à un compte ? */
export async function statutClaude(cheminCli: string): Promise<ClaudeStatus> {
  let version: string | null = null;
  try {
    const v = await executerCourt(cheminCli, ["--version"]);
    // `cmd.exe` répond 1 (et non ENOENT) quand la commande est introuvable.
    if (v.code !== 0) return { installe: false, version: null, connecte: false, methode: null, erreur: (v.stderr || v.stdout).trim() || null };
    version = v.stdout.trim().split(/\r?\n/)[0] || null;
  } catch (err) {
    return { installe: false, version: null, connecte: false, methode: null, erreur: err instanceof Error ? err.message : String(err) };
  }

  try {
    const s = await executerCourt(cheminCli, ["auth", "status"]);
    const json = JSON.parse(s.stdout.slice(s.stdout.indexOf("{")));
    return {
      installe: true,
      version,
      connecte: json.loggedIn === true,
      methode: typeof json.authMethod === "string" ? json.authMethod : null,
      erreur: null,
    };
  } catch (err) {
    // Version trop ancienne pour `auth status`, ou sortie inattendue : on ne conclut pas à
    // l'absence de connexion — le premier message le dira.
    return { installe: true, version, connecte: false, methode: null, erreur: err instanceof Error ? err.message : String(err) };
  }
}

export type ClaudeTurn = { role: "user" | "assistant"; contenu: string };

/**
 * Le CLI est appelé sans état : l'historique de la conversation est rejoué dans le message.
 * Le dernier tour est la question à traiter.
 */
export function composerMessage(tours: ClaudeTurn[]): string {
  const dernier = tours[tours.length - 1];
  const precedents = tours.slice(0, -1);
  if (precedents.length === 0) return dernier.contenu;
  const historique = precedents
    .map((t) => `<${t.role === "user" ? "utilisateur" : "assistant"}>\n${t.contenu}\n</${t.role === "user" ? "utilisateur" : "assistant"}>`)
    .join("\n");
  return (
    `Historique de la conversation en cours (pour contexte) :\n<historique>\n${historique}\n</historique>\n\n` +
    `Nouveau message de l'utilisateur, auquel répondre :\n${dernier.contenu}`
  );
}

function classerErreur(texte: string): ClaudeErrorCode {
  const t = texte.toLowerCase();
  if (/not logged in|please run \/login|invalid api key|authentication|oauth|unauthori[sz]ed|401/.test(t)) return "not_logged_in";
  if (/rate limit|usage limit|limit reached|429/.test(t)) return "rate_limited";
  return "failed";
}

export type StreamOptions = {
  cheminCli: string;
  modele: string;
  systemPrompt: string;
  tours: ClaudeTurn[];
  onDelta: (texte: string) => void;
  /** Accès web : domaines que WebFetch peut lire (vide = tous). Absent = aucun outil. */
  web?: { domains: string[] } | null;
  /** Une recherche ou une lecture de page commence (progression affichée pendant la réponse). */
  onTool?: (tool: { name: string; detail: string }) => void;
  signal?: AbortSignal;
};

/** Domaines saisis (un par ligne, avec ou sans « https:// ») ramenés à des noms d'hôte. */
export function parseDomains(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
        .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    ),
  ];
}

/**
 * Envoie la conversation au CLI et relaie la réponse au fil de l'eau (`onDelta`).
 * Résout avec le texte complet de la réponse.
 */
export async function streamClaude(opts: StreamOptions): Promise<string> {
  const dir = dossierAssistant();
  // Le prompt système passe par un fichier : il dépasse facilement la longueur maximale d'une
  // ligne de commande Windows (~32 000 caractères).
  const fichierSysteme = path.join(dir, `system-${crypto.randomUUID()}.md`);
  fs.writeFileSync(fichierSysteme, opts.systemPrompt, "utf8");

  const args = [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--system-prompt-file",
    fichierSysteme,
    "--tools",
    opts.web ? "WebFetch,WebSearch" : "",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--no-session-persistence",
  ];
  if (opts.modele.trim()) args.push("--model", opts.modele.trim());
  if (opts.web) {
    // Pré-autorisés : sans hôte pour répondre aux demandes de permission (mode -p), tout autre
    // appel serait refusé — WebFetch hors des domaines listés compris.
    const fetches = opts.web.domains.length ? opts.web.domains.map((d) => `WebFetch(domain:${d})`) : ["WebFetch"];
    args.push("--allowedTools", "WebSearch", ...fetches);
  }

  try {
    return await new Promise<string>((resolve, reject) => {
      let enfant: ChildProcess;
      try {
        enfant = lancer(executable(opts.cheminCli), args);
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
        finir(() => reject(new ClaudeCliError("timeout", "Le CLI Claude n'a pas répondu à temps")));
      }, DELAI_MAX_MS);
      if (opts.signal?.aborted) return surAbandon();
      opts.signal?.addEventListener("abort", surAbandon);

      let tampon = "";
      let stderr = "";
      let texteStream = "";
      let texteFinal: string | null = null;
      let erreurResultat: string | null = null;

      const traiterLigne = (ligne: string) => {
        if (!ligne.trim()) return;
        let evt: any;
        try {
          evt = JSON.parse(ligne);
        } catch {
          return; // ligne de diagnostic hors JSON : ignorée
        }
        if (evt.type === "stream_event" && evt.parent_tool_use_id == null) {
          const e = evt.event;
          // Nouveau message après un appel d'outil : on sépare du texte déjà reçu.
          if (e?.type === "message_start" && texteStream.trim() && !texteStream.endsWith("\n\n")) {
            const sep = texteStream.endsWith("\n") ? "\n" : "\n\n";
            texteStream += sep;
            opts.onDelta(sep);
          }
          if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && typeof e.delta.text === "string") {
            texteStream += e.delta.text;
            opts.onDelta(e.delta.text);
          }
        } else if (evt.type === "assistant" && evt.parent_tool_use_id == null && Array.isArray(evt.message?.content)) {
          for (const c of evt.message.content) {
            if (c?.type !== "tool_use") continue;
            const input = c.input ?? {};
            const detail = typeof input.url === "string" ? input.url : typeof input.query === "string" ? input.query : "";
            opts.onTool?.({ name: String(c.name), detail });
          }
        } else if (evt.type === "result") {
          if (evt.is_error) erreurResultat = typeof evt.result === "string" && evt.result ? evt.result : String(evt.subtype ?? "erreur");
          else if (typeof evt.result === "string") texteFinal = evt.result;
        }
      };

      enfant.stdout?.setEncoding("utf8");
      enfant.stdout?.on("data", (morceau: string) => {
        tampon += morceau;
        let i: number;
        while ((i = tampon.indexOf("\n")) >= 0) {
          traiterLigne(tampon.slice(0, i));
          tampon = tampon.slice(i + 1);
        }
      });
      enfant.stderr?.on("data", (d) => (stderr += d));

      enfant.on("error", (err: NodeJS.ErrnoException) => {
        finir(() =>
          reject(
            new ClaudeCliError(
              err.code === "ENOENT" ? "cli_not_found" : "failed",
              err.code === "ENOENT" ? "CLI Claude introuvable" : err.message
            )
          )
        );
      });

      enfant.on("close", (code) => {
        traiterLigne(tampon);
        finir(() => {
          if (erreurResultat) return reject(new ClaudeCliError(classerErreur(erreurResultat), erreurResultat));
          // Le texte reçu en flux couvre tous les tours (avant et après une recherche) ; le
          // résultat final n'en garde que le dernier.
          const texte = texteStream.trim() ? texteStream : (texteFinal ?? "");
          if (code === 0 || texte) return resolve(texte);
          const message = stderr.trim() || `Le CLI Claude s'est arrêté (code ${code})`;
          // `cmd.exe` : « 'claude' n'est pas reconnu… » plutôt qu'un ENOENT.
          if (/not recognized|n'est pas reconnu|not found|introuvable/i.test(message)) return reject(new ClaudeCliError("cli_not_found", message));
          reject(new ClaudeCliError(classerErreur(message), message));
        });
      });

      enfant.stdin?.end(composerMessage(opts.tours), "utf8");
    });
  } finally {
    fs.rm(fichierSysteme, { force: true }, () => undefined);
  }
}
