import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClient } from "@/hooks/useClients";
import { useEnvironnement } from "@/hooks/useEnvironnements";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { EnvironnementForm } from "./EnvironnementForm";

/**
 * Page d'ÉDITION d'un environnement.
 *
 * La création, elle, se fait dans une modale depuis la fiche client (voir
 * `NewEnvironnementDialog`) : elle enchaîne sur la liste qu'on vient de quitter, et la
 * faire passer par une page obligeait à un aller-retour pour un formulaire de trois
 * champs. L'édition garde sa page : on y arrive par un lien depuis le tableau, elle
 * affiche plus de choses (état actif, secrets enregistrés) et son URL se partage.
 */
export function EnvironnementFormPage() {
  const { t } = useTranslation();
  const { clientId, environnementId } = useParams<{ clientId: string; environnementId: string }>();

  const { data: client } = useClient(clientId);
  const { data: environnement } = useEnvironnement(environnementId);

  useSetBreadcrumb([
    { label: t("nav.clients"), href: "/clients" },
    { label: client?.nom ?? "…", href: `/clients/${clientId}` },
    { label: environnement?.solution?.nom ?? "…" },
  ]);

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t("environnementForm.titleEdit")}
        description={client ? t("environnementForm.clientLabel", { name: client.nom }) : undefined}
      />

      <Card>
        <CardContent>
          <EnvironnementForm clientId={clientId} environnementId={environnementId} />
        </CardContent>
      </Card>
    </div>
  );
}
