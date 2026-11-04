import { useCallback, useEffect, useMemo, useState } from "react";
import type { IscMechanism } from "@/lib/visualizers";
import { ALL_MECHANISMS, type Filters } from "./lineage";
import { NO_FILTERS, readFilters, saveFilters, type ModelFilters } from "./modelFilters";

export type FocusMode = "dim" | "hide";
const FOCUS_KEY = "identityhub.visualizer.focusMode";
const ANIMATE_KEY = "identityhub.visualizer.animate";
const lireFocus = (): FocusMode => {
  try {
    return localStorage.getItem(FOCUS_KEY) === "hide" ? "hide" : "dim";
  } catch {
    return "dim";
  }
};

/**
 * État partagé par les vues Flux et Matrice : filtres, sélection, recherche. Tenu au niveau de la
 * page pour qu'un clic dans la matrice ouvre le même attribut dans le flux, filtres conservés.
 */
export function useWorkspace(environnementId = "") {
  const [profileId, setProfileId] = useState<string>("all");
  const [layers, setLayers] = useState<Set<IscMechanism>>(() => new Set(ALL_MECHANISMS));
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ port: string; at: number } | null>(null);
  /** Section du panneau à montrer après une question (« où » → aval, « comment » → amont). */
  const [intent, setIntent] = useState<{ dir: "up" | "down"; at: number } | null>(null);
  /** Pendant une sélection : estomper le reste (défaut) ou le masquer. Mémorisé sur le poste. */
  const [focusMode, setFocusModeState] = useState<FocusMode>(lireFocus);
  const setFocusMode = useCallback((m: FocusMode) => {
    setFocusModeState(m);
    try {
      localStorage.setItem(FOCUS_KEY, m);
    } catch {
      /* sans importance */
    }
  }, []);
  // Animation du lignage sélectionné : mémorisée ; désactivée d'office si le système réduit les animations.
  const [animate, setAnimateState] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(ANIMATE_KEY);
      if (v !== null) return v === "1";
      return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return true;
    }
  });
  const setAnimate = useCallback((v: boolean) => {
    setAnimateState(v);
    try {
      localStorage.setItem(ANIMATE_KEY, v ? "1" : "0");
    } catch {
      /* sans importance */
    }
  }, []);
  const [query, setQueryState] = useState("");
  /** Surlignage des correspondances : actif pendant la saisie, éteint dès qu'un résultat est choisi. */
  const [highlight, setHighlight] = useState(false);
  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    setHighlight(Boolean(q.trim()));
  }, []);

  // Filtres du bouton « Filtres », communs au Flux et à la Matrice, mémorisés par environnement.
  const [modelFilters, setModelFiltersState] = useState<ModelFilters>(() => (environnementId ? readFilters(environnementId) : NO_FILTERS));
  useEffect(() => setModelFiltersState(environnementId ? readFilters(environnementId) : NO_FILTERS), [environnementId]);
  const setModelFilters = useCallback(
    (f: ModelFilters) => {
      setModelFiltersState(f);
      if (environnementId) saveFilters(environnementId, f);
    },
    [environnementId]
  );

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

  return {
    profileId,
    setProfileId,
    layers,
    toggleLayer,
    filters,
    selected,
    select,
    focus,
    intent,
    ask,
    query,
    setQuery,
    highlight,
    focusMode,
    setFocusMode,
    modelFilters,
    setModelFilters,
    animate,
    setAnimate,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
