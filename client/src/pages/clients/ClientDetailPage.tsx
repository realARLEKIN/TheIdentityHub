import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Activity, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useConsole } from "@/contexts/console-context";
import { useActiveClient } from "@/hooks/useActiveClient";
import { HealthStatusBadge } from "@/components/HealthStatusBadge";
import { useSetBreadcrumb } from "@/contexts/breadcrumb-context";
import { useClient, useDeleteClient } from "@/hooks/useClients";
import { useEnvironnements } from "@/hooks/useEnvironnements";
import { useVisualizerAvailability } from "@/hooks/useVisualizers";
import { EnvironmentShortcuts } from "@/components/EnvironmentShortcuts";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { EntityAvatar } from "@/components/EntityAvatar";
import { DeleteWithDependentsButton } from "@/components/DeleteWithDependentsButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead, useTableSort } from "@/components/SortableTableHead";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FlowMatricesSection } from "./FlowMatricesSection";
import { EditClientDialog } from "./EditClientDialog";
import { NewEnvironnementDialog } from "./NewEnvironnementDialog";

export function ClientDetailPage() {
  const { t } = useTranslation();
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const { data: client, isLoading } = useClient(clientId);
  // Ouvrir la fiche d'un client (carte, recherche Ctrl K) en fait le client actif.
  const { setClientId } = useActiveClient();
  useEffect(() => {
    if (client) setClientId(client.id);
  }, [client, setClientId]);
  const { data: environments, isLoading: envLoading } = useEnvironnements({ clientId });
  // Visualiseur rattaché à chaque Solution, et ses appels sont-ils prêts : décide du raccourci.
  const { data: availability } = useVisualizerAvailability();
  const availabilityBySolution = useMemo(() => new Map((availability ?? []).map((a) => [a.solutionId, a])), [availability]);
  const deleteClient = useDeleteClient();
  const { runEnvCheck, runGlobalCheck, results, runningEnvIds, isGlobalRunning } = useConsole();
  const [editOpen, setEditOpen] = useState(false);
  const [newEnvOpen, setNewEnvOpen] = useState(false);
  const [suggestionOpen, setSuggestionOpen] = useState(false);

  /*
   * Proposition d'ajouter un premier environnement.
   *
   * Une fiche client sans environnement ne fait rien : ni vérification de santé, ni
   * supervision, ni matrice exploitable. La proposition se déclenche donc une fois par
   * client, à la première fois où l'on constate qu'il est vide.
   *
   * Le garde-fou est la référence `dejaPropose` : sans elle, refermer la proposition
   * relancerait l'effet au rendu suivant (les données n'ayant pas changé) et la boîte se
   * rouvrirait indéfiniment. La référence est indexée par identifiant de client pour que
   * la proposition reparte sur une autre fiche.
   */
  const dejaPropose = useRef<string | null>(null);
  useEffect(() => {
    if (envLoading || !clientId) return;
    if ((environments?.length ?? 0) > 0) return;
    if (dejaPropose.current === clientId) return;
    dejaPropose.current = clientId;
    setSuggestionOpen(true);
  }, [envLoading, environments, clientId]);

  // La colonne « santé » n'est pas triable : c'est un résultat d'exécution transitoire,
  // absent tant qu'aucune vérification n'a été lancée.
  const { lignes, sort, trier } = useTableSort(environments ?? [], {
    solution: (e) => e.solution?.name,
    classification: (e) => e.classification,
    tenant: (e) => e.tenantName,
    status: (e) => e.active,
  });

  useSetBreadcrumb([
    { label: t("nav.clients"), href: "/clients" },
    { label: client?.name ?? "…" },
  ]);

  if (isLoading || !client) {
    return <Skeleton className="h-64 w-full" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={client.name}
        description={client.description || t("clientDetail.description")}
        actions={
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil /> {t("common.edit")}
            </Button>
            <DeleteWithDependentsButton
              title={t("clientDetail.deleteTitle", { name: client.name })}
              description={t("clientDetail.deleteDescription")}
              onDelete={(cascade) => deleteClient.mutateAsync({ id: client.id, cascade })}
              onDeleted={() => navigate("/clients")}
              trigger={
                <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
                  <Trash2 /> {t("common.delete")}
                </Button>
              }
            />
          </div>
        }
      />

      <EditClientDialog client={client} open={editOpen} onOpenChange={setEditOpen} />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">{t("clientDetail.environments.title")}</CardTitle>
          <div className="flex items-center gap-2">
            {(environments?.length ?? 0) > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => runGlobalCheck(clientId)}
                disabled={isGlobalRunning}
              >
                {isGlobalRunning ? <Loader2 className="animate-spin" /> : <Activity />}
                {t("healthCheck.checkAll")}
              </Button>
            )}
            <Button size="sm" onClick={() => setNewEnvOpen(true)}>
              <Plus /> {t("clientDetail.environments.new")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableTableHead sortKey="solution" sort={sort} onSort={trier}>
                  {t("clientDetail.environments.table.solution")}
                </SortableTableHead>
                <SortableTableHead sortKey="classification" sort={sort} onSort={trier}>
                  {t("clientDetail.environments.table.classification")}
                </SortableTableHead>
                <SortableTableHead sortKey="tenant" sort={sort} onSort={trier}>
                  {t("clientDetail.environments.table.tenant")}
                </SortableTableHead>
                <SortableTableHead sortKey="status" sort={sort} onSort={trier}>
                  {t("clientDetail.environments.table.status")}
                </SortableTableHead>
                <TableHead className="text-right">{t("clientDetail.environments.table.health")}</TableHead>
                {/* Colonne d'action : pas de titre visible (le bouton se nomme lui-même), mais
                    un libellé pour les lecteurs d'écran, qui annoncent l'en-tête de chaque cellule. */}
                <TableHead className="w-0">
                  <span className="sr-only">{t("clientDetail.environments.table.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {envLoading &&
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  </TableRow>
                ))}
              {!envLoading && environments?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    {t("clientDetail.environments.empty")}
                  </TableCell>
                </TableRow>
              )}
              {lignes.map((env) => (
                <TableRow key={env.id} className="cursor-pointer">
                  <TableCell className="font-medium">
                    <Link
                      to={`/clients/${clientId}/environments/${env.id}`}
                      className="flex items-center gap-2 hover:underline underline-offset-4"
                    >
                      <EntityAvatar logo={env.solution?.logo} name={env.solution?.name ?? "?"} size="sm" />
                      {env.solution?.name}
                    </Link>
                  </TableCell>
                  <TableCell>{env.classification}</TableCell>
                  <TableCell className="text-muted-foreground">{env.tenantName}</TableCell>
                  <TableCell>
                    <StatusBadge active={env.active} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-2">
                      <HealthStatusBadge
                        status={results[env.id]?.result.status}
                        loading={runningEnvIds.includes(env.id)}
                        showLabel={false}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        title={t("healthCheck.checkOne")}
                        disabled={runningEnvIds.includes(env.id)}
                        onClick={() => runEnvCheck(env.id)}
                      >
                        <Activity />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {/*
                     * Supervision en un clic, sur CET environnement : le lien porte déjà le
                     * client, l'environnement et l'ordre de lancer (`autorun=1`), donc on arrive
                     * sur des résultats et non sur deux sélecteurs à re-remplir avec ce qu'on
                     * venait de désigner. C'est le même point d'entrée que le rebond proposé après
                     * la création d'un environnement.
                     *
                     * Un bouton NOMMÉ, et non plus une icône : la petite icône seule passait
                     * inaperçue au bout de la ligne, et une action qu'on ne voit pas n'est pas
                     * utilisée. Absent sur un environnement inactif — la supervision ne propose
                     * que les actifs, le lien y arriverait sans rien exécuter ; la colonne
                     * « Statut » dit déjà pourquoi. À côté : le visualiseur rattaché à la
                     * Solution, s'il y en a un.
                     */}
                    <EnvironmentShortcuts env={env} availability={availabilityBySolution.get(env.solutionId)} variant="buttons" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <FlowMatricesSection clientId={clientId!} />

      <NewEnvironnementDialog clientId={clientId!} open={newEnvOpen} onOpenChange={setNewEnvOpen} />

      {/* Proposition affichée sur un client encore vide. Elle ne fait qu'ouvrir la modale
          de création : c'est une suggestion, jamais un passage obligé — d'où « Plus tard »
          et la fermeture au clic à côté. */}
      <AlertDialog open={suggestionOpen} onOpenChange={setSuggestionOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Plus />
            </AlertDialogMedia>
            <AlertDialogTitle>{t("clientDetail.environments.suggestTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("clientDetail.environments.suggestDescription", { name: client.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("clientDetail.environments.suggestLater")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setSuggestionOpen(false);
                setNewEnvOpen(true);
              }}
            >
              <Plus /> {t("clientDetail.environments.new")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
