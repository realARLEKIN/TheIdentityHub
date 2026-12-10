import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Clock, Layers } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";
import { EntityAvatar } from "@/components/EntityAvatar";
import { useActiveClient } from "@/hooks/useActiveClient";

const TOUS = "__all__";

/**
 * Client actif, dans la barre du haut : « Tous les clients », puis les trois derniers utilisés,
 * puis les autres par ordre alphabétique. Un lien `?client=<id>` le pose aussi (lien partagé).
 */
export function ClientSwitcher() {
  const { t } = useTranslation();
  const { clientId, clients, recents, setClientId } = useActiveClient();
  const [params, setParams] = useSearchParams();

  // Lien partagé : le client est adopté puis retiré de l'URL, pour qu'un changement ultérieur
  // dans la barre ne soit pas contredit par un paramètre périmé au rechargement.
  const depuisLien = params.get("client");
  useEffect(() => {
    if (!depuisLien || !clients) return;
    if (clients.some((c) => c.id === depuisLien)) setClientId(depuisLien);
    setParams((p) => {
      p.delete("client");
      return p;
    }, { replace: true });
  }, [depuisLien, clients, setClientId, setParams]);

  const parId = new Map((clients ?? []).map((c) => [c.id, c]));
  const recentsConnus = recents.filter((id) => parId.has(id));
  const autres = (clients ?? []).filter((c) => !recentsConnus.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name));

  const option = (id: string, recent: boolean) => {
    const c = parId.get(id)!;
    return {
      value: c.id,
      label: c.name,
      render: (
        <>
          <EntityAvatar logo={c.logo} name={c.name} size="sm" />
          <span className="flex-1 truncate">{c.name}</span>
          {recent && <Clock aria-label={t("activeClient.recent")} className="size-3.5 text-muted-foreground" />}
        </>
      ),
    };
  };

  return (
    <div data-tour="active-client">
      <SearchableSelect
        aria-label={t("activeClient.label")}
        className="h-8 w-56"
        value={clientId || TOUS}
        onValueChange={(v) => setClientId(v === TOUS ? "" : v)}
        options={[
          {
            value: TOUS,
            label: t("activeClient.all"),
            render: (
              <>
                <Layers aria-hidden className="size-4 text-muted-foreground" />
                {t("activeClient.all")}
              </>
            ),
          },
          ...recentsConnus.map((id) => option(id, true)),
          ...autres.map((c) => option(c.id, false)),
        ]}
      />
    </div>
  );
}
