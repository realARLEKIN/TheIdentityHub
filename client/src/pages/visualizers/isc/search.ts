import type { IscIdentityModel, IscModelNode } from "@/lib/visualizers";

/**
 * Recherche dans le modèle : noms d'attributs (sources, identité, cibles), transforms et règles —
 * y compris DANS leur définition (JSON) et le code des règles (« quels transforms contiennent
 * @acme.com ? »).
 *
 * Comprend aussi deux formes de question, en anglais comme en français :
 *  - « where is email provisioned » / « où est provisionné email »  → aval (où il est envoyé) ;
 *  - « how is department computed » / « comment est calculé department » → amont.
 * La question donne alors une ligne « Réponse » en tête des résultats.
 */

export type SearchKind = "identity" | "source" | "target" | "transform" | "rule";
export type SearchHit = {
  port: string;
  kind: SearchKind;
  label: string;
  /** Où ça se trouve : titre de la source, type du transform… */
  context: string;
  /** La correspondance porte sur la définition ou le code, pas sur le nom. */
  inDefinition: boolean;
  score: number;
};
export type SearchResult = { intent: "up" | "down" | null; answer: SearchHit | null; hits: SearchHit[]; term: string };

type Entry = { port: string; kind: SearchKind; label: string; context: string; norm: string; extra: string };

/** Minuscules sans accents : « Département » trouve « departement ». */
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// « ou » (où sans accent) doit être un mot isolé : « OU=Disabled » n'est pas une question.
const DOWN = /\b(where|provision\w*|sent|send|target\w*|envoye\w*|cible\w*|pousse\w*)\b|(^|\s)ou(\s|$)/;
const UP = /\b(how|comput\w*|calcul\w*|built|build|from|comment|d'ou|origine|alimente\w*|source of)\b/;
const STOP = new Set(
  "where is are the a an how computed compute calculated provisioned provision sent to from built which what does do come comes of attribute attributes identity ou est sont le la les un une comment calcule calculee provisionne provisionnee envoye envoyee vers depuis quel quelle quels quelles d de du des attribut attributs identite il elle va vont part partent".split(
    " "
  )
);

export function buildIndex(model: IscIdentityModel): Entry[] {
  const entries: Entry[] = [];
  for (const n of model.nodes) {
    if (n.rows) {
      for (const r of n.rows) {
        entries.push({
          port: `${n.id}|${r.name}`,
          kind: n.kind as SearchKind,
          label: r.name,
          context: n.kind === "identity" ? (r.displayName ?? "") : n.title,
          norm: normalize(r.name),
          extra: normalize(`${r.displayName ?? ""} ${r.staticValue ?? ""}`),
        });
      }
    } else if (n.logic) {
      entries.push({
        port: n.id,
        kind: n.kind as SearchKind,
        label: n.title,
        context: logicContext(n),
        norm: normalize(n.title),
        extra: normalize(`${JSON.stringify(n.logic.definition ?? "")} ${n.logic.ruleSource ?? ""} ${n.logic.nested.join(" ")}`),
      });
    }
  }
  return entries;
}

const logicContext = (n: IscModelNode) => (n.kind === "rule" ? (n.logic?.ruleType ?? "rule") : (n.logic?.type ?? ""));

export function search(index: Entry[], raw: string, limit = 24): SearchResult {
  const q = normalize(raw.trim());
  if (!q) return { intent: null, answer: null, hits: [], term: "" };
  const intent = DOWN.test(q) ? "down" : UP.test(q) ? "up" : null;
  const words = q
    // Ponctuation de phrase seulement : le point de « acme.com » ou de « manager.name » est gardé.
    .replace(/[?!«»"“”]/g, " ")
    .replace(/[.,;:](?=\s|$)/g, " ")
    .split(/\s+/)
    .filter((w) => w && !(intent && STOP.has(w)));
  const term = (words.join(" ") || q).trim();

  const scored: SearchHit[] = [];
  const seen = new Set<string>();
  for (const e of index) {
    let score = 0;
    let inDefinition = false;
    if (e.norm === term) score = 100;
    else if (e.norm.startsWith(term)) score = 60;
    else if (e.norm.includes(term)) score = 40;
    else if (e.extra.includes(term)) {
      score = 15;
      inDefinition = e.kind === "transform" || e.kind === "rule";
    }
    if (!score) continue;
    // Un transform nommé a un nœud par usage : un seul résultat suffit.
    const key = e.kind === "transform" || e.kind === "rule" ? `${e.kind}:${e.label}` : e.port;
    if (seen.has(key)) continue;
    seen.add(key);
    scored.push({ port: e.port, kind: e.kind, label: e.label, context: e.context, inDefinition, score: score + (e.kind === "identity" ? 5 : 0) });
  }
  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const hits = scored.slice(0, limit);
  const answer = intent ? (hits.find((h) => h.kind === "identity" && h.score >= 40) ?? hits.find((h) => h.score >= 40) ?? null) : null;
  return { intent, answer, hits, term };
}
