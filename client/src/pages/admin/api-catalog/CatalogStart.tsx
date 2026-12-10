import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Folder, Package, PackagePlus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlatformKit } from "@/lib/api";

/** Dossiers et nombre d'appels qu'un kit ajoute : « Shared calls » d'abord, puis un dossier par fonctionnalité. */
function kitFolders(kit: PlatformKit, sharedLabel: string) {
  return [
    ...(kit.sharedCalls > 0 ? [{ key: "shared", name: sharedLabel, calls: kit.sharedCalls }] : []),
    ...kit.features.map((f) => ({ key: f.key, name: f.folder, calls: f.calls })),
  ];
}

/**
 * Catalogue vide : le kit de la plateforme d'abord (les appels dont l'application a besoin,
 * prêts à l'emploi), puis l'import Postman, puis une requête vierge. Sans kit pour cette
 * Solution, le premier chemin mène au marché des packs.
 */
export function CatalogStart({
  solutionName,
  kit,
  onSetUpKit,
  onImportPostman,
  onNewRequest,
}: {
  solutionName: string;
  kit: PlatformKit | undefined;
  onSetUpKit: () => void;
  onImportPostman: () => void;
  onNewRequest: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="flex w-full max-w-md flex-col gap-4">
        <div className="text-center">
          <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Package aria-hidden className="size-5" />
          </div>
          <h2 className="text-base font-semibold">{t("apiCatalog.start.title", { solution: solutionName })}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {kit ? t("apiCatalog.start.kitDescription", { kit: kit.label }) : t("apiCatalog.start.noKitDescription")}
          </p>
        </div>

        {kit && (
          <ul className="space-y-1.5" aria-label={t("apiCatalog.start.unlocks")}>
            {kit.features.map((f) => (
              <li key={f.key} className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
                <span className="flex-1">{t(`kits.features.${f.key}`)}</span>
                <span className="text-xs text-muted-foreground">{t("apiCatalog.start.needsCalls", { count: f.calls })}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap justify-center gap-2">
          {kit ? (
            <Button onClick={onSetUpKit}>
              <PackagePlus /> {t("apiCatalog.start.setUpKit", { kit: kit.label })}
            </Button>
          ) : (
            <Button render={<Link to="/admin/packs" />}>
              <Package /> {t("apiCatalog.start.browsePacks")}
            </Button>
          )}
          <Button variant="outline" onClick={onImportPostman}>
            <Upload /> {t("apiCatalog.postmanImport.button")}
          </Button>
        </div>
        <p className="text-center text-sm text-muted-foreground">
          {t("apiCatalog.start.or")}{" "}
          <Button variant="link" size="inline" onClick={onNewRequest}>
            {t("apiCatalog.start.blank")}
          </Button>
        </p>
      </div>
    </div>
  );
}

/** Aperçu, dans l'arbre vide, des dossiers que le kit ajouterait — grisé, rien n'est encore créé. */
export function KitTreePreview({ kit }: { kit: PlatformKit }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1 px-1 py-2">
      <p className="px-1 pb-1 text-xs text-muted-foreground">{t("apiCatalog.start.preview", { kit: kit.label })}</p>
      <ul className="space-y-0.5 opacity-60">
        {kitFolders(kit, t("apiCatalog.start.sharedFolder")).map((f) => (
          <li key={f.key} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
            <Folder aria-hidden className="size-4 text-muted-foreground" />
            <span className="flex-1 truncate">{f.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{f.calls}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
