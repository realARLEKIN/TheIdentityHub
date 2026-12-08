import { createContext, useContext, useEffect, useMemo, useState } from "react";

export type BreadcrumbItem = { label: string; href?: string };

type BreadcrumbContextValue = {
  items: BreadcrumbItem[];
  setItems: (items: BreadcrumbItem[]) => void;
};

const BreadcrumbContext = createContext<BreadcrumbContextValue | null>(null);

export function BreadcrumbProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<BreadcrumbItem[]>([]);
  const value = useMemo(() => ({ items, setItems }), [items]);
  return <BreadcrumbContext.Provider value={value}>{children}</BreadcrumbContext.Provider>;
}

export function useBreadcrumbItems() {
  const ctx = useContext(BreadcrumbContext);
  if (!ctx) throw new Error("useBreadcrumbItems must be used within BreadcrumbProvider");
  return ctx.items;
}

/** À appeler dans une page pour définir le fil d'Ariane courant. */
export function useSetBreadcrumb(items: BreadcrumbItem[]) {
  const ctx = useContext(BreadcrumbContext);
  if (!ctx) throw new Error("useSetBreadcrumb must be used within BreadcrumbProvider");
  const key = JSON.stringify(items);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    ctx.setItems(items);
  }, [key]);
}
