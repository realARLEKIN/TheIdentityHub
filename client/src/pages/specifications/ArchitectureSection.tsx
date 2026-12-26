import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Waypoints } from "lucide-react";
import { useDeleteConnexion, useDeleteSysteme, useFlowMatrices, useUpdateZone } from "@/hooks/useFlowMatrix";
import type { AddAppliances, SpecificationUpdate } from "@/hooks/useSpecifications";
import { useApiErrorMessage } from "@/lib/i18nMessage";
import { flowDiagramSvg, svgUrl } from "@/lib/specifications/diagram";
import { appliancesFromText, appliancesOf, clusterZone, groupFlows, parentZone } from "@/lib/specifications/clusters";
import { addressOf, groupPoint, portOf, type SpecMatrix } from "@/lib/specifications/document";
import { point, type Point, type SpecCluster, type Specification } from "@/lib/specifications/types";
import type { System } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { NumberStepper } from "@/components/NumberStepper";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditConnexionDialog } from "@/pages/clients/flow-matrix/ConnexionsPanel";
import { EditSystemeDialog } from "@/pages/clients/flow-matrix/SystemesPanel";
import { CommitField, PointEditor, StatusChip } from "./fields";

/** Le schéma tel qu'il sera dans le document : ce qu'on corrige ici est ce qui part au client. */
export function FlowDiagram({ matrix, clusters, className }: { matrix: SpecMatrix; clusters: SpecCluster[]; className?: string }) {
  const { t } = useTranslation();
  const { data, error } = useQuery({ queryKey: ["specification-diagram", matrix, clusters.map((c) => c.name)], queryFn: () => flowDiagramSvg(matrix, clusters), enabled: matrix.systems.length > 0, staleTime: Infinity, gcTime: 60_000 });
  if (!matrix.systems.length) return <p className="py-12 text-center text-sm text-muted-foreground">{t("specifications.architecture.diagramEmpty")}</p>;
  if (error) return <p className="text-sm text-destructive">{t("specifications.architecture.diagramFailed")}</p>;
  if (!data) return <Skeleton className="h-72 w-full" />;
  return <img src={svgUrl(data.svg)} width={data.width} height={data.height} alt={t("specifications.architecture.diagram")} className={className} />;
}

function SystemCell({ system }: { system: System | undefined }) {
  if (!system) return "?";
  return <EditSystemeDialog matrixId={system.matrixId} system={system} trigger={<Button type="button" variant="link" size="inline" className="text-left whitespace-normal">{system.name}</Button>} />;
}

/** Un cluster : une zone de la matrice et ses appliances, ou, tant qu'il n'en est pas une, de quoi la créer. */
function ClusterCard({ cluster, matrix, matrixId, patch, addAppliances, onRemove }: { cluster: SpecCluster; matrix: SpecMatrix; matrixId: string | null; patch: (p: Partial<SpecCluster>) => void; addAppliances: AddAppliances; onRemove: () => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const updateZone = useUpdateZone(matrixId ?? "");
  const deleteSystem = useDeleteSysteme(matrixId ?? "");
  const zone = clusterZone(matrix, cluster);
  const appliances = appliancesOf(matrix, cluster);
  const saveZone = (data: { name?: string; parentId?: string | null }) => updateZone.mutateAsync({ id: zone!.id, data }).catch((err) => { toast.error(apiError(err, "specifications.errors.saveFailed")); throw err; });
  const add = (list: { name: string; ip: string }[]) => addAppliances.mutate({ clusterId: cluster.id, appliances: list });
  const applianceName = (n: number) => t("specifications.architecture.applianceName", { n });
  return (
    <div className="space-y-3 border-b pb-4">
      <CommitField
        required
        label={t("specifications.architecture.clusterName")}
        hint={t("specifications.architecture.clusterNameHint")}
        value={cluster.name}
        // La zone d'abord : le nom fait le lien entre les deux.
        onCommit={(name) => (zone ? void saveZone({ name }).then(() => patch({ name }), () => {}) : patch({ name }))}
      />
      {zone ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={`zone-${cluster.id}`}>{t("specifications.architecture.clusterZone")}</Label>
            <SearchableSelect id={`zone-${cluster.id}`} className="w-full" value={zone.parentId ?? "none"} onValueChange={(v) => void saveZone({ parentId: !v || v === "none" ? null : v }).catch(() => {})} options={[{ value: "none", label: t("specifications.architecture.noZone") }, ...matrix.zones.filter((z) => z.id !== zone.id && z.parentId !== zone.id).map((z) => ({ value: z.id, label: z.name }))]} />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm leading-none font-medium">{t("specifications.architecture.appliances")}</p>
            <ul className="space-y-1">
              {appliances.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-2 rounded-md bg-muted/60 py-1 pr-1 pl-2 text-sm">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <SystemCell system={s} />
                    <span className={cn("block text-xs", addressOf(s) ? "text-muted-foreground" : "text-warning")}>{addressOf(s) || t("specifications.architecture.noAddress")}</span>
                  </span>
                  <ConfirmDeleteButton size="icon-xs" title={t("specifications.architecture.removeAppliance", { name: s.name })} description={t("specifications.architecture.removeApplianceDescription")} onConfirm={() => deleteSystem.mutate(s.id, { onError: (err) => toast.error(apiError(err, "specifications.errors.saveFailed")) })} />
                </li>
              ))}
            </ul>
            <Button type="button" variant="outline" size="sm" disabled={addAppliances.isPending} onClick={() => add([{ name: applianceName(appliances.length + 1), ip: "" }])}>
              <Plus /> {t("specifications.architecture.addAppliance")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("specifications.architecture.countHint")}</p>
          </div>
        </>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={`count-${cluster.id}`}>{t("specifications.architecture.count")}</Label>
            <NumberStepper id={`count-${cluster.id}`} label={t("specifications.architecture.count")} min={0} max={100} value={cluster.count} onChange={(count) => patch({ count })} />
          </div>
          <CommitField multiline label={t("specifications.architecture.addresses")} value={cluster.addresses} onCommit={(addresses) => patch({ addresses })} />
          {matrixId && (
            <div className="space-y-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
              <p>{t(matrix.systems.some((s) => s.name === cluster.name) ? "specifications.architecture.asBox" : "specifications.architecture.notInMatrix")}</p>
              <Button type="button" size="sm" disabled={addAppliances.isPending} onClick={() => add(appliancesFromText(cluster, applianceName))}>
                {t("specifications.architecture.toZone")}
              </Button>
            </div>
          )}
        </>
      )}
      <PointEditor value={cluster} onChange={patch} />
      <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
        <Trash2 /> {t("specifications.architecture.removeCluster")}
      </Button>
    </div>
  );
}

