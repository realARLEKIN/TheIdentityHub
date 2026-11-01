import { useCallback, useMemo, useState } from "react";
import type { IscMechanism } from "@/lib/visualizers";
import { ALL_MECHANISMS, type Filters } from "./lineage";

/**
 * État partagé par les vues Flux et Matrice : filtres, sélection, recherche. Tenu au niveau de la
 * page pour qu'un clic dans la matrice ouvre le même attribut dans le flux, filtres conservés.
 */
export function useWorkspace() {
  const [profileId, setProfileId] = useState<string>("all");
  const [layers, setLayers] = useState<Set<IscMechanism>>(() => new Set(ALL_MECHANISMS));
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ port: string; at: number } | null>(null);
  /** Section du panneau à montrer après une question (« où » → aval, « comment » → amont). */
  const [intent, setIntent] = useState<{ dir: "up" | "down"; at: number } | null>(null);
  const [query, setQueryState] = useState("");
  /** Surlignage des correspondances : actif pendant la saisie, éteint dès qu'un résultat est choisi. */
  const [highlight, setHighlight] = useState(false);
  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    setHighlight(Boolean(q.trim()));
  }, []);

  const filters: Filters = useMemo(() => ({ profileId, layers }), [profileId, layers]);

  const select = useCallback((p: string | null, withFocus = false) => {
    setSelected(p);
    if (p && withFocus) setFocus({ port: p, at: Date.now() });
  }, []);
  const ask = useCallback((p: string, dir: "up" | "down" | null) => {
    setHighlight(false);
    setSelected(p);
    setFocus({ port: p, at: Date.now() });
    setIntent(dir ? { dir, at: Date.now() } : null);
  }, []);
  const toggleLayer = useCallback(
    (m: IscMechanism) =>
      setLayers((prev) => {
        const next = new Set(prev);
        if (next.has(m)) next.delete(m);
        else next.add(m);
        return next;
      }),
    []
  );

  return { profileId, setProfileId, layers, toggleLayer, filters, selected, select, focus, intent, ask, query, setQuery, highlight };
}

export type Workspace = ReturnType<typeof useWorkspace>;
