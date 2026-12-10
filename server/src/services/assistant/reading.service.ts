import { z } from "zod";
import { ACTION_TYPES, type TypeAction } from "./actions.registry";

/**
 * Lecture de définitions complètes à la demande de l'assistant.
 *
 * Le contexte ne résume que les objets (chemin d'une requête, champs d'une capability…) : pour en
 * modifier un sans rien perdre, l'assistant en demande la définition entière par un bloc
 * `ih-read`. Le serveur la lit en base et relance le modèle UNE fois avec la réponse : lecture
 * locale seule, aucun appel au tenant, aucun secret (les credentials ne sont dans aucun objet lu).
 */
export const BLOC_LECTURE = "ih-read";
const LECTURE_REGEX = new RegExp("```" + BLOC_LECTURE + "[^\\n]*\\n([\\s\\S]*?)```");
const LECTURES_MAX = 10;
const DEFINITION_MAX = 20_000;

const lectureSchema = z.array(z.object({ type: z.string(), id: z.string() })).min(1);

export type Lecture = { type: string; id: string };

/** Demandes de lecture d'une réponse, ou null si elle n'en contient pas. */
export function extraireLecture(content: string): Lecture[] | null {
  const m = content.match(LECTURE_REGEX);
  if (!m) return null;
  try {
    const r = lectureSchema.safeParse(JSON.parse(m[1]));
    return r.success ? r.data.slice(0, LECTURES_MAX) : null;
  } catch {
    return null;
  }
}

/** Colonnes JSON stockées en texte rendues lisibles ; logos (base64) omis. */
function lisible(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "logo") continue;
    if (typeof v === "string" && /^[[{]/.test(v)) {
      try {
        out[k] = JSON.parse(v);
        continue;
      } catch {
        // texte ordinaire qui commence par une accolade
      }
    }
    out[k] = v;
  }
  return out;
}

/** Définition complète d'un objet, sous la forme qu'attend sa mise à jour quand elle existe. */
export async function definitionObjet(type: string, id: string): Promise<Record<string, unknown> | null> {
  const def = (ACTION_TYPES as Record<string, TypeAction>)[type];
  if (!def) return null;
  const obj = await (def.complet ?? def.lire)(id);
  return obj ? lisible(obj) : null;
}

/** Réponse renvoyée au modèle : une définition JSON par objet demandé. */
export async function lireDefinitions(demandes: Lecture[]): Promise<string> {
  const parties = await Promise.all(
    demandes.map(async ({ type, id }) => {
      if (!(type in ACTION_TYPES)) return `### ${type} ${id}\nUnknown type. Types: ${Object.keys(ACTION_TYPES).join(", ")}.`;
      const obj = await definitionObjet(type, id);
      if (!obj) return `### ${type} ${id}\nNo such object.`;
      const json = JSON.stringify(obj, null, 1);
      return `### ${type} ${id}\n\`\`\`json\n${json.length > DEFINITION_MAX ? `${json.slice(0, DEFINITION_MAX)}\n… (truncated)` : json}\n\`\`\``;
    })
  );
  return `[Identity Hub] Full definitions you asked for (read from the database, not written by the user):\n\n${parties.join("\n\n")}\n\nNow answer the user's last message. You cannot read again in this answer.`;
}

/** Mode d'emploi pour le prompt système. */
export const DOCUMENTATION_LECTURE = `## Reading full definitions
The configuration above summarises objects. Before changing a request, sequence, capability, authentication method, dashboard or any object whose full definition you do not see, read it: answer with ONLY this block, and nothing else:

\`\`\`${BLOC_LECTURE}
[{ "type": "request", "id": "<id>" }, { "type": "capability", "id": "<id>" }]
\`\`\`

The application replies at once with the full JSON definitions (up to ${LECTURES_MAX} objects), then you write your real answer. Types: ${Object.keys(ACTION_TYPES).join(", ")}. Read at most once per answer, and only what you need.`;