export function ArchitectureSection({ spec, matrix, update, addAppliances, onMatrix }: { spec: Specification; matrix: SpecMatrix; update: SpecificationUpdate; addAppliances: AddAppliances; onMatrix: (id: string) => void }) {
  const { t } = useTranslation();
  const apiError = useApiErrorMessage();
  const { data: matrices } = useFlowMatrices(spec.clientId);
  const deleteFlow = useDeleteConnexion(spec.matrixId ?? "");
  const { clusters } = spec.content.architecture;
  const system = new Map(matrix.systems.map((s) => [s.id, s]));
  const zoneName = (s: System | undefined) => matrix.zones.find((z) => z.id === s?.zoneId)?.name ?? "–";

  // Les appliances sont propres à SailPoint ISC.
  const appliances = spec.platform === "isc" || clusters.length > 0;
  const setClusters = (change: (c: SpecCluster[]) => SpecCluster[]) => update((c) => ({ ...c, architecture: { ...c.architecture, clusters: change(c.architecture.clusters) } }));
  const patchCluster = (id: string, patch: Partial<SpecCluster>) => setClusters((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const patchFlows = (ids: string[], value: Point) => update((c) => ({ ...c, architecture: { ...c.architecture, flows: { ...c.architecture.flows, ...Object.fromEntries(ids.map((id) => [id, value])) } } }));
  // « Toutes les appliances » d'un cluster comme départ d'un flux.
  const groups = clusters.flatMap((c) => {
    const systemIds = appliancesOf(matrix, c).map((s) => s.id);
    return systemIds.length ? [{ id: `cluster-${c.id}`, name: t("specifications.architecture.allAppliances", { name: c.name }), systemIds }] : [];
  });
  const deleteFlows = async (ids: string[]) => {
    try {
      for (const id of ids) await deleteFlow.mutateAsync(id);
    } catch (err) {
      toast.error(apiError(err, "flowMatrix.connexions.deleteFailed"));
    }
  };

  return (
    <div className="space-y-4">
      <div className={cn("grid items-start gap-4", appliances && "xl:grid-cols-[1fr_20rem]")}>
        {/* Fond blanc dans les deux thèmes : le schéma est une page du document. */}
        <div className="flex justify-center overflow-auto rounded-lg border bg-white p-4">
          <FlowDiagram matrix={matrix} clusters={clusters} className="h-auto max-w-full" />
        </div>
        {appliances && <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("specifications.architecture.clusters")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {clusters.map((c) => (
              <ClusterCard key={c.id} cluster={c} matrix={matrix} matrixId={spec.matrixId} patch={(p) => patchCluster(c.id, p)} addAppliances={addAppliances} onRemove={() => setClusters((list) => list.filter((x) => x.id !== c.id))} />
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setClusters((list) => [...list, { id: crypto.randomUUID(), name: t("specifications.architecture.newCluster"), count: 2, addresses: "", ...point("toConfirm") }])}>
              <Plus /> {t("specifications.architecture.addCluster")}
            </Button>
          </CardContent>
        </Card>}
      </div>

      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-medium">{t("specifications.architecture.flows")}</h2>
            <p className="text-sm text-muted-foreground">{t("specifications.architecture.flowsHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(matrices?.length ?? 0) > (spec.matrixId ? 1 : 0) && (
              <SearchableSelect aria-label={t("specifications.architecture.matrix")} placeholder={t("specifications.architecture.matrix")} value={spec.matrixId ?? ""} onValueChange={(v) => v && onMatrix(v)} options={matrices!.map((m) => ({ value: m.id, label: m.classification }))} />
            )}
            {spec.matrixId && (
              <>
                <Button variant="outline" render={<Link to={`/clients/${spec.clientId}/flow-matrices/${spec.matrixId}`} />}>
                  {t("specifications.architecture.editMatrix")}
                </Button>
                {matrix.systems.length > 1 && (
                  <EditConnexionDialog matrixId={spec.matrixId} groups={groups} trigger={<Button type="button"><Plus /> {t("specifications.architecture.addFlow")}</Button>} />
                )}
              </>
            )}
          </div>
        </div>
        {!spec.matrixId && (
          <div className="p-4 pt-0">
            <EmptyState icon={Waypoints} title={t("specifications.architecture.noMatrix")} description={t("specifications.architecture.noMatrixHint")}>
              <Button variant="outline" render={<Link to={`/clients/${spec.clientId}`} />}>
                {spec.client.name}
              </Button>
            </EmptyState>
          </div>
        )}
        {spec.matrixId && !matrix.connections.length && <p className="p-4 pt-0 text-sm text-muted-foreground">{t("specifications.architecture.flowsEmpty")}</p>}
        {matrix.connections.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                {(["source", "address", "zone", "destination", "address", "zone", "port", "status"] as const).map((c, i) => (
                  <TableHead key={i}>{t(`specifications.architecture.${c}`)}</TableHead>
                ))}
                <TableHead>
                  <span className="sr-only">{t("specifications.architecture.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupFlows(matrix, clusters).map((g) => {
                const c = g.connections[0];
                const ids = g.connections.map((x) => x.id);
                const [from, to] = [system.get(c.sourceId), system.get(c.destinationId)];
                const p = groupPoint(spec, g);
                const name = `${g.cluster?.appliances.map((s) => s.name).join(", ") ?? from?.name} → ${to?.name}`;
                return (
                  <TableRow key={c.id} className="align-top [&>td]:whitespace-normal">
                    {g.cluster && (
                      <>
                        {/* Les appliances ouvrent le flux ; leur cluster est la zone où elles se trouvent. */}
                        <TableCell colSpan={2} className="[overflow-wrap:anywhere]">
                          <ul className="space-y-1">
                            {g.cluster.appliances.map((s) => (
                              <li key={s.id} className="grid grid-cols-2 gap-4">
                                <span className="font-medium">
                                  <SystemCell system={s} />
                                </span>
                                <span className={cn("text-xs/5 whitespace-pre-line", !addressOf(s) && "text-warning")}>{addressOf(s) || t("specifications.architecture.noAddress")}</span>
                              </li>
                            ))}
                          </ul>
                        </TableCell>
                        <TableCell>
                          {g.cluster.zone.name}
                          {parentZone(matrix, g.cluster.zone) && <span className="block text-xs text-muted-foreground">{parentZone(matrix, g.cluster.zone)!.name}</span>}
                        </TableCell>
                      </>
                    )}
                    {(g.cluster ? [to] : [from, to]).map((s, i) => [
                      <TableCell key={`s${i}`} className="font-medium">
                        <SystemCell system={s} />
                      </TableCell>,
                      <TableCell key={`a${i}`} className="text-xs [overflow-wrap:anywhere] whitespace-pre-line!">
                        {addressOf(s) || "–"}
                      </TableCell>,
                      <TableCell key={`z${i}`}>{zoneName(s)}</TableCell>,
                    ])}
                    <TableCell className="whitespace-nowrap!">{portOf(c)}</TableCell>
                    <TableCell>
                      <Popover>
                        <PopoverTrigger render={<button type="button" className="cursor-pointer rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={t("specifications.editor.statusOf", { name, status: t(`specifications.status.${p.status}`) })} />}>
                          <StatusChip status={p.status} />
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-80">
                          <PointEditor value={p} onChange={(patch) => patchFlows(ids, { ...p, ...patch })} />
                        </PopoverContent>
                      </Popover>
                    </TableCell>
                    <TableCell className="whitespace-nowrap!">
                      <EditConnexionDialog
                        matrixId={spec.matrixId!}
                        connection={c}
                        connections={g.connections}
                        groups={groups}
                        trigger={
                          <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t("common.edit")} ${name}`} title={t("common.edit")}>
                            <Pencil />
                          </Button>
                        }
                      />
                      <ConfirmDeleteButton
                        size="icon-xs"
                        title={t("flowMatrix.connexions.deleteTitle")}
                        description={t("flowMatrix.connexions.deleteDescription")}
                        onConfirm={() => void deleteFlows(ids)}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
