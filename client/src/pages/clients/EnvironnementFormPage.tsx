import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClient } from "@/hooks/useClients";
import { useDeleteEnvironnement, useEnvironnement } from "@/hooks/useEnvironnements";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { Card, CardContent } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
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
  const supprimer = useDeleteEnvironnement();
  const navigate = useNavigate();

  async function onDelete() {
    try {
      await supprimer.mutateAsync(environnementId!);
      toast.success(t("environnementForm.deleteSuccess"));
      // Retour à la fiche client : rester sur l'écran d'un objet qui n'existe plus n'aurait
      // plus rien à afficher.
      navigate(`/clients/${clientId}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("environnementForm.deleteFailed"));
    }
  }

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
        actions={
          /* La suppression se tient à côté de l'interrupteur « actif », parce que c'est là
             qu'on vient quand on ne veut plus d'un tenant — et que désactiver était jusqu'ici
             la seule issue proposée. L'avertissement nomme les secrets : c'est ce qui est
             réellement détruit et qu'aucune réactivation ne rendra. */
          <ConfirmDeleteButton
            title={t("environnementForm.deleteTitle", {
              name: environnement?.solution?.nom ?? "",
              tenant: environnement?.nomTenant ?? "",
            })}
            description={t("environnementForm.deleteDescription")}
            onConfirm={onDelete}
          />
        }
      />

      <Card>
        <CardContent>
          <EnvironnementForm clientId={clientId} environnementId={environnementId} />
        </CardContent>
      </Card>
    </div>
  );
}
